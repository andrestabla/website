/**
 * Learning Builder · la lectura en PDF.
 *
 *   GET /api/learning/pdf?id=<resourceId>      → desde el builder y su vista previa
 *   GET /api/learning/pdf?public=<publicId>    → desde el enlace público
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
import { asPublic, loadResource, loadResourceByPublicId } from '../_lib/lb-store.js'

type VercelRequest = any
type VercelResponse = any

export const maxDuration = 60

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }
  const id = String(req.query?.id || '').slice(0, 60)
  const publicId = String(req.query?.public || '').slice(0, 60)
  const missing = () => res.status(404).json({ ok: false, error: 'Esta lectura no está disponible.' })

  try {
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
