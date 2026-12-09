import { requireAdminSession, canAccessAdminModule, getAdminSession } from '../_lib/admin-auth.js'
import { prisma } from '../_lib/prisma.js'
import { getClientIp, safeString } from '../_lib/analytics.js'

type VercelRequest = any
type VercelResponse = any

function parseBody(req: VercelRequest) {
  if (!req.body) return {}
  return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body
}

// Rutas que se registran: el panel y las plataformas del Ecosistema.
const TRACKED_PREFIXES = ['/admin', '/ecosistema', '/control', '/bi']
const ALLOWED_ACTIONS = new Set(['NAVIGATE', 'HEARTBEAT', 'OPEN_EXTERNAL'])

function isTrackedPath(path: string) {
  return TRACKED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`))
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // El registro de uso se envía desde todas las plataformas, también desde sus
  // pantallas de login: sin sesión no se guarda nada y se responde sin error.
  // Basta la cookie firmada (sin releer permisos): solo hace falta saber quién es.
  if (req.method === 'POST') {
    const session = getAdminSession(req)
    if (!session) return res.status(204).end()
    try {
      const body = parseBody(req)
      const path = safeString(body?.path, 220)
      if (!path || !isTrackedPath(path)) {
        return res.status(400).json({ ok: false, error: 'Invalid path' })
      }
      const requested = (safeString(body?.action, 60) || 'NAVIGATE').toUpperCase()
      const action = ALLOWED_ACTIONS.has(requested) ? requested : 'NAVIGATE'
      const fromPath = safeString(body?.fromPath, 220)
      const module = safeString(body?.module, 60)
      const metadata: Record<string, string> = {}
      if (fromPath) metadata.fromPath = fromPath
      if (module) metadata.module = module
      // El pulso es frecuente: no guarda IP ni navegador para no inflar la tabla.
      const isHeartbeat = action === 'HEARTBEAT'

      await prisma.adminNavigationLog.create({
        data: {
          userId: session.userId,
          username: session.username,
          role: session.role,
          path,
          action,
          ip: isHeartbeat ? null : getClientIp(req),
          userAgent: isHeartbeat ? null : safeString(req.headers?.['user-agent'], 500),
          metadata: Object.keys(metadata).length ? metadata : undefined,
        },
      } as any)

      return res.status(200).json({ ok: true })
    } catch (error) {
      // Una cookie de una cuenta ya borrada no debe romper la navegación.
      console.error('api/admin/navigation-log POST error', error)
      return res.status(204).end()
    }
  }

  const session = await requireAdminSession(req, res)
  if (!session) return

  try {

    if (req.method === 'GET') {
      if (!canAccessAdminModule(session as any, 'USERS')) {
        return res.status(403).json({ ok: false, error: 'Sin permisos para ver logs de navegación.' })
      }
      const limit = Math.min(Math.max(Number(req.query?.limit || 200), 1), 500)
      const userId = safeString(req.query?.userId, 120)
      const logs = await prisma.adminNavigationLog.findMany({
        where: userId ? { userId } : undefined,
        orderBy: { createdAt: 'desc' },
        take: limit,
      } as any)
      return res.status(200).json({ ok: true, logs })
    }

    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  } catch (error) {
    console.error('api/admin/navigation-log error', error)
    return res.status(500).json({ ok: false, error: 'Internal server error' })
  }
}
