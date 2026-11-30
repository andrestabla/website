/**
 * Learning Builder · la planeación que tiene encima un recurso.
 *
 * Un recurso vive en una carpeta; si esa carpeta —o alguna de sus madres— es un
 * curso o un programa con planeación, esa planeación es el contexto del que
 * parte el recurso. Aquí se resuelve, de la más cercana (el curso) a la más
 * lejana (el programa), para dársela a la IA y para decirlo en la interfaz.
 */
import { lbFolders, lbPlannings } from './lb-store.js'
import { folderSpec, planningAncestors, type LbFolderNode } from '../../src/learning/lib/folders.js'
import { isPlanningEmpty, planningAsText, sanitizePlanning, type LbPlanning } from '../../src/learning/lib/planning.js'

export type LbPlanningContext = { folderId: string; name: string; type: string; data: LbPlanning }

export async function planningContextFor(workspaceId: string, folderId: string | null | undefined): Promise<LbPlanningContext[]> {
  if (!folderId) return []
  const nodes: LbFolderNode[] = await lbFolders().findMany({
    where: { workspaceId },
    select: { id: true, parentId: true, type: true, name: true },
  })
  const above = planningAncestors(new Map(nodes.map((node) => [node.id, node])), folderId)
  if (!above.length) return []
  const rows = await lbPlannings().findMany({ where: { folderId: { in: above.map((node) => node.id) } } })
  const byFolder = new Map<string, any>(rows.map((row: any) => [row.folderId, row]))
  return above
    .filter((node) => byFolder.has(node.id))
    .map((node) => ({ folderId: node.id, name: String(node.name), type: String(node.type), data: sanitizePlanning(byFolder.get(node.id).data) }))
    .filter((row) => !isPlanningEmpty(row.data))
}

/** La planeación como bloque de contexto para un prompt; vacío si no hay. */
export function planningPrompt(context: LbPlanningContext[]): string {
  if (!context.length) return ''
  return `\n\nPLANEACIÓN PEDAGÓGICA DE LA QUE PARTE ESTE RECURSO (el recurso debe contribuir a estos resultados y ser coherente con esta metodología):\n${context
    .map((row) => `### ${folderSpec(row.type).label} «${row.name}»\n${planningAsText(row.data)}`)
    .join('\n\n')}`
}
