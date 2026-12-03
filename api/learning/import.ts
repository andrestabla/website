/**
 * Learning Builder · importar un SCORM o un HTML y dejarlo editable.
 *
 *   op=begin   → abre una subida por trozos
 *   op=part    → recibe un trozo
 *   op=ingest  → recompone el archivo, lo abre y publica sus páginas; con
 *                mode=version abre una versión nueva (V2, V3…) y conserva la
 *                anterior, con mode=replace corrige la viva; con as=media el
 *                archivo no se abre, se sirve tal cual —un MP4, un MP3 o la
 *                pista `.vtt` que lo acompaña— y versiona igual
 *   op=clear   → borra el paquete y deja el recurso vacío
 *
 * La subida va por trozos porque un paquete real pesa decenas de megas y el
 * cuerpo de una función serverless no llega a cinco. Cada trozo se guarda
 * suelto en el almacenamiento y solo al final se juntan: así ninguna petición
 * se acerca al límite y una subida interrumpida no deja nada a medias en la
 * base de datos, solo unos trozos huérfanos que el siguiente intento pisa.
 *
 * Lo que se guarda son los archivos tal cual venían, con sus rutas relativas
 * intactas. Esa es la promesa: lo que se publica es el original, no una
 * interpretación suya.
 *
 * Vale para cualquier tipo de recurso, no solo para el importado. Un OVA, una
 * lectura o una presentación pueden llevar adjunta su pieza final —el HTML que
 * salió de producción, el paquete Rise— y desde ese momento es eso lo que se
 * entrega, mientras el guion sigue siendo editable al lado.
 */
import crypto from 'node:crypto'
import { denied, guard, requireModule } from '../_lib/lb-auth.js'
import { canEditStage } from '../../src/learning/lib/roles.js'
import { LbZipError, ingestMedia, ingestPackage } from '../_lib/lb-import.js'
import { lbFiles, lbResources, loadResource, snapshot } from '../_lib/lb-store.js'
import { resourceFolder, uploadPartKey, workspaceBucket } from '../_lib/lb-storage.js'
import { lbDeliveries, pkgPrefix } from '../_lib/lb-delivery.js'
import { familyOf } from '../../src/learning/lib/content.js'
import { sanitizeMirror, type LbMirrorContent } from '../../src/learning/lib/mirror.js'

type VercelRequest = any
type VercelResponse = any

/** Lo que cabe recomponer en memoria dentro de una función sin apurarla. */
const MAX_PACKAGE_BYTES = 60 * 1024 * 1024
const MAX_PARTS = 40

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const op = String(body.op || '')
  const resourceId = String(body.resourceId || '')

  try {
    const gate = await requireModule(req)
    if (!gate.ok) return denied(res, gate)
    if (!resourceId) return res.status(400).json({ ok: false, error: 'Falta el recurso' })

    const loaded = await loadResource(resourceId)
    if (!loaded) return res.status(404).json({ ok: false, error: 'Recurso no encontrado' })
    const { resource, workspace } = loaded

    const check = await guard(req, resource.workspaceId, 'resource.edit', gate.session)
    if (!check.ok) return denied(res, check)

    // Subir trozos lo hace también quien sube un guion; abrir, reemplazar o
    // borrar la pieza producida es de quien la produce.
    if ((op === 'ingest' || op === 'clear') && !canEditStage(check.role, 'producido')) {
      return res.status(403).json({ ok: false, error: 'La pieza producida la cambian el gestor y el diseñador gráfico' })
    }

    const bucket = await workspaceBucket(workspace)
    const folder = resourceFolder(workspace.code, resource.code)

    // ── Abrir la subida ──
    if (op === 'begin') {
      const bytes = Number(body.bytes || 0)
      if (!Number.isFinite(bytes) || bytes <= 0) {
        return res.status(400).json({ ok: false, error: 'Falta el tamaño del archivo' })
      }
      if (bytes > MAX_PACKAGE_BYTES) {
        return res.status(400).json({
          ok: false,
          error: `El paquete pesa ${(bytes / 1024 / 1024).toFixed(1)} MB; el máximo admitido es ${MAX_PACKAGE_BYTES / 1024 / 1024} MB.`,
        })
      }
      return res.status(200).json({ ok: true, uploadId: crypto.randomUUID(), maxPartBytes: 2 * 1024 * 1024 })
    }

    // ── Recibir un trozo ──
    if (op === 'part') {
      const uploadId = String(body.uploadId || '').replace(/[^a-f0-9-]/gi, '')
      const index = Number(body.index)
      const base64 = String(body.data || '')
      if (!uploadId) return res.status(400).json({ ok: false, error: 'Falta el identificador de la subida' })
      if (!Number.isInteger(index) || index < 0 || index >= MAX_PARTS) {
        return res.status(400).json({ ok: false, error: 'Trozo fuera de rango' })
      }
      if (!base64) return res.status(400).json({ ok: false, error: 'Trozo vacío' })
      const chunk = Buffer.from(base64, 'base64')
      await bucket.put(uploadPartKey(folder, uploadId, index), chunk, 'application/octet-stream')
      return res.status(200).json({ ok: true, index, bytes: chunk.length })
    }

    // ── Borrar el paquete ──
    if (op === 'clear') {
      // Quitar el paquete se lleva todas sus versiones: es empezar de cero.
      const files = await lbFiles().findMany({ where: { resourceId: resource.id }, select: { id: true, path: true, version: true } })
      await bucket.remove(files.map((file: any) => `${pkgPrefix(folder, file.version || 1)}/${file.path}`))
      await lbFiles().deleteMany({ where: { resourceId: resource.id } })
      await lbDeliveries().deleteMany({ where: { resourceId: resource.id } })
      await snapshot(resource.id, resource.content, 'import', check.session.userId, 'Antes de borrar el paquete')

      // En una pieza importada el paquete era el guion, así que hay que dejar
      // un guion vacío; en los demás tipos el guion no se toca, solo se
      // desprende la pieza final.
      if (familyOf(resource.kind) === 'mirror') {
        const empty: LbMirrorContent = sanitizeMirror({ cover: { title: resource.title } })
        await lbResources().update({
          where: { id: resource.id },
          data: { content: empty as any, assets: {}, importMode: null, importMeta: null, packageVersion: 1 },
        })
        return res.status(200).json({ ok: true, content: empty, final: null })
      }
      await lbResources().update({
        where: { id: resource.id },
        data: { assets: {}, importMode: null, importMeta: null, packageVersion: 1 },
      })
      return res.status(200).json({ ok: true, content: null, final: null })
    }

    if (op !== 'ingest') return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })

    // ── Recomponer, abrir y publicar ──
    const uploadId = String(body.uploadId || '').replace(/[^a-f0-9-]/gi, '')
    const parts = Number(body.parts || 0)
    const fileName = String(body.fileName || 'paquete.zip').slice(0, 300)
    if (!uploadId || !Number.isInteger(parts) || parts < 1 || parts > MAX_PARTS) {
      return res.status(400).json({ ok: false, error: 'La subida no está completa' })
    }

    const chunks: Buffer[] = []
    for (let index = 0; index < parts; index += 1) {
      chunks.push(await bucket.get(uploadPartKey(folder, uploadId, index)))
    }
    const archive = Buffer.concat(chunks)
    // Los trozos ya no hacen falta; si el borrado falla no es grave, pero
    // dejarlos costaría almacenamiento en cada intento.
    void bucket
      .remove(Array.from({ length: parts }, (_, i) => uploadPartKey(folder, uploadId, i)))
      .catch(() => undefined)

    const mode = body.mode === 'version' ? 'version' : 'replace'
    const notes = typeof body.notes === 'string' ? body.notes : undefined

    // Un medio no se abre: se guarda y se sirve como está. Sube por el mismo
    // camino —por trozos— y se versiona igual, porque un video de presentación
    // también se corrige después de una revisión.
    if (String(body.as || '') === 'media') {
      try {
        const result = await ingestMedia({
          data: archive,
          fileName,
          resource,
          workspace,
          bucket,
          userId: check.session.userId,
          mode,
          notes,
        })
        return res.status(200).json({ ok: true, ...result, storage: bucket.source })
      } catch (error) {
        if (error instanceof LbZipError) return res.status(400).json({ ok: false, error: error.message })
        throw error
      }
    }

    try {
      const result = await ingestPackage({
        archive,
        fileName,
        resource,
        workspace,
        bucket,
        userId: check.session.userId,
        mode,
        notes,
      })
      return res.status(200).json({ ok: true, ...result, storage: bucket.source })
    } catch (error) {
      // Un paquete que no se puede abrir es culpa del archivo, no del servidor:
      // su mensaje va dirigido a quien lo subió.
      if (error instanceof LbZipError) return res.status(400).json({ ok: false, error: error.message })
      throw error
    }
  } catch (error: any) {
    console.error('api/learning/import error', error)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
