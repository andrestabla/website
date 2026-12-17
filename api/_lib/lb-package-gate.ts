/**
 * Learning Builder · quién puede pedir un archivo del paquete de un recurso.
 *
 * La comparten los archivos sueltos (asset.ts) y el PDF recompuesto (pdf.ts).
 */
import { hasAccess } from './lb-access.js'
import { guard, lbSessionState } from './lb-auth.js'
import { reviewOpen } from './lb-review.js'
import { asPublic, loadResourceByPublicId } from './lb-store.js'
import { packageAt } from './lb-delivery.js'
import type { LbPackage } from '../../src/learning/lib/final.js'

type Gate =
  | { ok: false; status: number; error: string }
  | { ok: true; resource: any; workspace: any; version: number; pkg: LbPackage; open: boolean }

export async function packageGate(req: any, publicId: string, asked: number | null): Promise<Gate> {
  const loaded = await loadResourceByPublicId(publicId)
  if (!loaded) return { ok: false, status: 404, error: 'No encontrado' }
  const { resource, content, final } = loaded

  // El archivo tiene que pertenecer al paquete que este recurso publica.
  const at = await packageAt({ resource, content, final, directives: loaded.directives }, asked)
  if (!at) return { ok: false, status: 404, error: 'Este recurso no tiene paquete' }
  let pkg = at.pkg

  // Exactamente la misma puerta que la página: abierto de par en par, con
  // código, o con sesión. Si los archivos fueran más permisivos que la
  // página, pedir «…/a/index.html» saltaría el código y no habría
  // protección ninguna.
  const published = resource.status === 'PUBLISHED'
  // Una versión anterior nunca es pública: solo la ven el equipo y quien revisa.
  const open =
    at.live &&
    published &&
    (resource.shareMode === 'OPEN' ||
      (resource.shareMode === 'CODE' && hasAccess(req, publicId, resource.shareCode)))

  // Por el enlace público, con cambios sin publicar, las correcciones que
  // entran en los datos son las de lo publicado, igual que en la página.
  if (open) pkg = (await packageAt(asPublic({ ...loaded, final }), asked))?.pkg ?? pkg

  // Quien revisa por el enlace de revisión, identificado, ve los mismos
  // archivos que la página que se le sirve, aunque aún sea un borrador.
  if (!open && !reviewOpen(req, resource)) {
    const { session, allowed } = await lbSessionState(req)
    if (!session || !allowed) return { ok: false, status: 403, error: 'Sin acceso' }
    const check = await guard(req, resource.workspaceId, 'resource.view', session)
    if (!check.ok) return { ok: false, status: check.status, error: check.error }
    if (check.role === 'GUEST' && !published) return { ok: false, status: 403, error: 'Todavía no está publicado' }
  }
  return { ok: true, resource, workspace: loaded.workspace, version: at.version, pkg, open }
}
