/**
 * Learning Builder — el borrado definitivo de un recurso.
 *
 * Lo usan la papelera (un recurso, o todos al vaciarla) y la eliminación de un
 * workspace entero, que borra antes cada uno de sus recursos.
 */
import { lbFiles, lbResources } from './lb-store.js'
import { resourceFolder, workspaceBucket } from './lb-storage.js'
import { pkgPrefix } from './lb-delivery.js'
import { storedKeys } from './lb-piece-pdf-store.js'
import { lbStageDocs, removeStageFiles } from './lb-stages.js'

/**
 * Borrado definitivo: sus archivos del almacenamiento y luego el registro.
 * Los archivos —paquete importado en todas sus versiones, locuciones,
 * fotogramas— no los borra la base: si falla el almacenamiento se avisa, pero
 * no se deja el registro a medias, que es lo que dejaría huérfano lo demás.
 */
export async function purgeResource(resource: any, workspace: any): Promise<{ orphans: number }> {
  const files = await lbFiles().findMany({ where: { resourceId: resource.id }, select: { path: true, version: true } })
  let orphans = 0
  if (files.length) {
    try {
      const bucket = await workspaceBucket(workspace)
      const folder = resourceFolder(workspace.code, resource.code)
      const removed = await bucket.remove(files.map((file: any) => `${pkgPrefix(folder, file.version || 1)}/${file.path}`))
      orphans = files.length - removed
      // Los PDF recompuestos con los retoques, si los hubo.
      await bucket.remove(files.filter((file: any) => /\.pdf$/i.test(file.path)).flatMap((file: any) => Object.values(storedKeys(pkgPrefix(folder, file.version || 1), file.path))))
    } catch {
      orphans = files.length
    }
  }
  // Los documentos de las etapas 1 y 2, con sus imágenes. Si falla, no impide el borrado.
  try {
    const docs = await lbStageDocs().findMany({ where: { resourceId: resource.id }, select: { keys: true } })
    if (docs.length) await removeStageFiles(await workspaceBucket(workspace), docs)
  } catch { /* quedan en el almacenamiento; el registro se borra igual */ }
  await lbResources().delete({ where: { id: resource.id } })
  return { orphans }
}
