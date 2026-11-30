/**
 * Learning Builder · el guion por pantallas como PowerPoint.
 *
 * Un OVA o una presentación interactiva se guionizan pantalla a pantalla, y la
 * costumbre de quien produce es recibir ese guion en PowerPoint: una diapositiva
 * por pantalla, con su texto, la interacción propuesta, la imagen sugerida y la
 * nota de producción. Este módulo convierte el guion escrito en línea (TipTap)
 * en ese .pptx, sin dependencias: OOXML a mano y el ZIP del propio módulo.
 *
 * Lee la forma que pide el agente de escritura para el guion de OVA —un título
 * «Pantalla N · Título» y una tabla Campo | Contenido—, pero tolera cualquier
 * documento: cada título de nivel 1 o 2 es una diapositiva y lo que cuelga de
 * él, su texto.
 */
import type { LbDocNode } from '../../src/learning/lib/doc.js'
import { createZip } from './lb-zip.js'

export type LbGuionScreen = {
  title: string
  main: string[]
  interaction: string[]
  image: string[]
  production: string[]
  extra: Array<{ label: string; text: string }>
}

// ── Del documento a pantallas ────────────────────────────────────────────────

function textOf(node: LbDocNode | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.text || ''
  if (node.type === 'hardBreak') return '\n'
  const inner = (node.content || []).map(textOf)
  // Párrafos y elementos de lista, cada uno en su línea.
  if (['paragraph', 'heading', 'listItem', 'taskItem', 'blockquote'].includes(node.type)) return inner.join('') + '\n'
  return inner.join('')
}

const clean = (value: string) => value.replace(/\n{3,}/g, '\n\n').trim()

function linesOf(node: LbDocNode): string[] {
  if (node.type === 'bulletList' || node.type === 'orderedList' || node.type === 'taskList') {
    return (node.content || []).map((item, i) => `${node.type === 'orderedList' ? `${i + 1}.` : '•'} ${clean(textOf(item))}`)
  }
  const text = clean(textOf(node))
  return text ? [text] : []
}

function slot(label: string): keyof Omit<LbGuionScreen, 'title' | 'extra'> | null {
  const key = label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (/texto|contenido en pantalla|locucion|lo que se dice/.test(key)) return 'main'
  if (/interac|actividad|comprobacion/.test(key)) return 'interaction'
  if (/imagen|grafic|visual|recurso|medio|lo que se ve/.test(key)) return 'image'
  if (/produccion|nota|observacion|indicacion/.test(key)) return 'production'
  return null
}

export function guionScreens(doc: LbDocNode): LbGuionScreen[] {
  const screens: LbGuionScreen[] = []
  const fresh = (title: string): LbGuionScreen => ({ title, main: [], interaction: [], image: [], production: [], extra: [] })
  let current: LbGuionScreen | null = null

  for (const node of doc.content || []) {
    if (node.type === 'heading' && Number(node.attrs?.level || 1) <= 2) {
      current = fresh(clean(textOf(node)) || `Pantalla ${screens.length + 1}`)
      screens.push(current)
      continue
    }
    if (!current) {
      current = fresh('Presentación del guion')
      screens.push(current)
    }
    if (node.type === 'table') {
      for (const row of node.content || []) {
        const cells = row.content || []
        if (cells.length < 2) {
          const text = clean(textOf(row))
          if (text) current.main.push(text)
          continue
        }
        const label = clean(textOf(cells[0]))
        const text = clean(cells.slice(1).map(textOf).join('\n'))
        if (!text || /^campo$/i.test(label)) continue
        const target = slot(label)
        if (target) current[target].push(text)
        else current.extra.push({ label, text })
      }
      continue
    }
    current.main.push(...linesOf(node))
  }
  return screens.filter((screen) => screen.title || screen.main.length || screen.extra.length)
}

// ── OOXML ────────────────────────────────────────────────────────────────────

const EMU = 914400
const W = 12192000
const H = 6858000
const inch = (value: number) => Math.round(value * EMU)

// XML 1.0 solo admite tabulador, salto y retorno entre los caracteres de control.
const xml = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD]/g, '')

const hex = (value: string, fallback: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(value || '')
  return (m ? m[1] : fallback).toUpperCase()
}

type Run = { text: string; size: number; bold?: boolean; color: string; caps?: boolean }
type Box = {
  x: number; y: number; w: number; h: number
  fill?: string; line?: string; dash?: boolean; round?: boolean
  paragraphs?: Run[][]
  anchor?: 't' | 'ctr' | 'b'
  align?: 'l' | 'ctr' | 'r'
  inset?: number
}

function runXml(run: Run, font: string): string {
  return `<a:r><a:rPr lang="es-CO" sz="${Math.round(run.size * 100)}"${run.bold ? ' b="1"' : ''}${run.caps ? ' cap="all" spc="100"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${run.color}"/></a:solidFill><a:latin typeface="${xml(font)}"/><a:cs typeface="${xml(font)}"/></a:rPr><a:t>${xml(run.text)}</a:t></a:r>`
}

function boxXml(box: Box, id: number, font: string): string {
  const fill = box.fill ? `<a:solidFill><a:srgbClr val="${box.fill}"/></a:solidFill>` : '<a:noFill/>'
  const line = box.line
    ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${box.line}"/></a:solidFill>${box.dash ? '<a:prstDash val="dash"/>' : ''}</a:ln>`
    : '<a:ln><a:noFill/></a:ln>'
  const inset = inch(box.inset ?? 0.12)
  const paragraphs = (box.paragraphs || [[]])
    .map((runs) => `<a:p><a:pPr algn="${box.align || 'l'}"><a:spcAft><a:spcPts val="400"/></a:spcAft></a:pPr>${runs.map((run) => runXml(run, font)).join('')}<a:endParaRPr lang="es-CO" sz="1000" dirty="0"/></a:p>`)
    .join('')
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Forma ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${inch(box.x)}" y="${inch(box.y)}"/><a:ext cx="${inch(box.w)}" cy="${inch(box.h)}"/></a:xfrm><a:prstGeom prst="${box.round ? 'roundRect' : 'rect'}"><a:avLst>${box.round ? '<a:gd name="adj" fmla="val 12000"/>' : ''}</a:avLst></a:prstGeom>${fill}${line}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="${inset}" tIns="${inset}" rIns="${inset}" bIns="${inset}" anchor="${box.anchor || 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`
}

function slideXml(boxes: Box[], font: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${boxes.map((box, i) => boxXml(box, i + 2, font)).join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
}

/** Tamaño de letra según cuánto texto haya que meter en la caja. */
function fit(chars: number, sizes: Array<[number, number]>, min: number): number {
  for (const [limit, size] of sizes) if (chars <= limit) return size
  return min
}

/**
 * El cuerpo más grande con el que `lines` cabe en una caja de `w`×`h` pulgadas.
 * PowerPoint reajusta el texto al editarlo, pero no al abrir: hay que
 * entregarlo ya a la medida.
 */
function fitBox(lines: string[], w: number, h: number, max: number, min: number): number {
  const parts = lines.flatMap((line) => line.split('\n')).filter((line) => line.trim())
  for (let size = max; size > min; size -= 0.5) {
    const perLine = ((w - 0.36) * 72) / (size * 0.5)
    const rows = parts.reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / perLine)), 0)
    const height = (rows * size * 1.22) / 72 + parts.length * (4 / 72) + 0.36
    if (height <= h) return size
  }
  return min
}

const paras = (lines: string[], size: number, color: string): Run[][] =>
  lines.flatMap((line) => line.split('\n')).filter((line) => line.trim()).map((line) => [{ text: line, size, color }])

function screenBoxes(screen: LbGuionScreen, n: number, total: number, brand: { accent: string; dark: string; hl: string; text: string; muted: string }, kicker: string): Box[] {
  const boxes: Box[] = []
  const tag = /^pantalla\s*\d+/i.test(screen.title) ? screen.title.split(/\s*[·:.\-–—]\s*/)[0] : `Pantalla ${n}`
  const title = screen.title.replace(/^pantalla\s*\d+\s*[·:.\-–—]\s*/i, '') || screen.title

  // Marco: filete de resalte, antetítulo, etiqueta de pantalla.
  boxes.push({ x: 0.42, y: 0.42, w: 0.06, h: 6.55, fill: brand.hl })
  boxes.push({ x: 0.7, y: 0.3, w: 8.2, h: 0.38, paragraphs: [[{ text: kicker, size: 10, bold: true, color: brand.dark, caps: true }]], inset: 0.02, anchor: 'ctr' })
  boxes.push({ x: 10.55, y: 0.3, w: 2.35, h: 0.38, round: true, fill: brand.accent, paragraphs: [[{ text: tag, size: 11, bold: true, color: 'FFFFFF' }]], align: 'ctr', anchor: 'ctr', inset: 0.04 })
  boxes.push({ x: 0.7, y: 0.78, w: 12.2, h: 0.85, paragraphs: [[{ text: title, size: fit(title.length, [[50, 28], [80, 24]], 20), bold: true, color: brand.text }]], inset: 0.02, anchor: 'ctr' })

  // Texto en pantalla, a la izquierda.
  const main = [...screen.main, ...screen.extra.filter((e) => !/pantalla|tipo/i.test(e.label)).map((e) => `${e.label}: ${e.text}`)]
  boxes.push({ x: 0.7, y: 1.78, w: 7.7, h: 0.3, paragraphs: [[{ text: 'Texto en pantalla', size: 9, bold: true, color: brand.muted, caps: true }]], inset: 0.02 })
  boxes.push({
    x: 0.7, y: 2.1, w: 7.7, h: 4.3, round: true, fill: 'F6F7FB', line: 'E3E7EE',
    paragraphs: main.length ? paras(main, fitBox(main, 7.7, 4.3, 16, 8), brand.text) : [[{ text: 'Sin texto en pantalla.', size: 12, color: brand.muted }]],
    inset: 0.18,
  })

  // Interacción e imagen, a la derecha; el alto se reparte según lo que diga cada una.
  const side = (label: string, lines: string[], y: number, h: number, dashed: boolean) => {
    boxes.push({ x: 8.65, y, w: 4.25, h: 0.3, paragraphs: [[{ text: label, size: 9, bold: true, color: brand.muted, caps: true }]], inset: 0.02 })
    boxes.push({
      x: 8.65, y: y + 0.32, w: 4.25, h: h - 0.32, round: true,
      fill: dashed ? 'FFFFFF' : 'EEF0FF', line: dashed ? 'A7B0C0' : 'D5DAFB', dash: dashed,
      paragraphs: lines.length ? paras(lines, fitBox(lines, 4.25, h - 0.32, 12, 7), brand.text) : [[{ text: '—', size: 11, color: brand.muted }]],
      inset: 0.14,
    })
  }
  const weight = (lines: string[]) => Math.max(160, lines.join(' ').length)
  const room = 4.62 - 0.12
  const first = Math.min(room - 1.2, Math.max(1.2, (room * weight(screen.interaction)) / (weight(screen.interaction) + weight(screen.image))))
  side('Interacción', screen.interaction, 1.78, first, false)
  side('Imagen o recurso gráfico sugerido', screen.image, 1.78 + first + 0.12, room - first, true)

  // Pie: avance y nota de producción.
  boxes.push({ x: 0.7, y: 6.6, w: 2.2, h: 0.4, paragraphs: [[{ text: `Pantalla ${n} de ${total}`, size: 10, bold: true, color: brand.muted }]], inset: 0.02, anchor: 'ctr' })
  if (screen.production.length) {
    const note = screen.production.join(' · ')
    boxes.push({ x: 3.0, y: 6.52, w: 9.9, h: 0.56, round: true, fill: 'FFF8E6', line: 'FDE7AD', paragraphs: [[{ text: 'Producción: ', size: 9, bold: true, color: '8A5A00' }, { text: note, size: fit(note.length, [[200, 9.5], [320, 8.5]], 7.5), color: '5B4300' }]], inset: 0.08, anchor: 'ctr' })
  }
  return boxes
}

function coverBoxes(title: string, kicker: string, total: number, brand: { accent: string; dark: string; hl: string; text: string; muted: string }): Box[] {
  return [
    { x: 0, y: 0, w: 13.333, h: 7.5, fill: brand.dark },
    { x: 0.9, y: 2.1, w: 0.08, h: 2.6, fill: brand.hl },
    { x: 1.2, y: 1.9, w: 10.8, h: 0.5, paragraphs: [[{ text: kicker, size: 14, bold: true, color: brand.hl, caps: true }]], inset: 0.02 },
    { x: 1.2, y: 2.45, w: 10.8, h: 1.9, paragraphs: [[{ text: title, size: fit(title.length, [[60, 40], [100, 32]], 26), bold: true, color: 'FFFFFF' }]], inset: 0.02, anchor: 't' },
    { x: 1.2, y: 4.5, w: 10.8, h: 0.5, paragraphs: [[{ text: `Guion por pantallas · ${total} pantallas`, size: 16, color: 'DDE3FF' }]], inset: 0.02 },
  ]
}

const THEME = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Learning Builder"><a:themeElements><a:clrScheme name="LB"><a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1E293B"/></a:dk2><a:lt2><a:srgbClr val="F1F5F9"/></a:lt2><a:accent1><a:srgbClr val="4F46E5"/></a:accent1><a:accent2><a:srgbClr val="F5B301"/></a:accent2><a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="0EA5E9"/></a:accent4><a:accent5><a:srgbClr val="8B5CF6"/></a:accent5><a:accent6><a:srgbClr val="EF4444"/></a:accent6><a:hlink><a:srgbClr val="4F46E5"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme><a:fontScheme name="LB"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="LB"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const MASTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`
const LAYOUT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout ${NS} preserve="1"><p:cSld name="En blanco"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`
const rels = (items: Array<[string, string, string]>) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`

/** El .pptx del guion: una portada y una diapositiva por pantalla. */
export function guionToPptx(doc: LbDocNode, options: {
  title: string
  kicker?: string
  brand?: { accent?: string; accentDark?: string; highlight?: string; text?: string; muted?: string; font?: string }
}): Buffer {
  const screens = guionScreens(doc)
  const b = options.brand || {}
  const brand = {
    accent: hex(b.accent || '', '4F46E5'),
    dark: hex(b.accentDark || '', '3730A3'),
    hl: hex(b.highlight || '', 'F5B301'),
    text: hex(b.text || '', '0F172A'),
    muted: hex(b.muted || '', '64748B'),
  }
  // La tipografía del cliente, si es una que PowerPoint conoce por nombre.
  const named = (b.font || '').split(',')[0].replace(/["']/g, '').trim()
  const font = named && !/^(system-ui|-apple-system|sans-serif|serif|ui-)/i.test(named) ? named : 'Calibri'
  const kicker = options.kicker || options.title
  const slides = [
    slideXml(coverBoxes(options.title, kicker, screens.length, brand), font),
    ...screens.map((screen, i) => slideXml(screenBoxes(screen, i + 1, screens.length, brand, kicker), font)),
  ]
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')

  const entries = [
    {
      path: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
    },
    {
      path: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
    },
    {
      path: 'docProps/core.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(options.title)}</dc:title><dc:creator>Learning Builder</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    },
    {
      path: 'docProps/app.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Learning Builder</Application><Slides>${slides.length}</Slides></Properties>`,
    },
    {
      path: 'ppt/presentation.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    },
    {
      path: 'ppt/_rels/presentation.xml.rels',
      data: rels([
        ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
        ['rId2', 'theme', 'theme/theme1.xml'],
        ...slides.map((_, i): [string, string, string] => [`rId${i + 3}`, 'slide', `slides/slide${i + 1}.xml`]),
      ]),
    },
    { path: 'ppt/theme/theme1.xml', data: THEME },
    { path: 'ppt/slideMasters/slideMaster1.xml', data: MASTER },
    { path: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]) },
    { path: 'ppt/slideLayouts/slideLayout1.xml', data: LAYOUT },
    { path: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]) },
    ...slides.flatMap((data, i) => [
      { path: `ppt/slides/slide${i + 1}.xml`, data },
      { path: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]) },
    ]),
  ]
  return createZip(entries)
}
