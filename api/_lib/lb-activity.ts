/**
 * Learning Builder · qué ha pasado en un recurso.
 *
 * No hay una tabla de bitácora: cada acción ya deja su rastro donde ocurre.
 * Una versión subida es una fila con su autor y su fecha; un comentario,
 * otra; una etapa aprobada guarda quién y cuándo. Aquí se leen esos rastros y
 * se ordenan en una sola línea de tiempo.
 *
 * De ella salen dos cosas: el historial de un recurso (todo, sin filtrar) y
 * las novedades de una persona (lo que hicieron otros y le atañe, en todos sus
 * workspaces).
 *
 * Dos límites que conviene saber, porque vienen de leer rastros y no una
 * bitácora: de cada etapa se conoce su último cambio de estado, no los
 * anteriores; y lo que se borró no deja huella.
 */
import { prisma } from './prisma.js'
import { lbComments, lbResources, lbVersions, usersByIds } from './lb-store.js'
import { lbDeliveries } from './lb-delivery.js'
import { commentMeta } from '../../src/learning/lib/review.js'
import { can, canEditStage, type LbRole } from '../../src/learning/lib/roles.js'
import {
  LB_STAGE_KEYS, LB_STAGE_SPECS, stageKeyOfRow, stageOfAnchor, type LbStageKey,
} from '../../src/learning/lib/stages.js'

export type LbEventKind =
  | 'created' | 'published' | 'doc' | 'status' | 'delivery' | 'comment' | 'reply' | 'resolved' | 'verdict' | 'ai' | 'restore'

export type LbEvent = {
  id: string
  at: string
  kind: LbEventKind
  resourceId: string
  /** La etapa a la que toca, si toca a una. */
  stage: LbStageKey | null
  /** Quién lo hizo; '' si fue alguien de fuera o no quedó registrado. */
  actorId: string
  actorName: string
  /** Hecho por un revisor externo, sin cuenta. */
  external: boolean
  /** Lo que pasó, en una frase que empieza por el verbo: «subió la V2 del Guion». */
  text: string
  /** Un fragmento de lo que se escribió, cuando lo hay. */
  quote: string
}

/** Lo que hace falta para decidir a quién le atañe y no sale al navegador. */
type Internal = LbEvent & { rootAuthorId: string; assignee: string; status: string; body: string }

const clip = (value: unknown, max = 160) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

const stageOf = (anchor: string): LbStageKey => {
  const doc = stageOfAnchor(anchor)
  return doc === 'TEXTO' ? 'texto' : doc === 'GUION' ? 'guion' : 'producido'
}

async function collect(resourceIds: string[], since: Date | null): Promise<Internal[]> {
  if (!resourceIds.length) return []
  const db = prisma as any
  const after = since ? { gt: since } : undefined
  const within = { resourceId: { in: resourceIds } }

  const [resources, docs, stages, deliveries, comments, versions] = await Promise.all([
    lbResources().findMany({ where: { id: { in: resourceIds }, ...(after ? { createdAt: after } : {}) }, select: { id: true, ownerId: true, createdAt: true } }),
    db.lbStageDoc.findMany({ where: { ...within, ...(after ? { createdAt: after } : {}) }, select: { id: true, resourceId: true, stage: true, version: true, format: true, notes: true, createdById: true, createdAt: true } }),
    db.lbStage.findMany({ where: { ...within, statusAt: after ?? { not: null } }, select: { id: true, resourceId: true, stage: true, status: true, statusAt: true, statusById: true } }),
    lbDeliveries().findMany({ where: { ...within, ...(after ? { createdAt: after } : {}) }, select: { id: true, resourceId: true, version: true, notes: true, createdById: true, createdAt: true } }),
    lbComments().findMany({
      where: { ...within, ...(after ? { OR: [{ createdAt: after }, { resolvedAt: after }] } : {}) },
      select: { id: true, resourceId: true, anchor: true, parentId: true, authorId: true, guestName: true, target: true, body: true, status: true, resolvedAt: true, resolvedById: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 600,
    }),
    lbVersions().findMany({ where: { ...within, reason: { in: ['publish', 'ai', 'restore'] }, ...(after ? { createdAt: after } : {}) }, select: { id: true, resourceId: true, reason: true, createdById: true, createdAt: true } }),
  ])

  // El hilo de cada respuesta, para saber de quién es y a quién está asignado.
  const parentIds = [...new Set((comments as any[]).map((row) => row.parentId).filter(Boolean))]
  const parents: any[] = parentIds.length
    ? await lbComments().findMany({ where: { id: { in: parentIds } }, select: { id: true, authorId: true, target: true } })
    : []
  const parentBy = new Map(parents.map((row) => [row.id, row]))

  const names = await usersByIds([
    ...resources.map((row: any) => row.ownerId),
    ...docs.map((row: any) => row.createdById),
    ...stages.map((row: any) => row.statusById),
    ...deliveries.map((row: any) => row.createdById),
    ...comments.flatMap((row: any) => [row.authorId, row.resolvedById]),
    ...versions.map((row: any) => row.createdById),
  ].filter(Boolean))
  const named = (id: string | null | undefined) => (id ? names.get(id)?.displayName || 'Alguien del equipo' : 'Alguien del equipo')

  const events: Internal[] = []
  const push = (event: Partial<Internal> & Pick<Internal, 'id' | 'kind' | 'resourceId' | 'text'> & { at: Date | string }) => {
    events.push({
      stage: null, actorId: '', actorName: 'Alguien del equipo', external: false, quote: '',
      rootAuthorId: '', assignee: '', status: '', body: '',
      ...event,
      at: new Date(event.at).toISOString(),
    })
  }

  for (const row of resources as any[]) {
    push({ id: `r-${row.id}`, at: row.createdAt, kind: 'created', resourceId: row.id, actorId: row.ownerId || '', actorName: named(row.ownerId), text: 'creó el recurso' })
  }
  for (const row of docs as any[]) {
    const key = stageKeyOfRow(row.stage)
    if (!key) continue
    const label = LB_STAGE_SPECS[key].label
    push({
      id: `d-${row.id}`, at: row.createdAt, kind: 'doc', resourceId: row.resourceId, stage: key,
      actorId: row.createdById || '', actorName: named(row.createdById),
      text: row.format === 'online' ? `guardó la V${row.version} de ${label}, escrita en línea` : `subió la V${row.version} de ${label}`,
      quote: clip(row.notes),
    })
  }
  for (const row of stages as any[]) {
    const key = stageKeyOfRow(row.stage)
    if (!key || !row.statusAt) continue
    const label = LB_STAGE_SPECS[key].label
    const text = row.status === 'APROBADA' ? `aprobó la etapa ${label}` : row.status === 'EN_REVISION' ? `puso en revisión la etapa ${label}` : `devolvió a «en curso» la etapa ${label}`
    push({ id: `s-${row.id}`, at: row.statusAt, kind: 'status', resourceId: row.resourceId, stage: key, actorId: row.statusById || '', actorName: named(row.statusById), text, status: row.status })
  }
  for (const row of deliveries as any[]) {
    push({
      id: `e-${row.id}`, at: row.createdAt, kind: 'delivery', resourceId: row.resourceId, stage: 'producido',
      actorId: row.createdById || '', actorName: named(row.createdById), text: `subió la V${row.version} de la pieza producida`, quote: clip(row.notes),
    })
  }
  for (const row of versions as any[]) {
    const kind: LbEventKind = row.reason === 'publish' ? 'published' : row.reason === 'ai' ? 'ai' : 'restore'
    const text = kind === 'published' ? 'publicó el recurso' : kind === 'ai' ? 'aplicó una propuesta del asistente' : 'restauró una versión anterior del contenido'
    push({ id: `v-${row.id}`, at: row.createdAt, kind, resourceId: row.resourceId, stage: kind === 'published' ? 'entregado' : 'producido', actorId: row.createdById || '', actorName: named(row.createdById), text })
  }
  for (const row of comments as any[]) {
    const key = stageOf(row.anchor)
    const label = LB_STAGE_SPECS[key].label
    const meta = commentMeta(row.target)
    const parent = row.parentId ? parentBy.get(row.parentId) : null
    const base = {
      resourceId: row.resourceId, stage: key,
      actorId: row.authorId || '', actorName: row.authorId ? named(row.authorId) : row.guestName || 'Un revisor externo', external: !row.authorId,
      rootAuthorId: (parent ? parent.authorId : row.authorId) || '',
      assignee: commentMeta(parent ? parent.target : row.target).assignee || '',
      body: String(row.body || ''),
    }
    if (!since || row.createdAt > since) {
      if (meta.verdict) {
        push({ ...base, id: `c-${row.id}`, at: row.createdAt, kind: 'verdict', text: `terminó su revisión de ${label}: ${meta.verdict === 'APPROVED' ? 'aprobado' : 'con ajustes'}`, quote: clip(row.body), status: meta.verdict })
      } else {
        push({ ...base, id: `c-${row.id}`, at: row.createdAt, kind: row.parentId ? 'reply' : 'comment', text: row.parentId ? `respondió en un hilo de ${label}` : `comentó en ${label}`, quote: clip(row.body) })
      }
    }
    if (!row.parentId && !meta.verdict && row.status === 'RESOLVED' && row.resolvedAt && (!since || row.resolvedAt > since)) {
      push({ ...base, id: `x-${row.id}`, at: row.resolvedAt, kind: 'resolved', actorId: row.resolvedById || '', actorName: named(row.resolvedById), external: false, text: `dio por atendido un comentario de ${label}`, quote: clip(row.body, 100) })
    }
  }

  return events.sort((a, b) => b.at.localeCompare(a.at))
}

const publicEvent = ({ rootAuthorId: _r, assignee: _a, status: _s, body: _b, ...event }: Internal): LbEvent => event

/** El historial de un recurso: todo lo que dejó rastro, de lo más reciente a lo primero. */
export async function resourceActivity(resourceId: string, limit = 150): Promise<LbEvent[]> {
  return (await collect([resourceId], null)).slice(0, limit).map(publicEvent)
}

/** ¿Le atañe este hecho a quien mira, con su rol en ese workspace? */
function concerns(event: Internal, userId: string, userName: string, role: LbRole): boolean {
  if (event.actorId === userId) return false
  const stage = event.stage || 'producido'
  switch (event.kind) {
    case 'comment':
    case 'reply':
    case 'verdict':
      return (
        canEditStage(role, stage) ||
        event.rootAuthorId === userId ||
        event.assignee === userId ||
        (userName.length >= 3 && event.body.toLowerCase().includes(`@${userName.toLowerCase()}`))
      )
    case 'resolved':
      return event.rootAuthorId === userId
    case 'status': {
      if (event.status === 'EN_REVISION') return role === 'MANAGER' || role === 'AUDITOR'
      if (event.status === 'APROBADA') {
        const next = LB_STAGE_KEYS[LB_STAGE_KEYS.indexOf(stage) + 1]
        return canEditStage(role, stage) || (!!next && canEditStage(role, next))
      }
      return canEditStage(role, stage)
    }
    case 'doc':
    case 'delivery':
      return can(role, 'comment.create')
    case 'published':
      return can(role, 'comment.view')
    default:
      return false
  }
}

/** Las novedades de una persona: lo que hicieron otros y le atañe, en sus workspaces. */
export async function newsFor(options: {
  userId: string
  userName: string
  /** Su rol en cada workspace que ve; el invitado no tiene novedades. */
  roles: Map<string, LbRole>
  days?: number
  limit?: number
}): Promise<Array<LbEvent & { resourceCode: string; resourceTitle: string; workspaceCode: string; workspaceName: string }>> {
  const workspaceIds = [...options.roles.entries()].filter(([, role]) => role !== 'GUEST').map(([id]) => id)
  if (!workspaceIds.length) return []
  const since = new Date(Date.now() - (options.days ?? 14) * 86_400_000)
  // Solo los recursos donde pasó algo hace poco: no hace falta mirar toda la biblioteca.
  const rows: any[] = await lbResources().findMany({
    where: { workspaceId: { in: workspaceIds }, deletedAt: null, updatedAt: { gt: new Date(since.getTime() - 86_400_000) } },
    select: { id: true, code: true, title: true, workspaceId: true, workspace: { select: { code: true, name: true } } },
    orderBy: { updatedAt: 'desc' },
    take: 300,
  })
  // Un comentario o un cambio de etapa no tocan la fila del recurso: se suman los que los tuvieron.
  const db = prisma as any
  const [commented, staged] = await Promise.all([
    lbComments().findMany({ where: { createdAt: { gt: since }, resource: { workspaceId: { in: workspaceIds }, deletedAt: null } }, select: { resourceId: true }, distinct: ['resourceId'], take: 300 }).catch(() => []),
    db.lbStage.findMany({ where: { OR: [{ statusAt: { gt: since } }, { updatedAt: { gt: since } }], resource: { workspaceId: { in: workspaceIds }, deletedAt: null } }, select: { resourceId: true }, take: 300 }).catch(() => []),
  ])
  const known = new Set(rows.map((row) => row.id))
  const missing = [...new Set([...(commented as any[]), ...(staged as any[])].map((row) => row.resourceId))].filter((id) => !known.has(id))
  if (missing.length) {
    rows.push(...(await lbResources().findMany({
      where: { id: { in: missing }, deletedAt: null },
      select: { id: true, code: true, title: true, workspaceId: true, workspace: { select: { code: true, name: true } } },
    })))
  }
  const byId = new Map(rows.map((row) => [row.id, row]))
  const events = await collect(rows.map((row) => row.id), since)
  return events
    .filter((event) => {
      const row = byId.get(event.resourceId)
      const role = row ? options.roles.get(row.workspaceId) : null
      return !!role && concerns(event, options.userId, options.userName, role)
    })
    .slice(0, options.limit ?? 40)
    .map((event) => {
      const row = byId.get(event.resourceId)
      return { ...publicEvent(event), resourceCode: row.code, resourceTitle: row.title, workspaceCode: row.workspace?.code || '', workspaceName: row.workspace?.name || '' }
    })
}
