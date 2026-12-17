/**
 * Learning Builder · visor público del recurso.
 *
 * Tres usos, un solo renderizador:
 *  - `/ova/:publicId` (reescritura de vercel.json) → el recurso publicado.
 *  - el mismo enlace con código, cuando el workspace lo comparte protegido.
 *  - `?preview=<resourceId>` → la vista previa del editor, que exige sesión y
 *    pertenencia al workspace y funciona aunque sea un borrador.
 *
 * Servirlo desde aquí garantiza que la vista previa, el enlace público, la
 * descarga HTML y el paquete SCORM salgan del mismo motor: lo que el diseñador
 * revisa es exactamente lo que recibe el estudiante.
 */
import { guard, lbSessionState } from '../_lib/lb-auth.js'
import { canEditStage } from '../../src/learning/lib/roles.js'
import { accessCookie, hasAccess } from '../_lib/lb-access.js'
import { renderResourceHtml } from '../_lib/lb-render-any.js'
import { renderMediaHtml } from '../_lib/lb-render-media.js'
import { codeForm, servePackage, shell } from '../_lib/lb-serve-package.js'
import { asPublic, lbResources, loadResource, loadResourceByPublicId } from '../_lib/lb-store.js'
import { mediaAt, packageAt } from '../_lib/lb-delivery.js'

type VercelRequest = any
type VercelResponse = any

/** El código puede llegar por formulario (POST) o en el cuerpo JSON. */
function readSubmittedCode(req: VercelRequest): string {
  const body = req.body
  if (typeof body === 'string') {
    const params = new URLSearchParams(body)
    return String(params.get('code') || '').trim()
  }
  if (body && typeof body === 'object') return String((body as any).code || '').trim()
  return ''
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  try {
    // ── Vista previa del editor ──
    const previewId = String(req.query?.preview || '')
    if (previewId) {
      const { session, allowed } = await lbSessionState(req)
      if (!session || !allowed) {
        return shell('Vista previa restringida', 'Inicia sesión en el Ecosistema con acceso a Learning Builder.', 403, res)
      }
      const loaded = await loadResource(previewId)
      if (!loaded) return shell('No encontrado', 'Este recurso ya no existe.', 404, res)

      const check = await guard(req, loaded.resource.workspaceId, 'resource.view', session)
      if (!check.ok) return shell('Vista previa restringida', check.error, check.status, res)
      if (check.role === 'GUEST' && loaded.resource.status !== 'PUBLISHED') {
        return shell('Todavía en construcción', 'Este recurso aún no está publicado.', 403, res)
      }

      res.setHeader('X-Frame-Options', 'SAMEORIGIN')

      // Lo producido no se rehace: se sirve su propio HTML. Dentro del
      // builder, además, con la capa que lo hace editable.
      // ?v=N abre una versión entregada anterior, solo para leerla.
      // El invitado ve la versión vigente; las anteriores son historia del taller.
      const askedVersion = check.role === 'GUEST' ? null : Number(req.query?.v) || null
      // En el editor se abre la pieza guardada aunque hoy no sea lo que se entrega: es la que se retoca.
      const toEdit = !!req.query?.edit && loaded.final?.kind === 'PACKAGE' && !loaded.final.deliver
      const previewAt = await packageAt(toEdit ? { ...loaded, final: { ...loaded.final!, deliver: true } } : loaded, askedVersion)
      // Un medio entregado no es un paquete ni es el guion: se reproduce.
      const previewMedia = previewAt ? null : await mediaAt(loaded, askedVersion)
      if (askedVersion && !previewAt && !previewMedia) {
        return shell('Versión no encontrada', 'Esa versión del paquete no existe.', 404, res)
      }
      if (previewMedia) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        return res.status(200).send(renderMediaHtml({
          meta: {
            title: loaded.resource.title,
            subtitle: loaded.resource.subtitle,
            course: loaded.resource.course,
            unit: loaded.resource.unit,
            workspaceName: loaded.workspace?.name || '',
          },
          final: loaded.final!,
          directives: loaded.directives,
          mode: 'preview',
          version: { numero: previewMedia.version, viva: previewMedia.live },
        }))
      }
      if (previewAt) {
        const edit = !!req.query?.edit && previewAt.live
        const base = `/api/learning/view?preview=${encodeURIComponent(previewId)}${edit ? '&edit=1' : ''}${previewAt.live ? '' : `&v=${previewAt.version}`}&path=`
        return servePackage({
          res,
          workspace: loaded.workspace,
          resourceId: loaded.resource.id,
          publicId: loaded.resource.publicId,
          pkg: previewAt.pkg,
          requested: String(req.query?.path || ''),
          viewBase: base,
          // La capa editable solo para quien puede guardar lo que retoque.
          editable: edit && canEditStage(check.role, 'producido'),
          version: previewAt.version,
          live: previewAt.live,
        })
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      return res.status(200).send(
        renderResourceHtml({
          kind: loaded.resource.kind,
          meta: {
            title: loaded.resource.title,
            subtitle: loaded.resource.subtitle,
            course: loaded.resource.course,
            unit: loaded.resource.unit,
            workspaceName: loaded.workspace?.name || '',
          },
          content: loaded.content,
          directives: loaded.directives,
          mode: 'preview',
        })
      )
    }

    // ── Enlace público ──
    const publicId = String(req.query?.id || '')
    if (!publicId) return shell('Enlace incompleto', 'Falta el identificador del recurso.', 400, res)

    const stored = await loadResourceByPublicId(publicId)
    if (!stored) return shell('No encontrado', 'Este enlace no corresponde a ningún recurso.', 404, res)
    // Con cambios sin publicar, el enlace sigue enseñando lo que se publicó.
    const loaded = asPublic(stored)
    const { resource, workspace, directives, content } = loaded

    if (resource.status !== 'PUBLISHED' || resource.shareMode === 'OFF') {
      return shell('Aún no compartido', 'Quien lo construye todavía no ha habilitado este enlace.', 404, res)
    }

    if (resource.shareMode === 'CODE') {
      if (!hasAccess(req, publicId, resource.shareCode)) {
        const submitted = req.method === 'POST' ? readSubmittedCode(req) : ''
        if (!submitted) return codeForm(publicId, '', res)
        if (!resource.shareCode || submitted.toUpperCase() !== String(resource.shareCode).toUpperCase()) {
          return codeForm(publicId, 'Ese código no es válido.', res)
        }
        // Acertó: se recuerda en una cookie firmada para no pedirlo en cada
        // pantalla, y con ella se sirven también los archivos del paquete.
        res.setHeader('Set-Cookie', accessCookie(publicId, resource.shareCode))
      }
    }

    // Contador de lecturas: no bloquea la respuesta si falla.
    lbResources().update({ where: { id: resource.id }, data: { views: { increment: 1 } } }).catch(() => undefined)

    if (!resource.embedEnabled) res.setHeader('X-Frame-Options', 'SAMEORIGIN')

    // El enlace público entrega siempre la versión viva.
    const publicAt = await packageAt(loaded)
    // Si lo que se entrega es un archivo reproducible, el enlace lo reproduce:
    // enseñar el guion de un video a quien abre su enlace es enseñarle las
    // tripas en vez de la pieza.
    if (!publicAt) {
      const publicMedia = await mediaAt(loaded)
      if (publicMedia) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Cache-Control', resource.shareMode === 'CODE'
          ? 'no-store' : 'public, max-age=120, stale-while-revalidate=600')
        return res.status(200).send(renderMediaHtml({
          meta: {
            title: resource.title,
            subtitle: resource.subtitle,
            course: resource.course,
            unit: resource.unit,
            workspaceName: workspace?.name || '',
          },
          final: loaded.final!,
          directives,
          mode: 'public',
        }))
      }
    }
    if (publicAt) {
      return servePackage({
        res,
        workspace: loaded.workspace,
        resourceId: resource.id,
        publicId,
        pkg: publicAt.pkg,
        version: publicAt.version,
        live: true,
        requested: String(req.query?.path || ''),
        viewBase: `/ova/${encodeURIComponent(publicId)}?path=`,
        editable: false,
      })
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    // Un recurso protegido por código nunca se cachea en intermediarios.
    res.setHeader('Cache-Control', resource.shareMode === 'CODE' ? 'private, no-store' : 'public, max-age=0, s-maxage=15')

    return res.status(200).send(
      renderResourceHtml({
        kind: resource.kind,
        meta: {
          title: resource.title,
          subtitle: resource.subtitle,
          course: resource.course,
          unit: resource.unit,
          workspaceName: workspace?.name || '',
        },
        content,
        directives,
        mode: 'public',
      })
    )
  } catch (error: any) {
    console.error('api/learning/view error', error)
    return shell('Error', 'No se pudo abrir el recurso.', 500, res)
  }
}
