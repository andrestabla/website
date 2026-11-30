/**
 * Learning Builder · qué representa cada carpeta de la biblioteca.
 *
 * La biblioteca de una institución tiene forma: una facultad reúne programas,
 * un programa reúne cursos y un curso reúne sus recursos y actividades. La
 * carpeta lo declara con su tipo. La genérica sigue existiendo para todo lo
 * demás (un corte, un módulo, un banco de imágenes).
 *
 * Reglas, que aplica igual la UI y el API:
 *   · Hasta LB_FOLDER_MAX_DEPTH niveles de carpetas.
 *   · Un tipo no va dentro de otro de su mismo rango o de uno menor: no hay
 *     un programa dentro de un curso ni una facultad dentro de un programa. La
 *     genérica puede ir en cualquier sitio y no rompe la cadena.
 *
 * Lo importa la UI y también el API, así que no puede depender de React.
 */

export const LB_FOLDER_TYPES = ['FACULTAD', 'PROGRAMA', 'CURSO', 'CARPETA'] as const
export type LbFolderType = (typeof LB_FOLDER_TYPES)[number]

export const LB_FOLDER_MAX_DEPTH = 5

export type LbFolderTypeSpec = {
  type: LbFolderType
  label: string
  /** Para leer en plural en los contadores: «3 programas». */
  plural: string
  hint: string
  /** Nombre del icono de lucide-react que usa la UI. */
  icon: string
  /** 1 la más alta. La carpeta genérica no tiene rango. */
  rank: number | null
  /** Si admite planeación pedagógica. */
  planning: boolean
  /** El tipo que se propone al crear una carpeta dentro de esta. */
  childType: LbFolderType
  /** Clases de su chip y su icono, sobre la paleta de Tailwind. */
  tone: string
}

export const LB_FOLDER_SPECS: Record<LbFolderType, LbFolderTypeSpec> = {
  FACULTAD: {
    type: 'FACULTAD',
    label: 'Facultad',
    plural: 'facultades',
    hint: 'Reúne varios programas.',
    icon: 'Landmark',
    rank: 1,
    planning: false,
    childType: 'PROGRAMA',
    tone: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  PROGRAMA: {
    type: 'PROGRAMA',
    label: 'Programa',
    plural: 'programas',
    hint: 'Reúne varios cursos. Puede tener su planeación pedagógica.',
    icon: 'GraduationCap',
    rank: 2,
    planning: true,
    childType: 'CURSO',
    tone: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  CURSO: {
    type: 'CURSO',
    label: 'Curso',
    plural: 'cursos',
    hint: 'Reúne sus recursos y actividades. Puede tener su planeación pedagógica.',
    icon: 'BookOpen',
    rank: 3,
    planning: true,
    childType: 'CARPETA',
    tone: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  CARPETA: {
    type: 'CARPETA',
    label: 'Carpeta',
    plural: 'carpetas',
    hint: 'Para ordenar lo demás: un corte, un módulo, un banco de piezas.',
    icon: 'Folder',
    rank: null,
    planning: false,
    childType: 'CARPETA',
    tone: 'bg-slate-50 text-slate-600 border-slate-200',
  },
}

export function isFolderType(value: unknown): value is LbFolderType {
  return typeof value === 'string' && (LB_FOLDER_TYPES as readonly string[]).includes(value)
}

export function folderSpec(type: unknown): LbFolderTypeSpec {
  return LB_FOLDER_SPECS[isFolderType(type) ? type : 'CARPETA']
}

/** Lo mínimo que hace falta de una carpeta para razonar sobre el árbol. */
export type LbFolderNode = { id: string; parentId: string | null; type?: string | null; name?: string }

/** De la raíz a la carpeta (incluida). Resiste ciclos y madres borradas. */
export function folderPath<T extends LbFolderNode>(byId: Map<string, T>, id: string | null | undefined): T[] {
  const out: T[] = []
  const seen = new Set<string>()
  for (let at = id ? byId.get(id) : undefined; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
    seen.add(at.id)
    out.unshift(at)
  }
  return out
}

/** En qué nivel está una carpeta: 1 la de la raíz. */
export function folderDepth(byId: Map<string, LbFolderNode>, id: string | null | undefined): number {
  return folderPath(byId, id).length
}

/** Cuántos niveles tiene una carpeta contando su propio nivel (1 si no tiene hijas). */
export function subtreeHeight(nodes: LbFolderNode[], id: string): number {
  const children = new Map<string, string[]>()
  for (const node of nodes) {
    if (node.parentId) children.set(node.parentId, [...(children.get(node.parentId) || []), node.id])
  }
  const walk = (at: string, guard: Set<string>): number => {
    if (guard.has(at)) return 0
    guard.add(at)
    const kids = children.get(at) || []
    return 1 + (kids.length ? Math.max(...kids.map((kid) => walk(kid, guard))) : 0)
  }
  return walk(id, new Set())
}

/** Los tipos de una carpeta y de todo lo que lleva dentro. */
function subtreeTypes(nodes: LbFolderNode[], id: string): LbFolderType[] {
  const byParent = new Map<string, LbFolderNode[]>()
  for (const node of nodes) {
    if (node.parentId) byParent.set(node.parentId, [...(byParent.get(node.parentId) || []), node])
  }
  const self = nodes.find((node) => node.id === id)
  const out: LbFolderType[] = []
  const seen = new Set<string>()
  const walk = (node: LbFolderNode | undefined) => {
    if (!node || seen.has(node.id)) return
    seen.add(node.id)
    out.push(folderSpec(node.type).type)
    for (const child of byParent.get(node.id) || []) walk(child)
  }
  walk(self)
  return out
}

/**
 * ¿Puede ir una carpeta de `type` dentro de `parentId`? Devuelve el motivo si
 * no. `ownHeight` es cuántos niveles ocupa lo que se pone (1 si es nueva).
 */
export function placementError(
  nodes: LbFolderNode[],
  parentId: string | null,
  type: LbFolderType,
  ownHeight = 1,
  /** Los tipos de lo que va dentro de la carpeta que se mueve, si se mueve una. */
  innerTypes: LbFolderType[] = [type],
): string | null {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const depth = parentId ? folderDepth(byId, parentId) : 0
  if (depth + ownHeight > LB_FOLDER_MAX_DEPTH) {
    return `La biblioteca admite hasta ${LB_FOLDER_MAX_DEPTH} niveles de carpetas`
  }
  // El rango más alto (número más bajo) que ya hay encima.
  const above = folderPath(byId, parentId)
    .map((node) => folderSpec(node.type))
    .filter((spec) => spec.rank !== null)
  const deepest = above[above.length - 1]
  if (!deepest) return null
  for (const inner of innerTypes) {
    const spec = LB_FOLDER_SPECS[inner]
    if (spec.rank !== null && spec.rank <= (deepest.rank as number)) {
      return `Un ${spec.label.toLowerCase()} no puede ir dentro de un ${deepest.label.toLowerCase()}`
    }
  }
  return null
}

/** El motivo por el que no se puede mover `id` dentro de `parentId`, o null. */
export function moveError(nodes: LbFolderNode[], id: string, parentId: string | null): string | null {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  if (folderPath(byId, parentId).some((node) => node.id === id)) return 'Una carpeta no puede ir dentro de sí misma'
  const self = byId.get(id)
  if (!self) return 'Esa carpeta ya no existe'
  return placementError(nodes, parentId, folderSpec(self.type).type, subtreeHeight(nodes, id), subtreeTypes(nodes, id))
}

/** ¿Puede una carpeta cambiar a `type` donde está y con lo que tiene dentro? */
export function retypeError(nodes: LbFolderNode[], id: string, type: LbFolderType): string | null {
  const self = nodes.find((node) => node.id === id)
  if (!self) return 'Esa carpeta ya no existe'
  const changed = nodes.map((node) => (node.id === id ? { ...node, type } : node))
  return moveError(changed, id, self.parentId)
}

/** El tipo que se propone para una carpeta nueva dentro de `parentId`. */
export function suggestedChildType(byId: Map<string, LbFolderNode>, parentId: string | null): LbFolderType {
  if (!parentId) return 'FACULTAD'
  const path = folderPath(byId, parentId)
  for (let index = path.length - 1; index >= 0; index--) {
    const spec = folderSpec(path[index].type)
    if (spec.rank !== null) return spec.childType
  }
  return 'CARPETA'
}

/** Las carpetas con planeación que tiene encima un recurso, de la más cercana a la más lejana. */
export function planningAncestors<T extends LbFolderNode>(byId: Map<string, T>, folderId: string | null | undefined): T[] {
  return folderPath(byId, folderId).filter((node) => folderSpec(node.type).planning).reverse()
}
