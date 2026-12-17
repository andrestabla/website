/**
 * Cotizador — CRUD de cotizaciones (privado, requiere módulo COTIZADOR).
 *
 * op: list | get | create | update | publish | unpublish | archive | duplicate
 *     | recipients | add-recipient | remove-recipient
 *     | create-folder | rename-folder | delete-folder | move-to-folder
 */
import { prisma } from '../_lib/prisma.js'
import {
  quoteSessionState,
  newPublicId,
  newRecipientToken,
  computeTotals,
  manualInvestment,
  normalizeItems,
  itemsFromCatalog,
  loadCatalog,
  catalogMap,
  DEFAULT_DISCOUNT_SCALE,
  FLAT_DISCOUNT_SCALE,
  QUOTE_TEMPLATES,
  normalizeTemplate,
  normalizeLine,
  normalizeStage,
  defaultLineFor,
  type QuoteItem,
  type QuoteTemplateKey,
} from '../_lib/quotes.js'
import { applyFieldEdits } from '../_lib/quote-fields.js'
import { legacyToPages } from '../_lib/quote-legacy-pages.js'
import { sanitizePages } from '../_lib/quote-attachments.js'

/** Marca en QuoteTemplate.template de las plantillas de una sola página (banco propio). */
const PAGE_TPL = 'PAGINA'

type VercelRequest = any
type VercelResponse = any

const db = () => (prisma as any).quote
const recipientDb = () => (prisma as any).quoteRecipient
const eventDb = () => (prisma as any).quoteEvent
const versionDb = () => (prisma as any).quoteVersion
const templateDb = () => (prisma as any).quoteTemplate
const folderDb = () => (prisma as any).quoteFolder

/** Versiones que se conservan por cotización; las más antiguas se van borrando. */
const MAX_VERSIONS = 60

/**
 * Foto de la cotización ANTES de un cambio, para poder volver a ella. Se llama
 * desde el guardado del editor, la edición por referencia, la conversión a
 * páginas, la restauración y el turno de la IA (api/quotes/chat.ts).
 */
export async function snapshotQuote(quote: any, reason: string, userId?: string, label?: string) {
  try {
    await versionDb().create({
      data: { quoteId: quote.id, reason, label: label || null, title: quote.title, content: quote.content ?? {}, pricing: quote.pricing ?? {}, createdBy: userId || null },
    })
    const old = await versionDb().findMany({ where: { quoteId: quote.id }, orderBy: { createdAt: 'desc' }, skip: MAX_VERSIONS, select: { id: true } })
    if (old.length) await versionDb().deleteMany({ where: { id: { in: old.map((v: any) => v.id) } } })
  } catch (error) {
    // sin tabla de versiones aún: el cambio sigue adelante
    console.error('quotes/manage: no se pudo guardar la versión', error)
  }
}

const str = (v: unknown, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Documento por defecto: la IA lo va reescribiendo sección por sección. */
function emptyContent() {
  return {
    intro: '',
    diagnosis: { lede: '', fronts: [] as Array<{ title: string; body: string; needs: string }> },
    approach: '',
    scopeNote: '',
    timelineNote: '',
    assumptions: [] as string[],
    exclusions: [] as string[],
    service: { includedMonths: 12, renewalPrice: 8_000_000, exitPrice: 4_000_000 },
    signature: {
      name: 'Ana Milena Diazgranados',
      role: 'Directora de Relacionamiento · Algoritmo T',
      email: 'anadiazgranados@algoritmot.com',
      phone: '+57 300 659 0161',
    },
  }
}

/** Recalcula totales en el servidor y devuelve el registro listo para guardar. */
async function priced(items: QuoteItem[], scale: any, template: QuoteTemplateKey = 'SOLUCIONES') {
  const totals = computeTotals(items, {
    scale: Array.isArray(scale) && scale.length ? scale : undefined,
    minWeeks: QUOTE_TEMPLATES[template].minWeeks,
  })
  return {
    pricing: { items, totals },
    totalBase: totals.subtotal,
    totalFinal: totals.total,
    weeks: totals.weeks,
    moduleCount: totals.moduleCount,
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { session, allowed } = await quoteSessionState(req)
  if (!session) return res.status(401).json({ ok: false, error: 'Sesión requerida' })
  if (!allowed) return res.status(403).json({ ok: false, error: 'Sin acceso al Cotizador' })
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const userId = session.userId
  const isAdmin = session.role === 'SUPERADMIN' || session.role === 'ADMIN'

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})
    const op = str(body.op, 40)
    const quoteId = str(body.quoteId, 40)
    const publicId = str(body.publicId, 40)

    // Toda operación sobre una cotización valida propiedad (o rol admin).
    // Acepta el id interno (builder) o el publicId (editor sobre la vista pública).
    const own = async () => {
      if (!quoteId && !publicId) throw Object.assign(new Error('quoteId requerido'), { status: 400 })
      const quote = await db().findUnique({ where: quoteId ? { id: quoteId } : { publicId } })
      if (!quote) throw Object.assign(new Error('Cotización no encontrada'), { status: 404 })
      if (quote.ownerId !== userId && !isAdmin) {
        throw Object.assign(new Error('Esta cotización es de otro usuario'), { status: 403 })
      }
      return quote
    }

    // Carpetas a la vista: los administradores, todas; los demás, las que crearon
    // y las que contienen alguna cotización suya (se la pudo archivar un administrador).
    const visibleFolders = isAdmin ? {} : { OR: [{ ownerId: userId }, { quotes: { some: { ownerId: userId } } }] }
    /** Carpeta de destino que llega del cliente: '' = sin carpeta; un id que no está a la vista no se acepta. */
    const targetFolder = async (value: unknown): Promise<string | null> => {
      const id = str(value, 40)
      if (!id) return null
      const folder = await folderDb().findFirst({ where: { AND: [{ id }, visibleFolders] }, select: { id: true } })
      if (!folder) throw Object.assign(new Error('Carpeta no encontrada'), { status: 404 })
      return folder.id
    }

    /** Renombrar o eliminar una carpeta: quien la creó o un administrador. */
    const ownFolder = async (id: string) => {
      const folder = id ? await folderDb().findUnique({ where: { id } }) : null
      if (!folder) throw Object.assign(new Error('Carpeta no encontrada'), { status: 404 })
      if (folder.ownerId !== userId && !isAdmin) throw Object.assign(new Error('Esta carpeta es de otro usuario'), { status: 403 })
      return folder
    }

    if (op === 'list') {
      // Los administradores ven las cotizaciones de todo el equipo; los demás, las suyas.
      const where = isAdmin ? {} : { ownerId: userId }
      const quotes = await db().findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        take: 200,
        select: {
          id: true, publicId: true, status: true, template: true, line: true, stage: true, stageAt: true,
          clientName: true, sector: true, title: true,
          currency: true, totalFinal: true, weeks: true, moduleCount: true,
          publishedAt: true, createdAt: true, updatedAt: true, ownerId: true, folderId: true,
        },
      })
      // Una sola pasada por métricas y dueños para no hacer N+1.
      const ids = quotes.map((q: any) => q.id)
      const ownerIds = [...new Set(quotes.map((q: any) => q.ownerId))]
      const [views, owners, folders] = await Promise.all([
        ids.length
          ? eventDb().groupBy({ by: ['quoteId'], where: { quoteId: { in: ids }, type: 'view' }, _count: { _all: true } })
          : [],
        ownerIds.length
          ? (prisma as any).adminUser.findMany({ where: { id: { in: ownerIds } }, select: { id: true, displayName: true, username: true } })
          : [],
        folderDb().findMany({ where: visibleFolders, select: { id: true, name: true, ownerId: true, createdAt: true } }),
      ])
      const viewsBy = new Map(views.map((v: any) => [v.quoteId, v._count._all]))
      const ownerBy = new Map(owners.map((o: any) => [o.id, o.displayName || o.username]))
      return res.status(200).json({
        ok: true,
        quotes: quotes.map((q: any) => ({
          ...q,
          views: viewsBy.get(q.id) ?? 0,
          ownerName: ownerBy.get(q.ownerId) ?? null,
        })),
        folders: folders.map(({ ownerId, ...f }: any) => ({ ...f, canEdit: isAdmin || ownerId === userId })),
      })
    }

    // ── Carpetas del listado ──
    if (op === 'create-folder' || op === 'rename-folder') {
      const name = str(body.name, 80)
      if (!name) return res.status(400).json({ ok: false, error: 'Falta el nombre de la carpeta' })
      const id = op === 'rename-folder' ? str(body.folderId, 40) : ''
      if (op === 'rename-folder') await ownFolder(id)
      const same = await folderDb().findFirst({
        where: { AND: [visibleFolders, { name: { equals: name, mode: 'insensitive' } }, id ? { id: { not: id } } : {}] },
        select: { id: true },
      })
      if (same) return res.status(409).json({ ok: false, error: `Ya existe una carpeta llamada «${name}»` })
      const folder = id
        ? await folderDb().update({ where: { id }, data: { name } })
        : await folderDb().create({ data: { name, ownerId: userId } })
      return res.status(200).json({ ok: true, folder: { id: folder.id, name: folder.name, createdAt: folder.createdAt, canEdit: true } })
    }

    if (op === 'delete-folder') {
      const folder = await ownFolder(str(body.folderId, 40))
      // las cotizaciones quedan sin carpeta (ON DELETE SET NULL)
      await folderDb().delete({ where: { id: folder.id } })
      return res.status(200).json({ ok: true })
    }

    if (op === 'move-to-folder') {
      const ids: string[] = Array.isArray(body.quoteIds) ? [...new Set<string>(body.quoteIds.map((v: unknown) => str(v, 40)).filter(Boolean))].slice(0, 200) : []
      if (!ids.length) return res.status(400).json({ ok: false, error: 'Elige al menos una cotización' })
      const folderId = await targetFolder(body.folderId)
      const rows = await db().findMany({ where: { id: { in: ids } }, select: { id: true, ownerId: true } })
      if (rows.length !== ids.length) return res.status(404).json({ ok: false, error: 'Alguna cotización ya no existe. Recarga la lista.' })
      if (!isAdmin && rows.some((q: any) => q.ownerId !== userId)) return res.status(403).json({ ok: false, error: 'Alguna cotización es de otro usuario' })
      // SQL directo: ordenar en carpetas no es editar, y con updateMany Prisma
      // cambiaría updatedAt (orden por fecha y vencimiento de los borradores)
      await (prisma as any).$executeRaw`UPDATE "Quote" SET "folderId" = ${folderId} WHERE "id" = ANY(${ids})`
      return res.status(200).json({ ok: true, folderId, moved: ids.length })
    }

    if (op === 'get') {
      const quote = await own()
      const [recipients, messages, catalog, attachments] = await Promise.all([
        recipientDb().findMany({ where: { quoteId: quote.id }, orderBy: { createdAt: 'asc' } }),
        (prisma as any).quoteMessage.findMany({ where: { quoteId: quote.id }, orderBy: { createdAt: 'asc' }, take: 200 }),
        loadCatalog(normalizeTemplate(quote.template)),
        // adjuntos del chat, sin el Markdown (pesa; se pide aparte con attach/get)
        (prisma as any).quoteAttachment.findMany({
          where: { quoteId: quote.id },
          orderBy: { createdAt: 'asc' },
          select: { id: true, name: true, sourceFormat: true, charCount: true, converted: true, createdAt: true, updatedAt: true },
        }).catch(() => []),
      ])
      return res.status(200).json({ ok: true, quote, recipients, messages, catalog, attachments })
    }

    if (op === 'create') {
      const clientName = str(body.clientName, 160)
      if (!clientName) return res.status(400).json({ ok: false, error: 'Falta el nombre del cliente' })
      // línea de negocio (educativa / empresarial) y seguimiento inicial; la línea
      // se sugiere por plantilla cuando no viene explícita
      const lineOf = (template: unknown) => normalizeLine(body.line) ?? defaultLineFor(template)
      const stage = normalizeStage(body.stage)
      const folderId = await targetFolder(body.folderId)
      const tracking = (template: unknown) => ({ line: lineOf(template), stage, stageAt: stage ? new Date() : null, folderId })

      // Cotización-documento: una pieza diagramada aparte (HTML propio) que
      // igual vive en el sistema — URL pública con métricas, destinatarios,
      // estados. No usa catálogo ni módulos.
      if (body.documentUrl !== undefined) {
        const total = Math.max(0, Math.round(Number(body.total) || 0))
        const content = { ...emptyContent(), documentUrl: str(body.documentUrl, 500), modulesSelectable: false }
        const quote = await db().create({
          data: {
            publicId: newPublicId(),
            ownerId: userId,
            template: 'SOLUCIONES',
            ...tracking('SOLUCIONES'),
            clientName,
            clientContact: str(body.clientContact, 160) || null,
            clientEmail: str(body.clientEmail, 200) || null,
            sector: str(body.sector, 120) || null,
            title: str(body.title, 200) || `Propuesta para ${clientName}`,
            subtitle: str(body.subtitle, 400) || null,
            currency: 'COP',
            content,
            discountScale: FLAT_DISCOUNT_SCALE,
            pricing: { items: [], totals: null },
            totalBase: total,
            totalFinal: total,
            weeks: 0,
            moduleCount: 0,
          },
        })
        return res.status(200).json({ ok: true, quote })
      }

      // Desde una plantilla propia: copia contenido, líneas, moneda y línea de servicio.
      const fromTemplateId = str(body.fromTemplateId, 40)
      if (fromTemplateId) {
        const tpl = await templateDb().findUnique({ where: { id: fromTemplateId } })
        if (!tpl) return res.status(404).json({ ok: false, error: 'Plantilla no encontrada' })
        const tplKey = normalizeTemplate(tpl.template)
        const tplItems: QuoteItem[] = Array.isArray(tpl.pricing?.items) ? tpl.pricing.items : []
        const p = await priced(tplItems, tpl.discountScale, tplKey)
        const content = structuredClone(tpl.content ?? emptyContent())
        delete content.email
        const quote = await db().create({
          data: {
            publicId: newPublicId(),
            ownerId: userId,
            template: tplKey,
            ...tracking(tplKey),
            clientName,
            clientContact: str(body.clientContact, 160) || null,
            clientEmail: str(body.clientEmail, 200) || null,
            sector: str(body.sector, 120) || null,
            title: str(body.title, 200) || `${QUOTE_TEMPLATES[tplKey].titlePrefix} para ${clientName}`,
            subtitle: str(body.subtitle, 400) || null,
            currency: tpl.currency || 'COP',
            content,
            discountScale: tpl.discountScale ?? (QUOTE_TEMPLATES[tplKey].kind === 'MODULAR' ? DEFAULT_DISCOUNT_SCALE : FLAT_DISCOUNT_SCALE),
            ...p,
          },
        })
        return res.status(200).json({ ok: true, quote })
      }

      const template = normalizeTemplate(body.template)
      const catalog = await loadCatalog(template)
      if (!catalog.length) {
        return res.status(400).json({ ok: false, error: `El catálogo de la plantilla ${template} está vacío` })
      }

      const items = itemsFromCatalog(catalog)
      const def = QUOTE_TEMPLATES[template]
      const scale = def.kind === 'MODULAR' ? DEFAULT_DISCOUNT_SCALE : FLAT_DISCOUNT_SCALE
      const p = await priced(items, scale, template)
      const defaultTitle = `${def.titlePrefix} para ${clientName}`
      const content = emptyContent()
      if (def.kind === 'UNIDADES') {
        // los servicios por unidad no traen año de infraestructura por defecto
        ;(content as any).service = { includedMonths: 0, renewalPrice: 0, exitPrice: 0 }
      }
      const quote = await db().create({
        data: {
          publicId: newPublicId(),
          ownerId: userId,
          template,
          ...tracking(template),
          clientName,
          clientContact: str(body.clientContact, 160) || null,
          clientEmail: str(body.clientEmail, 200) || null,
          sector: str(body.sector, 120) || null,
          title: str(body.title, 200) || defaultTitle,
          subtitle: str(body.subtitle, 400) || null,
          currency: catalog[0]?.currency || 'COP',
          content,
          discountScale: scale,
          ...p,
        },
      })
      return res.status(200).json({ ok: true, quote })
    }

    if (op === 'update') {
      const quote = await own()
      const data: Record<string, unknown> = {}

      for (const field of ['clientName', 'clientContact', 'clientEmail', 'sector', 'title', 'subtitle'] as const) {
        if (body[field] === undefined) continue
        const value = str(body[field], 400)
        // el nombre del cliente y el título son obligatorios: vacío = no tocar
        if (!value && (field === 'clientName' || field === 'title')) continue
        data[field] = value || null
      }
      if (body.validDays !== undefined) {
        data.validDays = Math.min(365, Math.max(1, Math.round(Number(body.validDays) || 45)))
      }
      // línea de negocio: '' o null la quita; un valor desconocido se ignora
      if (body.line !== undefined) {
        const line = normalizeLine(body.line)
        if (line || body.line === null || body.line === '') data.line = line
      }
      // seguimiento comercial: '' o null vuelve a «por enviar»; cada cambio deja fecha
      if (body.stage !== undefined) {
        const stage = normalizeStage(body.stage)
        if ((stage || body.stage === null || body.stage === '') && stage !== (quote.stage ?? null)) {
          data.stage = stage
          data.stageAt = stage ? new Date() : null
        }
      }
      // Cotizaciones-documento: la inversión se fija a mano (no hay ítems).
      if (body.documentTotal !== undefined) {
        const total = Math.max(0, Math.round(Number(body.documentTotal) || 0))
        data.totalBase = total
        data.totalFinal = total
      }
      if (body.content !== undefined && body.content && typeof body.content === 'object') {
        const merged: Record<string, unknown> = { ...(quote.content as object), ...(body.content as object) }
        // documentUrl: null quita el documento externo y la cotización vuelve a
        // la lógica del builder (páginas, líneas e inversión calculada)
        if (merged.documentUrl === null) delete merged.documentUrl
        data.content = merged
      }
      if (body.discountScale !== undefined && Array.isArray(body.discountScale)) {
        data.discountScale = body.discountScale
      }
      if (body.items !== undefined) {
        const catalog = await loadCatalog(normalizeTemplate(quote.template))
        const items = normalizeItems(body.items, catalogMap(catalog))
        if (!items.length) return res.status(400).json({ ok: false, error: 'La cotización necesita al menos una línea con nombre' })
        Object.assign(data, await priced(items, data.discountScale ?? quote.discountScale, normalizeTemplate(quote.template)))
      }

      // la inversión fijada a mano manda sobre el cálculo de las líneas
      const manual = manualInvestment(data.content ?? quote.content)
      if (manual) { data.totalFinal = manual; if (data.totalBase === undefined) data.totalBase = quote.totalBase || manual }

      // el guardado completo del editor (contenido + líneas) deja una versión restaurable;
      // también quitar el documento externo, por si hay que volver atrás
      if (data.content !== undefined && body.items !== undefined) await snapshotQuote(quote, 'EDITOR', userId, str(body.versionLabel, 120) || undefined)
      else if (body.content?.documentUrl === null && (quote.content as any)?.documentUrl !== undefined) await snapshotQuote(quote, 'EDITOR', userId, 'Antes de quitar el documento externo')
      const updated = await db().update({ where: { id: quote.id }, data })
      return res.status(200).json({ ok: true, quote: updated })
    }

    // ── Versiones ──
    if (op === 'versions') {
      const quote = await own()
      const rows = await versionDb().findMany({ where: { quoteId: quote.id }, orderBy: { createdAt: 'desc' }, take: MAX_VERSIONS, select: { id: true, reason: true, label: true, title: true, createdBy: true, createdAt: true } })
      const userIds = [...new Set(rows.map((r: any) => r.createdBy).filter(Boolean))]
      const users = userIds.length ? await (prisma as any).adminUser.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true, username: true } }) : []
      const nameBy = new Map(users.map((u: any) => [u.id, u.displayName || u.username]))
      return res.status(200).json({ ok: true, versions: rows.map((r: any) => ({ ...r, createdByName: r.createdBy === 'ai' ? 'Asistente IA' : nameBy.get(r.createdBy) ?? null })) })
    }

    if (op === 'restore') {
      const quote = await own()
      const versionId = str(body.versionId, 40)
      const version = await versionDb().findFirst({ where: { id: versionId, quoteId: quote.id } })
      if (!version) return res.status(404).json({ ok: false, error: 'Versión no encontrada' })
      await snapshotQuote(quote, 'RESTORE', userId, 'Antes de restaurar')
      const items: QuoteItem[] = Array.isArray(version.pricing?.items) ? version.pricing.items : []
      const p = items.length ? await priced(items, quote.discountScale, normalizeTemplate(quote.template)) : {}
      const updated = await db().update({ where: { id: quote.id }, data: { title: version.title, content: version.content, ...p } })
      return res.status(200).json({ ok: true, quote: updated })
    }

    // ── Plantillas propias ──
    // ── Plantillas de página propias (una página reutilizable en otra cotización) ──
    if (op === 'list-page-templates') {
      const rows = await templateDb().findMany({ where: { template: PAGE_TPL }, orderBy: { updatedAt: 'desc' }, take: 200, select: { id: true, name: true, description: true, content: true, createdBy: true, updatedAt: true } })
      return res.status(200).json({ ok: true, templates: rows.map((r: any) => ({ id: r.id, name: r.name, description: r.description, page: r.content?.page ?? null, mine: r.createdBy === userId, updatedAt: r.updatedAt })).filter((r: any) => r.page) })
    }
    if (op === 'save-page-template') {
      const name = str(body.name, 120)
      if (!name) return res.status(400).json({ ok: false, error: 'Falta el nombre de la plantilla' })
      const page = sanitizePages([body.page])[0]
      if (!page || !page.blocks?.length) return res.status(400).json({ ok: false, error: 'La página no tiene contenido que guardar' })
      const tpl = await templateDb().create({
        data: { name, description: str(body.description, 400) || null, template: PAGE_TPL, currency: 'COP', content: { page }, pricing: {}, createdBy: userId },
      })
      return res.status(200).json({ ok: true, template: { id: tpl.id, name: tpl.name } })
    }

    if (op === 'list-templates') {
      const rows = await templateDb().findMany({ where: { template: { not: PAGE_TPL } }, orderBy: { updatedAt: 'desc' }, take: 100, select: { id: true, name: true, description: true, template: true, currency: true, createdBy: true, createdAt: true, updatedAt: true } })
      return res.status(200).json({ ok: true, templates: rows })
    }

    if (op === 'save-template') {
      const quote = await own()
      const name = str(body.name, 120)
      if (!name) return res.status(400).json({ ok: false, error: 'Falta el nombre de la plantilla' })
      const content = structuredClone(quote.content ?? {})
      delete content.email
      const tpl = await templateDb().create({
        data: { name, description: str(body.description, 400) || null, template: quote.template || 'SOLUCIONES', currency: quote.currency, content, pricing: { items: quote.pricing?.items ?? [] }, discountScale: quote.discountScale ?? undefined, createdBy: userId },
      })
      return res.status(200).json({ ok: true, template: { id: tpl.id, name: tpl.name } })
    }

    if (op === 'update-page-template') {
      const id = str(body.templateId, 40)
      const tpl = await templateDb().findUnique({ where: { id } })
      if (!tpl || tpl.template !== PAGE_TPL) return res.status(404).json({ ok: false, error: 'Plantilla no encontrada' })
      if (tpl.createdBy !== userId && !isAdmin) return res.status(403).json({ ok: false, error: 'Esta plantilla es de otro usuario' })
      const data: Record<string, unknown> = {}
      if (body.name !== undefined) { const name = str(body.name, 120); if (!name) return res.status(400).json({ ok: false, error: 'Falta el nombre' }); data.name = name }
      if (body.description !== undefined) data.description = str(body.description, 400) || null
      if (body.page !== undefined) {
        const page = sanitizePages([body.page])[0]
        if (!page || !page.blocks?.length) return res.status(400).json({ ok: false, error: 'La página no tiene contenido que guardar' })
        data.content = { page }
      }
      const updated = await templateDb().update({ where: { id }, data })
      return res.status(200).json({ ok: true, template: { id: updated.id, name: updated.name } })
    }

    if (op === 'delete-template') {
      const id = str(body.templateId, 40)
      const tpl = await templateDb().findUnique({ where: { id } })
      if (!tpl) return res.status(404).json({ ok: false, error: 'Plantilla no encontrada' })
      if (tpl.createdBy !== userId && !isAdmin) return res.status(403).json({ ok: false, error: 'Esta plantilla es de otro usuario' })
      await templateDb().delete({ where: { id } })
      return res.status(200).json({ ok: true })
    }

    // Esquema clásico → páginas libres (para el editor por páginas del visor).
    if (op === 'to-pages') {
      const quote = await own()
      if (Array.isArray(quote.content?.pages) && quote.content.pages.length && body.force !== true) {
        return res.status(400).json({ ok: false, error: 'Esta cotización ya se compone por páginas' })
      }
      const pages = legacyToPages(quote)
      if (!pages.length) return res.status(400).json({ ok: false, error: 'No hay contenido que convertir' })
      await snapshotQuote(quote, 'PAGES', userId, 'Antes de pasar a páginas')
      const updated = await db().update({ where: { id: quote.id }, data: { content: { ...(quote.content as object), pages } } })
      return res.status(200).json({ ok: true, quote: updated, pagesCount: pages.length })
    }

    // Edición directa desde el visor: lista de { ref, value } sobre textos.
    if (op === 'set-fields') {
      const quote = await own()
      const edits = Array.isArray(body.fields) ? body.fields : []
      const currentItems: QuoteItem[] = Array.isArray(quote.pricing?.items) ? quote.pricing.items : []
      const { content, quoteData, applied, items } = applyFieldEdits(quote.content, edits, currentItems)
      if (!applied.length) return res.status(400).json({ ok: false, error: 'Ninguna referencia válida' })
      const data: Record<string, unknown> = { content, ...quoteData }
      if (items) Object.assign(data, await priced(items, quote.discountScale, normalizeTemplate(quote.template)))
      const manualFx = manualInvestment(content)
      if (manualFx) data.totalFinal = manualFx
      await snapshotQuote(quote, 'FIELDS', userId)
      const updated = await db().update({ where: { id: quote.id }, data })
      return res.status(200).json({ ok: true, quote: updated, applied })
    }

    if (op === 'publish' || op === 'unpublish' || op === 'archive') {
      const quote = await own()
      const status = op === 'publish' ? 'PUBLISHED' : op === 'archive' ? 'ARCHIVED' : 'DRAFT'
      const updated = await db().update({
        where: { id: quote.id },
        data: { status, publishedAt: op === 'publish' ? (quote.publishedAt ?? new Date()) : quote.publishedAt },
      })
      return res.status(200).json({ ok: true, quote: updated })
    }

    if (op === 'duplicate') {
      const quote = await own()
      const copy = await db().create({
        data: {
          publicId: newPublicId(),
          ownerId: userId,
          status: 'DRAFT',
          template: quote.template,
          line: quote.line ?? null,
          folderId: quote.folderId ?? null,
          stage: null,
          stageAt: null,
          clientName: str(body.clientName, 160) || `${quote.clientName} (copia)`,
          clientContact: quote.clientContact,
          clientEmail: quote.clientEmail,
          sector: quote.sector,
          title: quote.title,
          subtitle: quote.subtitle,
          currency: quote.currency,
          content: quote.content,
          pricing: quote.pricing,
          discountScale: quote.discountScale,
          totalBase: quote.totalBase,
          totalFinal: quote.totalFinal,
          weeks: quote.weeks,
          moduleCount: quote.moduleCount,
          validDays: quote.validDays,
        },
      })
      return res.status(200).json({ ok: true, quote: copy })
    }

    if (op === 'add-recipient') {
      const quote = await own()
      const name = str(body.name, 160)
      if (!name) return res.status(400).json({ ok: false, error: 'Falta el nombre del destinatario' })
      const recipient = await recipientDb().create({
        data: {
          quoteId: quote.id,
          token: newRecipientToken(),
          name,
          email: str(body.email, 200) || null,
          role: str(body.role, 120) || null,
        },
      })
      return res.status(200).json({ ok: true, recipient })
    }

    if (op === 'remove-recipient') {
      const quote = await own()
      const recipientId = str(body.recipientId, 40)
      await recipientDb().deleteMany({ where: { id: recipientId, quoteId: quote.id } })
      return res.status(200).json({ ok: true })
    }

    if (op === 'delete') {
      const quote = await own()
      await db().delete({ where: { id: quote.id } })
      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ ok: false, error: `Operación desconocida: ${op || '(vacía)'}` })
  } catch (error: any) {
    const status = error?.status || 500
    if (status === 500) console.error('quotes/manage error:', error)
    return res.status(status).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
