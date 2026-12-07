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
import { MAX_SOURCE_BYTES, collapseInline, expandInline, isEditableSource, sourceEditsOf, sourceHash, type SourceEdit } from '../_lib/lb-source.js'
import { contentTypeFor } from '../_lib/lb-mirror-html.js'
import { RISE_DATA_PATH, encodeRise, isRiseLessonPath, parseRise, riseCodeLessons, riseLessonId, riseLessonPath, riseLessonSource, riseWithLessonSource } from '../_lib/lb-rise.js'
import { liveVersion } from '../_lib/lb-delivery.js'
import { safePath } from '../../src/learning/lib/final.js'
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
    if ((op === 'ingest' || op === 'clear' || op.startsWith('source-')) && !canEditStage(check.role, 'producido')) {
      return res.status(403).json({ ok: false, error: 'La pieza producida la cambian el gestor y el diseñador gráfico' })
    }

    const bucket = await workspaceBucket(workspace)
    const folder = resourceFolder(workspace.code, resource.code)

    // ── El código de la pieza: listar, abrir, guardar y deshacer ──
    // Solo los archivos de texto del paquete vigente; ver api/_lib/lb-source.ts.
    if (op.startsWith('source-')) {
      const version = liveVersion(resource)
      const keyOf = (path: string) => `${pkgPrefix(folder, version)}/${path}`
      const history = sourceEditsOf(resource.importMeta)

      // En un Rise las lecciones no son archivos: su HTML vive dentro de los
      // datos del curso. Se abren y se guardan como si lo fueran, y lo que se
      // reescribe por debajo es ese archivo de datos.
      const riseRow = await lbFiles().findUnique({ where: { resourceId_version_path: { resourceId: resource.id, version, path: RISE_DATA_PATH } } })
      const readRise = async () => (riseRow ? parseRise((await bucket.get(keyOf(RISE_DATA_PATH))).toString('utf8')) : null)

      if (op === 'source-list') {
        const rows = await lbFiles().findMany({ where: { resourceId: resource.id, version }, select: { path: true, bytes: true }, orderBy: { path: 'asc' } })
        const rise = await readRise()
        const lessons = rise ? riseCodeLessons(rise).map((lesson) => ({ path: riseLessonPath(lesson.id), label: `Lección · ${lesson.title}`, bytes: lesson.bytes })) : []
        return res.status(200).json({
          ok: true,
          version,
          files: [
            ...lessons,
            ...rows.filter((row: any) => isEditableSource(row.path)).map((row: any) => ({ path: row.path, label: row.path, bytes: row.bytes })),
          ].map((row) => ({ ...row, edits: history.filter((edit) => edit.path === row.path).length })),
        })
      }

      const path = safePath(body.path)
      const lessonId = isRiseLessonPath(path) ? riseLessonId(path) : ''
      const file = lessonId ? riseRow : path ? await lbFiles().findUnique({ where: { resourceId_version_path: { resourceId: resource.id, version, path } } }) : null
      const lessonHtml = lessonId ? riseLessonSource((await readRise())!, lessonId) : null
      if (!file || (lessonId ? lessonHtml === null : !isEditableSource(path))) {
        return res.status(404).json({ ok: false, error: 'Ese archivo no es código editable de esta pieza' })
      }
      const raw = lessonId ? Buffer.from(lessonHtml!, 'utf8') : await bucket.get(keyOf(path))

      if (op === 'source-get') {
        const { text, inline } = collapseInline(raw.toString('utf8'))
        return res.status(200).json({
          ok: true, path, version, text, hash: sourceHash(raw), inline: inline.length, bytes: raw.length,
          edits: history.filter((edit) => edit.path === path).length,
        })
      }

      const remember = async (edits: SourceEdit[]) => {
        const meta = resource.importMeta && typeof resource.importMeta === 'object' ? resource.importMeta : {}
        await lbResources().update({ where: { id: resource.id }, data: { importMeta: { ...meta, sourceEdits: edits } as any } })
      }
      const store = async (data: Buffer) => {
        if (lessonId) {
          // Se vuelve a leer el curso al guardar: otra lección pudo cambiar entretanto.
          const rise = await readRise()
          if (!rise) throw new Error('Los datos del curso ya no se pueden leer')
          const packed = Buffer.from(encodeRise(riseWithLessonSource(rise, lessonId, data.toString('utf8'))), 'utf8')
          await bucket.put(keyOf(RISE_DATA_PATH), packed, contentTypeFor(RISE_DATA_PATH))
          await lbFiles().update({ where: { id: file.id }, data: { bytes: packed.length } })
          return
        }
        await bucket.put(keyOf(path), data, contentTypeFor(path))
        await lbFiles().update({ where: { id: file.id }, data: { bytes: data.length } })
      }

      if (op === 'source-save') {
        if (typeof body.text !== 'string') return res.status(400).json({ ok: false, error: 'Falta el código' })
        // Si alguien lo guardó entretanto, lo que se editó ya no es lo que hay.
        if (String(body.hash || '') !== sourceHash(raw)) {
          return res.status(409).json({ ok: false, error: 'El archivo cambió desde que lo abriste. Vuelve a abrirlo para no pisar ese cambio.' })
        }
        let next: Buffer
        try {
          next = Buffer.from(expandInline(body.text, collapseInline(raw.toString('utf8')).inline), 'utf8')
        } catch (error: any) {
          return res.status(400).json({ ok: false, error: error.message })
        }
        if (next.length > MAX_SOURCE_BYTES) return res.status(400).json({ ok: false, error: 'El archivo quedaría demasiado pesado' })
        if (next.equals(raw)) return res.status(200).json({ ok: true, path, unchanged: true, hash: sourceHash(raw), edits: history.filter((edit) => edit.path === path).length })

        // Copia del anterior, para deshacer; se guardan los quince últimos guardados de la pieza.
        const backup = `${folder}/.codigo/${Date.now()}/${path.replace(/^~/, '')}`
        await bucket.put(backup, raw, 'application/octet-stream')
        const edits = [...history, { path, key: backup, at: new Date().toISOString(), by: check.session.userId, bytes: raw.length }]
        const dropped = edits.splice(0, Math.max(0, edits.length - 15))
        if (dropped.length) void bucket.remove(dropped.map((edit) => edit.key)).catch(() => undefined)
        await store(next)
        await remember(edits)
        console.info(`[lb] ${resource.code}: código de «${path}» guardado en línea (${raw.length} → ${next.length} bytes)`)
        return res.status(200).json({ ok: true, path, hash: sourceHash(next), bytes: next.length, edits: edits.filter((edit) => edit.path === path).length })
      }

      if (op === 'source-undo') {
        const last = [...history].reverse().find((edit) => edit.path === path)
        if (!last) return res.status(400).json({ ok: false, error: 'No hay ningún guardado que deshacer en este archivo' })
        const previous = await bucket.get(last.key)
        await store(previous)
        await remember(history.filter((edit) => edit !== last))
        void bucket.remove([last.key]).catch(() => undefined)
        return res.status(200).json({ ok: true, path, hash: sourceHash(previous), bytes: previous.length, edits: history.filter((edit) => edit.path === path).length - 1 })
      }

      return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })
    }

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
