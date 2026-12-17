/**
 * Learning Builder · los documentos de las etapas 1 y 2 de un recurso.
 *
 * El texto plano y el guion llegan como Word o PowerPoint. De cada versión se
 * guardan dos cosas en el almacenamiento del workspace: el original, que
 * siempre se puede descargar, y su lectura en HTML (lb-office.ts), que es lo
 * que se publica y sobre lo que se comenta.
 *
 * Cada etapa tiene su propio enlace de revisión, distinto del público y del
 * de revisión del recurso: esos dos llevan siempre a la pieza final, y quien
 * recibe el enlace de un guion no tiene por qué llegar desde él al recurso
 * producido.
 *
 * La versión vigente de una etapa es la de número más alto. Las anteriores se
 * conservan con sus comentarios, igual que las versiones entregadas del paquete.
 */
import { prisma } from './prisma.js'
import { OFFICE_CSS, officeToHtml } from './lb-office.js'
import { diffDocs, diffPage } from './lb-diff.js'
import { lbComments, newReviewToken, usersByIds } from './lb-store.js'
import { readStored, resourceFolder, type LbBucket } from './lb-storage.js'
import { docToDocx } from './lb-doc-docx.js'
import { guionToPptx, imageSize } from './lb-doc-pptx.js'
import type { LbDirectives } from '../../src/learning/lib/directives.js'
import { docIsEmpty, docText, docUnits, isDoc, renderDocHtml, type LbDocNode } from '../../src/learning/lib/doc.js'
import { readScript, scriptText, type LbScriptState } from '../../src/learning/lib/video-script.js'
import {
  LB_DOC_STAGES, LB_DOC_STAGE_FORMATS, LB_DOC_STAGE_LABEL, stageAnchor, stageFormatOf,
  type LbDocStage, type LbStageDocRow, type LbStageState,
} from '../../src/learning/lib/stages.js'

export const lbStages = () => (prisma as any).lbStage
export const lbStageDocs = () => (prisma as any).lbStageDoc

/** Un documento que no se puede abrir: el mensaje va dirigido a quien lo subió. */
export class LbStageError extends Error {}

const MAX_DOC_BYTES = 40 * 1024 * 1024

function stageFolder(folder: string, stage: LbDocStage, version: number): string {
  return `${folder}/etapas/${stage.toLowerCase()}/v${version}`
}

/** Nombre de archivo que cabe en una URL sin sorpresas, con su extensión. */
function safeFileName(name: string, format: string): string {
  const base = name.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120)
  return `${base || 'documento'}.${format}`
}

const CONTENT_TYPE: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

/** La ficha de la etapa; se crea, con su enlace, la primera vez que hace falta. */
export async function ensureStage(resourceId: string, stage: LbDocStage) {
  const found = await lbStages().findUnique({ where: { resourceId_stage: { resourceId, stage } } })
  if (found) return found
  return lbStages().create({ data: { resourceId, stage, reviewToken: newReviewToken() } })
}

/** Convierte y guarda una versión nueva del documento de una etapa. */
export async function ingestStageDoc(options: {
  resource: { id: string; code: string }
  workspace: { code: string }
  bucket: LbBucket
  stage: LbDocStage
  data: Buffer
  fileName: string
  userId?: string
  notes?: string
}) {
  const { resource, workspace, bucket, stage, data } = options
  const fileName = options.fileName.normalize('NFC').slice(0, 300)
  const format = stageFormatOf(fileName)
  if (!LB_DOC_STAGE_FORMATS[stage].includes(format)) {
    const allowed = LB_DOC_STAGE_FORMATS[stage].map((value) => `.${value}`).join(' o ')
    throw new LbStageError(`«${fileName}» no es un formato admitido para ${LB_DOC_STAGE_LABEL[stage].toLowerCase()}: sube un ${allowed}.`)
  }
  if (data.length > MAX_DOC_BYTES) {
    throw new LbStageError(`El documento pesa ${(data.length / 1024 / 1024).toFixed(1)} MB; el máximo es ${MAX_DOC_BYTES / 1024 / 1024} MB.`)
  }

  const last = await lbStageDocs().findFirst({ where: { resourceId: resource.id, stage }, orderBy: { version: 'desc' }, select: { version: true } })
  const version = (last?.version || 0) + 1
  const folder = stageFolder(resourceFolder(workspace.code, resource.code), stage, version)
  const keys: string[] = []

  let rendered
  try {
    rendered = await officeToHtml({
      data,
      format: format as 'docx' | 'pptx',
      putImage: async (image) => {
        const stored = await bucket.put(`${folder}/img/${image.name}`, image.bytes, image.contentType)
        keys.push(stored.key)
        return stored.url
      },
    })
  } catch (error: any) {
    await bucket.remove(keys).catch(() => undefined)
    throw new LbStageError(`No se pudo leer «${fileName}»: ${error?.message || 'el archivo está dañado o no es del formato que dice su extensión'}`)
  }

  const original = await bucket.put(`${folder}/original/${safeFileName(fileName, format)}`, data, CONTENT_TYPE[format])
  const html = await bucket.put(`${folder}/lectura.html`, Buffer.from(rendered.html, 'utf8'), 'text/html; charset=utf-8')
  keys.push(original.key, html.key)

  await ensureStage(resource.id, stage)
  const doc = await lbStageDocs().create({
    data: {
      resourceId: resource.id,
      stage,
      version,
      fileName,
      format,
      bytes: data.length,
      fileUrl: original.url,
      htmlUrl: html.url,
      units: rendered.units,
      images: rendered.images,
      keys,
      warnings: rendered.warnings,
      notes: options.notes?.trim().slice(0, 1000) || null,
      createdById: options.userId || null,
    },
  })
  return doc
}

/**
 * Guarda como versión nueva lo escrito en línea. Deja lo mismo que un Word
 * subido —el .docx para descargar y su lectura en HTML para revisar— y además
 * el JSON del editor, para seguir editándolo tal cual (documento.json, junto a
 * la lectura).
 */
/**
 * Los recursos que se recorren por pantallas —el OVA en diseño de pantallas y
 * la presentación interactiva— entregan su guion en PowerPoint, una
 * diapositiva por pantalla, que es como lo espera quien produce. Un OVA de
 * lecciones (tipo Rise) se guioniza en hoja vertical: Word, como los demás.
 */
export function guionAsSlides(stage: LbDocStage, kind?: string, layout?: string): boolean {
  if (stage !== 'GUION') return false
  return kind === 'INTERACTIVE' || (kind === 'OVA' && layout === 'slides')
}

/**
 * El logo del workspace para el encabezado del guion en PowerPoint. Solo PNG o
 * JPEG (PowerPoint no pinta SVG sin su versión de respaldo); si no se puede
 * traer, el guion sale sin logo.
 */
async function fetchLogo(url: string): Promise<Buffer | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(6000) })
    if (!response.ok) return null
    const data = Buffer.from(await response.arrayBuffer())
    return data.length < 3_000_000 && imageSize(data) ? data : null
  } catch {
    return null
  }
}

export async function saveOnlineVersion(options: {
  resource: { id: string; code: string; title: string; kind?: string; course?: string | null; unit?: string | null }
  workspace: { code: string }
  bucket: LbBucket
  stage: LbDocStage
  doc: LbDocNode
  userId?: string
  notes?: string
  directives?: LbDirectives
  /** Diseño del OVA; decide si el guion sale en PowerPoint o en Word. */
  layout?: string
}) {
  const { resource, workspace, bucket, stage, doc } = options
  const last = await lbStageDocs().findFirst({ where: { resourceId: resource.id, stage }, orderBy: { version: 'desc' }, select: { version: true } })
  const version = (last?.version || 0) + 1
  const folder = stageFolder(resourceFolder(workspace.code, resource.code), stage, version)
  const fileName = `${LB_DOC_STAGE_LABEL[stage]} · ${resource.title}`.slice(0, 200)

  const docx = await docToDocx(doc, fileName)
  const word = await bucket.put(`${folder}/original/${safeFileName(fileName, 'docx')}`, docx, CONTENT_TYPE.docx)
  const slides = guionAsSlides(stage, resource.kind, options.layout)
  const graphic = options.directives?.graphic
  const pptx = slides
    ? guionToPptx(doc, {
        title: resource.title,
        code: resource.code,
        kicker: [resource.course, resource.unit].filter(Boolean).join(' · ') || resource.title,
        footer: graphic?.footerText || '',
        logo: graphic?.logoUrl ? await fetchLogo(graphic.logoUrl) : null,
        brand: graphic && { accent: graphic.accent, accentDark: graphic.accentDark, highlight: graphic.highlight, text: graphic.text, muted: graphic.muted, font: graphic.headingFont },
      })
    : null
  const original = pptx ? await bucket.put(`${folder}/original/${safeFileName(fileName, 'pptx')}`, pptx, CONTENT_TYPE.pptx) : word
  // Un guion por pantallas se lee en el Builder y en la revisión como lo que
  // es: las diapositivas del PowerPoint, con su recuadro «Producción» al margen
  // y sus notas. Si la conversión fallara, queda la lectura como documento.
  const imageKeys: string[] = []
  const slidesHtml = pptx
    ? await officeToHtml({
        data: pptx,
        format: 'pptx',
        putImage: async (image) => {
          const stored = await bucket.put(`${folder}/img/${image.name}`, image.bytes, image.contentType)
          imageKeys.push(stored.key)
          return stored.url
        },
      }).catch(() => null)
    : null
  const html = await bucket.put(`${folder}/lectura.html`, Buffer.from(slidesHtml?.html || renderDocHtml(doc), 'utf8'), 'text/html; charset=utf-8')
  const json = await bucket.put(`${folder}/documento.json`, Buffer.from(JSON.stringify(doc), 'utf8'), 'application/json')

  await ensureStage(resource.id, stage)
  return lbStageDocs().create({
    data: {
      resourceId: resource.id,
      stage,
      version,
      fileName: `${fileName}.${pptx ? 'pptx' : 'docx'}`,
      format: 'online',
      bytes: (pptx || docx).length,
      fileUrl: original.url,
      htmlUrl: html.url,
      units: docUnits(doc),
      images: slidesHtml?.images || 0,
      keys: pptx ? [original.key, word.key, html.key, json.key, ...imageKeys] : [original.key, html.key, json.key],
      warnings: [],
      notes: options.notes?.trim().slice(0, 1000) || null,
      createdById: options.userId || null,
    },
  })
}

/**
 * Lo que se carga en el editor desde una versión: su JSON si se escribió en
 * línea, o su lectura en HTML si llegó como Word (el editor la convierte).
 */
export async function versionForEditing(
  workspace: { id?: string; integrations?: unknown } | null,
  doc: { format: string; htmlUrl: string }
): Promise<{ doc?: LbDocNode; html?: string } | null> {
  const url = doc.format === 'online' ? doc.htmlUrl.replace(/lectura\.html(\?.*)?$/, 'documento.json') : doc.htmlUrl
  const response = await readStored(workspace, url)
  if (!response.ok) return null
  if (doc.format === 'online') {
    try { return { doc: JSON.parse(await response.text()) } } catch { return null }
  }
  return { html: await response.text() }
}

/**
 * El texto de una etapa para dárselo a la IA: su borrador en línea si lo hay,
 * o su versión vigente (el JSON del editor o la lectura de un Word subido).
 */
export async function stageDocText(
  resourceId: string,
  workspace: { id?: string; integrations?: unknown } | null,
  stage: LbDocStage,
  max = 60_000
): Promise<string> {
  const row = await lbStages().findUnique({ where: { resourceId_stage: { resourceId, stage } } })
  if (row?.draft && isDoc(row.draft) && !docIsEmpty(row.draft)) return docText(row.draft, max)
  const live = await stageDocAt(resourceId, stage)
  const loaded = live ? await versionForEditing(workspace, live) : null
  if (loaded?.doc) return docText(loaded.doc, max)
  return (loaded?.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

/**
 * La locución del guion aprobado de un video. La versión aprobada es la que
 * estaba vigente cuando se dio el visto bueno: una subida después todavía no lo tiene.
 */
export async function approvedScript(resourceId: string, workspace: { id?: string; integrations?: unknown } | null): Promise<LbScriptState> {
  const [row, docs] = await Promise.all([
    lbStages().findUnique({ where: { resourceId_stage: { resourceId, stage: 'GUION' } }, select: { status: true, statusAt: true } }),
    lbStageDocs().findMany({ where: { resourceId, stage: 'GUION' }, orderBy: { version: 'desc' }, select: { version: true, format: true, htmlUrl: true, createdAt: true } }),
  ])
  if (!docs.length) return { gap: 'sin-guion', message: 'Este video todavía no tiene guion. Escríbelo o súbelo en la etapa Guion y apruébalo: de ahí sale la locución.' }
  const doc = row?.status !== 'APROBADA' ? null
    : row.statusAt ? docs.find((item: any) => new Date(item.createdAt).getTime() <= new Date(row.statusAt).getTime()) : docs[0]
  if (!doc) return { gap: 'sin-aprobar', message: 'El guion no está aprobado. Al aprobarlo, su locución pasa sola a los planos.' }
  const loaded = await versionForEditing(workspace, doc)
  const html = loaded?.doc ? renderDocHtml(loaded.doc) : loaded?.html
  if (!html) throw new Error('No se pudo abrir el guion aprobado. Inténtalo de nuevo.')
  const script = readScript(html)
  if (!script || script === 'varios') {
    return {
      gap: script || 'ilegible', text: scriptText(html).slice(0, 200_000),
      message: script
        ? 'El guion aprobado trae varios videos en un mismo documento. Copia en los planos la locución del que corresponde: se comprueba contra el documento.'
        : 'No se reconoce la locución en el guion aprobado. Cópiala en los planos —se comprueba contra el documento— o usa en el guion una tabla con la columna «Lo que se dice».',
    }
  }
  return { version: doc.version, ...script, ...(docs[0].version > doc.version ? { newer: docs[0].version } : {}) }
}

/** Borra del almacenamiento lo que subieron estas versiones. */
export async function removeStageFiles(bucket: LbBucket, docs: Array<{ keys?: unknown }>): Promise<void> {
  const keys = docs.flatMap((doc) => (Array.isArray(doc.keys) ? (doc.keys as unknown[]).filter((key): key is string => typeof key === 'string') : []))
  if (keys.length) await bucket.remove(keys).catch(() => undefined)
}

/** Las dos etapas de un recurso con sus versiones, de la más reciente a la primera. */
export async function stageStates(resourceId: string, options: { withToken: boolean }): Promise<LbStageState[]> {
  const [rows, docs] = await Promise.all([
    lbStages().findMany({ where: { resourceId } }),
    lbStageDocs().findMany({ where: { resourceId }, orderBy: { version: 'desc' } }),
  ])
  const authors = await usersByIds(docs.map((doc: any) => doc.createdById).filter(Boolean))
  return LB_DOC_STAGES.map((stage) => {
    const row = rows.find((candidate: any) => candidate.stage === stage)
    const own = docs.filter((doc: any) => doc.stage === stage)
    const live = own[0]?.version || 0
    return {
      stage,
      published: !!row?.published,
      reviewToken: options.withToken ? row?.reviewToken || null : null,
      docs: own.map((doc: any): LbStageDocRow => ({
        id: doc.id,
        version: doc.version,
        fileName: doc.fileName,
        format: doc.format,
        bytes: doc.bytes,
        units: doc.units,
        images: doc.images,
        warnings: Array.isArray(doc.warnings) ? doc.warnings : [],
        notes: doc.notes,
        createdAt: doc.createdAt,
        createdByName: doc.createdById ? authors.get(doc.createdById)?.displayName || null : null,
        live: doc.version === live,
      })),
    }
  })
}

/** La versión pedida del documento de una etapa; sin número, la vigente. */
export async function stageDocAt(resourceId: string, stage: LbDocStage, asked?: number | null) {
  if (asked && asked > 0) {
    return lbStageDocs().findUnique({ where: { resourceId_stage_version: { resourceId, stage, version: asked } } })
  }
  return lbStageDocs().findFirst({ where: { resourceId, stage }, orderBy: { version: 'desc' } })
}

/** Hilos abiertos y atendidos de cada versión de una etapa. */
export async function stageCommentTally(resourceId: string): Promise<Array<{ stage: LbDocStage; version: number | null; status: string; count: number }>> {
  const rows = await lbComments().groupBy({
    by: ['anchor', 'version', 'status'],
    where: { resourceId, parentId: null, anchor: { in: LB_DOC_STAGES.map(stageAnchor) } },
    _count: { _all: true },
  })
  return (rows as any[]).map((row) => ({
    stage: String(row.anchor).slice(6) as LbDocStage,
    version: row.version ?? null,
    status: row.status,
    count: row._count?._all || 0,
  }))
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** La página que se sirve: el fragmento guardado, vestido, y lo que se le sume al final. */
export async function stagePage(options: {
  workspace: { id?: string; integrations?: unknown } | null
  doc: { htmlUrl: string; fileName: string; version: number; format: string }
  stage: LbDocStage
  title: string
  live: boolean
  extra?: string
}): Promise<string | null> {
  const response = await readStored(options.workspace, options.doc.htmlUrl)
  if (!response.ok) return null
  const fragment = await response.text()
  const label = LB_DOC_STAGE_LABEL[options.stage]
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(`${label} · ${options.title}`)}</title>
<style>
html{scroll-behavior:smooth}
body{margin:0;padding:0 16px 96px;background:#f1f5f9}
.lb-etapa{max-width:1120px;margin:0 auto;padding:18px 4px 14px;font:500 12.5px/1.4 system-ui,-apple-system,sans-serif;color:#64748b;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}
.lb-etapa b{font-weight:800;color:#0f172a}
.lb-etapa .lb-chip{padding:2px 8px;border-radius:99px;background:#e0e7ff;color:#3730a3;font-weight:700}
.lb-etapa .lb-chip.lb-ant{background:#fef3c7;color:#92400e}
${OFFICE_CSS}
</style></head>
<body>
<div class="lb-etapa"><span class="lb-chip${options.live ? '' : ' lb-ant'}">${escapeHtml(label)} · V${options.doc.version}${options.live ? '' : ' · versión anterior'}</span><b>${escapeHtml(options.title)}</b><span>${escapeHtml(options.doc.fileName)}</span></div>
${fragment}
${options.extra || ''}
</body></html>`
}

/**
 * La página de cambios de una versión respecto a la anterior que exista, o
 * null si es la primera o si alguna de las dos lecturas ya no está.
 */
export async function stageDiffPage(options: {
  workspace: { id?: string; integrations?: unknown } | null
  resourceId: string
  stage: LbDocStage
  doc: { htmlUrl: string; version: number; notes?: string | null }
  title: string
  extra?: string
}): Promise<string | null> {
  const previous = await lbStageDocs().findFirst({
    where: { resourceId: options.resourceId, stage: options.stage, version: { lt: options.doc.version } },
    orderBy: { version: 'desc' },
  })
  if (!previous) return null
  const [before, after] = await Promise.all([
    readStored(options.workspace, previous.htmlUrl),
    readStored(options.workspace, options.doc.htmlUrl),
  ])
  if (!before.ok || !after.ok) return null
  return diffPage({
    diff: diffDocs(await before.text(), await after.text()),
    title: options.title,
    stageLabel: LB_DOC_STAGE_LABEL[options.stage],
    fromVersion: previous.version,
    toVersion: options.doc.version,
    notes: options.doc.notes,
    extra: options.extra,
  })
}
