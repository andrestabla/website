/**
 * Learning Builder · workspaces, equipo, directivas y fuentes de datos.
 *
 * Un workspace es un cliente: su equipo, su línea gráfica, su modelo
 * instruccional y sus fuentes de datos abiertas. Cambiar una directiva cambia
 * lo que el editor ofrece y lo que la revisión exige a todos sus recursos, así
 * que solo lo hace un gestor; cualquier miembro puede leerlas, porque la UI las
 * necesita para pintar.
 */
import { canCreateWorkspace, denied, guard, lbSessionState, visibleWorkspaces } from '../_lib/lb-auth.js'
import { lbDataSources, lbMembers, lbResources, lbWorkspaces, uniqueSlug, usersByIds } from '../_lib/lb-store.js'
import { prisma } from '../_lib/prisma.js'
import { purgeResource } from '../_lib/lb-purge.js'
import { resourceFolder, workspaceBucket } from '../_lib/lb-storage.js'
import crypto from 'node:crypto'
import { LB_DEFAULT_DIRECTIVES, sanitizeDirectives } from '../../src/learning/lib/directives.js'
import { workspaceCodeFrom } from '../_lib/lb-codes.js'
import { localWorkerOnline } from '../_lib/lb-ai-queue.js'
import { platformReadiness, workspaceIntegrations } from '../_lib/lb-integrations.js'
import {
  describeIntegrations, mergeIntegrations, LB_PROVIDERS, LB_PROVIDER_SPECS,
  type LbProvider,
} from '../../src/learning/lib/integrations.js'
import { capabilitiesOf, isLbRole, normalizeRole } from '../../src/learning/lib/roles.js'
import { probeProvider } from '../_lib/lb-provider-probe.js'

type VercelRequest = any
type VercelResponse = any

const KINDS = ['EDUCATIVA', 'EMPRESARIAL', 'INTERNA']
const PROVIDERS = [
  'GENERIC', 'DATOS_GOV_CO', 'DANE', 'WORLD_BANK', 'UNESCO', 'OECD', 'CEPAL',
  'CROSSREF', 'OPENALEX', 'SEMANTIC_SCHOLAR',
]

/** Lo que se admite como logo, y su extensión. */
const LOGO_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' }
const LOGO_MAX_BYTES = 2 * 1024 * 1024

/** Recursos que se borran por petición al eliminar un workspace. */
const PURGE_BATCH = 6

/** Se compone la forma Unicode antes de guardar; ver `str` en lib/common.ts. */
function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.normalize('NFC').trim().slice(0, max) : ''
}

/**
 * Lo que se responde de un workspace. Campo a campo y nunca la fila entera:
 * la fila lleva `integrations`, con las claves de API del cliente, y eso solo
 * sale —enmascarado— por las operaciones de integraciones, que piden su permiso.
 */
function publicWorkspace(workspace: any) {
  return {
    id: workspace.id,
    code: workspace.code,
    name: workspace.name,
    slug: workspace.slug,
    kind: workspace.kind,
    notes: workspace.notes,
    active: workspace.active,
    directives: sanitizeDirectives(workspace.directives),
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const op = String(body.op || '')

  try {
    // ── Operaciones que no cuelgan de un workspace concreto ──
    if (op === 'list' || op === 'create') {
      const { session, allowed } = await lbSessionState(req)
      if (!session) return res.status(401).json({ ok: false, error: 'Unauthenticated' })
      if (!allowed) return res.status(403).json({ ok: false, error: 'Sin acceso a Learning Builder' })

      if (op === 'list') {
        const visible = await visibleWorkspaces(session)
        const counts = await lbResources()
          .groupBy({ by: ['workspaceId'], _count: { _all: true } })
          .catch(() => [])
        const countBy = new Map<string, number>((counts as any[]).map((row) => [row.workspaceId, row._count?._all || 0]))
        return res.status(200).json({
          ok: true,
          canCreate: canCreateWorkspace(session),
          defaults: LB_DEFAULT_DIRECTIVES,
          me: { userId: session.userId, adminRole: session.role },
          workspaces: visible.map(({ workspace, role }) => ({
            id: workspace.id,
            code: workspace.code,
            name: workspace.name,
            slug: workspace.slug,
            kind: workspace.kind,
            notes: workspace.notes,
            active: workspace.active,
            directives: sanitizeDirectives(workspace.directives),
            role,
            capabilities: capabilitiesOf(role),
            resourceCount: countBy.get(workspace.id) || 0,
            updatedAt: workspace.updatedAt,
          })),
        })
      }

      if (!canCreateWorkspace(session)) {
        return res.status(403).json({ ok: false, error: 'Solo un administrador puede crear workspaces' })
      }
      const name = text(body.name, 160)
      if (!name) return res.status(400).json({ ok: false, error: 'El workspace necesita un nombre' })
      const slug = await uniqueSlug(text(body.slug, 60) || name)
      const takenCodes = new Set<string>(
        (await lbWorkspaces().findMany({ select: { code: true } })).map((row: any) => row.code).filter(Boolean)
      )
      const created = await lbWorkspaces().create({
        data: {
          name,
          code: workspaceCodeFrom(slug, takenCodes),
          slug,
          kind: KINDS.includes(String(body.kind)) ? String(body.kind) : 'EDUCATIVA',
          notes: text(body.notes, 1000) || null,
          directives: sanitizeDirectives(body.directives ?? LB_DEFAULT_DIRECTIVES) as any,
        },
      })
      // Quien lo crea queda como gestor, para que no nazca sin dueño.
      await lbMembers().create({ data: { workspaceId: created.id, userId: session.userId, role: 'MANAGER' } })
      return res.status(200).json({ ok: true, workspace: { ...created, directives: sanitizeDirectives(created.directives) } })
    }

    const workspaceId = text(body.workspaceId, 40)

    // ── Lectura del workspace: basta pertenecer ──
    if (op === 'get' || op === 'team' || op === 'data-sources') {
      // El equipo —con sus correos— y las fuentes de datos son del taller: el
      // invitado, que solo consulta lo publicado, no los ve.
      const check = await guard(req, workspaceId, op === 'get' ? 'library.view' : 'comment.view')
      if (!check.ok) return denied(res, check)
      const workspace = await lbWorkspaces().findUnique({ where: { id: workspaceId } })
      if (!workspace) return res.status(404).json({ ok: false, error: 'Workspace no encontrado' })

      if (op === 'get') {
        return res.status(200).json({
          ok: true,
          workspace: publicWorkspace(workspace),
          role: check.role,
          capabilities: capabilitiesOf(check.role),
        })
      }

      if (op === 'team') {
        const members = await lbMembers().findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } })
        const users = await usersByIds(members.map((member: any) => member.userId))
        return res.status(200).json({
          ok: true,
          role: check.role,
          members: members.map((member: any) => ({
            id: member.id,
            userId: member.userId,
            role: normalizeRole(member.role) ?? member.role,
            displayName: users.get(member.userId)?.displayName || '(usuario eliminado)',
            username: users.get(member.userId)?.username || '',
            email: users.get(member.userId)?.email || null,
            createdAt: member.createdAt,
          })),
        })
      }

      const sources = await lbDataSources().findMany({ where: { workspaceId }, orderBy: { name: 'asc' } })
      return res.status(200).json({ ok: true, role: check.role, dataSources: sources })
    }

    // ── Directivas ──
    if (op === 'update') {
      const check = await guard(req, workspaceId, 'workspace.directives')
      if (!check.ok) return denied(res, check)
      const data: Record<string, unknown> = {}
      if (body.directives !== undefined) data.directives = sanitizeDirectives(body.directives) as any
      if (typeof body.notes === 'string') data.notes = text(body.notes, 1000) || null

      // Renombrar o desactivar es gobierno del workspace, no solo directivas.
      if (typeof body.name === 'string' || typeof body.kind === 'string' || typeof body.active === 'boolean') {
        const manage = await guard(req, workspaceId, 'workspace.manage')
        if (!manage.ok) return denied(res, manage)
        if (typeof body.name === 'string') data.name = text(body.name, 160) || undefined
        if (typeof body.kind === 'string' && KINDS.includes(body.kind)) data.kind = body.kind
        if (typeof body.active === 'boolean') data.active = body.active
      }

      const updated = await lbWorkspaces().update({ where: { id: workspaceId }, data })
      return res.status(200).json({ ok: true, workspace: publicWorkspace(updated) })
    }

    if (op === 'delete') {
      const check = await guard(req, workspaceId, 'workspace.manage')
      if (!check.ok) return denied(res, check)
      const workspace = await lbWorkspaces().findUnique({ where: { id: workspaceId } })
      if (!workspace) return res.status(404).json({ ok: false, error: 'El workspace ya no existe' })
      const inUse = await lbResources().count({ where: { workspaceId } })
      // Antes de borrar nada se dice cuánto se va a perder.
      if (body.check) return res.status(200).json({ ok: true, done: false, resources: inUse })

      let orphans = 0
      if (inUse > 0) {
        // Con recursos dentro, el borrado es definitivo y arrastra todo: se exige el nombre escrito.
        if (text(body.confirm, 200).toLowerCase() !== String(workspace.name).normalize('NFC').trim().toLowerCase()) {
          return res.status(400).json({ ok: false, error: 'Escribe el nombre del workspace tal cual para confirmar que lo eliminas.' })
        }
        // Por tandas: cada recurso se lleva sus archivos del almacenamiento, y una petición no da para todos.
        const rows = await lbResources().findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' }, take: PURGE_BATCH })
        for (const row of rows) orphans += (await purgeResource(row, workspace)).orphans
        const remaining = await lbResources().count({ where: { workspaceId } })
        if (remaining > 0) return res.status(200).json({ ok: true, done: false, remaining, orphans })
      }
      // Equipo, carpetas, planeaciones y fuentes de datos se van con él.
      await lbWorkspaces().delete({ where: { id: workspaceId } })
      console.info(`[learning] workspace eliminado: ${workspace.code} por ${check.session.userId}`)
      return res.status(200).json({ ok: true, done: true, orphans })
    }

    // ── Logo: se sube al almacenamiento del workspace y se enlaza desde las directivas ──
    if (op === 'logo-upload') {
      const check = await guard(req, workspaceId, 'workspace.directives')
      if (!check.ok) return denied(res, check)
      const workspace = await lbWorkspaces().findUnique({ where: { id: workspaceId } })
      if (!workspace) return res.status(404).json({ ok: false, error: 'Workspace no encontrado' })
      const ext = LOGO_TYPES[String(body.mimeType || '').toLowerCase()]
      if (!ext) return res.status(400).json({ ok: false, error: 'El logo debe ser PNG, JPG, WebP o SVG.' })
      const bytes = Buffer.from(String(body.fileBase64 || ''), 'base64')
      if (!bytes.length) return res.status(400).json({ ok: false, error: 'El archivo llegó vacío.' })
      if (bytes.length > LOGO_MAX_BYTES) return res.status(400).json({ ok: false, error: 'El logo pesa más de 2 MB. Súbelo más liviano.' })
      // Un SVG puede llevar código: el logo es una imagen y nada más.
      if (ext === 'svg' && /<script|\son\w+\s*=|javascript:|<foreignObject/i.test(bytes.toString('utf8'))) {
        return res.status(400).json({ ok: false, error: 'Ese SVG trae código incrustado. Expórtalo como SVG simple o súbelo en PNG.' })
      }
      const bucket = await workspaceBucket(workspace)
      // El nombre sale del contenido: un logo nuevo no pisa al anterior, que puede seguir en recursos ya publicados.
      const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12)
      const stored = await bucket.put(`${resourceFolder(workspace.code, '_MARCA')}/logo-${hash}.${ext}`, bytes, String(body.mimeType).toLowerCase())
      return res.status(200).json({ ok: true, url: stored.url })
    }

    // ── A quién se puede sumar al equipo: quien ya tiene abierto el módulo y aún no está ──
    if (op === 'team-candidates') {
      const check = await guard(req, workspaceId, 'workspace.team')
      if (!check.ok) return denied(res, check)
      const members = await lbMembers().findMany({ where: { workspaceId }, select: { userId: true } })
      const users = await (prisma as any).adminUser.findMany({
        where: {
          active: true,
          suspendedAt: null,
          id: { notIn: members.map((member: any) => member.userId) },
          OR: [
            { role: { in: ['SUPERADMIN', 'ADMIN'] } },
            { permissions: { some: { module: 'LEARNING_BUILDER', canAccess: true } } },
          ],
        },
        select: { id: true, displayName: true, username: true, email: true, role: true },
        orderBy: { displayName: 'asc' },
        take: 500,
      })
      return res.status(200).json({
        ok: true,
        candidates: users.map((user: any) => ({
          userId: user.id, displayName: user.displayName, username: user.username, email: user.email,
          admin: user.role === 'SUPERADMIN' || user.role === 'ADMIN',
        })),
      })
    }

    // ── Equipo ──
    if (op === 'member-add' || op === 'member-role' || op === 'member-remove') {
      const check = await guard(req, workspaceId, 'workspace.team')
      if (!check.ok) return denied(res, check)

      if (op === 'member-add') {
        const identifier = text(body.identifier, 200).toLowerCase()
        const userId = text(body.userId, 60)
        const role = isLbRole(body.role) ? body.role : 'AUTHOR'
        if (!identifier && !userId) return res.status(400).json({ ok: false, error: 'Indica el usuario o su correo' })
        const user = await (prisma as any).adminUser.findFirst({
          // Elegido del buscador llega por su id; escrito a mano, por usuario o correo.
          where: userId ? { id: userId } : { OR: [{ username: identifier }, { email: identifier }] },
          select: { id: true, displayName: true, username: true, email: true },
        })
        if (!user) {
          return res.status(404).json({
            ok: false,
            error: 'No hay ningún usuario con ese nombre o correo. Créalo antes en el panel de Usuarios.',
          })
        }
        const existing = await lbMembers().findUnique({ where: { workspaceId_userId: { workspaceId, userId: user.id } } })
        if (existing) return res.status(400).json({ ok: false, error: `${user.displayName} ya está en el equipo.` })

        const member = await lbMembers().create({
          data: { workspaceId, userId: user.id, role, invitedById: check.session.userId },
        })
        return res.status(200).json({
          ok: true,
          member: { ...member, displayName: user.displayName, username: user.username, email: user.email },
          // Sin el permiso del módulo no verá nada aunque esté en el equipo.
          warning: null,
        })
      }

      const memberId = text(body.memberId, 40)
      const member = await lbMembers().findUnique({ where: { id: memberId } })
      if (!member || member.workspaceId !== workspaceId) {
        return res.status(404).json({ ok: false, error: 'Ese miembro no está en este workspace' })
      }

      if (op === 'member-role') {
        if (!isLbRole(body.role)) return res.status(400).json({ ok: false, error: 'Rol desconocido' })
        // Un workspace sin gestor queda huérfano: no se degrada al último.
        if (member.role === 'MANAGER' && body.role !== 'MANAGER') {
          const managers = await lbMembers().count({ where: { workspaceId, role: 'MANAGER' } })
          if (managers <= 1) {
            return res.status(400).json({ ok: false, error: 'Es el único gestor: nombra otro antes de cambiarle el rol.' })
          }
        }
        const updated = await lbMembers().update({ where: { id: memberId }, data: { role: body.role } })
        return res.status(200).json({ ok: true, member: updated })
      }

      if (member.role === 'MANAGER') {
        const managers = await lbMembers().count({ where: { workspaceId, role: 'MANAGER' } })
        if (managers <= 1) {
          return res.status(400).json({ ok: false, error: 'Es el único gestor: nombra otro antes de quitarlo.' })
        }
      }
      await lbMembers().delete({ where: { id: memberId } })
      return res.status(200).json({ ok: true })
    }

    // ── Claves de API propias del workspace ──
    if (op === 'integrations' || op === 'integrations-save' || op === 'integrations-test') {
      const check = await guard(req, workspaceId, 'workspace.integrations')
      if (!check.ok) return denied(res, check)
      const workspace = await lbWorkspaces().findUnique({ where: { id: workspaceId } })
      if (!workspace) return res.status(404).json({ ok: false, error: 'Workspace no encontrado' })

      const provider = String(body.provider || '') as LbProvider
      const known = (LB_PROVIDERS as readonly string[]).includes(provider)

      if (op === 'integrations') {
        return res.status(200).json({
          ok: true,
          role: check.role,
          specs: LB_PROVIDER_SPECS,
          platformReady: await platformReadiness(),
          claudeOnline: await localWorkerOnline(),
          providers: describeIntegrations(workspaceIntegrations(workspace), await platformReadiness()),
        })
      }

      if (!known) return res.status(400).json({ ok: false, error: `Proveedor desconocido: ${provider}` })

      if (op === 'integrations-test') {
        // Se prueba con lo que hay guardado, no con lo que venga en la
        // petición: así el resultado dice si el workspace funciona de verdad.
        const outcome = await probeProvider(workspace, provider)
        return res.status(200).json({ ok: true, ...outcome })
      }

      const current = workspaceIntegrations(workspace)
      const next = mergeIntegrations(current, provider, {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        values: body.values && typeof body.values === 'object' ? body.values : undefined,
        monthlyCap: body.monthlyCap,
        notes: body.notes,
      })
      const updated = await lbWorkspaces().update({
        where: { id: workspaceId },
        data: { integrations: next as any },
      })
      // Las claves no vuelven: solo su cola y de dónde salen.
      return res.status(200).json({
        ok: true,
        providers: describeIntegrations(workspaceIntegrations(updated), await platformReadiness()),
      })
    }

    // ── Fuentes de datos abiertas ──
    if (op === 'data-save' || op === 'data-delete') {
      const check = await guard(req, workspaceId, 'data.manage')
      if (!check.ok) return denied(res, check)

      if (op === 'data-delete') {
        const id = text(body.id, 40)
        const source = await lbDataSources().findUnique({ where: { id } })
        if (!source || source.workspaceId !== workspaceId) {
          return res.status(404).json({ ok: false, error: 'Fuente no encontrada' })
        }
        await lbDataSources().delete({ where: { id } })
        return res.status(200).json({ ok: true })
      }

      const id = text(body.id, 40)
      const name = text(body.name, 160)
      if (!name) return res.status(400).json({ ok: false, error: 'La fuente necesita un nombre' })
      const provider = PROVIDERS.includes(String(body.provider)) ? String(body.provider) : 'GENERIC'
      const rawConfig = (body.config && typeof body.config === 'object' ? body.config : {}) as Record<string, unknown>
      const config = {
        endpoint: text(rawConfig.endpoint, 1000),
        format: ['json', 'csv', 'xml'].includes(String(rawConfig.format)) ? String(rawConfig.format) : 'json',
        apiKey: text(rawConfig.apiKey, 400),
        query: text(rawConfig.query, 1000),
      }
      const data = { workspaceId, name, provider, config: config as any, notes: text(body.notes, 1000) || null, active: body.active !== false }

      if (id) {
        const source = await lbDataSources().findUnique({ where: { id } })
        if (!source || source.workspaceId !== workspaceId) {
          return res.status(404).json({ ok: false, error: 'Fuente no encontrada' })
        }
        const updated = await lbDataSources().update({ where: { id }, data })
        return res.status(200).json({ ok: true, dataSource: updated })
      }
      const created = await lbDataSources().create({ data })
      return res.status(200).json({ ok: true, dataSource: created })
    }

    return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })
  } catch (error: any) {
    console.error('api/learning/workspaces error', error)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
