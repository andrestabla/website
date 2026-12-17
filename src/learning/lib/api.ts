/** Cliente de la API del Learning Builder (sesión por cookie del sitio). */
import type { LbNotifyKind } from './notify.js'
import type { LbBlock, LbIssue } from './blocks.js'
import type { LbResourceContent } from './content.js'
import type { LbDirectives } from './directives.js'
import type { LbProvider, LbProviderSpec, LbProviderStatus } from './integrations.js'
import type { LbFinal } from './final.js'
import type { LbMirrorContent } from './mirror.js'
import type { LbPodcastContent } from './podcast.js'
import type { LbVideoContent, LbVideoProduction } from './video.js'
import type { LbScriptState } from './video-script.js'
import type { LbCapability, LbRole } from './roles.js'
import type { LbResourceKind, LbShareMode, LbStatus } from './resources.js'
import type { LbReviewTarget } from './review.js'
import type { LbDocStage, LbStageKey, LbStageProgress, LbStageState, LbStageStatus } from './stages.js'
import type { LbFolderType } from './folders.js'
import type { LbDocNode } from './doc.js'
import type { LbPlanning, LbPlanningField, LbPlanningPayload } from './planning.js'

export type WorkspaceRow = {
  id: string
  /** Identificador raíz, el que va en la URL: UNICAFAM. */
  code: string
  name: string
  slug: string
  kind: string
  notes?: string | null
  active: boolean
  directives: LbDirectives
  role: LbRole
  capabilities: LbCapability[]
  resourceCount: number
  updatedAt: string
}

export type MemberRow = {
  id: string
  userId: string
  role: LbRole
  displayName: string
  username: string
  email: string | null
  createdAt: string
}

export type TeamCandidate = {
  userId: string
  displayName: string
  username: string
  email: string | null
  /** Administrador de la plataforma: ya entra a todo workspace como gestor. */
  admin: boolean
}

export type DataSourceRow = {
  id: string
  name: string
  provider: string
  config: { endpoint?: string; format?: string; apiKey?: string; query?: string }
  notes?: string | null
  active: boolean
}

/** Una versión entregada del paquete (V1, V2…) y lo que la revisión dijo de ella. */
export type DeliveryRow = {
  id: string
  version: number
  fileName: string
  bytes: number
  files: number
  /** Qué se ajustó en esta versión. */
  notes: string | null
  createdAt: string
  createdByName: string | null
  live: boolean
  /** Hilos abiertos sobre esta versión: sin atender y atendidos. */
  comments: { open: number; resolved: number }
}

/** Un recurso en la papelera, con cuándo se eliminó y cuándo se borrará del todo. */
export type TrashRow = ResourceRow & {
  deletedAt: string
  deletedByName: string | null
  purgeAt: string
}

/** Carpeta de la biblioteca de un workspace; parentId null = la raíz. */
export type FolderRow = {
  id: string
  parentId: string | null
  name: string
  /** FACULTAD | PROGRAMA | CURSO | CARPETA; las anteriores a la fase 1 llegan como CARPETA. */
  type?: LbFolderType | string
  /** Cuánto tiene escrita su planeación, si tiene. */
  planning?: { filled: number; total: number } | null
}

/** La planeación de una carpeta madre, que la de esta debe respetar. */
export type InheritedPlanning = { folderId: string; name: string; type: string; data: LbPlanning }

export type PlanningResponse = { planning: LbPlanningPayload; inherited: InheritedPlanning[] }

export type ResourceRow = {
  id: string
  /** Identificador legible derivado del workspace: UNICAFAM-OVA-001. */
  code: string
  /**
   * La codificación del cliente, cuando su proyecto trae la suya
   * (`FE_RED5_ACT`). Donde existe, es la que se enseña: `code` queda como
   * identificador interno.
   */
  clientCode?: string | null
  publicId: string
  workspaceId: string
  /** Carpeta de la biblioteca; null = la raíz del workspace. */
  folderId?: string | null
  /** Versión entregada vigente del paquete (V1, V2…). */
  packageVersion?: number
  workspaceCode: string
  workspaceName: string
  kind: LbResourceKind
  title: string
  subtitle?: string | null
  course?: string | null
  unit?: string | null
  tags: string[]
  status: LbStatus
  shareMode: LbShareMode
  embedEnabled: boolean
  /** Enlace de revisión externa abierto. */
  reviewEnabled?: boolean
  importMode?: string | null
  /** PACKAGE | MEDIA | null — qué se entrega además del guion. */
  finalKind?: 'PACKAGE' | 'MEDIA' | null
  finalFiles?: number
  views: number
  lessonCount: number
  blockCount: number
  checkCount: number
  ownerId: string
  publishedAt: string | null
  updatedAt: string
  /** Solo en la metabiblioteca: el rol de quien consulta en ese workspace. */
  role?: LbRole
  /** Solo en la metabiblioteca: hilos de revisión sin atender. */
  openComments?: number
  /** Estado de cada etapa que ya tiene uno; las que faltan van «en curso». */
  progress?: Partial<Record<LbStageKey, LbStageStatus>>
  /** Desde cuándo está cada etapa en su estado actual. */
  progressAt?: Partial<Record<LbStageKey, string>>
}

/** Un recurso que espera algo de quien mira, o del que conviene estar al tanto. */
export type InboxItem = {
  id: string
  code: string
  clientCode: string | null
  title: string
  kind: LbResourceKind
  course: string | null
  workspaceCode: string
  workspaceName: string
  role: LbRole
  stage: LbStageKey
  status: LbStageStatus
  /** `assigned`: tiene hilos de comentarios a su nombre; `openComments` dice cuántos. */
  turn: 'write' | 'approve' | 'review' | 'waiting' | 'assigned'
  since: string
  openComments: number
}

export type ResourceDetail = ResourceRow & {
  content: LbResourceContent
  /** La pieza tal como se entregó, cuando el recurso ya se produjo. */
  final: LbFinal | null
  createdAt: string
}

export type SourceRow = {
  id: string
  name: string
  format: string
  charCount: number
  truncated: boolean
  createdAt: string
}

export type VersionRow = { id: string; reason: string; label?: string | null; createdAt: string }

/** Una voz de la cuenta de ElevenLabs del workspace. */
export type VoiceRow = {
  voiceId: string
  name: string
  category: string
  preview: string
  labels: Record<string, string>
}

export type ProbeRow = {
  reachable: boolean
  source: 'own' | 'inherited' | 'none'
  message: string
  detail?: string
}

/** Las etapas 1 y 2 de un recurso y cuántos hilos tiene cada versión de su documento. */
export type StagesPayload = {
  stages: LbStageState[]
  comments: Array<{ stage: LbDocStage; version: number | null; status: 'OPEN' | 'RESOLVED'; count: number }>
  /** En qué va cada una de las cuatro etapas. Falta en respuestas anteriores a la fase 2. */
  progress?: Partial<Record<LbStageKey, LbStageProgress>>
}

export type CommentRow = {
  id: string
  anchor: string
  /** TEXTO | GUION si el hilo es del documento de una etapa; null si es del recurso. */
  stage?: LbDocStage | null
  anchorLabel: string | null
  parentId: string | null
  authorId: string | null
  authorName: string | null
  /** Revisor externo (enlace de revisión); null si es del equipo. */
  guest: { name: string; email: string; org: string } | null
  /** El elemento exacto que señaló, cuando se comentó sobre la pieza. */
  target: LbReviewTarget | null
  /** Si es el cierre de una revisión externa: con qué veredicto terminó. */
  verdict?: 'APPROVED' | 'CHANGES' | null
  /** A quién está asignado el hilo. */
  assignee?: { id: string; name: string | null } | null
  /** Versión entregada sobre la que se comentó (V1, V2…). */
  version: number | null
  body: string
  status: 'OPEN' | 'RESOLVED'
  resolvedAt: string | null
  resolvedByName: string | null
  createdAt: string
  updatedAt: string
  canDelete: boolean
  canEdit: boolean
}

export type AiResourceAnswer = { content: LbResourceContent; issues: LbIssue[]; providerUsed: string }
/** Un retoque que el asistente propone sobre la pieza producida. */
export type AiPieceChange =
  | { op: 'text'; at: number; value: string }
  | { op: 'remove'; at: number }
  | { op: 'insert'; at: number; where: 'before' | 'after'; block: LbBlock }
/** Una fila de la página que se le enseña al asistente: un bloque (b) o un tramo de texto (t). */
export type AiPieceRow = { k: 'b'; n: number; tag: string } | { k: 't'; n: number; text: string }
export type AiPieceAnswer = { changes: AiPieceChange[]; summary: string; providerUsed: string }
export type AiPlanningAnswer = { proposal: LbPlanning; changed: LbPlanningField[]; notes: string; providerUsed: string }
export type AiWriteAnswer = { html: string; notes: string; sources: Array<{ title: string; url: string }>; web: boolean; providerUsed: string }

/** Cómo va un trabajo de IA que atiende la Mac: en la cola o escribiéndose. */
export type AiWaitStatus = (status: 'QUEUED' | 'RUNNING') => void

// ── Trabajos de IA que sobreviven a una recarga ──────────────────────────────
// Un trabajo que atiende la Mac tarda minutos. Si mientras tanto se recarga la
// página o se cambia de pestaña, el trabajo sigue en la cola y su resultado
// queda guardado; lo que se perdía era saber cuál esperar. Por eso su id se
// apunta en este navegador por sitio (un recurso, una carpeta, una etapa) y se
// borra solo cuando quien lo pidió aplica o descarta la propuesta.

/** Cuánto se intenta retomar un trabajo apuntado: lo que tarda en vencer en la cola, y algo más. */
const AI_PENDING_MS = 20 * 60_000

/** Dónde se apunta el trabajo de cada sitio. */
export const aiJobKey = {
  resource: (resourceId: string) => `lb-ai:resource:${resourceId}`,
  planning: (folderId: string) => `lb-ai:planning:${folderId}`,
  write: (resourceId: string, stage: string) => `lb-ai:write:${resourceId}:${stage}`,
}

function rememberAiJob(key: string, jobId: string) {
  try { localStorage.setItem(key, JSON.stringify({ jobId, at: Date.now() })) } catch { /* sin almacenamiento: no se retoma */ }
}

function pendingAiJob(key: string): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null')
    if (raw?.jobId && Date.now() - Number(raw.at) < AI_PENDING_MS) return String(raw.jobId)
    if (raw) localStorage.removeItem(key)
  } catch { /* nada que retomar */ }
  return null
}

/** Ya se decidió qué hacer con la propuesta: no hay que volver a mostrarla. */
export function forgetAiJob(key: string) {
  try { localStorage.removeItem(key) } catch { /* nada que borrar */ }
}

async function pollAiJob<T>(key: string | undefined, jobId: string, poll: (jobId: string) => Promise<any>, onStatus?: AiWaitStatus): Promise<T> {
  const deadline = Date.now() + 13 * 60_000
  while (Date.now() < deadline) {
    const job = await poll(jobId).catch((error) => {
      // El trabajo ya no existe (o no es de este sitio): no se insiste.
      if (key && /no existe/i.test(String(error?.message))) forgetAiJob(key)
      throw error
    })
    if (job.status === 'DONE') return job as T
    if (job.status === 'ERROR') {
      if (key) forgetAiJob(key)
      throw new Error(job.error || 'El asistente no pudo completar el trabajo')
    }
    onStatus?.(job.status)
    await new Promise((resolve) => setTimeout(resolve, 2500))
  }
  throw new Error('El asistente tardó demasiado. Vuelve a intentarlo.')
}

/**
 * Las llamadas de IA pueden responder al momento (clave propia del workspace)
 * o dejar el trabajo en la cola de Claude ({ queued, jobId }). En ese caso se
 * apunta (si hay `key`) y se consulta cada pocos segundos hasta que termine;
 * quien llama recibe lo mismo en los dos casos.
 */
async function waitForAi<T>(first: Promise<any>, poll: (jobId: string) => Promise<any>, onStatus?: AiWaitStatus, key?: string): Promise<T> {
  const answer = await first
  if (!answer?.queued) return answer as T
  if (key) rememberAiJob(key, answer.jobId)
  onStatus?.('QUEUED')
  await new Promise((resolve) => setTimeout(resolve, 2500))
  return pollAiJob<T>(key, answer.jobId, poll, onStatus)
}

/**
 * Si este sitio tenía un trabajo apuntado, lo retoma: devuelve la espera de su
 * resultado (o el resultado, si ya terminó), o null si no había nada.
 */
function resumeAi<T>(key: string, poll: (jobId: string) => Promise<any>, onStatus?: AiWaitStatus): Promise<T> | null {
  const jobId = pendingAiJob(key)
  if (!jobId) return null
  onStatus?.('QUEUED')
  return pollAiJob<T>(key, jobId, poll, onStatus)
}

export type VideoFile = { url: string; bytes: number; kind: 'video' | 'audio' | 'text'; captions?: string }
/** Lo que deja una producción de video terminada (scripts/lb-video-produce.ts). */
export type VideoProduced = {
  film: { url: string; poster: string; captionsUrl?: string; captions?: string; verticalUrl?: string }
  shots: Array<{ id: string; seconds: number }>
  marks: string[]
  trial: boolean
  seconds: number
  bytes: number
  credits: number
  checks: Array<{ name: string; ok: boolean; detail: string }>
  findings: Array<{ shot: string; level: 'importante' | 'menor'; detail: string }>
  summary: string
}
export type VideoJob = {
  id: string; status: 'QUEUED' | 'RUNNING' | 'DONE' | 'ERROR'; error: string | null; createdAt: string; finishedAt: string | null
  production: LbVideoProduction | null
  progress: { step: string; share: number; at: string } | null
  result: VideoProduced | null
}
export type VideoStatus = { online: boolean; beds: string[]; voiced: string[]; jobs: VideoJob[] }

export type StockItem = { id: number; type: string; title: string; preview: string; ai?: boolean }

async function post(path: string, body: Record<string, unknown>) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await res.json().catch(() => null)
  if (!res.ok || payload?.ok === false) {
    // Un fallo del servidor no le dice nada a quien trabaja: se le da un
    // mensaje llano y el detalle se deja en la consola para quien lo depure.
    const internal = res.status >= 500
    if (internal) console.error(`[learning] ${path} · ${String(body.op || '')} → ${res.status}`, payload?.error || '')
    const error: any = new Error(
      internal ? 'No se pudo completar por un fallo del servidor. Inténtalo de nuevo en un momento.' : payload?.error || `No se pudo completar (${res.status})`
    )
    error.issues = payload?.issues
    /** Otra persona guardó antes: no es un fallo, es un aviso que la pantalla trata aparte. */
    error.conflict = payload?.conflict === true
    error.status = res.status
    throw error
  }
  return payload
}

/** Algo que pasó en un recurso y dejó rastro. */
export type LbEvent = {
  id: string
  at: string
  kind: 'created' | 'published' | 'doc' | 'status' | 'delivery' | 'comment' | 'reply' | 'resolved' | 'verdict' | 'ai' | 'restore'
  resourceId: string
  stage: LbStageKey | null
  actorId: string
  actorName: string
  external: boolean
  /** Empieza por el verbo: «subió la V2 del Guion». */
  text: string
  quote: string
}
export type NewsEvent = LbEvent & { resourceCode: string; resourceTitle: string; workspaceCode: string; workspaceName: string }

export const learningApi = {
  workspaces: {
    list: (): Promise<{ workspaces: WorkspaceRow[]; canCreate: boolean; defaults: LbDirectives; me: { userId: string; adminRole: string } }> =>
      post('/api/learning/workspaces', { op: 'list' }),
    get: (workspaceId: string): Promise<{ workspace: WorkspaceRow; role: LbRole; capabilities: LbCapability[] }> =>
      post('/api/learning/workspaces', { op: 'get', workspaceId }),
    create: (data: { name: string; kind?: string; notes?: string; directives?: LbDirectives }) =>
      post('/api/learning/workspaces', { op: 'create', ...data }),
    update: (workspaceId: string, data: Record<string, unknown>) =>
      post('/api/learning/workspaces', { op: 'update', workspaceId, ...data }),
    /** Cuántos recursos se perderían al eliminarlo (contando la papelera). */
    removeCheck: (workspaceId: string): Promise<{ resources: number }> =>
      post('/api/learning/workspaces', { op: 'delete', workspaceId, check: true }),
    /** Elimina el workspace. Con recursos va por tandas: se repite hasta que `done`. */
    remove: (workspaceId: string, confirm = ''): Promise<{ done: boolean; remaining?: number; orphans?: number }> =>
      post('/api/learning/workspaces', { op: 'delete', workspaceId, confirm }),
    team: (workspaceId: string): Promise<{ members: MemberRow[]; role: LbRole }> =>
      post('/api/learning/workspaces', { op: 'team', workspaceId }),
    memberAdd: (workspaceId: string, identifier: string, role: LbRole, userId?: string) =>
      post('/api/learning/workspaces', { op: 'member-add', workspaceId, identifier, role, userId }),
    /** Usuarios con el módulo abierto que aún no están en el equipo. */
    teamCandidates: (workspaceId: string): Promise<{ candidates: TeamCandidate[] }> =>
      post('/api/learning/workspaces', { op: 'team-candidates', workspaceId }),
    /** Sube el logo al almacenamiento del workspace y devuelve su dirección. */
    logoUpload: (workspaceId: string, file: { fileBase64: string; mimeType: string }): Promise<{ url: string }> =>
      post('/api/learning/workspaces', { op: 'logo-upload', workspaceId, ...file }),
    memberRole: (workspaceId: string, memberId: string, role: LbRole) =>
      post('/api/learning/workspaces', { op: 'member-role', workspaceId, memberId, role }),
    memberRemove: (workspaceId: string, memberId: string) =>
      post('/api/learning/workspaces', { op: 'member-remove', workspaceId, memberId }),
    dataSources: (workspaceId: string): Promise<{ dataSources: DataSourceRow[] }> =>
      post('/api/learning/workspaces', { op: 'data-sources', workspaceId }),
    dataSave: (workspaceId: string, data: Record<string, unknown>) =>
      post('/api/learning/workspaces', { op: 'data-save', workspaceId, ...data }),
    dataRemove: (workspaceId: string, id: string) =>
      post('/api/learning/workspaces', { op: 'data-delete', workspaceId, id }),
    integrations: (workspaceId: string): Promise<{
      providers: LbProviderStatus[]
      specs: Record<LbProvider, LbProviderSpec>
      platformReady: Partial<Record<LbProvider, boolean>>
      claudeOnline?: boolean
      role: LbRole
    }> => post('/api/learning/workspaces', { op: 'integrations', workspaceId }),
    /** Las claves secretas se mandan solo cuando cambian; el resto va como KEEP. */
    integrationsSave: (
      workspaceId: string,
      provider: LbProvider,
      data: { enabled?: boolean; values?: Record<string, string>; monthlyCap?: number; notes?: string }
    ): Promise<{ providers: LbProviderStatus[] }> =>
      post('/api/learning/workspaces', { op: 'integrations-save', workspaceId, provider, ...data }),
    integrationsTest: (workspaceId: string, provider: LbProvider): Promise<ProbeRow> =>
      post('/api/learning/workspaces', { op: 'integrations-test', workspaceId, provider }),
  },
  folders: {
    create: (workspaceId: string, name: string, parentId: string | null, type: LbFolderType = 'CARPETA'): Promise<{ folder: FolderRow }> =>
      post('/api/learning/folders', { op: 'create', workspaceId, name, parentId, type }),
    retype: (workspaceId: string, folderId: string, type: LbFolderType) =>
      post('/api/learning/folders', { op: 'retype', workspaceId, folderId, type }),
    rename: (workspaceId: string, folderId: string, name: string) =>
      post('/api/learning/folders', { op: 'rename', workspaceId, folderId, name }),
    move: (workspaceId: string, folderId: string, parentId: string | null) =>
      post('/api/learning/folders', { op: 'move', workspaceId, folderId, parentId }),
    remove: (workspaceId: string, folderId: string) =>
      post('/api/learning/folders', { op: 'delete', workspaceId, folderId }),
    moveResources: (workspaceId: string, resourceIds: string[], folderId: string | null) =>
      post('/api/learning/folders', { op: 'move-resources', workspaceId, resourceIds, folderId }),
  },
  resources: {
    /** Lo que espera a quien entra, en todos sus workspaces, ya ordenado por urgencia. */
    inbox: (): Promise<{ items: InboxItem[] }> => post('/api/learning/resources', { op: 'inbox' }),
    library: (workspaceCode?: string): Promise<{ resources: ResourceRow[]; folders?: FolderRow[] }> =>
      post('/api/learning/resources', { op: 'library', workspaceCode }),
    /** Acepta el id interno o el código legible (el de la URL). */
    get: (resourceIdOrCode: string): Promise<{
      resource: ResourceDetail
      workspace: { id: string; name: string; slug: string; kind: string }
      directives: LbDirectives
      role: LbRole
      issues: LbIssue[]
      shareCode: string | null
      /** La huella del contenido guardado: se devuelve al guardar para no pisar a otra persona. */
      contentRev?: string
      reviewToken?: string | null
      /** El curso y el programa con planeación de los que parte el recurso, del más cercano al más lejano. */
      planning?: Array<{ folderId: string; name: string; type: string }>
      /** Publicado y con cambios que el enlace público todavía no enseña. */
      pendingPublish?: boolean
    }> =>
      post('/api/learning/resources', /^[A-Z0-9]+-[A-Z]{3}-\d{3}$/i.test(resourceIdOrCode)
        ? { op: 'get', code: resourceIdOrCode }
        : { op: 'get', resourceId: resourceIdOrCode }),
    create: (data: { workspaceId: string; kind: LbResourceKind; title: string; subtitle?: string; course?: string; unit?: string; tags?: string[]; folderId?: string | null }) =>
      post('/api/learning/resources', { op: 'create', ...data }),
    update: (resourceId: string, data: Record<string, unknown>): Promise<{ resource: ResourceRow; issues: LbIssue[]; contentRev?: string; pendingPublish?: boolean }> =>
      post('/api/learning/resources', { op: 'update', resourceId, ...data }),
    /** Lo mínimo para saber si el contenido cambió por debajo, sin traerlo. */
    rev: (resourceId: string): Promise<{ contentRev: string; status: LbStatus; pendingPublish?: boolean }> =>
      post('/api/learning/resources', { op: 'rev', resourceId }),
    /** El historial del recurso, de lo más reciente a lo primero. */
    activity: (resourceId: string): Promise<{ events: LbEvent[] }> =>
      post('/api/learning/resources', { op: 'activity', resourceId }),
    /** Lo que hicieron otros y atañe a quien entra, en todos sus workspaces. */
    news: (): Promise<{ events: NewsEvent[] }> => post('/api/learning/resources', { op: 'news' }),
    /** Qué avisos por correo apagó quien entra. `ready` es falso si aún no se pueden guardar. */
    notifyGet: (): Promise<{ off: LbNotifyKind[]; ready: boolean }> => post('/api/learning/resources', { op: 'notify-get' }),
    notifySave: (off: LbNotifyKind[]): Promise<{ off: LbNotifyKind[]; ready: boolean }> =>
      post('/api/learning/resources', { op: 'notify-save', off }),
    publish: (resourceId: string) => post('/api/learning/resources', { op: 'publish', resourceId }),
    unpublish: (resourceId: string) => post('/api/learning/resources', { op: 'unpublish', resourceId }),
    /** Lleva al enlace público los cambios hechos desde que se publicó. */
    republish: (resourceId: string): Promise<{ resource: ResourceRow; issues: LbIssue[] }> =>
      post('/api/learning/resources', { op: 'republish', resourceId }),
    /** Descarta los cambios sin publicar: el contenido vuelve a ser el publicado. */
    revertPublished: (resourceId: string): Promise<{ content: LbResourceContent; issues: LbIssue[]; contentRev?: string }> =>
      post('/api/learning/resources', { op: 'revert-published', resourceId }),
    archive: (resourceId: string) => post('/api/learning/resources', { op: 'archive', resourceId }),
    share: (resourceId: string, data: { mode: LbShareMode; embedEnabled?: boolean; rotateCode?: boolean }): Promise<{ resource: ResourceRow; shareCode: string | null }> =>
      post('/api/learning/resources', { op: 'share', resourceId, ...data }),
    review: (resourceId: string, data: { enabled: boolean; rotate?: boolean }): Promise<{ resource: ResourceRow; reviewToken: string }> =>
      post('/api/learning/resources', { op: 'review', resourceId, ...data }),
    duplicate: (resourceId: string) => post('/api/learning/resources', { op: 'duplicate', resourceId }),
    /** Lo manda a la papelera: se puede restaurar durante `days` días. */
    remove: (resourceId: string): Promise<{ days: number }> => post('/api/learning/resources', { op: 'delete', resourceId }),
    trash: (workspaceId: string): Promise<{ days: number; resources: TrashRow[] }> =>
      post('/api/learning/resources', { op: 'trash', workspaceId }),
    /** Sacarlo de la papelera, con su carpeta y su estado de antes. */
    untrash: (resourceId: string): Promise<{ resource: ResourceRow }> =>
      post('/api/learning/resources', { op: 'untrash', resourceId }),
    /** Borrado definitivo, desde la papelera. */
    purge: (resourceId: string): Promise<{ warning: string | null }> =>
      post('/api/learning/resources', { op: 'purge', resourceId }),
    emptyTrash: (workspaceId: string): Promise<{ purged: number; warning: string | null }> =>
      post('/api/learning/resources', { op: 'empty-trash', workspaceId }),
    /** Versiones entregadas del paquete, con los comentarios que recibió cada una. */
    deliveries: (resourceId: string): Promise<{ live: number; deliveries: DeliveryRow[] }> =>
      post('/api/learning/resources', { op: 'deliveries', resourceId }),
    versions: (resourceId: string): Promise<{ versions: VersionRow[] }> =>
      post('/api/learning/resources', { op: 'versions', resourceId }),
    restore: (resourceId: string, versionId: string): Promise<{ content: LbResourceContent; issues: LbIssue[]; contentRev?: string }> =>
      post('/api/learning/resources', { op: 'restore', resourceId, versionId }),
  },
  planning: {
    get: (folderId: string): Promise<PlanningResponse> => post('/api/learning/planning', { op: 'get', folderId }),
    save: (folderId: string, data: LbPlanning): Promise<PlanningResponse> =>
      post('/api/learning/planning', { op: 'save', folderId, data }),
    upload: (folderId: string, file: { fileBase64: string; fileName: string; mimeType: string }): Promise<PlanningResponse> =>
      post('/api/learning/planning', { op: 'upload', folderId, ...file }),
    removeSource: (folderId: string, sourceId: string): Promise<PlanningResponse> =>
      post('/api/learning/planning', { op: 'remove-source', folderId, sourceId }),
    /** El asistente propone; no guarda. `data` es lo que hay en pantalla, guardado o no. */
    propose: (folderId: string, data: LbPlanning, instruction: string, onStatus?: AiWaitStatus): Promise<AiPlanningAnswer> =>
      waitForAi(post('/api/learning/planning', { op: 'propose', folderId, data, instruction }),
        (jobId) => post('/api/learning/planning', { op: 'job', folderId, jobId }), onStatus, aiJobKey.planning(folderId)),
    /** El asistente propone qué crear desde la planeación; `have` son los títulos que ya hay o ya se sugieren. */
    suggest: (folderId: string, have: string[]): Promise<{ suggestions: Array<{ kind: LbResourceKind; title: string; why: string }>; providerUsed: string }> =>
      waitForAi(post('/api/learning/planning', { op: 'suggest', folderId, have }),
        (jobId) => post('/api/learning/planning', { op: 'job', folderId, jobId })),
    resume: (folderId: string, onStatus?: AiWaitStatus): Promise<AiPlanningAnswer> | null =>
      resumeAi(aiJobKey.planning(folderId), (jobId) => post('/api/learning/planning', { op: 'job', folderId, jobId }), onStatus),
  },
  sources: {
    list: (resourceId: string): Promise<{ sources: SourceRow[] }> =>
      post('/api/learning/sources', { op: 'list', resourceId }),
    upload: (resourceId: string, data: { fileBase64: string; fileName: string; mimeType: string }) =>
      post('/api/learning/sources', { op: 'upload', resourceId, ...data }),
    paste: (resourceId: string, name: string, text: string) =>
      post('/api/learning/sources', { op: 'paste', resourceId, name, text }),
    remove: (resourceId: string, id: string) => post('/api/learning/sources', { op: 'delete', resourceId, id }),
  },
  comments: {
    list: (resourceId: string): Promise<{ comments: CommentRow[]; role: LbRole; me: string }> =>
      post('/api/learning/comments', { op: 'list', resourceId }),
    create: (resourceId: string, data: { anchor: string; body: string; parentId?: string }) =>
      post('/api/learning/comments', { op: 'create', resourceId, ...data }),
    edit: (resourceId: string, commentId: string, body: string) =>
      post('/api/learning/comments', { op: 'edit', resourceId, commentId, body }),
    /** Deja el hilo a nombre de alguien del equipo; sin persona, lo libera. */
    assign: (resourceId: string, commentId: string, assigneeId: string | null) =>
      post('/api/learning/comments', { op: 'assign', resourceId, commentId, assigneeId: assigneeId || '' }),
    resolve: (resourceId: string, commentId: string, resolved: boolean) =>
      post('/api/learning/comments', { op: 'resolve', resourceId, commentId, resolved }),
    remove: (resourceId: string, commentId: string) =>
      post('/api/learning/comments', { op: 'delete', resourceId, commentId }),
  },
  ai: {
    draft: (resourceId: string, sourceIds: string[], instruction?: string, onStatus?: AiWaitStatus): Promise<AiResourceAnswer> =>
      waitForAi(post('/api/learning/ai', { op: 'draft', resourceId, sourceIds, instruction }),
        (jobId) => post('/api/learning/ai', { op: 'job', resourceId, jobId }), onStatus, aiJobKey.resource(resourceId)),
    revise: (resourceId: string, instruction: string, onStatus?: AiWaitStatus): Promise<AiResourceAnswer> =>
      waitForAi(post('/api/learning/ai', { op: 'revise', resourceId, instruction }),
        (jobId) => post('/api/learning/ai', { op: 'job', resourceId, jobId }), onStatus, aiJobKey.resource(resourceId)),
    /** Un ajuste sobre la pieza producida: vuelve como retoques de la página abierta. */
    piece: (resourceId: string, instruction: string, rows: AiPieceRow[], onStatus?: AiWaitStatus): Promise<AiPieceAnswer> =>
      waitForAi(post('/api/learning/ai', { op: 'piece', resourceId, instruction, rows }),
        (jobId) => post('/api/learning/ai', { op: 'job', resourceId, jobId }), onStatus),
    /** Un ajuste sobre los textos de una sola parte del recurso: vuelve como propuesta, texto por texto. */
    part: (resourceId: string, instruction: string, rows: Array<{ n: number; label: string; text: string }>, around: string, onStatus?: AiWaitStatus): Promise<{ changes: Array<{ n: number; value: string }>; summary: string }> =>
      waitForAi(post('/api/learning/ai', { op: 'part', resourceId, instruction, rows, around }),
        (jobId) => post('/api/learning/ai', { op: 'job', resourceId, jobId }), onStatus),
    /** El trabajo que quedó en curso al recargar, si lo hay. */
    resume: (resourceId: string, onStatus?: AiWaitStatus): Promise<AiResourceAnswer> | null =>
      resumeAi(aiJobKey.resource(resourceId), (jobId) => post('/api/learning/ai', { op: 'job', resourceId, jobId }), onStatus),
  },
  voice: {
    list: (resourceId: string): Promise<{ voices: VoiceRow[]; defaultVoiceId: string }> =>
      post('/api/learning/voice', { op: 'voices', resourceId }),
    speak: (resourceId: string, cueId: string): Promise<{ content: LbPodcastContent; bytes: number }> =>
      post('/api/learning/voice', { op: 'speak', resourceId, cueId }),
  },
  media: {
    /** Sube una imagen al almacenamiento del workspace y devuelve su URL. */
    image: (resourceId: string, dataUrl: string, fileName: string, stage: 'texto' | 'guion' | 'producido' = 'producido'): Promise<{ url: string; bytes: number }> =>
      post('/api/learning/media', { op: 'image', resourceId, dataUrl, fileName, stage }),
    /** Crea con IA la imagen que pide la indicación de un hueco y devuelve su URL. */
    generate: (resourceId: string, brief: string, onStatus?: AiWaitStatus): Promise<{ url: string; bytes: number }> =>
      waitForAi(post('/api/learning/media', { op: 'generate', resourceId, brief }),
        (jobId) => post('/api/learning/media', { op: 'job', resourceId, jobId }), onStatus),
    /** Candidatas del banco de Magnific para una indicación, o para lo que se escriba. */
    stockSearch: (resourceId: string, brief: string, query = ''): Promise<{ items: StockItem[]; query: string }> =>
      waitForAi(post('/api/learning/media', { op: 'stock-search', resourceId, brief, query }),
        (jobId) => post('/api/learning/media', { op: 'job', resourceId, jobId })),
    /** El enlace de la elegida; pedirlo gasta una descarga del cupo diario. */
    stockGet: (resourceId: string, item: StockItem): Promise<{ downloadUrl: string; alt: string }> =>
      waitForAi(post('/api/learning/media', { op: 'stock-get', resourceId, stockId: item.id, stockType: item.type, title: item.title }),
        (jobId) => post('/api/learning/media', { op: 'job', resourceId, jobId })),
  },
  /** El video: producirlo en la Mac, seguirlo y subir los archivos propios que lleve. */
  video: {
    status: (resourceId: string): Promise<VideoStatus> => post('/api/learning/video', { op: 'status', resourceId }),
    produce: (resourceId: string, content: LbVideoContent): Promise<{ jobId: string }> =>
      post('/api/learning/video', { op: 'produce', resourceId, content }),
    cancel: (resourceId: string): Promise<{ stopped: number }> => post('/api/learning/video', { op: 'cancel', resourceId }),
    /** La locución del guion aprobado, o por qué no la hay. */
    script: (resourceId: string): Promise<{ script: LbScriptState }> => post('/api/learning/video', { op: 'script', resourceId }),
    /** Un video, una música o unos subtítulos: sube por trozos y devuelve su dirección. */
    file: async (resourceId: string, file: File, onStep?: (share: number) => void): Promise<VideoFile> => {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const { uploadId, maxPartBytes } = await learningApi.importPkg.begin(resourceId, bytes.length)
      const parts = Math.ceil(bytes.length / maxPartBytes)
      for (let index = 0; index < parts; index += 1) {
        onStep?.(index / parts)
        await learningApi.importPkg.part(resourceId, uploadId, index, toBase64(bytes.subarray(index * maxPartBytes, (index + 1) * maxPartBytes)))
      }
      onStep?.(1)
      return post('/api/learning/video', { op: 'file', resourceId, uploadId, parts })
    },
  },
  /** Subida por trozos del paquete original de una pieza importada. */
  /**
   * El código de la pieza producida: los archivos de texto del paquete vigente,
   * para editarlos en línea. Lo incrustado (imágenes y tipografías en base64)
   * llega como marcas cortas y vuelve a su sitio al guardar.
   */
  source: {
    list: (resourceId: string): Promise<{ version: number; files: Array<{ path: string; label: string; bytes: number; edits: number }> }> =>
      post('/api/learning/import', { op: 'source-list', resourceId }),
    get: (resourceId: string, path: string): Promise<{ path: string; text: string; hash: string; inline: number; bytes: number; edits: number }> =>
      post('/api/learning/import', { op: 'source-get', resourceId, path }),
    save: (resourceId: string, path: string, text: string, hash: string): Promise<{ hash: string; edits: number; unchanged?: boolean }> =>
      post('/api/learning/import', { op: 'source-save', resourceId, path, text, hash }),
    undo: (resourceId: string, path: string): Promise<{ hash: string; edits: number }> =>
      post('/api/learning/import', { op: 'source-undo', resourceId, path }),
  },
  importPkg: {
    begin: (resourceId: string, bytes: number): Promise<{ uploadId: string; maxPartBytes: number }> =>
      post('/api/learning/import', { op: 'begin', resourceId, bytes }),
    part: (resourceId: string, uploadId: string, index: number, data: string) =>
      post('/api/learning/import', { op: 'part', resourceId, uploadId, index, data }),
    /** Devuelve el guion cuando el recurso es una pieza importada, y si no la pieza final. */
    /**
     * mode «version» abre una versión nueva (V2, V3…) y conserva la anterior;
     * «replace» corrige la vigente.
     */
    /**
     * `as: 'media'` no abre el archivo: lo guarda y lo sirve tal cual —un MP4,
     * un MP3, o la pista `.vtt` que acompaña al que ya está—.
     */
    ingest: (
      resourceId: string, uploadId: string, parts: number, fileName: string,
      options: { mode?: 'version' | 'replace'; notes?: string; as?: 'media' } = {}
    ): Promise<{
      content: LbMirrorContent | null
      final: LbFinal | null
      version: number
      files?: number
      bytes: number
      /** Solo en los medios: si lo subido fue la pista y no el archivo. */
      track?: boolean
    }> => post('/api/learning/import', { op: 'ingest', resourceId, uploadId, parts, fileName, ...options }),
    clear: (resourceId: string): Promise<{ content: LbMirrorContent | null; final: LbFinal | null }> =>
      post('/api/learning/import', { op: 'clear', resourceId }),
  },
  /**
   * Etapas 1 y 2: el texto plano y el guion, como documentos que se suben, se
   * versionan, se publican por su propio enlace y se comentan. El archivo sube
   * por trozos con `importPkg.begin` y `importPkg.part`, y aquí se convierte.
   */
  stages: {
    list: (resourceId: string): Promise<StagesPayload> =>
      post('/api/learning/stages', { op: 'list', resourceId }),
    ingest: (resourceId: string, stage: LbDocStage, uploadId: string, parts: number, fileName: string, notes?: string): Promise<StagesPayload> =>
      post('/api/learning/stages', { op: 'ingest', resourceId, stage, uploadId, parts, fileName, notes }),
    publish: (resourceId: string, stage: LbDocStage, published: boolean, rotate = false): Promise<StagesPayload> =>
      post('/api/learning/stages', { op: 'publish', resourceId, stage, published, rotate }),
    remove: (resourceId: string, stage: LbDocStage, version: number): Promise<StagesPayload> =>
      post('/api/learning/stages', { op: 'delete', resourceId, stage, version }),
    setStatus: (resourceId: string, stage: LbStageKey, status: LbStageStatus): Promise<StagesPayload> =>
      post('/api/learning/stages', { op: 'status', resourceId, stage, status }),
    /** Lo que se carga en el editor: el borrador, o la versión vigente (JSON o su lectura en HTML). */
    draftGet: (resourceId: string, stage: LbDocStage): Promise<{
      doc?: LbDocNode | null; html?: string; from: string; draftAt?: string | null; draftByName?: string | null
    }> => post('/api/learning/stages', { op: 'draft-get', resourceId, stage }),
    /** `baseDraftAt` es el borrador del que se partió: si otra persona guardó después, no se pisa. */
    draftSave: (resourceId: string, stage: LbDocStage, doc: LbDocNode, baseDraftAt?: string | null): Promise<{ draftAt: string }> =>
      post('/api/learning/stages', { op: 'draft-save', resourceId, stage, doc, baseDraftAt: baseDraftAt || undefined }),
    saveVersion: (resourceId: string, stage: LbDocStage, doc: LbDocNode, notes?: string, layout?: 'rise' | 'slides'): Promise<StagesPayload> =>
      post('/api/learning/stages', { op: 'save-version', resourceId, stage, doc, notes, layout }),
    /** El agente de escritura propone; no guarda. */
    write: (resourceId: string, stage: LbDocStage, input: { mode: 'draft' | 'revise'; instruction: string; web: boolean; doc: LbDocNode | null; layout?: 'rise' | 'slides' }, onStatus?: AiWaitStatus): Promise<AiWriteAnswer> =>
      waitForAi(post('/api/learning/stages', { op: 'write', resourceId, stage, ...input }),
        (jobId) => post('/api/learning/stages', { op: 'write-job', resourceId, stage, jobId }), onStatus, aiJobKey.write(resourceId, stage)),
    resumeWrite: (resourceId: string, stage: LbDocStage, onStatus?: AiWaitStatus): Promise<AiWriteAnswer> | null =>
      resumeAi(aiJobKey.write(resourceId, stage), (jobId) => post('/api/learning/stages', { op: 'write-job', resourceId, stage, jobId }), onStatus),
    /** Con `diff`, lo que cambió en esa versión respecto a la anterior. */
    previewUrl: (resourceId: string, stage: LbDocStage, version?: number, diff = false) =>
      `/api/learning/stages?preview=${encodeURIComponent(resourceId)}&stage=${stage}${version ? `&v=${version}` : ''}${diff ? '&diff=1' : ''}`,
    downloadUrl: (resourceId: string, stage: LbDocStage, version?: number) =>
      `/api/learning/stages?download=${encodeURIComponent(resourceId)}&stage=${stage}${version ? `&v=${version}` : ''}`,
  },
  /** Con version, abre esa versión entregada en lugar de la vigente. */
  previewUrl: (resourceId: string, version?: number) =>
    `/api/learning/view?preview=${encodeURIComponent(resourceId)}${version ? `&v=${version}` : ''}`,
  publicUrl: (publicId: string) => `/ova/${encodeURIComponent(publicId)}`,
  /** Deja al día los PDF que acompañan a la pieza con los retoques confirmados y dice cómo quedó cada uno. */
  piecePdfs: async (resourceId: string): Promise<Array<{ path: string; updated: boolean; repaged: boolean }>> =>
    (await post('/api/learning/pdf', { op: 'piece', resourceId })).pdfs ?? [],
  /**
   * Con version, descarga esa versión entregada en vez de la vigente.
   * `media` y `captions` son para los recursos cuya pieza es un archivo
   * reproducible: se bajan tal cual, no empaquetados.
   */
  exportUrl: (
    resourceId: string,
    format: 'scorm' | 'html' | 'json' | 'media' | 'captions',
    version?: number
  ) =>
    `/api/learning/export?id=${encodeURIComponent(resourceId)}&format=${format}`
    + (version ? `&version=${version}` : ''),
  embedSnippet: (publicId: string, title: string) =>
    `<iframe src="${window.location.origin}/ova/${encodeURIComponent(publicId)}" title="${title.replace(/"/g, '&quot;')}" width="100%" height="720" style="border:0" allowfullscreen></iframe>`,
}

export function timeAgo(iso: string | null | undefined) {
  if (!iso) return '—'
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'hace un momento'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  return `hace ${days} día${days === 1 ? '' : 's'}`
}

/**
 * Los bytes de un trozo de subida, en base64. Se trocea porque
 * `String.fromCharCode` con un array de megas desborda la pila del navegador.
 */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let at = 0; at < bytes.length; at += step) {
    binary += String.fromCharCode(...bytes.subarray(at, at + step))
  }
  return btoa(binary)
}

export function readAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(`No se pudo leer «${file.name}»`))
    reader.readAsDataURL(file)
  })
}

/** Workspace recordado entre visitas, para no volver a elegirlo cada vez. */
const LAST_WORKSPACE_KEY = 'learning:workspace'

export function rememberWorkspace(id: string) {
  try { localStorage.setItem(LAST_WORKSPACE_KEY, id) } catch { /* sin persistencia */ }
}

export function recalledWorkspace(): string {
  try { return localStorage.getItem(LAST_WORKSPACE_KEY) || '' } catch { return '' }
}
