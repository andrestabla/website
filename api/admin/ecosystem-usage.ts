import { prisma } from '../_lib/prisma.js'
import { requireAdminSession, canAccessAdminModule } from '../_lib/admin-auth.js'
import { safeString } from '../_lib/analytics.js'
import { mergePermissionMapWithRows, type AdminPermissionMap, type AdminRoleKey } from '../_lib/admin-users.js'

type VercelRequest = any
type VercelResponse = any

/**
 * Analítica de uso de los usuarios de AlgoritmoT en cada plataforma del Ecosistema.
 *
 * Dos fuentes:
 *  1. Uso: AdminNavigationLog (NAVIGATE en cada ruta, HEARTBEAT cada 2 min con la
 *     pestaña visible, OPEN_EXTERNAL al abrir ProfeTabla o Mis Proyectos). De ahí
 *     salen sesiones, entradas, días y tiempo activo estimado.
 *  2. Producción: lo que cada usuario creó o editó en cada plataforma (cotizaciones,
 *     tableros, recursos, conversaciones de BI…), que tiene historia propia.
 */

type PlatformKey =
  | 'ECOSISTEMA'
  | 'BI'
  | 'PROJECT_CONTROL'
  | 'COTIZADOR'
  | 'LEARNING_BUILDER'
  | 'PROFE_TABLA'
  | 'MIS_PROYECTOS'
  | 'LICENCES'
  | 'LEADS'
  | 'BOOKINGS'
  | 'DOCUMENTS'
  | 'ANALYTICS'
  | 'PANEL'

type PlatformDef = { key: PlatformKey; label: string; external?: boolean; path?: string }

const PLATFORMS: PlatformDef[] = [
  { key: 'ECOSISTEMA', label: 'Inicio del Ecosistema', path: '/ecosistema' },
  { key: 'BI', label: 'Algoritmo BI', path: '/bi' },
  { key: 'PROJECT_CONTROL', label: 'Project Control', path: '/control' },
  { key: 'COTIZADOR', label: 'Cotizador', path: '/ecosistema/cotizador' },
  { key: 'LEARNING_BUILDER', label: 'Learning Builder', path: '/ecosistema/learning' },
  { key: 'PROFE_TABLA', label: 'ProfeTabla', external: true },
  { key: 'MIS_PROYECTOS', label: 'Mis Proyectos', external: true },
  { key: 'LICENCES', label: 'Licencias', path: '/ecosistema/licencias' },
  { key: 'LEADS', label: 'Contactos', path: '/admin/leads' },
  { key: 'BOOKINGS', label: 'Citas', path: '/admin/bookings' },
  { key: 'DOCUMENTS', label: 'Gestor documental', path: '/admin/documentos' },
  { key: 'ANALYTICS', label: 'Analítica', path: '/admin/analytics' },
  { key: 'PANEL', label: 'Panel de administración', path: '/admin' },
]

const MINUTE = 60 * 1000
const SESSION_GAP_MS = 30 * MINUTE // más de 30 min sin señal = sesión nueva
const MAX_STEP_MS = 3 * MINUTE // un tramo entre dos señales cuenta como mucho 3 min
const TAIL_MS = 1 * MINUTE // lo que se le suma a la última señal de cada sesión
const BOGOTA_OFFSET_MS = -5 * 60 * MINUTE // Colombia: UTC-5, sin horario de verano
const ALLOWED_DAYS = [7, 30, 90]

function underPath(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`)
}

function classify(path: string, action: string, metadata: any): PlatformKey | null {
  if (action === 'OPEN_EXTERNAL') {
    const module = String(metadata?.module || '')
    return module === 'PROFE_TABLA' || module === 'MIS_PROYECTOS' ? module : null
  }
  const p = (path || '').split('?')[0].replace(/\/+$/, '') || '/'
  if (underPath(p, '/ecosistema/cotizador')) return 'COTIZADOR'
  if (underPath(p, '/ecosistema/learning')) return 'LEARNING_BUILDER'
  if (underPath(p, '/ecosistema/licencias')) return 'LICENCES'
  if (underPath(p, '/ecosistema')) return 'ECOSISTEMA'
  if (underPath(p, '/control')) return 'PROJECT_CONTROL'
  if (underPath(p, '/bi')) return 'BI'
  if (underPath(p, '/admin/leads')) return 'LEADS'
  if (underPath(p, '/admin/bookings')) return 'BOOKINGS'
  if (underPath(p, '/admin/documentos')) return 'DOCUMENTS'
  if (underPath(p, '/admin/analytics')) return 'ANALYTICS'
  if (underPath(p, '/admin')) return 'PANEL'
  return null
}

function dayKey(time: number) {
  return new Date(time + BOGOTA_OFFSET_MS).toISOString().slice(0, 10)
}

function isPermitted(key: PlatformKey, role: AdminRoleKey, map: AdminPermissionMap) {
  if (key === 'ECOSISTEMA') return true
  if (key === 'PANEL') return role === 'SUPERADMIN' || role === 'ADMIN' || !!map.ADMIN_BRIDGE
  return !!map[key]
}

type UsageCell = { entries: number; pageViews: number; ms: number; days: Set<string>; lastAt: number }
type ActionCount = { label: string; count: number }

function emptyCell(): UsageCell {
  return { entries: 0, pageViews: 0, ms: 0, days: new Set(), lastAt: 0 }
}

/** groupBy tolerante: si un modelo no responde, esa métrica queda en cero y el resto sigue. */
async function countBy(model: string, by: string, where: Record<string, unknown>): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  try {
    const rows = await (prisma as any)[model].groupBy({ by: [by], where, _count: { _all: true } })
    for (const row of rows || []) {
      const id = row[by]
      if (id) out.set(String(id), Number(row._count?._all || 0))
    }
  } catch (error) {
    console.error(`ecosystem-usage: no se pudo contar ${model}.${by}`, error)
  }
  return out
}

async function quoteViewsByOwner(since: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  try {
    const rows = await (prisma as any).quoteEvent.groupBy({
      by: ['quoteId'],
      where: { type: 'view', createdAt: { gte: since } },
      _count: { _all: true },
    })
    if (!rows?.length) return out
    const quotes = await (prisma as any).quote.findMany({
      where: { id: { in: rows.map((r: any) => r.quoteId) } },
      select: { id: true, ownerId: true },
    })
    const ownerByQuote = new Map<string, string>(quotes.map((q: any) => [q.id, q.ownerId]))
    for (const row of rows) {
      const owner = ownerByQuote.get(row.quoteId)
      if (owner) out.set(owner, (out.get(owner) || 0) + Number(row._count?._all || 0))
    }
  } catch (error) {
    console.error('ecosystem-usage: no se pudieron contar las lecturas de cotizaciones', error)
  }
  return out
}

/** Qué produjo cada usuario en cada plataforma dentro del periodo. */
async function loadProduction(since: Date) {
  const created = { createdAt: { gte: since } }
  const [
    quotesCreated,
    quoteViews,
    boardsCreated,
    boardsEdited,
    resourcesCreated,
    resourceVersions,
    lbComments,
    biConversations,
    panelChanges,
  ] = await Promise.all([
    countBy('quote', 'ownerId', created),
    quoteViewsByOwner(since),
    countBy('pcBoard', 'ownerId', created),
    countBy('pcBoard', 'ownerId', { updatedAt: { gte: since } }),
    countBy('lbResource', 'ownerId', created),
    countBy('lbResourceVersion', 'createdById', created),
    countBy('lbComment', 'authorId', created),
    countBy('biConversation', 'userId', created),
    countBy('adminAuditLog', 'actorUserId', created),
  ])

  const sources: Array<{ platform: PlatformKey; label: string; data: Map<string, number> }> = [
    { platform: 'COTIZADOR', label: 'cotizaciones creadas', data: quotesCreated },
    { platform: 'COTIZADOR', label: 'lecturas de clientes', data: quoteViews },
    { platform: 'PROJECT_CONTROL', label: 'tableros creados', data: boardsCreated },
    { platform: 'PROJECT_CONTROL', label: 'tableros editados', data: boardsEdited },
    { platform: 'LEARNING_BUILDER', label: 'recursos creados', data: resourcesCreated },
    { platform: 'LEARNING_BUILDER', label: 'versiones guardadas', data: resourceVersions },
    { platform: 'LEARNING_BUILDER', label: 'comentarios', data: lbComments },
    { platform: 'BI', label: 'conversaciones con el asistente', data: biConversations },
    { platform: 'PANEL', label: 'cambios en el panel', data: panelChanges },
  ]

  // userId → platform → acciones
  const byUser = new Map<string, Map<PlatformKey, ActionCount[]>>()
  for (const source of sources) {
    for (const [userId, count] of source.data) {
      if (!count) continue
      if (!byUser.has(userId)) byUser.set(userId, new Map())
      const perPlatform = byUser.get(userId)!
      if (!perPlatform.has(source.platform)) perPlatform.set(source.platform, [])
      perPlatform.get(source.platform)!.push({ label: source.label, count })
    }
  }
  return { byUser, labels: sources.map((s) => ({ platform: s.platform, label: s.label })) }
}

function addActions(target: Map<string, number>, actions: ActionCount[] | undefined) {
  for (const action of actions || []) target.set(action.label, (target.get(action.label) || 0) + action.count)
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const session = await requireAdminSession(req, res)
  if (!session) return
  if (!canAccessAdminModule(session, 'ANALYTICS')) {
    return res.status(403).json({ ok: false, error: 'Sin permisos para ver la analítica.' })
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  try {
    const requestedDays = Number(req.query?.days || 30)
    const days = ALLOWED_DAYS.includes(requestedDays) ? requestedDays : 30
    const selectedUserId = safeString(req.query?.userId, 120)
    const now = Date.now()
    const since = new Date(now - days * 24 * 60 * MINUTE)

    const [users, logs, firstEcosystemLog, production] = await Promise.all([
      prisma.adminUser.findMany({
        select: {
          id: true,
          username: true,
          displayName: true,
          email: true,
          role: true,
          active: true,
          lastLoginAt: true,
          createdAt: true,
          permissions: { select: { module: true, canAccess: true } },
        },
      } as any),
      prisma.adminNavigationLog.findMany({
        where: { createdAt: { gte: since } },
        select: { userId: true, path: true, action: true, metadata: true, createdAt: true },
        orderBy: [{ userId: 'asc' }, { createdAt: 'asc' }],
      } as any),
      prisma.adminNavigationLog.findFirst({
        where: { NOT: { path: { startsWith: '/admin' } } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      } as any),
      loadProduction(since),
    ])

    // ---- Uso por usuario y plataforma --------------------------------------
    const usage = new Map<string, Map<PlatformKey, UsageCell>>()
    const sessionsByUser = new Map<string, number>()
    const lastSeenByUser = new Map<string, number>()
    const dailyMs = new Map<string, Map<PlatformKey, number>>()
    const dailyUsers = new Map<string, Set<string>>()
    const recent: Array<{ at: string; platform: PlatformKey; path: string; action: string }> = []

    const cell = (userId: string, key: PlatformKey) => {
      if (!usage.has(userId)) usage.set(userId, new Map())
      const perUser = usage.get(userId)!
      if (!perUser.has(key)) perUser.set(key, emptyCell())
      return perUser.get(key)!
    }
    // Con un usuario elegido, la serie diaria es solo la suya.
    const inDaily = (userId: string) => !selectedUserId || userId === selectedUserId
    const addTime = (userId: string, key: PlatformKey, at: number, ms: number) => {
      if (ms <= 0) return
      cell(userId, key).ms += ms
      if (!inDaily(userId)) return
      const day = dayKey(at)
      if (!dailyMs.has(day)) dailyMs.set(day, new Map())
      const perDay = dailyMs.get(day)!
      perDay.set(key, (perDay.get(key) || 0) + ms)
    }

    // Los registros llegan ordenados por usuario y fecha: se recorren por bloques.
    let i = 0
    const list = logs as any[]
    while (i < list.length) {
      const userId = list[i].userId as string
      let prev: { at: number; key: PlatformKey } | null = null
      let sessions = 0
      for (; i < list.length && list[i].userId === userId; i++) {
        const row = list[i]
        const at = new Date(row.createdAt).getTime()
        const key = classify(row.path, row.action, row.metadata)
        if (!key) continue
        const day = dayKey(at)
        if (inDaily(userId)) {
          if (!dailyUsers.has(day)) dailyUsers.set(day, new Set())
          dailyUsers.get(day)!.add(userId)
        }
        lastSeenByUser.set(userId, Math.max(lastSeenByUser.get(userId) || 0, at))
        if (selectedUserId && userId === selectedUserId) {
          recent.push({ at: new Date(at).toISOString(), platform: key, path: row.path, action: row.action })
        }

        const target = cell(userId, key)
        target.days.add(day)
        target.lastAt = Math.max(target.lastAt, at)

        // Salidas a plataformas externas: cuentan como entrada, no mueven el reloj.
        if (row.action === 'OPEN_EXTERNAL') {
          target.entries += 1
          continue
        }

        const newSession = !prev || at - prev.at > SESSION_GAP_MS
        if (prev) {
          addTime(userId, prev.key, prev.at, newSession ? TAIL_MS : Math.min(at - prev.at, MAX_STEP_MS))
        }
        if (newSession) sessions += 1
        if (newSession || prev!.key !== key) target.entries += 1
        if (row.action === 'NAVIGATE') target.pageViews += 1
        prev = { at, key }
      }
      // La última señal: si fue hace poco, el usuario sigue ahí; si no, cierra con la cola.
      if (prev) addTime(userId, prev.key, prev.at, Math.min(TAIL_MS, Math.max(0, now - prev.at)))
      sessionsByUser.set(userId, sessions)
    }

    // ---- Usuarios ---------------------------------------------------------
    const userRows = (users as any[]).map((user) => {
      const role = user.role as AdminRoleKey
      const map = mergePermissionMapWithRows(role, user.permissions || [])
      const perUser = usage.get(user.id)
      const actions = production.byUser.get(user.id)
      const platforms: Record<string, unknown> = {}
      let totalMs = 0
      for (const def of PLATFORMS) {
        const c = perUser?.get(def.key)
        const a = actions?.get(def.key)
        const permitted = isPermitted(def.key, role, map)
        if (!c && !a && !permitted) continue
        totalMs += c?.ms || 0
        platforms[def.key] = {
          permitted,
          entries: c?.entries || 0,
          pageViews: c?.pageViews || 0,
          minutes: Math.round((c?.ms || 0) / MINUTE),
          days: c?.days.size || 0,
          lastAt: c?.lastAt ? new Date(c.lastAt).toISOString() : null,
          actions: a || [],
        }
      }
      const lastSeen = lastSeenByUser.get(user.id)
      return {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email || null,
        role,
        active: !!user.active,
        lastLoginAt: user.lastLoginAt,
        lastSeenAt: lastSeen ? new Date(lastSeen).toISOString() : null,
        sessions: sessionsByUser.get(user.id) || 0,
        minutes: Math.round(totalMs / MINUTE),
        platforms,
      }
    })
    userRows.sort((a, b) => b.minutes - a.minutes || b.sessions - a.sessions || a.displayName.localeCompare(b.displayName))

    // ---- Plataformas -------------------------------------------------------
    const platformRows = PLATFORMS.map((def) => {
      let permittedUsers = 0
      let activeUsers = 0
      let entries = 0
      let pageViews = 0
      let ms = 0
      let lastAt = 0
      const actionTotals = new Map<string, number>()
      for (const user of users as any[]) {
        const role = user.role as AdminRoleKey
        if (user.active && isPermitted(def.key, role, mergePermissionMapWithRows(role, user.permissions || []))) {
          permittedUsers += 1
        }
        const c = usage.get(user.id)?.get(def.key)
        const a = production.byUser.get(user.id)?.get(def.key)
        addActions(actionTotals, a)
        if (c || a?.length) activeUsers += 1
        if (c) {
          entries += c.entries
          pageViews += c.pageViews
          ms += c.ms
          lastAt = Math.max(lastAt, c.lastAt)
        }
      }
      return {
        key: def.key,
        label: def.label,
        external: !!def.external,
        path: def.path || null,
        permittedUsers,
        activeUsers,
        entries,
        pageViews,
        minutes: Math.round(ms / MINUTE),
        lastAt: lastAt ? new Date(lastAt).toISOString() : null,
        actions: production.labels
          .filter((l) => l.platform === def.key)
          .map((l) => ({ label: l.label, count: actionTotals.get(l.label) || 0 })),
      }
    })

    // ---- Serie diaria (todos los días del periodo, también los vacíos) -----
    const daily: Array<Record<string, number | string>> = []
    for (let t = since.getTime(); t <= now; t += 24 * 60 * MINUTE) {
      const day = dayKey(t)
      if (daily.length && daily[daily.length - 1].date === day) continue
      const row: Record<string, number | string> = { date: day, users: dailyUsers.get(day)?.size || 0 }
      for (const def of PLATFORMS) row[def.key] = Math.round((dailyMs.get(day)?.get(def.key) || 0) / MINUTE)
      daily.push(row)
    }
    const today = dayKey(now)
    if (!daily.length || daily[daily.length - 1].date !== today) {
      const row: Record<string, number | string> = { date: today, users: dailyUsers.get(today)?.size || 0 }
      for (const def of PLATFORMS) row[def.key] = Math.round((dailyMs.get(today)?.get(def.key) || 0) / MINUTE)
      daily.push(row)
    }

    return res.status(200).json({
      ok: true,
      range: { days, since: since.toISOString(), until: new Date(now).toISOString() },
      trackingSince: (firstEcosystemLog as any)?.createdAt || null,
      totals: {
        users: (users as any[]).filter((u) => u.active).length,
        activeUsers: userRows.filter((u) => u.sessions > 0 || Object.values(u.platforms).some((p: any) => p.actions.length)).length,
        sessions: userRows.reduce((sum, u) => sum + u.sessions, 0),
        minutes: userRows.reduce((sum, u) => sum + u.minutes, 0),
      },
      platforms: platformRows,
      users: userRows,
      daily,
      recent: selectedUserId ? recent.slice(-120).reverse() : [],
    })
  } catch (error) {
    console.error('api/admin/ecosystem-usage error', error)
    return res.status(500).json({ ok: false, error: 'No se pudo calcular la analítica del ecosistema.' })
  }
}
