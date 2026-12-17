/**
 * Learning Builder · la lectura en PDF.
 *
 *   GET /api/learning/pdf?id=<resourceId>      → desde el builder y su vista previa
 *   GET /api/learning/pdf?public=<publicId>    → desde el enlace público
 *
 *   GET /api/learning/pdf?piece=<publicId>&path=…  → el PDF de una pieza, con los retoques de su página
 *   POST /api/learning/pdf { resourceId }           → deja al día los PDF de la pieza y dice cómo quedó cada uno
 *
 * Con las mismas puertas que la vista que lo ofrece: quien no puede leer la
 * lectura tampoco puede llevársela. El enlace público entrega lo publicado, no
 * lo que se está editando.
 */
import { guard, requireModule, denied } from '../_lib/lb-auth.js'
import { hasAccess } from '../_lib/lb-access.js'
import { lecturaPdf } from '../_lib/lb-pdf.js'
import { renderResourceHtml } from '../_lib/lb-render-any.js'
import { safeFileName } from '../_lib/lb-scorm.js'
import { servesOriginal } from '../../src/learning/lib/content.js'
import { asPublic, lbFiles, loadResource, loadResourceByPublicId } from '../_lib/lb-store.js'
import { packageGate } from '../_lib/lb-package-gate.js'
import { packageAt, splitVersionPath } from '../_lib/lb-delivery.js'
import { piecePdfs } from '../_lib/lb-piece-pdf.js'
import { resourceFolder, workspaceBucket } from '../_lib/lb-storage.js'
import { safePath } from '../../src/learning/lib/final.js'

/** Por encima de esto se redirige al almacenamiento: es lo que cabe en una respuesta. */
const DIRECT_BYTES = 4 * 1024 * 1024

type VercelRequest = any
type VercelResponse = any

export const maxDuration = 300

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }
  const refresh = req.method === 'POST'
  const id = String((refresh ? req.body?.resourceId : req.query?.id) || '').slice(0, 60)
  const publicId = String(req.query?.public || '').slice(0, 60)
  const missing = () => res.status(404).json({ ok: false, error: 'Esta lectura no está disponible.' })

  try {
    const pieceId = String(req.query?.piece || '').slice(0, 60)
    if (pieceId && !refresh) {
      const { version: asked, path } = splitVersionPath(safePath(req.query?.path))
      const only = safePath(path)
      if (!only) return missing()
      const gate = await packageGate(req, pieceId, asked)
      if (!gate.ok) return res.status(gate.status).send(gate.error)
      const { resource, workspace, pkg, version } = gate
      const files = await lbFiles().findMany({ where: { resourceId: resource.id, version }, select: { path: true } })
      const done = (await piecePdfs({ pkg, files, bucket: await workspaceBucket(workspace), folder: resourceFolder(workspace.code, resource.code), version, only })
        .catch((error) => { console.error('api/learning/pdf pieza', error); return [] }))[0]
      res.setHeader('Cache-Control', 'private, no-store')
      // Si no se pudo componer, el archivo tal como llegó, sin volver a pasar por aquí.
      if (done?.state !== 'updated') return res.redirect(302, `/ova/${encodeURIComponent(pieceId)}/a/~v/${version}/${only.split('/').map(encodeURIComponent).join('/')}?original=1`)
      if (done.data.length > DIRECT_BYTES) return res.redirect(302, done.url)
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(only.slice(only.lastIndexOf('/') + 1))}`)
      res.setHeader('Content-Length', String(done.data.length))
      return res.status(200).send(done.data)
    }

    let loaded
    if (id) {
      const gate = await requireModule(req)
      if (!gate.ok) return denied(res, gate)
      loaded = await loadResource(id)
      if (!loaded) return missing()
      const check = await guard(req, loaded.resource.workspaceId, 'resource.view', gate.session)
      if (!check.ok) return denied(res, check)
      if (check.role === 'GUEST' && loaded.resource.status !== 'PUBLISHED') return missing()
    } else {
      const stored = publicId ? await loadResourceByPublicId(publicId) : null
      if (!stored || stored.resource.status !== 'PUBLISHED' || stored.resource.shareMode === 'OFF') return missing()
      if (stored.resource.shareMode === 'CODE' && !hasAccess(req, publicId, stored.resource.shareCode)) return missing()
      loaded = asPublic(stored)
    }

    const { resource, workspace, directives, content } = loaded
    if (refresh) {
      const at = await packageAt({ resource, content, final: loaded.final, directives })
      const files = at ? await lbFiles().findMany({ where: { resourceId: resource.id, version: at.version }, select: { path: true } }) : []
      const pdfs = at && workspace ? await piecePdfs({ pkg: at.pkg, files, bucket: await workspaceBucket(workspace), folder: resourceFolder(workspace.code, resource.code), version: at.version }) : []
      res.setHeader('Cache-Control', 'private, no-store')
      return res.status(200).json({ ok: true, pdfs: pdfs.map((row) => ({ path: row.path, updated: row.state === 'updated', repaged: row.state === 'updated' && row.repaged })) })
    }
    if (resource.kind !== 'LECTURA') return res.status(400).json({ ok: false, error: 'Solo las lecturas se entregan en PDF.' })

    // Con pieza original, lo que se entrega es ese archivo: sus bloques son solo un guion.
    if (servesOriginal(resource.kind, content, loaded.final)) {
      return res.status(400).json({ ok: false, error: 'Esta lectura se entrega con su pieza original; el PDF se arma solo para las lecturas hechas en el editor.' })
    }

    const html = renderResourceHtml({
      kind: resource.kind,
      meta: { title: resource.title, subtitle: resource.subtitle, course: resource.course, unit: resource.unit, workspaceName: workspace?.name || '' },
      content,
      directives,
      mode: 'html',
    })
    const pdf = await lecturaPdf(html)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName(content.cover?.title || resource.title)}.pdf"`)
    res.setHeader('Content-Length', String(pdf.length))
    // Componerlo cuesta: lo abierto a todos se guarda un rato; lo demás, nunca.
    res.setHeader('Cache-Control', !id && resource.shareMode === 'OPEN' ? 'public, max-age=60, s-maxage=300' : 'private, no-store')
    return res.status(200).send(pdf)
  } catch (error: any) {
    console.error('api/learning/pdf error', error)
    return res.status(500).json({ ok: false, error: 'No se pudo componer el PDF. Inténtalo de nuevo.' })
  }
}
