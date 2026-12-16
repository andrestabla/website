/**
 * Learning Builder · la cola de trabajos de IA que atiende la Mac.
 *
 * La web no llama a Claude: guarda el trabajo (con el prompt ya armado y las
 * reglas del workspace aplicadas) y devuelve su id. El trabajador de la Mac
 * (scripts/lb-ai-worker.ts) lo recoge, lo procesa y escribe el resultado. La
 * Mac no recibe ninguna conexión: solo sale hacia esta base.
 *
 * Los permisos se miran antes de encolar, en el endpoint de siempre, así que
 * a la cola solo llega lo que un usuario con permiso pidió. Y si la Mac no
 * late, nadie encola: se avisa a quien pide (lb-ai-route.ts).
 */
import { prisma } from './prisma.js'

const lbAiJobs = () => (prisma as any).lbAiJob
const lbAiWorkers = () => (prisma as any).lbAiWorker

/** Cuánto puede pasar sin latido antes de dar a la Mac por apagada. */
export const WORKER_STALE_MS = 45_000
/** Cuánto espera un trabajo en la cola antes de rendirse. */
const QUEUE_TIMEOUT_MS = 3 * 60_000
/** Cuánto puede tardar un trabajo en curso. */
const RUN_TIMEOUT_MS = 12 * 60_000

export type LbAiJobKind = 'video.produce' | 'planning.propose' | 'planning.suggest' | 'resource.image' | 'stock.search' | 'stock.download' | 'resource.draft' | 'resource.revise' | 'stage.write' | 'research'

export type LbAiJobOptions = {
  /** Si la respuesta debe ser JSON. */
  json?: boolean
  /** Si puede buscar en la web (solo búsqueda; nunca abre ni escribe archivos). */
  web?: boolean
  /** Consulta al banco de Magnific, con esa única herramienta. */
  stock?: 'search' | 'download'
  /** Instrucciones de sistema del trabajo. */
  system?: string
  /** Lo que el endpoint necesita para terminar de procesar el resultado. */
  context?: Record<string, unknown>
}

export type LbAiJobView = {
  id: string
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'ERROR'
  result: any
  error: string | null
  createdAt: string
  options: LbAiJobOptions
  folderId: string | null
  resourceId: string | null
  workspaceId: string
}

/** ¿Hay un trabajador de la Mac latiendo ahora? */
export async function localWorkerOnline(): Promise<boolean> {
  // Se puede apagar desde el entorno sin tocar la Mac.
  if (process.env.LB_LOCAL_AI === 'off') return false
  try {
    const row = await lbAiWorkers().findFirst({
      where: { lastSeenAt: { gt: new Date(Date.now() - WORKER_STALE_MS) } },
      select: { id: true },
    })
    return !!row
  } catch {
    // Sin la tabla (antes del SQL) no hay trabajador: se sigue como siempre.
    return false
  }
}

export async function enqueueAiJob(job: {
  kind: LbAiJobKind
  workspaceId: string
  resourceId?: string | null
  folderId?: string | null
  requestedById?: string | null
  prompt: string
  options?: LbAiJobOptions
}): Promise<string> {
  const row = await lbAiJobs().create({
    data: {
      kind: job.kind,
      workspaceId: job.workspaceId,
      resourceId: job.resourceId ?? null,
      folderId: job.folderId ?? null,
      requestedById: job.requestedById ?? null,
      prompt: job.prompt,
      options: (job.options ?? {}) as any,
    },
    select: { id: true },
  })
  return row.id
}

/** Cuántos trabajos de un tipo se han pedido en las últimas 24 horas. */
export function countRecentJobs(kind: LbAiJobKind): Promise<number> {
  return lbAiJobs().count({ where: { kind, status: { not: 'ERROR' }, createdAt: { gt: new Date(Date.now() - 24 * 3600_000) } } })
}

/**
 * El trabajo, tal como está. Si lleva demasiado esperando o corriendo —la Mac
 * se apagó a medias—, se da por fallido aquí mismo, para que nadie espere
 * para siempre.
 */
export async function readAiJob(id: string): Promise<LbAiJobView | null> {
  const row = await lbAiJobs().findUnique({ where: { id } })
  if (!row) return null
  const age = Date.now() - new Date(row.createdAt).getTime()
  const running = row.claimedAt ? Date.now() - new Date(row.claimedAt).getTime() : 0
  const stuck =
    (row.status === 'QUEUED' && age > QUEUE_TIMEOUT_MS && !(await localWorkerOnline())) ||
    (row.status === 'RUNNING' && running > RUN_TIMEOUT_MS)
  if (stuck) {
    const error = row.status === 'QUEUED'
      ? 'Claude dejó de estar en línea antes de atender la petición. Vuelve a intentarlo cuando la Mac esté encendida.'
      : 'Claude tardó demasiado. Vuelve a intentarlo.'
    await lbAiJobs().update({ where: { id }, data: { status: 'ERROR', error, finishedAt: new Date() } })
    return { ...view(row), status: 'ERROR', error }
  }
  return view(row)
}

function view(row: any): LbAiJobView {
  return {
    id: row.id,
    status: row.status,
    result: row.result ?? null,
    error: row.error ?? null,
    createdAt: row.createdAt,
    options: (row.options ?? {}) as LbAiJobOptions,
    folderId: row.folderId ?? null,
    resourceId: row.resourceId ?? null,
    workspaceId: row.workspaceId,
  }
}

// ── Producción de video ──────────────────────────────────────────────────────
// Dura varios minutos y va contando en qué va, así que no se mide por cuánto
// lleva sino por cuándo dio señales por última vez.

/** Sin señales durante este tiempo, la producción se da por caída. */
const VIDEO_SILENCE_MS = 4 * 60_000

export type LbVideoJob = { id: string; status: LbAiJobView['status']; result: any; error: string | null; createdAt: string; finishedAt: string | null; production: unknown }

/** Las últimas producciones de un recurso, de la más nueva a la más vieja. */
export async function videoJobs(resourceId: string, take = 8): Promise<LbVideoJob[]> {
  const rows = await lbAiJobs().findMany({ where: { resourceId, kind: 'video.produce' }, orderBy: { createdAt: 'desc' }, take })
  return Promise.all(rows.map(async (row: any) => {
    const signal = new Date(row.result?.progress?.at || row.claimedAt || row.createdAt).getTime()
    if (row.status === 'RUNNING' && Date.now() - signal > VIDEO_SILENCE_MS) {
      row.status = 'ERROR'
      row.error = 'La producción se interrumpió en la Mac. Vuelve a producirlo: las voces que ya se grabaron no se cobran de nuevo.'
      await lbAiJobs().updateMany({ where: { id: row.id, status: 'RUNNING' }, data: { status: 'ERROR', error: row.error, finishedAt: new Date() } })
    }
    return {
      id: row.id, status: row.status, result: row.result ?? null, error: row.error ?? null,
      createdAt: row.createdAt, finishedAt: row.finishedAt ?? null, production: row.options?.context?.content?.production ?? null,
    }
  }))
}

/** Detiene la producción en curso de un recurso; la Mac lo nota en su siguiente aviso. */
export async function cancelVideoJobs(resourceId: string): Promise<number> {
  const { count } = await lbAiJobs().updateMany({
    where: { resourceId, kind: 'video.produce', status: { in: ['QUEUED', 'RUNNING'] } },
    data: { status: 'ERROR', error: 'Se canceló la producción.', finishedAt: new Date() },
  })
  return count
}

/** Las camas musicales que el workspace ya tiene creadas. */
export async function videoBeds(workspaceId: string): Promise<string[]> {
  const rows = await (prisma as any).$queryRaw`SELECT DISTINCT "result"->>'bed' AS bed FROM "LbAiJob" WHERE "workspaceId" = ${workspaceId} AND "kind" = 'video.produce' AND "status" = 'DONE'`
  return (rows as Array<{ bed: string | null }>).flatMap((row) => (row.bed ? [row.bed] : []))
}
