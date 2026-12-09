/**
 * Learning Builder · roles dentro de un workspace.
 *
 * El permiso LEARNING_BUILDER de /admin/users abre el módulo; lo que se puede
 * hacer dentro lo decide la membresía en cada workspace. Un mismo usuario puede
 * ser gestor en un cliente y invitado en otro.
 *
 * Esta tabla es la única fuente de verdad: la consulta la UI para pintar y el
 * API para autorizar, de modo que lo que no se ve tampoco se puede llamar.
 *
 * Dos capas. Las capacidades dicen qué puede hacer un rol en el workspace
 * (crear, comentar, publicar, gobernar el equipo). La matriz de etapas dice
 * en qué etapa del flujo de un recurso puede escribir: el autor y el
 * diseñador instruccional en la Escritura y el Guion, el diseñador gráfico en
 * el Recurso producido, el gestor en todas.
 */

export const LB_ROLES = ['MANAGER', 'AUTHOR', 'INSTRUCTIONAL', 'GRAPHIC', 'AUDITOR', 'GUEST'] as const
export type LbRole = (typeof LB_ROLES)[number]

export const LB_ROLE_LABEL: Record<LbRole, string> = {
  MANAGER: 'Gestor',
  AUTHOR: 'Autor',
  INSTRUCTIONAL: 'Diseñador instruccional',
  GRAPHIC: 'Diseñador gráfico',
  AUDITOR: 'Auditor',
  GUEST: 'Invitado',
}

export const LB_ROLE_HINT: Record<LbRole, string> = {
  MANAGER: 'Gobierna el workspace: equipo, directivas, carpetas y planeación, y escribe en todas las etapas de todos los recursos.',
  AUTHOR: 'Planea los cursos y escribe los recursos: la Escritura y el Guion, con la IA. Comenta el resto.',
  INSTRUCTIONAL: 'Asesor pedagógico: planea los cursos y adecúa los recursos en la Escritura y el Guion. Comenta el resto.',
  GRAPHIC: 'Produce las piezas: edita el Recurso producido, a mano o con la IA. Comenta la Escritura y el Guion.',
  AUDITOR: 'Revisa el recurso entero, publicado o en borrador, y comenta cualquier pieza: una lección, un bloque, un texto, una imagen, un interactivo. No edita nada.',
  GUEST: 'Solo consulta la biblioteca y abre los recursos publicados. No edita, no comenta, no exporta.',
}

export const LB_ROLE_STYLE: Record<LbRole, string> = {
  MANAGER: 'border-lb-accent-200 bg-lb-accent-50 text-lb-accent-700',
  AUTHOR: 'border-teal-200 bg-teal-50 text-teal-700',
  INSTRUCTIONAL: 'border-violet-200 bg-violet-50 text-violet-700',
  GRAPHIC: 'border-pink-200 bg-pink-50 text-pink-700',
  AUDITOR: 'border-amber-200 bg-amber-50 text-amber-700',
  GUEST: 'border-slate-200 bg-slate-100 text-slate-600',
}

/** El orden en que se ofrecen al invitar a alguien: de más a menos alcance. */
export const LB_ROLE_ORDER: LbRole[] = ['MANAGER', 'AUTHOR', 'INSTRUCTIONAL', 'GRAPHIC', 'AUDITOR', 'GUEST']

export const LB_CAPABILITIES = [
  /** Ver la metabiblioteca del workspace. */
  'library.view',
  /** Abrir un recurso publicado en modo lectura. */
  'resource.view',
  /** Crear recursos nuevos. */
  'resource.create',
  /** Editar el contenido de un recurso. */
  'resource.edit',
  /** Publicar, despublicar y archivar. */
  'resource.publish',
  /** Eliminar recursos. */
  'resource.delete',
  /** Descargar SCORM, HTML o el guion. */
  'resource.export',
  /** Activar enlace público, código de acceso o incrustado. */
  'resource.share',
  /** Ver cómo quedó compartido el recurso —sus enlaces y su código—, sin poder cambiarlo. */
  'share.view',
  /** Pedir borradores y cambios a la IA. */
  'ai.use',
  /** Subir insumos del experto disciplinar. */
  'sources.manage',
  /** Leer los hilos de comentarios del recurso. */
  'comment.view',
  /** Comentar y responder sobre cualquier pieza del recurso. */
  'comment.create',
  /** Dar por atendido un hilo ajeno. */
  'comment.resolve',
  /** Borrar comentarios de otras personas. */
  'comment.moderate',
  /** Registrar y editar fuentes de datos abiertas. */
  'data.manage',
  /** Cambiar las directivas gráficas e instruccionales. */
  'workspace.directives',
  /** Ver y cambiar las claves de API propias del workspace. */
  'workspace.integrations',
  /** Invitar, cambiar de rol y quitar miembros. */
  'workspace.team',
  /** Renombrar, desactivar o eliminar el workspace. */
  'workspace.manage',
  /** Crear, renombrar, anidar y borrar carpetas, y mover recursos entre ellas. */
  'folder.manage',
  /**
   * Escribir la planeación pedagógica de un programa o un curso: a mano, con
   * su archivo base o con la IA. Es del gestor, el autor y el diseñador
   * instruccional.
   */
  'planning.manage',
] as const

export type LbCapability = (typeof LB_CAPABILITIES)[number]

const GUEST_CAPS: LbCapability[] = ['library.view', 'resource.view']

/**
 * El auditor ve el recurso completo —también en borrador, que es cuando la
 * revisión sirve— y puede comentar cualquier pieza. No tiene ninguna capacidad
 * que modifique el contenido.
 */
const AUDITOR_CAPS: LbCapability[] = [...GUEST_CAPS, 'comment.view', 'comment.create']

/**
 * Autor y diseñador instruccional: crean recursos, planean y escriben las
 * etapas de documento. No publican ni comparten: eso es de la entrega.
 */
const WRITER_CAPS: LbCapability[] = [
  ...AUDITOR_CAPS,
  'comment.resolve',
  'resource.create',
  'resource.edit',
  'resource.export',
  'ai.use',
  'sources.manage',
  'planning.manage',
]

/**
 * Diseñador gráfico: produce la pieza. No crea recursos ni planea. Ve cómo la
 * compartió el gestor, porque es quien comprueba que el enlace entrega lo suyo.
 */
const GRAPHIC_CAPS: LbCapability[] = [
  ...AUDITOR_CAPS,
  'share.view',
  'comment.resolve',
  'resource.edit',
  'resource.export',
  'ai.use',
  'sources.manage',
]

const MANAGER_CAPS: LbCapability[] = [
  ...WRITER_CAPS,
  'resource.publish',
  'resource.share',
  'comment.moderate',
  'resource.delete',
  'data.manage',
  'workspace.directives',
  'workspace.integrations',
  'workspace.team',
  'workspace.manage',
  'folder.manage',
]

const BY_ROLE: Record<LbRole, LbCapability[]> = {
  GUEST: GUEST_CAPS,
  AUDITOR: AUDITOR_CAPS,
  AUTHOR: WRITER_CAPS,
  // El diseñador instruccional ve, además, cómo quedó compartido el recurso: no lo cambia.
  INSTRUCTIONAL: [...WRITER_CAPS, 'share.view'],
  GRAPHIC: GRAPHIC_CAPS,
  MANAGER: MANAGER_CAPS,
}

// ── Etapas ───────────────────────────────────────────────────────────────────

/** Las cuatro etapas del flujo de un recurso (las mismas de stages.ts). */
export type LbFlowStage = 'texto' | 'guion' | 'producido' | 'entregado'

/**
 * Quién escribe en cada etapa. El resto de los miembros la comenta (si tiene
 * 'comment.create'); quien llega por el enlace de revisión, también.
 */
export const LB_STAGE_WRITERS: Record<LbFlowStage, LbRole[]> = {
  texto: ['MANAGER', 'AUTHOR', 'INSTRUCTIONAL'],
  guion: ['MANAGER', 'AUTHOR', 'INSTRUCTIONAL'],
  producido: ['MANAGER', 'GRAPHIC'],
  entregado: ['MANAGER'],
}

/** ¿Puede este rol escribir en esta etapa? */
export function canEditStage(role: LbRole | null | undefined, stage: LbFlowStage): boolean {
  return !!role && LB_STAGE_WRITERS[stage].includes(role)
}

/** Dar una etapa por aprobada es del gestor. */
export function canApproveStage(role: LbRole | null | undefined): boolean {
  return role === 'MANAGER'
}

/** Las etapas en las que escribe un rol, para decirlo junto a su nombre. */
export function stagesOf(role: LbRole): LbFlowStage[] {
  return (Object.keys(LB_STAGE_WRITERS) as LbFlowStage[]).filter((stage) => LB_STAGE_WRITERS[stage].includes(role))
}

export function isLbRole(value: unknown): value is LbRole {
  return typeof value === 'string' && (LB_ROLES as readonly string[]).includes(value)
}

/**
 * El rol de una membresía tal como está guardado. «EDITOR» era el rol de antes
 * de las etapas (se retiró el 2026-11-30): quien lo conserve en la base se lee
 * como gestor, que tiene todo lo que tenía, y no se queda sin acceso.
 */
export function normalizeRole(value: unknown): LbRole | null {
  if (value === 'EDITOR') return 'MANAGER'
  return isLbRole(value) ? value : null
}

/** Qué puede hacer un rol. Sin membresía (null) no puede nada. */
export function can(role: LbRole | null | undefined, capability: LbCapability): boolean {
  if (!role) return false
  return BY_ROLE[role].includes(capability)
}

export function capabilitiesOf(role: LbRole | null | undefined): LbCapability[] {
  return role ? [...BY_ROLE[role]] : []
}

/**
 * Los roles del panel SUPERADMIN y ADMIN entran a cualquier workspace como
 * gestores: son quienes responden por la plataforma y necesitan poder
 * desatascar un workspace sin pedir que alguien los invite.
 */
export function effectiveRole(
  adminRole: string | null | undefined,
  membershipRole: LbRole | null | undefined
): LbRole | null {
  if (adminRole === 'SUPERADMIN' || adminRole === 'ADMIN') return 'MANAGER'
  return membershipRole ?? null
}
