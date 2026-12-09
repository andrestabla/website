/**
 * Learning Builder · recursos de la metabiblioteca.
 *
 * Un solo endpoint con operaciones (op), igual que el Cotizador: el builder
 * guarda a menudo y así comparte una conexión y un control de permiso. Cada
 * operación declara qué capacidad exige, y la capacidad la resuelve el rol del
 * usuario en el workspace del recurso.
 *
 * El invitado solo llega a la biblioteca y a los recursos publicados; nada de
 * lo que no puede hacer llega siquiera a ejecutarse.
 */
import { denied, guard, lbSessionState, requireModule, visibleWorkspaces } from '../_lib/lb-auth.js'
import {
  lbComments, lbFiles, lbFolders, lbPlannings, lbResources, lbVersions, lbWorkspaces, loadResource, newPublicId, newReviewToken, newShareCode,
  snapshot, summarize, usersByIds, publishedContentOf, withPublishedContent } from '../_lib/lb-store.js'
import { resourceFolder, workspaceBucket } from '../_lib/lb-storage.js'
import { lbDeliveries, liveVersion, pkgPrefix } from '../_lib/lb-delivery.js'
import { ensureStage, lbStageDocs, lbStages, removeStageFiles } from '../_lib/lb-stages.js'
import { flowState } from '../../src/learning/lib/flow.js'
import crypto from 'node:crypto'
import { newsFor, resourceActivity } from '../_lib/lb-activity.js'

/**
 * La huella del contenido tal como está guardado. Quien edita la recibe al
 * abrir y la devuelve al guardar: si ya no coincide, alguien más guardó entre
 * medias y no se pisa su trabajo en silencio. Se usa una huella y no la fecha
 * de la fila porque esa fecha también cambia con cada lectura pública.
 */
function revOf(value: unknown): string {
  // Con las claves ordenadas: la base de datos no garantiza devolverlas en el
  // orden en que se guardaron, y el mismo contenido debe dar la misma huella.
  const canonical = (node: unknown): unknown =>
    Array.isArray(node) ? node.map(canonical)
    : node && typeof node === 'object'
      ? Object.fromEntries(Object.keys(node as object).sort().map((key) => [key, canonical((node as any)[key])]))
      : node
  return crypto.createHash('sha1').update(JSON.stringify(canonical(value ?? null))).digest('base64url').slice(0, 16)
}
import { stageOfAnchor, isStageStatus, stageKeyOfRow } from '../../src/learning/lib/stages.js'
import {
  deliveryIssues, sanitizeResourceContent, scaffoldResourceContent, validateResourceContent,
} from '../../src/learning/lib/content.js'
import { sanitizeFinal } from '../../src/learning/lib/final.js'
import { familyOf } from '../../src/learning/lib/content.js'
import { sanitizeDirectives } from '../../src/learning/lib/directives.js'
import { can, canEditStage } from '../../src/learning/lib/roles.js'
import { resourceCodeFor, takenResourceCodes } from '../_lib/lb-codes.js'
import {
  LB_RESOURCE_KIND_SPECS, LB_SHARE_MODES, LB_STATUSES, canCreateKind, isResourceKind, type LbShareMode,
} from '../../src/learning/lib/resources.js'

import { planningProgress, sanitizePlanning } from '../../src/learning/lib/planning.js'
import { planningContextFor } from '../_lib/lb-planning.js'
import { notifyPrefsOf, saveNotifyPrefs } from '../_lib/lb-notify-prefs.js'

type VercelRequest = any
type VercelResponse = any

/** Se compone la forma Unicode antes de guardar; ver `str` en lib/common.ts. */
function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.normalize('NFC').trim().slice(0, max) : ''
}

function tags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const clean = value.map((tag) => text(tag, 40)).filter(Boolean)
  return [...new Set(clean)].slice(0, 12)
}

/** Días que un recurso eliminado espera en la papelera antes de borrarse del todo. */
const TRASH_DAYS = 30

/**
 * Borrado definitivo: sus archivos del almacenamiento y luego el registro.
 * Los archivos —paquete importado en todas sus versiones, locuciones,
 * fotogramas— no los borra la base: si falla el almacenamiento se avisa, pero
 * no se deja el registro a medias, que es lo que dejaría huérfano lo demás.
 */
async function purgeResource(resource: any, workspace: any): Promise<{ orphans: number }> {
  const files = await lbFiles().findMany({ where: { resourceId: resource.id }, select: { path: true, version: true } })
  let orphans = 0
  if (files.length) {
    try {
      const bucket = await workspaceBucket(workspace)
      const folder = resourceFolder(workspace.code, resource.code)
      const removed = await bucket.remove(files.map((file: any) => `${pkgPrefix(folder, file.version || 1)}/${file.path}`))
      orphans = files.length - removed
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const op = String(body.op || '')

  try {
    // ── Metabiblioteca ──
    if (op === 'library') {
      const { session, allowed } = await lbSessionState(req)
      if (!session) return res.status(401).json({ ok: false, error: 'Unauthenticated' })
      if (!allowed) return res.status(403).json({ ok: false, error: 'Sin acceso a Learning Builder' })

      const visible = await visibleWorkspaces(session)
      // La biblioteca se pide por id o por el código raíz, que es lo que va en la URL.
      const wantedId = text(body.workspaceId, 40)
      const wantedCode = text(body.workspaceCode, 40).toUpperCase()
      const wanted = wantedId || wantedCode
      const scope = wanted
        ? visible.filter((entry) => entry.workspace.id === wantedId || entry.workspace.code === wantedCode)
        : visible
      if (wanted && !scope.length) return res.status(403).json({ ok: false, error: 'No perteneces a este workspace' })
      if (!scope.length) return res.status(200).json({ ok: true, resources: [] })

      const roleByWorkspace = new Map(scope.map((entry) => [entry.workspace.id, entry.role]))
      const rows = await lbResources().findMany({
        // Lo que está en la papelera no se lista: vive en su propia vista.
        where: { workspaceId: { in: scope.map((entry) => entry.workspace.id) }, deletedAt: null },
        orderBy: { updatedAt: 'desc' },
        include: { workspace: true },
        take: 400,
      })

      // El invitado solo ve lo publicado: la biblioteca no es una ventana al
      // taller. El auditor sí ve los borradores, que es cuando revisar sirve.
      const visibleRows = rows.filter(
        (row: any) => roleByWorkspace.get(row.workspaceId) !== 'GUEST' || row.status === 'PUBLISHED'
      )

      // Hilos de revisión sin atender, para que salten a la vista en la lista.
      const openThreads = await lbComments()
        .groupBy({
          by: ['resourceId'],
          where: { resourceId: { in: visibleRows.map((row: any) => row.id) }, parentId: null, status: 'OPEN' },
          _count: { _all: true },
        })
        .catch(() => [])
      const openBy = new Map<string, number>((openThreads as any[]).map((row) => [row.resourceId, row._count?._all || 0]))

      // En qué va cada etapa, para decir en la tarjeta dónde está el recurso.
      const stageRows = await lbStages()
        .findMany({ where: { resourceId: { in: visibleRows.map((row: any) => row.id) } }, select: { resourceId: true, stage: true, status: true, statusAt: true } })
        .catch(() => [])
      const progressBy = new Map<string, Record<string, string>>()
      const sinceBy = new Map<string, Record<string, Date>>()
      for (const row of stageRows as any[]) {
        const key = stageKeyOfRow(row.stage)
        if (!key || !isStageStatus(row.status)) continue
        progressBy.set(row.resourceId, { ...(progressBy.get(row.resourceId) || {}), [key]: row.status })
        // Desde cuándo está cada etapa como está: el tablero dice cuánto lleva detenido un recurso.
        if (row.statusAt) sinceBy.set(row.resourceId, { ...(sinceBy.get(row.resourceId) || {}), [key]: row.statusAt })
      }

      const resources = visibleRows.map((row: any) => ({
        ...summarize(row),
        role: roleByWorkspace.get(row.workspaceId),
        openComments: openBy.get(row.id) || 0,
        progress: progressBy.get(row.id) || {},
        progressAt: sinceBy.get(row.id) || {},
      }))

      // Las carpetas solo tienen sentido dentro de un workspace concreto.
      const folders = scope.length === 1
        ? await lbFolders()
            .findMany({ where: { workspaceId: scope[0].workspace.id }, select: { id: true, parentId: true, name: true, type: true } })
            .catch(() => [])
        : []
      // Cuánto tiene escrita la planeación de cada programa o curso, para
      // decirlo en su tarjeta sin abrirla.
      if (folders.length) {
        const plannings = await lbPlannings()
          .findMany({ where: { workspaceId: scope[0].workspace.id }, select: { folderId: true, data: true } })
          .catch(() => [])
        const progressBy = new Map<string, { filled: number; total: number }>(
          (plannings as any[]).map((row) => [row.folderId, planningProgress(sanitizePlanning(row.data))])
        )
        for (const folder of folders as any[]) folder.planning = progressBy.get(folder.id) || null
      }

      return res.status(200).json({ ok: true, resources, folders })
    }

    // ── Novedades: lo que hicieron otros y le atañe a quien entra ──
    if (op === 'news') {
      const { session, allowed } = await lbSessionState(req)
      if (!session) return res.status(401).json({ ok: false, error: 'Unauthenticated' })
      if (!allowed) return res.status(403).json({ ok: false, error: 'Sin acceso a Learning Builder' })
      const visible = (await visibleWorkspaces(session)).filter((entry) => entry.workspace.active !== false)
      const events = await newsFor({
        userId: session.userId,
        userName: session.displayName || session.username || '',
        roles: new Map(visible.map((entry) => [entry.workspace.id, entry.role])),
      })
      return res.status(200).json({ ok: true, events })
    }

    // ── Avisos por correo: qué apagó quien entra ──
    if (op === 'notify-get' || op === 'notify-save') {
      const { session, allowed } = await lbSessionState(req)
      if (!session) return res.status(401).json({ ok: false, error: 'Unauthenticated' })
      if (!allowed) return res.status(403).json({ ok: false, error: 'Sin acceso a Learning Builder' })
      const prefs = op === 'notify-save' ? await saveNotifyPrefs(session.userId, body.off) : await notifyPrefsOf(session.userId)
      if (op === 'notify-save' && !prefs.ready) return res.status(400).json({ ok: false, error: 'Las preferencias todavía no se pueden guardar: falta activarlas en la base de datos.' })
      return res.status(200).json({ ok: true, ...prefs })
    }

    // ── La bandeja: lo que espera a quien entra, en todos sus workspaces ──
    if (op === 'inbox') {
      const { session, allowed } = await lbSessionState(req)
      if (!session) return res.status(401).json({ ok: false, error: 'Unauthenticated' })
      if (!allowed) return res.status(403).json({ ok: false, error: 'Sin acceso a Learning Builder' })

      const visible = (await visibleWorkspaces(session)).filter((entry) => entry.workspace.active !== false && entry.role !== 'GUEST')
      if (!visible.length) return res.status(200).json({ ok: true, items: [] })
      const roleByWorkspace = new Map(visible.map((entry) => [entry.workspace.id, entry.role]))

      // Solo los recursos que llevan flujo de etapas: los de antes no tienen turno de nadie.
      const stageRows: any[] = await lbStages()
        .findMany({
          where: { resource: { workspaceId: { in: [...roleByWorkspace.keys()] }, deletedAt: null, status: { not: 'ARCHIVED' } } },
          select: { resourceId: true, stage: true, status: true, statusAt: true },
        })
        .catch(() => [])
      const progressBy = new Map<string, Record<string, any>>()
      const sinceBy = new Map<string, Record<string, Date | null>>()
      for (const row of stageRows) {
        const key = stageKeyOfRow(row.stage)
        if (!key || !isStageStatus(row.status)) continue
        progressBy.set(row.resourceId, { ...(progressBy.get(row.resourceId) || {}), [key]: row.status })
        sinceBy.set(row.resourceId, { ...(sinceBy.get(row.resourceId) || {}), [key]: row.statusAt })
      }

      const rows: any[] = await lbResources().findMany({
        where: { id: { in: [...progressBy.keys()] } },
        include: { workspace: true },
      })
      const waiting = rows
        .map((row) => ({ row, role: roleByWorkspace.get(row.workspaceId) || null, flow: flowState(roleByWorkspace.get(row.workspaceId), progressBy.get(row.id)) }))
        .filter((entry) => entry.flow.turn !== null)

      const openThreads = waiting.length
        ? await lbComments()
            .groupBy({ by: ['resourceId'], where: { resourceId: { in: waiting.map((entry) => entry.row.id) }, parentId: null, status: 'OPEN' }, _count: { _all: true } })
            .catch(() => [])
        : []
      const openBy = new Map<string, number>((openThreads as any[]).map((row) => [row.resourceId, row._count?._all || 0]))

      const order = { approve: 0, write: 1, review: 2, waiting: 3 } as const
      const items = waiting
        .map(({ row, role, flow }) => ({
          id: row.id,
          code: row.code,
          clientCode: row.clientCode || null,
          title: row.title,
          kind: row.kind,
          course: row.course || null,
          workspaceCode: row.workspace?.code || '',
          workspaceName: row.workspace?.name || '',
          role,
          stage: flow.stage,
          status: flow.status,
          turn: flow.turn,
          // Desde cuándo está así; si nadie tocó el estado, desde su última edición.
          since: sinceBy.get(row.id)?.[flow.stage] || row.updatedAt,
          openComments: openBy.get(row.id) || 0,
        }))
        // Primero lo que solo esta persona puede destrabar; dentro de cada grupo, lo que más lleva esperando.
        .sort((a, b) => order[a.turn!] - order[b.turn!] || new Date(a.since).getTime() - new Date(b.since).getTime())
        .slice(0, 200)

      // Los hilos de comentarios que alguien le asignó: también son trabajo suyo,
      // esté o no en una etapa que escribe.
      const assignedRows: any[] = await lbComments()
        .findMany({
          where: { parentId: null, status: 'OPEN', target: { path: ['assignee'], equals: session.userId }, resource: { workspaceId: { in: [...roleByWorkspace.keys()] }, deletedAt: null } },
          select: { resourceId: true, createdAt: true, anchor: true },
          orderBy: { createdAt: 'asc' },
          take: 200,
        })
        .catch(() => [])
      const assignedBy = new Map<string, { count: number; since: Date; anchor: string }>()
      for (const row of assignedRows) {
        const entry = assignedBy.get(row.resourceId)
        if (entry) entry.count += 1
        else assignedBy.set(row.resourceId, { count: 1, since: row.createdAt, anchor: row.anchor })
      }
      const assignedResources: any[] = assignedBy.size
        ? await lbResources().findMany({ where: { id: { in: [...assignedBy.keys()] } }, include: { workspace: true } })
        : []
      const assigned = assignedResources.map((row) => {
        const entry = assignedBy.get(row.id)!
        const docStage = stageOfAnchor(entry.anchor)
        return {
          id: row.id,
          code: row.code,
          clientCode: row.clientCode || null,
          title: row.title,
          kind: row.kind,
          course: row.course || null,
          workspaceCode: row.workspace?.code || '',
          workspaceName: row.workspace?.name || '',
          role: roleByWorkspace.get(row.workspaceId) || null,
          stage: docStage === 'TEXTO' ? 'texto' : docStage === 'GUION' ? 'guion' : 'producido',
          status: 'EN_CURSO',
          turn: 'assigned',
          since: entry.since,
          openComments: entry.count,
        }
      })
      return res.status(200).json({ ok: true, items: [...assigned, ...items] })
    }

    if (op === 'create') {
      const workspaceId = text(body.workspaceId, 40)
      const check = await guard(req, workspaceId, 'resource.create')
      if (!check.ok) return denied(res, check)

      const kind = isResourceKind(body.kind) ? body.kind : 'OVA'
      const spec = LB_RESOURCE_KIND_SPECS[kind]
      if (!canCreateKind(spec)) {
        return res.status(400).json({ ok: false, error: `${spec.label}: ${spec.pending || 'todavía no está disponible'}` })
      }

      const workspace = await lbWorkspaces().findUnique({ where: { id: workspaceId } })
      if (!workspace?.active) return res.status(400).json({ ok: false, error: 'El workspace está desactivado' })

      const directives = sanitizeDirectives(workspace.directives)
      const title = text(body.title, 200) || 'Recurso sin título'
      // Se crea en la carpeta que se está viendo, si es de este workspace.
      const folderId = text(body.folderId, 40)
      const folder = folderId ? await lbFolders().findUnique({ where: { id: folderId } }) : null
      const created = await lbResources().create({
        data: {
          publicId: newPublicId(),
          code: resourceCodeFor(workspace.code, kind, await takenResourceCodes(lbResources(), workspaceId)),
          workspaceId,
          folderId: folder?.workspaceId === workspaceId ? folder.id : null,
          ownerId: check.session.userId,
          kind,
          title,
          subtitle: text(body.subtitle, 300) || null,
          course: text(body.course, 200) || null,
          unit: text(body.unit, 200) || null,
          tags: tags(body.tags),
          content: scaffoldResourceContent(kind, directives, title) as any,
        },
        include: { workspace: true },
      })
      // El recurso nace dentro del flujo, en el Guion: así aparece en la bandeja
      // de quien lo escribe sin esperar a que alguien toque una etapa. La pieza
      // importada es la excepción: llega ya producida.
      if (familyOf(kind) !== 'mirror') await ensureStage(created.id, 'GUION').catch(() => undefined)
      return res.status(200).json({ ok: true, resource: summarize(created) })
    }

    // ── Papelera del workspace: verla y vaciarla ──
    if (op === 'trash' || op === 'empty-trash') {
      const workspaceId = text(body.workspaceId, 40)
      const check = await guard(req, workspaceId, 'resource.delete')
      if (!check.ok) return denied(res, check)
      const workspace = await lbWorkspaces().findUnique({ where: { id: workspaceId } })
      if (!workspace) return res.status(404).json({ ok: false, error: 'Workspace no encontrado' })

      // Lo que lleva más de TRASH_DAYS en la papelera se borra de verdad, poco
      // a poco, cada vez que alguien la abre: así no hace falta una tarea aparte.
      const expired = await lbResources().findMany({
        where: { workspaceId, deletedAt: { lt: new Date(Date.now() - TRASH_DAYS * 86_400_000) } },
        take: op === 'empty-trash' ? 0 : 5,
      })
      for (const row of expired) await purgeResource(row, workspace)

      if (op === 'empty-trash') {
        const rows = await lbResources().findMany({ where: { workspaceId, deletedAt: { not: null } } })
        let warnings = 0
        for (const row of rows) warnings += (await purgeResource(row, workspace)).orphans
        return res.status(200).json({
          ok: true,
          purged: rows.length,
          warning: warnings ? `Quedaron ${warnings} archivo(s) en el almacenamiento: bórralos a mano si hace falta.` : null,
        })
      }

      const rows = await lbResources().findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: 'desc' },
        include: { workspace: true },
      })
      const who = await usersByIds(rows.map((row: any) => row.deletedById).filter(Boolean))
      return res.status(200).json({
        ok: true,
        days: TRASH_DAYS,
        resources: rows.map((row: any) => ({
          ...summarize(row),
          deletedAt: row.deletedAt,
          deletedByName: row.deletedById ? who.get(row.deletedById)?.displayName || null : null,
          purgeAt: new Date(new Date(row.deletedAt).getTime() + TRASH_DAYS * 86_400_000).toISOString(),
        })),
      })
    }

    // ── A partir de aquí todo cuelga de un recurso concreto ──
    const gate = await requireModule(req)
    if (!gate.ok) return denied(res, gate)

    // El recurso llega por id (llamadas internas) o por su código legible, que
    // es lo que viaja en la URL del builder.
    let resourceId = text(body.resourceId, 40)
    const wantedCode = text(body.code, 60).toUpperCase()
    if (!resourceId && wantedCode) {
      const found = await lbResources().findUnique({ where: { code: wantedCode }, select: { id: true } })
      resourceId = found?.id || ''
      if (!resourceId) return res.status(404).json({ ok: false, error: 'Recurso no encontrado' })
    }
    if (!resourceId) return res.status(400).json({ ok: false, error: 'Falta el recurso' })
    // Restaurar y eliminar definitivamente son las únicas que ven la papelera.
    const fromTrash = op === 'untrash' || op === 'purge'
    const loaded = await loadResource(resourceId, { includeTrashed: fromTrash })
    if (!loaded) return res.status(404).json({ ok: false, error: 'Recurso no encontrado' })
    const { resource, workspace, directives, content, final } = loaded
    if (fromTrash && !resource.deletedAt) {
      return res.status(400).json({ ok: false, error: 'Ese recurso no está en la papelera' })
    }

    const capability =
      op === 'get' ? 'resource.view'
      : op === 'versions' || op === 'deliveries' || op === 'rev' || op === 'activity' ? 'resource.view'
      : op === 'delete' || op === 'untrash' || op === 'purge' ? 'resource.delete'
      : op === 'publish' || op === 'unpublish' || op === 'republish' || op === 'archive' ? 'resource.publish'
      : op === 'share' || op === 'review' ? 'resource.share'
      : op === 'duplicate' ? 'resource.create'
      : 'resource.edit'
    const check = await guard(req, resource.workspaceId, capability as any, gate.session)
    if (!check.ok) return denied(res, check)

    // El invitado tiene 'resource.view', pero solo sobre lo ya publicado.
    if (check.role === 'GUEST' && resource.status !== 'PUBLISHED') {
      return res.status(403).json({ ok: false, error: 'Este recurso todavía no está publicado' })
    }

    if (op === 'get') {
      return res.status(200).json({
        ok: true,
        resource: { ...summarize(resource), content, final, createdAt: resource.createdAt },
        contentRev: revOf(content),
        pendingPublish: resource.status === 'PUBLISHED' && publishedContentOf(resource) !== undefined,
        workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug, kind: workspace.kind },
        directives,
        role: check.role,
        issues: validateResourceContent(resource.kind, content, directives),
        shareCode: can(check.role, 'resource.share') || can(check.role, 'share.view') ? resource.shareCode : null,
        // Quien comparte gobierna el enlace; quien comenta lo recibe, una vez abierto, para señalar sobre la pieza.
        reviewToken: can(check.role, 'resource.share') || (resource.reviewEnabled && can(check.role, 'share.view')) || (resource.reviewEnabled && can(check.role, 'comment.create')) ? resource.reviewToken : null,
        // De qué curso y programa parte: lo dice el builder y lo usa la IA.
        planning: (await planningContextFor(resource.workspaceId, resource.folderId).catch(() => []))
          .map((row) => ({ folderId: row.folderId, name: row.name, type: row.type })),
      })
    }

    // El contenido y la pieza producida son de la etapa «Recurso producido»:
    // los escriben el gestor y el diseñador gráfico (src/learning/lib/roles.ts).
    const touchesProduced = op === 'restore' || op === 'revert-published' || (op === 'update' && (body.content !== undefined || body.final !== undefined))
    if (touchesProduced && !canEditStage(check.role, 'producido')) {
      return res.status(403).json({ ok: false, error: 'El recurso producido lo editan el gestor y el diseñador gráfico' })
    }

    // Lo mínimo para saber, sin recargar, si el contenido cambió por debajo.
    if (op === 'rev') {
      return res.status(200).json({
        ok: true, contentRev: revOf(content), status: resource.status,
        pendingPublish: resource.status === 'PUBLISHED' && publishedContentOf(resource) !== undefined,
      })
    }

    // El historial del recurso: lo que dejó rastro, de lo más reciente a lo primero.
    if (op === 'activity') {
      if (!can(check.role, 'comment.view')) return res.status(403).json({ ok: false, error: 'Tu rol no ve el historial del recurso' })
      return res.status(200).json({ ok: true, events: await resourceActivity(resourceId) })
    }

    if (op === 'update') {
      // Si quien guarda partió de un contenido que ya no es el guardado, otra
      // persona guardó entre medias: se le dice, en vez de pisar lo de ella.
      // Devolver exactamente lo que ya está guardado no pisa nada: pasa cuando
      // el propio servidor escribió (una locución) y el editor lo adopta.
      if (
        body.content !== undefined && typeof body.baseContentRev === 'string' && body.baseContentRev &&
        body.baseContentRev !== revOf(content) &&
        revOf(sanitizeResourceContent(resource.kind, body.content, directives)) !== revOf(content)
      ) {
        return res.status(409).json({
          ok: false,
          conflict: true,
          error: 'Otra persona guardó cambios en este recurso mientras editabas. Recarga para verlos; lo último que escribiste no se guardó.',
        })
      }
      const data: Record<string, unknown> = {}
      if (typeof body.title === 'string') data.title = text(body.title, 200) || 'Recurso sin título'
      if (typeof body.subtitle === 'string') data.subtitle = text(body.subtitle, 300) || null
      if (typeof body.course === 'string') data.course = text(body.course, 200) || null
      if (typeof body.unit === 'string') data.unit = text(body.unit, 200) || null
      if (Array.isArray(body.tags)) data.tags = tags(body.tags)
      if (typeof body.status === 'string' && LB_STATUSES.includes(body.status as never) && body.status !== 'PUBLISHED' && can(check.role, 'resource.publish')) {
        data.status = body.status
      }

      // La pieza final se guarda aparte del guion: editar un texto sobre el
      // original no toca el guion, y reescribir el guion no toca el original.
      // Lo apartado como «lo publicado» viaja en el mismo campo: no se pierde al guardar la pieza.
      let kept = publishedContentOf(resource)
      if (body.final !== undefined) {
        data.assets = withPublishedContent(sanitizeFinal(body.final) ?? {}, kept) as any
      }

      let nextContent = content
      if (body.content !== undefined) {
        nextContent = sanitizeResourceContent(resource.kind, body.content, directives)
        data.content = nextContent as any
        // Primer cambio sobre un recurso publicado: se aparta lo que estaba
        // publicado, y el enlace lo sigue enseñando hasta que se actualice.
        if (resource.status === 'PUBLISHED' && kept === undefined && revOf(nextContent) !== revOf(content)) {
          kept = content
          data.assets = withPublishedContent(data.assets ?? resource.assets, kept) as any
        }
        // Una instantánea por sesión de trabajo, no por pulsación: solo si la
        // última tiene más de diez minutos.
        const last = await lbVersions().findFirst({ where: { resourceId }, orderBy: { createdAt: 'desc' } })
        if (!last || Date.now() - new Date(last.createdAt).getTime() > 10 * 60 * 1000) {
          await snapshot(resourceId, content, 'manual', check.session.userId)
        }
      }

      const updated = await lbResources().update({ where: { id: resourceId }, data, include: { workspace: true } })
      return res.status(200).json({
        ok: true,
        resource: summarize(updated),
        issues: validateResourceContent(resource.kind, nextContent, directives),
        // La huella de lo que quedó guardado, leído de vuelta: es de la que parte el siguiente guardado.
        contentRev: revOf(sanitizeResourceContent(resource.kind, updated.content, directives)),
        pendingPublish: updated.status === 'PUBLISHED' && publishedContentOf(updated) !== undefined,
      })
    }

    // Llevar al enlace público los cambios hechos desde que se publicó.
    if (op === 'republish') {
      if (resource.status !== 'PUBLISHED') return res.status(400).json({ ok: false, error: 'Este recurso no está publicado' })
      const issues = deliveryIssues(resource.kind, content, final, directives)
      if (issues.some((issue) => issue.level === 'error')) {
        return res.status(400).json({ ok: false, error: 'El recurso no cumple las directivas del workspace', issues })
      }
      await snapshot(resourceId, content, 'publish', check.session.userId)
      const updated = await lbResources().update({
        where: { id: resourceId },
        data: { assets: withPublishedContent(resource.assets, undefined) as any },
        include: { workspace: true },
      })
      return res.status(200).json({ ok: true, resource: summarize(updated), issues, pendingPublish: false })
    }

    // Descartar lo hecho desde que se publicó: el contenido vuelve a ser el publicado.
    if (op === 'revert-published') {
      const published = publishedContentOf(resource)
      if (resource.status !== 'PUBLISHED' || published === undefined) {
        return res.status(400).json({ ok: false, error: 'No hay cambios sin publicar que descartar' })
      }
      await snapshot(resourceId, content, 'restore', check.session.userId, 'Antes de descartar los cambios sin publicar')
      const restored = sanitizeResourceContent(resource.kind, published, directives)
      await lbResources().update({
        where: { id: resourceId },
        data: { content: restored as any, assets: withPublishedContent(resource.assets, undefined) as any },
      })
      return res.status(200).json({
        ok: true,
        content: restored,
        issues: validateResourceContent(resource.kind, restored, directives),
        contentRev: revOf(restored),
        pendingPublish: false,
      })
    }

    if (op === 'validate') {
      const candidate = body.content === undefined ? content : sanitizeResourceContent(resource.kind, body.content, directives)
      return res.status(200).json({ ok: true, issues: validateResourceContent(resource.kind, candidate, directives) })
    }

    if (op === 'publish') {
      const issues = deliveryIssues(resource.kind, content, final, directives)
      const errors = issues.filter((issue) => issue.level === 'error')
      if (errors.length) {
        return res.status(400).json({ ok: false, error: 'El recurso no cumple las directivas del workspace', issues })
      }
      await snapshot(resourceId, content, 'publish', check.session.userId)
      const updated = await lbResources().update({
        where: { id: resourceId },
        // Publicar publica lo que hay: no queda nada apartado de una publicación anterior.
        data: { status: 'PUBLISHED', publishedAt: resource.publishedAt || new Date(), assets: withPublishedContent(resource.assets, undefined) as any },
        include: { workspace: true },
      })
      return res.status(200).json({ ok: true, resource: summarize(updated), issues })
    }

    if (op === 'unpublish') {
      const updated = await lbResources().update({
        where: { id: resourceId },
        data: { status: 'DRAFT', shareMode: 'OFF', assets: withPublishedContent(resource.assets, undefined) as any },
        include: { workspace: true },
      })
      return res.status(200).json({ ok: true, resource: summarize(updated) })
    }

    if (op === 'archive') {
      const updated = await lbResources().update({
        where: { id: resourceId },
        data: { status: resource.status === 'ARCHIVED' ? 'DRAFT' : 'ARCHIVED', shareMode: 'OFF' },
        include: { workspace: true },
      })
      return res.status(200).json({ ok: true, resource: summarize(updated) })
    }

    if (op === 'share') {
      const mode = (LB_SHARE_MODES.includes(body.mode) ? body.mode : 'OFF') as LbShareMode
      if (mode !== 'OFF' && !directives.exports.publicLink) {
        return res.status(403).json({ ok: false, error: 'Las directivas de este workspace no habilitan el enlace público' })
      }
      if (mode !== 'OFF' && resource.status !== 'PUBLISHED') {
        return res.status(400).json({ ok: false, error: 'Publica el recurso antes de compartirlo' })
      }
      const embed = body.embedEnabled === true && directives.exports.embed && mode !== 'OFF'
      // El código se renueva al pedirlo o al pasar a modo protegido sin tener uno.
      const shareCode =
        mode === 'CODE' ? (body.rotateCode === true || !resource.shareCode ? newShareCode() : resource.shareCode) : null

      const updated = await lbResources().update({
        where: { id: resourceId },
        data: { shareMode: mode, shareCode, embedEnabled: embed },
        include: { workspace: true },
      })
      return res.status(200).json({ ok: true, resource: summarize(updated), shareCode })
    }

    // Revisión externa: independiente del enlace público y de la publicación.
    if (op === 'review') {
      if (resource.status === 'ARCHIVED') {
        return res.status(400).json({ ok: false, error: 'Un recurso archivado no se pone en revisión' })
      }
      const enabled = body.enabled === true
      const reviewToken = body.rotate === true || !resource.reviewToken ? newReviewToken() : resource.reviewToken
      const updated = await lbResources().update({
        where: { id: resourceId },
        data: { reviewEnabled: enabled, reviewToken },
        include: { workspace: true },
      })
      return res.status(200).json({ ok: true, resource: summarize(updated), reviewToken })
    }

    if (op === 'duplicate') {
      const created = await lbResources().create({
        data: {
          publicId: newPublicId(),
          code: resourceCodeFor(
            workspace.code,
            resource.kind,
            await takenResourceCodes(lbResources(), resource.workspaceId)
          ),
          workspaceId: resource.workspaceId,
          folderId: resource.folderId || null,
          ownerId: check.session.userId,
          kind: resource.kind,
          title: `${resource.title} (copia)`.slice(0, 200),
          subtitle: resource.subtitle,
          course: resource.course,
          unit: resource.unit,
          tags: Array.isArray(resource.tags) ? resource.tags : [],
          content: content as any,
        },
        include: { workspace: true },
      })
      return res.status(200).json({ ok: true, resource: summarize(created) })
    }

    // Eliminar manda a la papelera: se puede restaurar durante TRASH_DAYS días.
    if (op === 'delete') {
      await lbResources().update({
        where: { id: resourceId },
        data: { deletedAt: new Date(), deletedById: check.session.userId },
      })
      return res.status(200).json({ ok: true, days: TRASH_DAYS })
    }

    // Sacar de la papelera. («restore» es otra cosa: volver a una versión del guion.)
    if (op === 'untrash') {
      const restored = await lbResources().update({
        where: { id: resourceId },
        data: { deletedAt: null, deletedById: null },
        include: { workspace: true },
      })
      return res.status(200).json({ ok: true, resource: summarize(restored) })
    }

    if (op === 'purge') {
      const { orphans } = await purgeResource(resource, workspace)
      return res.status(200).json({
        ok: true,
        warning: orphans
          ? `Quedaron ${orphans} archivo(s) en el almacenamiento: bórralos a mano si hace falta.`
          : null,
      })
    }

    // Versiones entregadas del paquete, con lo que la revisión dijo de cada una.
    if (op === 'deliveries') {
      const rows = await lbDeliveries().findMany({
        where: { resourceId },
        orderBy: { version: 'desc' },
        select: { id: true, version: true, fileName: true, bytes: true, files: true, notes: true, createdById: true, createdAt: true },
      })
      const counts = await lbComments().groupBy({
        by: ['version', 'status'],
        // Los hilos del texto plano y del guion llevan su propia numeración de versiones.
        where: { resourceId, parentId: null, NOT: { anchor: { startsWith: 'stage:' } } },
        _count: { _all: true },
      })
      const tally = (version: number, status: string) =>
        (counts as any[]).find((row) => row.version === version && row.status === status)?._count?._all || 0
      const authors = await usersByIds(rows.map((row: any) => row.createdById).filter(Boolean))
      return res.status(200).json({
        ok: true,
        live: liveVersion(resource),
        deliveries: rows.map((row: any) => ({
          ...row,
          createdByName: row.createdById ? authors.get(row.createdById)?.displayName || null : null,
          live: row.version === liveVersion(resource),
          comments: { open: tally(row.version, 'OPEN'), resolved: tally(row.version, 'RESOLVED') },
        })),
      })
    }

    if (op === 'versions') {
      const versions = await lbVersions().findMany({
        where: { resourceId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, reason: true, label: true, createdAt: true },
      })
      return res.status(200).json({ ok: true, versions })
    }

    if (op === 'restore') {
      const versionId = text(body.versionId, 40)
      const version = await lbVersions().findUnique({ where: { id: versionId } })
      if (!version || version.resourceId !== resourceId) {
        return res.status(404).json({ ok: false, error: 'Versión no encontrada' })
      }
      await snapshot(resourceId, content, 'restore', check.session.userId, 'Antes de restaurar')
      const restored = sanitizeResourceContent(resource.kind, version.content, directives)
      // Restaurar una versión también es editar: con el recurso publicado, se aparta lo publicado.
      const pin = resource.status === 'PUBLISHED' && publishedContentOf(resource) === undefined
      await lbResources().update({
        where: { id: resourceId },
        data: { content: restored as any, ...(pin ? { assets: withPublishedContent(resource.assets, content) as any } : {}) },
      })
      return res.status(200).json({
        ok: true,
        content: restored,
        issues: validateResourceContent(resource.kind, restored, directives),
        contentRev: revOf(sanitizeResourceContent(resource.kind, restored, directives)),
      })
    }

    return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })
  } catch (error: any) {
    console.error('api/learning/resources error', error)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
