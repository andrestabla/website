/**
 * Learning Builder · el guion por pantallas como PowerPoint.
 *
 * Sigue la forma de los guiones con que trabaja producción (CONACED–SENA–
 * Unicafam): cada diapositiva es la maqueta de la pantalla tal como la verá el
 * estudiante —encabezado con el antetítulo, la etiqueta «P04 · Pestañas», el
 * «?» y el logo; el título; el contenido organizado según su mecanismo; el pie
 * con «Pantalla N de M», las pestañas T1…Tn, Atrás, Menú y Siguiente, y la
 * banda legal—. Fuera del lienzo, a la derecha, va el recuadro amarillo
 * «Producción» con lo que el equipo necesita de esa pantalla. Las notas de cada
 * diapositiva guardan solo el contenido oculto (lo que se despliega tras un
 * clic y las retroalimentaciones). Al final, las notas de producción: una
 * diapositiva técnica por pantalla, la ficha, las rutas y los medios.
 *
 * Lee el guion que escribe el agente (un título «P04 · Pestañas · Título» y una
 * tabla Campo | Contenido) y tolera los anteriores («Pantalla N · Título» con
 * Texto en pantalla, Interacción, Imagen y Nota de producción). Sin
 * dependencias: OOXML a mano y el ZIP del propio módulo.
 */
import type { LbDocNode } from '../../src/learning/lib/doc.js'
import { createZip } from './lb-zip.js'

// ── El guion como pantallas ──────────────────────────────────────────────────

export type LbScreenType =
  | 'portada' | 'menu' | 'ayuda' | 'expositiva' | 'comparacion' | 'pestanas' | 'acordeon' | 'tarjetas'
  | 'pasos' | 'infografia' | 'puntos' | 'pregunta' | 'relacionar' | 'caso' | 'actividad' | 'video'
  | 'podcast' | 'cierre' | 'referencias' | 'contraportada'

export const SCREEN_LABEL: Record<LbScreenType, string> = {
  portada: 'Portada', menu: 'Menú', ayuda: 'Cómo navegar', expositiva: 'Expositiva', comparacion: 'Comparación',
  pestanas: 'Pestañas', acordeon: 'Acordeón', tarjetas: 'Tarjetas', pasos: 'Pasos', infografia: 'Infografía',
  puntos: 'Infografía con puntos', pregunta: 'Pregunta', relacionar: 'Relacionar', caso: 'Caso', actividad: 'Actividad',
  video: 'Video', podcast: 'Pódcast', cierre: 'Cierre', referencias: 'Referencias', contraportada: 'Contraportada',
}

export type LbGuionOption = { text: string; correct: boolean; discard: string }

export type LbGuionScreen = {
  id: string
  type: LbScreenType
  title: string
  section: string
  instruction: string
  text: string[]
  elements: Array<{ label: string; body: string }>
  table: string[][]
  box: { label: string; text: string } | null
  question: { stem: string; options: LbGuionOption[]; ok: string; ko: string } | null
  image: string
  noImage: string
  tableSource: string
  decision: string
  interaction: string
  accessibility: string
  source: string
  extra: Array<{ label: string; text: string }>
}

function plain(node: LbDocNode | undefined): string {
  if (!node) return ''
  if (node.type === 'text') {
    const bold = (node.marks || []).some((mark) => mark.type === 'bold')
    return bold && node.text?.trim() ? `**${node.text}**` : node.text || ''
  }
  if (node.type === 'hardBreak') return '\n'
  return (node.content || []).map(plain).join('')
}

const tidy = (value: string) => value.replace(/\*\*\s*\*\*/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

/** Las líneas de un bloque: un párrafo es una línea; cada elemento de lista, otra. */
function nodeLines(node: LbDocNode): string[] {
  if (node.type === 'bulletList' || node.type === 'orderedList' || node.type === 'taskList') {
    return (node.content || []).map((item, i) => {
      const text = tidy((item.content || []).map((child) => (child.type === 'paragraph' ? plain(child) : nodeLines(child).join(' '))).join(' '))
      return `${node.type === 'orderedList' ? `${i + 1}.` : '•'} ${text}`
    })
  }
  if (node.type === 'table') return (node.content || []).map((row) => (row.content || []).map((cell) => cellLines(cell).join(' ')).join(' | '))
  const text = tidy(plain(node))
  return text ? text.split('\n') : []
}

function cellLines(cell: LbDocNode): string[] {
  return (cell.content || []).flatMap(nodeLines).map((line) => line.trim()).filter(Boolean)
}

const norm = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const unbold = (value: string) => value.replace(/\*\*/g, '')
const unlist = (value: string) => value.replace(/^(•|\d+\.)\s+/, '')

function screenType(value: string): LbScreenType | null {
  const key = norm(value)
  if (!key) return null
  const table: Array<[RegExp, LbScreenType]> = [
    [/contraportada|^fin\b/, 'contraportada'], [/portada|bienvenida/, 'portada'], [/menu|recorrido/, 'menu'],
    [/ayuda|como navegar|navegacion/, 'ayuda'], [/compara|tabla/, 'comparacion'], [/pestan/, 'pestanas'],
    [/acordeon/, 'acordeon'], [/tarjeta/, 'tarjetas'], [/punto|hotspot|infografia con/, 'puntos'],
    [/infografia/, 'infografia'], [/paso|proceso|secuencia|linea de tiempo/, 'pasos'],
    [/relacion|emparej|arrastr|clasific/, 'relacionar'], [/pregunta|comprobacion|cuestionario|quiz/, 'pregunta'],
    [/^caso|decision/, 'caso'], [/actividad|reflexion|practica/, 'actividad'], [/video/, 'video'],
    [/podcast|audio/, 'podcast'], [/referencia|bibliograf/, 'referencias'], [/cierre|sintesis/, 'cierre'],
    [/expositiva|texto|presentacion|apertura|libre|introduc/, 'expositiva'],
  ]
  for (const [pattern, type] of table) if (pattern.test(key)) return type
  return null
}

function fieldOf(label: string): string | null {
  const key = norm(unbold(label))
  if (/^tipo|^mecanismo/.test(key)) return 'type'
  if (/^seccion|^tema$/.test(key)) return 'section'
  if (/^instruc|^consigna breve/.test(key)) return 'instruction'
  if (/texto en pantalla|^texto|contenido en pantalla|^escenario|^consigna/.test(key)) return 'text'
  if (/^elementos|^pestanas|^tarjetas|^pasos|^puntos|opciones del menu|^botones|^criterios|^pares/.test(key)) return 'elements'
  if (/recuadro/.test(key)) return 'box'
  if (/^pregunta|enunciado/.test(key)) return 'stem'
  if (/^opciones|^respuestas/.test(key)) return 'options'
  if (/retroalimentacion|feedback/.test(key)) return 'feedback'
  if (/imagen|grafic|visual|medio/.test(key)) return 'image'
  if (/fuente de la tabla|pie de tabla/.test(key)) return 'tableSource'
  if (/decision|funcion|proposito/.test(key)) return 'decision'
  if (/interac|estado/.test(key)) return 'interaction'
  if (/accesib/.test(key)) return 'accessibility'
  if (/fuente/.test(key)) return 'source'
  return null
}

/** «Rótulo — contenido», «**Rótulo** contenido», «Rótulo: contenido» o solo el rótulo. */
function splitElement(line: string): { label: string; body: string } {
  const clean = unlist(line)
  const m = /^(.{1,90}?)\s+[—–]\s+([\s\S]+)$/.exec(clean) || /^\*\*(.{1,90}?)\*\*[:.]?\s*([\s\S]*)$/.exec(clean) || /^([^:]{1,70}):\s+([\s\S]+)$/.exec(clean)
  return m ? { label: unbold(m[1]).trim(), body: unbold(m[2]).trim() } : { label: unbold(clean).trim(), body: '' }
}

function parseOptions(lines: string[]): LbGuionOption[] {
  return lines.map((line) => {
    let text = unlist(line).replace(/^[a-hA-H][).]\s+/, '')
    const correct = /\((correcta|clave)\)|✓/i.test(text)
    text = text.replace(/\s*\((correcta|clave)\)\s*/gi, ' ').replace(/✓/g, '').trim()
    const d = /\s+[—–-]\s*descarte:\s*([\s\S]+)$/i.exec(text)
    const discard = d ? d[1].trim() : ''
    if (d) text = text.slice(0, d.index).trim()
    return { text: unbold(text), correct, discard: unbold(discard) }
  }).filter((option) => option.text)
}

type Draft = LbGuionScreen & { typed: boolean }

export function guionScreens(doc: LbDocNode): LbGuionScreen[] {
  const screens: Draft[] = []
  const fresh = (heading: string): Draft => {
    // «P04 · Pestañas · Título», «AYU · Cómo navegar · …» o «Pantalla 4 · Título».
    const parts = heading.split(/\s+·\s+/)
    let id = ''
    let type: LbScreenType | null = null
    if (/^(P\d+[A-Z]?|AYU|FIN)$/i.test(parts[0] || '')) id = parts.shift()!.toUpperCase()
    else if (/^pantalla\s*\d+/i.test(parts[0] || '')) parts.shift()
    if (parts.length > 1 && screenType(parts[0])) type = screenType(parts.shift()!)
    return {
      id, type: type || 'expositiva', typed: Boolean(type), title: parts.join(' · ').trim() || heading,
      section: '', instruction: '', text: [], elements: [], table: [], box: null, question: null,
      image: '', noImage: '', tableSource: '', decision: '', interaction: '', accessibility: '', source: '', extra: [],
    }
  }
  let current: Draft | null = null

  for (const node of doc.content || []) {
    if (node.type === 'heading' && Number(node.attrs?.level || 1) <= 2) {
      current = fresh(tidy(unbold(plain(node))))
      screens.push(current)
      continue
    }
    if (!current) {
      current = fresh('Presentación del guion')
      screens.push(current)
    }
    if (node.type === 'table') {
      const rows = node.content || []
      const head = rows[0]?.content || []
      const fieldTable = head.length === 2 && (/^campo$/i.test(cellLines(head[0]).join(''))
        || rows.every((row) => (row.content || []).length === 2 && fieldOf(cellLines((row.content || [])[0]).join(' '))))
      if (!fieldTable) {
        // La tabla que se verá en pantalla (comparación).
        current.table = rows.map((row) => (row.content || []).map((cell) => unbold(cellLines(cell).join(' '))))
        continue
      }
      const s = current
      for (const row of rows) {
        const cells = row.content || []
        if (cells.length < 2) continue
        const label = cellLines(cells[0]).join(' ')
        const lines = cells.slice(1).flatMap(cellLines)
        const value = lines.join('\n')
        if (!value || /^campo$/i.test(label)) continue
        switch (fieldOf(label)) {
          case 'type': { const t = screenType(value); if (t) { s.type = t; s.typed = true } break }
          case 'section': s.section = unbold(value).split('\n')[0]; break
          case 'instruction': s.instruction = unbold(value); break
          case 'text': s.text.push(...lines); break
          case 'elements': s.elements.push(...lines.map(splitElement)); break
          case 'box': { const e = splitElement(value.replace(/\n/g, ' ')); s.box = e.body ? { label: e.label, text: e.body } : { label: 'Ten en cuenta', text: e.label }; break }
          case 'stem': s.question = { ...(s.question || { options: [], ok: '', ko: '' }), stem: unbold(value) }; break
          case 'options': s.question = { ...(s.question || { stem: '', ok: '', ko: '' }), options: parseOptions(lines) }; break
          case 'feedback': {
            const q = s.question || { stem: '', options: [], ok: '', ko: '' }
            for (const raw of lines) {
              const line = unbold(unlist(raw))
              const ok = /^(acierto|correcta|si aciertas|bien logrado)[^:]*:\s*([\s\S]+)$/i.exec(line)
              const ko = /^(error|incorrecta|si te equivocas|revisa)[^:]*:\s*([\s\S]+)$/i.exec(line)
              if (ok) q.ok = ok[2]
              else if (ko) q.ko = ko[2]
              else q.ok = q.ok ? `${q.ok} ${line}` : line
            }
            s.question = q
            break
          }
          case 'image': {
            const v = unbold(value).replace(/\n/g, ' ')
            if (/^(sin imagen|no lleva|no requiere|ninguna)/i.test(v)) s.noImage = v.replace(/^sin imagen[:.]?\s*/i, '')
            else s.image = v
            break
          }
          case 'tableSource': s.tableSource = unbold(value); break
          case 'decision': s.decision = unbold(value); break
          case 'interaction': s.interaction = s.interaction ? `${s.interaction}\n${unbold(value)}` : unbold(value); break
          case 'accessibility': s.accessibility = unbold(value); break
          case 'source': s.source = unbold(value); break
          default: s.extra.push({ label: unbold(label), text: unbold(value) })
        }
      }
      continue
    }
    current.text.push(...nodeLines(node))
  }

  // Guiones anteriores, sin «Tipo»: se deduce de lo que trae cada pantalla.
  return screens
    .filter((screen) => screen.title || screen.text.length || screen.extra.length)
    .map(({ typed, ...screen }, i, all) => {
      if (typed) return screen
      const titled = screenType(screen.title)
      const type: LbScreenType = i === 0 && /portada|bienvenid/i.test(screen.title) ? 'portada'
        : titled && titled !== 'expositiva' ? titled
        : /pestañ/i.test(screen.interaction) ? 'pestanas'
        : /acorde/i.test(screen.interaction) ? 'acordeon'
        : /tarjeta/i.test(screen.interaction) ? 'tarjetas'
        : /\bpasos?\b/i.test(screen.interaction) ? 'pasos'
        : /pregunta|comprobaci/i.test(screen.interaction) ? 'pregunta'
        : i === all.length - 1 && /referencia/i.test(screen.title) ? 'referencias'
        : 'expositiva'
      return legacy({ ...screen, type })
    })
}

/**
 * En los guiones anteriores los elementos de un interactivo venían dentro de
 * «Interacción» (una línea de presentación y una por elemento) y el menú, en
 * el texto: se pasan a su lugar para que la maqueta los muestre.
 */
function legacy(screen: LbGuionScreen): LbGuionScreen {
  const s = { ...screen }
  const listed = (lines: string[]) => lines.filter((line) => /^(•|\d+\.)\s+/.test(line) || /^[^:]{2,70}:\s+\S/.test(line))
  if (!s.elements.length && ['pestanas', 'acordeon', 'tarjetas', 'pasos', 'infografia', 'puntos', 'relacionar'].includes(s.type)) {
    const lines = s.interaction.split('\n').map((line) => line.trim()).filter(Boolean)
    const items = listed(lines.slice(1))
    if (items.length >= 2) {
      s.elements = items.map(splitElement)
      s.interaction = lines.filter((line) => !items.includes(line)).join('\n')
    }
  }
  if (s.type === 'menu' && !s.elements.length && s.text.length > 2) {
    s.elements = s.text.filter((line) => line !== s.title && !/^tu recorrido$/i.test(line)).map((line) => ({ label: unlist(line), body: '' }))
    s.text = []
  }
  if (s.type === 'portada' && /^(portada|bienvenida)$/i.test(s.title) && s.text.length) s.title = unbold(s.text.shift()!)
  if (s.type === 'ayuda' && s.text.join(' ').length > 180) {
    s.extra = [{ label: 'Texto de ayuda del guion', text: s.text.join(' ') }, ...s.extra]
    s.text = []
  }
  return s
}

// ── Pantallas con su número, su tema y su navegación ─────────────────────────

type Screen = LbGuionScreen & { n: number; tab: number; nav: Array<[string, string]> }

function arrange(raw: LbGuionScreen[]): { screens: Screen[]; tabs: string[] } {
  const used = new Set<string>()
  let p = 0
  const screens: Screen[] = raw.map((screen, i) => {
    let id = screen.id
    if (!id || used.has(id)) {
      if (screen.type === 'ayuda' && !used.has('AYU')) id = 'AYU'
      else if (screen.type === 'contraportada' && !used.has('FIN')) id = 'FIN'
      else { do { p += 1; id = `P${String(p).padStart(2, '0')}` } while (used.has(id)) }
    } else {
      const m = /^P(\d+)/.exec(id)
      if (m) p = Math.max(p, Number(m[1]))
    }
    used.add(id)
    return { ...screen, id, n: i + 1, tab: -1, nav: [] }
  })

  // Las pestañas del pie son los temas, en el orden en que aparecen.
  const tabs: string[] = []
  let section = ''
  for (const screen of screens) {
    if (screen.section) section = screen.section
    else screen.section = section
    if (/^tema\b/i.test(screen.section) && !tabs.includes(screen.section)) tabs.push(screen.section)
    screen.tab = tabs.indexOf(screen.section)
  }

  const menu = screens.find((s) => s.type === 'menu')?.id
  const help = screens.find((s) => s.type === 'ayuda')?.id
  screens.forEach((screen, i) => {
    const prev = screens[i - 1]
    const next = screens[i + 1]
    const nav: Array<[string, string]> = []
    if (help && screen.id !== help && screen.type !== 'contraportada') nav.push(['Ayuda', help])
    if (screen.type === 'portada') { if (next) nav.push(['Iniciar', next.id]) }
    else if (screen.type === 'contraportada') { nav.push(['Regresar', 'EXT:LMS']); nav.push(['Volver al inicio', screens[0].id]) }
    else {
      if (screen.type === 'ayuda') nav.push(['Volver', 'pantalla de origen'])
      if (prev) nav.push(['Atrás', prev.id])
      if (menu && screen.id !== menu) nav.push(['Menú', menu])
      if (next) nav.push(['Siguiente', next.id])
    }
    screen.nav = nav
  })
  return { screens, tabs }
}

// ── OOXML ────────────────────────────────────────────────────────────────────

const EMU = 914400
const W = 12192000
const H = 6858000
const inch = (value: number) => Math.round(value * EMU)

// XML 1.0 solo admite tabulador, salto y retorno entre los caracteres de control.
const xml = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[^\x09\x0A\x0D\x20-퟿-�]/g, '')

const hex = (value: string, fallback: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(value || '')
  return (m ? m[1] : fallback).toUpperCase()
}

/** Mezcla un color con blanco: 0 deja el color, 1 lo vuelve blanco. */
function tint(color: string, amount: number): string {
  const n = parseInt(color, 16)
  const mix = (c: number) => Math.round(c + (255 - c) * amount)
  return [mix((n >> 16) & 255), mix((n >> 8) & 255), mix(n & 255)].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()
}

type Brand = { accent: string; dark: string; hl: string; text: string; muted: string; tint: string; soft: string; font: string }

type Run = { text: string; size: number; bold?: boolean; italic?: boolean; color: string; caps?: boolean }
type Para = { runs: Run[]; bullet?: boolean; align?: 'l' | 'ctr' | 'r'; after?: number }
type Box = {
  x: number; y: number; w: number; h: number
  fill?: string; line?: string; lineW?: number; dash?: boolean; geom?: string; round?: number
  paras?: Para[]
  anchor?: 't' | 'ctr' | 'b'
  inset?: number
  cols?: number
  name?: string
}
type Pic = { kind: 'pic'; x: number; y: number; w: number; h: number; rel: string; name: string }
type Table = { kind: 'table'; x: number; y: number; w: number; rows: string[][]; size: number; widths?: number[]; brand: Brand; rowH?: number }
type Shape = Box | Pic | Table

/** Texto con **negrita** en sus corridas. */
function runs(text: string, size: number, color: string, extra: Partial<Run> = {}): Run[] {
  const out: Run[] = []
  for (const part of text.split(/(\*\*[^*]+\*\*)/)) {
    if (!part) continue
    const bold = /^\*\*[^*]+\*\*$/.test(part)
    out.push({ text: bold ? part.slice(2, -2) : part, size, color, ...extra, bold: bold || extra.bold })
  }
  return out.length ? out : [{ text: '', size, color }]
}

function textParas(lines: string[], size: number, color: string): Para[] {
  return lines.filter((line) => line.trim()).map((line) => {
    const bullet = /^(•|-)\s+/.test(line)
    return { runs: runs(bullet ? line.replace(/^(•|-)\s+/, '') : line, size, color), bullet }
  })
}

function runXml(run: Run, font: string): string {
  return `<a:r><a:rPr lang="es-CO" sz="${Math.round(run.size * 100)}"${run.bold ? ' b="1"' : ''}${run.italic ? ' i="1"' : ''}${run.caps ? ' cap="all" spc="60"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${run.color}"/></a:solidFill><a:latin typeface="${xml(font)}"/><a:cs typeface="${xml(font)}"/></a:rPr><a:t>${xml(run.text)}</a:t></a:r>`
}

function parasXml(paras: Para[], font: string): string {
  return (paras.length ? paras : [{ runs: [] }])
    .map((para) => {
      const indent = para.bullet ? ' marL="228600" indent="-228600"' : ''
      const bu = para.bullet ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : '<a:buNone/>'
      const size = para.runs[0]?.size || 10
      return `<a:p><a:pPr algn="${para.align || 'l'}"${indent}><a:spcAft><a:spcPts val="${Math.round((para.after ?? Math.max(2, size * 0.35)) * 100)}"/></a:spcAft>${bu}</a:pPr>${para.runs.map((run) => runXml(run, font)).join('')}<a:endParaRPr lang="es-CO" sz="${Math.round(size * 100)}" dirty="0"/></a:p>`
    })
    .join('')
}

function boxXml(box: Box, id: number, font: string): string {
  const fill = box.fill ? `<a:solidFill><a:srgbClr val="${box.fill}"/></a:solidFill>` : '<a:noFill/>'
  const line = box.line
    ? `<a:ln w="${Math.round((box.lineW ?? 1) * 12700)}"><a:solidFill><a:srgbClr val="${box.line}"/></a:solidFill>${box.dash ? '<a:prstDash val="dash"/>' : ''}</a:ln>`
    : '<a:ln><a:noFill/></a:ln>'
  const inset = inch(box.inset ?? 0.1)
  const geom = box.geom || (box.round ? 'roundRect' : 'rect')
  const adj = geom === 'roundRect' ? `<a:gd name="adj" fmla="val ${box.round || 12000}"/>` : ''
  const cols = box.cols && box.cols > 1 ? ` numCol="${box.cols}" spcCol="${inch(0.35)}"` : ''
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xml(box.name || `Forma ${id}`)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${inch(box.x)}" y="${inch(box.y)}"/><a:ext cx="${inch(box.w)}" cy="${inch(box.h)}"/></a:xfrm><a:prstGeom prst="${geom}"><a:avLst>${adj}</a:avLst></a:prstGeom>${fill}${line}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="${inset}" tIns="${inset}" rIns="${inset}" bIns="${inset}" anchor="${box.anchor || 't'}"${cols}><a:normAutofit/></a:bodyPr><a:lstStyle/>${parasXml(box.paras || [], font)}</p:txBody></p:sp>`
}

function picXml(pic: Pic, id: number): string {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${xml(pic.name)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic.rel}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${inch(pic.x)}" y="${inch(pic.y)}"/><a:ext cx="${inch(pic.w)}" cy="${inch(pic.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
}

function tableXml(table: Table, id: number, font: string): string {
  const cols = Math.max(...table.rows.map((row) => row.length))
  const weights = table.widths && table.widths.length === cols ? table.widths : Array.from({ length: cols }, () => 1)
  const total = weights.reduce((a, b) => a + b, 0)
  const widths = weights.map((w) => inch((table.w * w) / total))
  const rowH = inch(table.rowH ?? 0.3)
  const b = table.brand
  const cell = (text: string, header: boolean, band: boolean) => {
    const fill = header ? b.hl : band ? b.soft : 'FFFFFF'
    const paras = textParas(text.split('\n'), table.size, b.text).map((para) => ({ ...para, runs: para.runs.map((run) => ({ ...run, bold: run.bold || header })), after: 1 }))
    return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${parasXml(paras, font)}</a:txBody><a:tcPr marL="${inch(0.07)}" marR="${inch(0.07)}" marT="${inch(0.04)}" marB="${inch(0.04)}"><a:lnB w="6350"><a:solidFill><a:srgbClr val="${tint(b.muted, 0.6)}"/></a:solidFill></a:lnB><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`
  }
  const rows = table.rows
    .map((row, r) => `<a:tr h="${rowH}">${Array.from({ length: cols }, (_, c) => cell(row[c] || '', r === 0, r % 2 === 0)).join('')}</a:tr>`)
    .join('')
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Tabla ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${inch(table.x)}" y="${inch(table.y)}"/><a:ext cx="${inch(table.w)}" cy="${rowH * table.rows.length}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${widths.map((w) => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
}

function slideXml(shapes: Shape[], font: string): string {
  const body = shapes
    .map((shape, i) => ('kind' in shape ? (shape.kind === 'pic' ? picXml(shape, i + 2) : tableXml(shape, i + 2, font)) : boxXml(shape, i + 2, font)))
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
}

function notesXml(text: string, font: string): string {
  const paras = text.split('\n').map((line) => ({ runs: [{ text: line, size: 12, color: '000000' }], after: 0 }))
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Imagen de diapositiva"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notas"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${parasXml(paras, font)}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`
}

/**
 * El cuerpo más grande con el que `lines` cabe en una caja de `w`×`h` pulgadas.
 * PowerPoint reajusta el texto al editarlo, pero no al abrir: hay que
 * entregarlo ya a la medida.
 */
function fitBox(lines: string[], w: number, h: number, max: number, min: number, cols = 1): number {
  const parts = lines.flatMap((line) => line.split('\n')).filter((line) => line.trim())
  if (!parts.length) return max
  const colW = (w - 0.25 - (cols - 1) * 0.35) / cols
  for (let size = max; size > min; size -= 0.5) {
    const perLine = (colW * 72) / (size * 0.5)
    const rows = parts.reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / perLine)), 0)
    const height = (rows * size * 1.2) / 72 / cols + (parts.length * size * 0.35) / 72 / cols + 0.25
    if (height <= h) return size
  }
  return min
}

/** Alto que ocupa un texto en una caja de `w` pulgadas con letra `size`. */
function needed(lines: string[], w: number, size: number): number {
  const parts = lines.flatMap((line) => line.split('\n')).filter((line) => line.trim())
  const perLine = ((w - 0.36) * 72) / (size * 0.5)
  const rows = parts.reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / perLine)), 0)
  return (rows * size * 1.2) / 72 + (parts.length * size * 0.35) / 72 + 0.4
}

// ── La maqueta de cada pantalla ──────────────────────────────────────────────

type Ctx = {
  brand: Brand
  kicker: string
  footer: string
  total: number
  tabs: string[]
  logo: { rel: string; w: number; h: number } | null
  code: string
}

const BODY = { x: 0.6, y: 1.45, w: 12.1, h: 4.95 }
const BOTTOM = BODY.y + BODY.h

function chrome(screen: Screen, ctx: Ctx, opts: { title?: boolean; rule?: number } = {}): Shape[] {
  const { brand } = ctx
  const shapes: Shape[] = []
  shapes.push({ x: 0.4, y: opts.rule ?? 0.8, w: 0.045, h: 5.7, fill: brand.hl, name: 'Filete' })
  const section = screen.section && !/^inicio$/i.test(screen.section) && screen.type !== 'portada' ? ` · ${screen.section}` : ''
  shapes.push({ x: 0.6, y: 0.1, w: 6.95, h: 0.34, paras: [{ runs: [{ text: `${ctx.kicker}${section}`, size: 8, bold: true, color: brand.dark, caps: true }] }], inset: 0.02, anchor: 'ctr', name: 'Antetítulo' })
  shapes.push({ x: 7.7, y: 0.1, w: 0.36, h: 0.36, geom: 'ellipse', fill: 'FFFFFF', line: brand.accent, lineW: 1.5, paras: [{ runs: [{ text: '?', size: 11, bold: true, color: brand.dark }], align: 'ctr' }], anchor: 'ctr', inset: 0, name: 'Ayuda' })
  shapes.push({ x: 8.2, y: 0.12, w: 2.25, h: 0.3, round: 50000, fill: brand.hl, paras: [{ runs: [{ text: `${screen.id} · ${SCREEN_LABEL[screen.type]}`, size: 8.5, bold: true, color: brand.text }], align: 'ctr' }], anchor: 'ctr', inset: 0.03, name: 'Pantalla' })
  if (ctx.logo) {
    const h = 0.42
    const w = Math.min(1.9, (ctx.logo.w / ctx.logo.h) * h)
    shapes.push({ kind: 'pic', x: 12.75 - w, y: 0.07, w, h, rel: ctx.logo.rel, name: 'Logo' })
  }
  if (opts.title !== false) {
    const t = screen.title
    shapes.push({ x: 0.6, y: 0.6, w: 12.1, h: 0.8, paras: [{ runs: [{ text: t, size: t.length > 90 ? 17 : t.length > 60 ? 20 : 23, bold: true, color: brand.text }] }], inset: 0.02, anchor: 'ctr', name: 'Título' })
  }
  // Pie: posición, temas, botones y banda legal.
  shapes.push({ x: 0.6, y: 6.68, w: 1.45, h: 0.34, paras: [{ runs: [{ text: `Pantalla ${screen.n} de ${ctx.total}`, size: 8, color: brand.muted }] }], inset: 0.02, anchor: 'ctr', name: 'Posición' })
  if (screen.type !== 'portada') {
    ctx.tabs.forEach((_, i) => {
      const on = i === screen.tab
      shapes.push({ x: 2.1 + i * 0.58, y: 6.72, w: 0.5, h: 0.27, round: 30000, fill: on ? brand.hl : 'FFFFFF', line: on ? brand.hl : tint(brand.muted, 0.55), paras: [{ runs: [{ text: `T${i + 1}`, size: 7.5, bold: true, color: on ? brand.text : brand.muted }], align: 'ctr' }], anchor: 'ctr', inset: 0, name: `T${i + 1}` })
    })
  }
  let right = 12.75
  for (const [control] of screen.nav.filter(([c]) => c !== 'Ayuda').reverse()) {
    const primary = /siguiente|iniciar/i.test(control)
    const w = Math.max(1.25, control.length * 0.085 + 0.6)
    right -= w
    shapes.push({ x: right, y: 6.62, w, h: 0.44, round: 22000, fill: primary ? brand.dark : 'FFFFFF', line: primary ? brand.dark : tint(brand.dark, 0.55), paras: [{ runs: [{ text: control, size: 9.5, bold: true, color: primary ? 'FFFFFF' : brand.dark }], align: 'ctr' }], anchor: 'ctr', inset: 0.03, name: control })
    right -= 0.12
  }
  if (ctx.footer) shapes.push({ x: 0, y: 7.18, w: 13.333, h: 0.32, fill: brand.dark, paras: [{ runs: [{ text: ctx.footer, size: 6.5, color: 'FFFFFF' }], align: 'ctr' }], anchor: 'ctr', inset: 0.03, name: 'Banda legal' })
  return shapes
}

/** Lo que va en las notas: solo lo que el estudiante verá tras una acción. */
function hiddenOf(screen: Screen): string {
  const out: string[] = []
  const withBody = screen.elements.filter((e) => e.body)
  if (withBody.length && !['menu', 'infografia', 'ayuda', 'actividad', 'referencias'].includes(screen.type)) {
    out.push('CONTENIDO OCULTO (se despliega al seleccionar cada elemento)')
    withBody.forEach((e, i) => out.push(`${screen.id}-${i + 1} · ${e.label}: ${e.body}`))
  }
  if (screen.question) {
    const q = screen.question
    if (out.length) out.push('')
    out.push(`RETROALIMENTACIÓN · ${screen.id} (se muestra al responder)`)
    if (q.stem) out.push(`Pregunta: ${q.stem}`)
    q.options.forEach((o, i) => out.push(`   ${String.fromCharCode(97 + i)}) ${o.text}${o.correct ? '  ✓ clave' : ''}${o.discard ? `  · Descarte: ${o.discard}` : ''}`))
    if (q.ok) out.push(`Acierto: ${q.ok}`)
    if (q.ko) out.push(`Error: ${q.ko}`)
  }
  return out.join('\n')
}

/** El recuadro amarillo «Producción», fuera del lienzo. */
function productionBox(screen: Screen): Box {
  const lines: Para[] = []
  const add = (label: string, text: string) => {
    if (text) lines.push({ runs: [{ text: `${label}: `, size: 8, bold: true, color: '5B4300' }, { text, size: 8, color: '3D2E00' }] })
  }
  lines.push({ runs: [{ text: `PRODUCCIÓN · ${screen.id}`, size: 9.5, bold: true, color: '5B4300' }] })
  lines.push({ runs: [{ text: SCREEN_LABEL[screen.type], size: 8.5, color: '5B4300' }] })
  add('Interacción', screen.interaction)
  add('Navegación', screen.nav.map(([control, to]) => `${control} → ${to}`).join(' · '))
  add('Imagen', screen.image ? `sugerencia · ${screen.image}` : screen.noImage ? `sin imagen (${screen.noImage})` : '')
  for (const e of screen.extra) add(e.label, e.text)
  lines.push({ runs: [{ text: `${hiddenOf(screen) ? 'Contenido oculto en las notas. ' : ''}Detalle técnico completo en las notas de producción del final.`, size: 8, italic: true, color: '5B4300' }] })
  const total = lines.reduce((n, p) => n + p.runs.reduce((m, r) => m + r.text.length, 0), 0)
  const size = total > 1400 ? 6.5 : total > 900 ? 7 : 8
  return {
    x: 13.5, y: 0.3, w: 3.9, h: 6.9, fill: 'FFF4C2', line: 'E9C34A', inset: 0.14, name: 'Produccion',
    paras: lines.map((p, i) => ({ ...p, runs: p.runs.map((r) => ({ ...r, size: i === 0 ? r.size : Math.min(r.size, size) })) })),
  }
}

function imageBox(screen: Screen, ctx: Ctx, x: number, y: number, w: number, h: number): Shape[] {
  const { brand } = ctx
  return [
    { x, y, w, h, fill: brand.soft, line: tint(brand.muted, 0.35), dash: true, paras: [{ runs: [{ text: screen.image, size: fitBox([screen.image], w, h - 0.45, 11, 7.5), italic: true, color: brand.muted }], align: 'ctr' }], anchor: 'ctr', inset: 0.22, name: 'Imagen sugerida' },
    { x, y: y + h - 0.32, w, h: 0.32, fill: brand.dark, paras: [{ runs: [{ text: `Sugerencia · ${screen.id}-IMG · propuesto`, size: 7, bold: true, color: 'FFFFFF', caps: true }], align: 'ctr' }], anchor: 'ctr', inset: 0.02, name: 'Rótulo imagen' },
  ]
}

/** Los recuadros toman la forma de su rótulo, como en la propuesta gráfica. */
function noteBox(note: { label: string; text: string }, ctx: Ctx, x: number, y: number, w: number, h: number): Shape[] {
  const { brand } = ctx
  const key = norm(note.label)
  const size = fitBox([note.text], w, h - 0.32, 11.5, 7.5)
  const head = (color: string): Para => ({ runs: [{ text: note.label, size: 9.5, bold: true, color }], after: 3 })
  const body = (color: string): Para[] => textParas([note.text], size, color)
  if (/ten en cuenta|importante/.test(key)) return [{ x, y, w, h, fill: brand.dark, paras: [head(brand.hl), ...body('FFFFFF')], inset: 0.16, anchor: 'ctr', name: 'Recuadro' }]
  if (/caso|escena/.test(key)) return [{ x, y, w, h, fill: brand.tint, paras: [head(brand.dark), ...body(brand.text)], inset: 0.16, anchor: 'ctr', name: 'Recuadro' }]
  if (/sabias|cita/.test(key)) return [
    { x, y, w: 0.05, h, fill: brand.accent },
    { x: x + 0.12, y, w: w - 0.12, h, paras: [head(brand.dark), ...body(brand.text)], inset: 0.1, anchor: 'ctr', name: 'Recuadro' },
  ]
  if (/lleva|aula|aplica/.test(key)) return [{ x, y, w, h, fill: 'FFFFFF', line: brand.dark, dash: true, paras: [head(brand.dark), ...body(brand.text)], inset: 0.16, anchor: 'ctr', name: 'Recuadro' }]
  return [{ x, y, w, h, fill: brand.soft, line: tint(brand.muted, 0.6), paras: [head(brand.dark), ...body(brand.text)], inset: 0.16, anchor: 'ctr', name: 'Recuadro' }]
}

function proseBox(lines: string[], ctx: Ctx, x: number, y: number, w: number, h: number, max = 14, cols = 1): Box {
  return { x, y, w, h, paras: textParas(lines, fitBox(lines, w, h, max, 8, cols), ctx.brand.text), inset: 0.04, cols, name: 'Texto' }
}

function instructionBox(text: string, ctx: Ctx, x: number, y: number, w: number, h = 0.42): Box {
  return { x, y, w, h, paras: [{ runs: [{ text, size: fitBox([text], w, h, 10.5, 8), italic: true, color: ctx.brand.muted }] }], inset: 0.02, anchor: 'ctr', name: 'Instrucción' }
}

/** Texto a la izquierda; imagen y recuadro a la derecha, en mitades equilibradas. */
function proseLayout(screen: Screen, ctx: Ctx, y0: number): Shape[] {
  const shapes: Shape[] = []
  const h0 = BOTTOM - y0
  const lines = screen.text
  const chars = lines.join(' ').length
  if (screen.image || (screen.box && chars > 500)) {
    shapes.push(proseBox(lines, ctx, BODY.x, y0, 7.3, h0, 14))
    let y = y0
    if (screen.image) {
      const ih = screen.box ? 2.6 : 3.5
      shapes.push(...imageBox(screen, ctx, 8.2, y, 4.5, ih))
      y += ih + 0.2
    }
    if (screen.box) shapes.push(...noteBox(screen.box, ctx, 8.2, y, 4.5, Math.min(2.4, BOTTOM - y)))
    return shapes
  }
  const boxH = screen.box ? Math.min(1.7, 0.6 + screen.box.text.length / 160) : 0
  const textH = h0 - (boxH ? boxH + 0.2 : 0)
  shapes.push(proseBox(lines, ctx, BODY.x, y0, BODY.w, textH, 14.5, chars > 1100 ? 2 : 1))
  if (screen.box) shapes.push(...noteBox(screen.box, ctx, BODY.x, y0 + textH + 0.2, BODY.w, boxH))
  return shapes
}

const HELP_CARDS: Array<[string, string, string]> = [
  ['←→', 'Avanza y retrocede', 'Usa las flechas laterales, las teclas ← → o desliza el dedo en tu celular.'],
  ['T1', 'Salta entre temas', 'Las pestañas inferiores te llevan al inicio de cada tema. La resaltada es la actual.'],
  ['+', 'Toca lo interactivo', 'Los botones + abren información, las tarjetas se giran y los pasos se recorren en orden.'],
  ['✓', 'Comprueba lo aprendido', 'Las preguntas te dicen al instante si acertaste y por qué.'],
  ['≡', 'Vuelve al menú', 'El botón «Menú» te lleva al recorrido completo, con lo que ya consultaste.'],
  ['?', 'Vuelve a esta ayuda', 'El botón «?» de la barra superior abre esta pantalla en cualquier momento.'],
]

function questionShapes(screen: Screen, ctx: Ctx): Shape[] {
  const { brand } = ctx
  const shapes: Shape[] = []
  const els = screen.elements
  const q = screen.question
  const hasLeft = screen.text.length > 0 || !!screen.box
  const rx = hasLeft ? 6.55 : BODY.x
  const rw = hasLeft ? 6.15 : 7.3
  if (hasLeft) {
    let ly = BODY.y
    if (screen.instruction) { shapes.push(instructionBox(screen.instruction, ctx, BODY.x, ly, 5.7, 0.6)); ly += 0.65 }
    const boxH = screen.box ? 1.5 : 0
    if (screen.text.length) shapes.push(proseBox(screen.text, ctx, BODY.x, ly, 5.7, BOTTOM - ly - (boxH ? boxH + 0.15 : 0), 12.5))
    if (screen.box) shapes.push(...noteBox(screen.box, ctx, BODY.x, BOTTOM - boxH, 5.7, boxH))
  } else if (screen.image) {
    shapes.push(...imageBox(screen, ctx, 8.2, BODY.y, 4.5, 3.8))
  }
  let ry = BODY.y
  if (!hasLeft && screen.instruction) { shapes.push(instructionBox(screen.instruction, ctx, rx, ry, rw, 0.6)); ry += 0.65 }

  if (screen.type === 'relacionar' && els.length) {
    const pairs = els.slice(0, 6)
    const colW = (rw - 0.6) / 2
    const rh = Math.min(0.62, (5.9 - ry) / pairs.length - 0.08)
    pairs.forEach((p, i) => {
      const other = pairs[(i * 2 + 1) % pairs.length]
      shapes.push({ x: rx, y: ry + i * (rh + 0.08), w: colW, h: rh, round: 15000, fill: brand.soft, line: tint(brand.muted, 0.6), paras: [{ runs: [{ text: `${p.label}  ●`, size: fitBox([p.label], colW, rh, 9.5, 7), color: brand.text }], align: 'r' }], anchor: 'ctr', inset: 0.08 })
      shapes.push({ x: rx + colW + 0.6, y: ry + i * (rh + 0.08), w: colW, h: rh, round: 15000, fill: 'FFFFFF', line: tint(brand.muted, 0.6), paras: [{ runs: [{ text: `●  ${other.body || other.label}`, size: fitBox([other.body], colW, rh, 9.5, 7), color: brand.text }] }], anchor: 'ctr', inset: 0.08 })
    })
    return shapes
  }

  const options = q?.options.length ? q.options.map((o) => o.text) : els.map((e) => e.label)
  shapes.push({ x: rx, y: ry, w: rw, h: 0.28, paras: [{ runs: [{ text: screen.type === 'caso' ? '¿Qué harías?' : 'Pregunta 1 de 1', size: 8.5, bold: true, color: brand.accent, caps: true }] }], inset: 0.02 })
  ry += 0.3
  if (q?.stem) {
    const sh = Math.min(1.1, 0.35 + q.stem.length / 120)
    shapes.push({ x: rx, y: ry, w: rw, h: sh, paras: [{ runs: runs(q.stem, fitBox([q.stem], rw, sh, 12.5, 9), brand.text, { bold: true }) }], inset: 0.02 })
    ry += sh + 0.08
  }
  const oh = Math.min(0.62, (4.9 - ry) / Math.max(1, options.length) - 0.06)
  options.slice(0, 6).forEach((text, i) => {
    shapes.push({ x: rx, y: ry, w: rw, h: oh, round: 15000, fill: 'FFFFFF', line: tint(brand.muted, 0.55), paras: [{ runs: [{ text: `○  ${String.fromCharCode(97 + i)}) `, size: 9.5, bold: true, color: brand.muted }, ...runs(text, fitBox([text], rw - 0.6, oh, 10, 7), brand.text)] }], anchor: 'ctr', inset: 0.1, name: `Opción ${String.fromCharCode(97 + i)}` })
    ry += oh + 0.06
  })
  const by = Math.max(ry + 0.05, 5.0)
  shapes.push({ x: rx, y: by, w: 1.5, h: 0.42, round: 22000, fill: 'FFFFFF', line: brand.dark, paras: [{ runs: [{ text: 'Comprobar', size: 9.5, bold: true, color: brand.dark }], align: 'ctr' }], anchor: 'ctr', inset: 0.02 })
  if (q && (q.ok || q.ko)) {
    const fx = rx + 1.7
    const fw = (rw - 1.7) / 2 - 0.05
    const fh = BOTTOM - by + 0.05
    shapes.push({ x: fx, y: by, w: fw, h: fh, round: 9000, fill: 'FFFFFF', line: '2F9E5B', dash: true, paras: [{ runs: [{ text: '✓ Bien logrado', size: 8, bold: true, color: '2F7D4C' }], after: 1 }, ...textParas([q.ok], fitBox([q.ok], fw, fh - 0.25, 8, 6), brand.muted)], inset: 0.06, name: 'Vista tras acertar' })
    shapes.push({ x: fx + fw + 0.1, y: by, w: fw, h: fh, round: 9000, fill: 'FFFFFF', line: 'C2410C', dash: true, paras: [{ runs: [{ text: '↺ Revisa de nuevo', size: 8, bold: true, color: 'B3410E' }], after: 1 }, ...textParas([q.ko], fitBox([q.ko], fw, fh - 0.25, 8, 6), brand.muted)], inset: 0.06, name: 'Vista tras errar' })
  }
  return shapes
}

function bodyShapes(screen: Screen, ctx: Ctx): Shape[] {
  const { brand } = ctx
  const shapes: Shape[] = []
  const els = screen.elements
  let y = BODY.y
  const lead = () => {
    if (screen.instruction) { shapes.push(instructionBox(screen.instruction, ctx, BODY.x, y, BODY.w)); y += 0.46 }
    if (screen.text.length) {
      const h = Math.min(1.6, 0.35 + screen.text.join(' ').length / 260)
      shapes.push(proseBox(screen.text, ctx, BODY.x, y, BODY.w, h, 13))
      y += h + 0.1
    }
  }
  const foot = () => {
    if (screen.tableSource) shapes.push({ x: BODY.x, y: 6.08, w: BODY.w, h: 0.36, paras: [{ runs: [{ text: screen.tableSource, size: 7.5, italic: true, color: brand.muted }] }], inset: 0.02, name: 'Fuente' })
  }

  switch (screen.type) {
    case 'menu': {
      shapes.push(instructionBox(screen.instruction || 'Sigue el orden propuesto o elige una sección. Cada una se marca como «Consultado» cuando la visitas.', ctx, BODY.x, y, BODY.w))
      const items = els.length ? els : ctx.tabs.map((tab) => ({ label: tab, body: '' }))
      const cols = items.length > 10 ? 3 : 2
      const w = (BODY.w - (cols - 1) * 0.25) / cols
      items.slice(0, 15).forEach((item, i) => {
        const x = BODY.x + (i % cols) * (w + 0.25)
        shapes.push({ x, y: 2.0 + Math.floor(i / cols) * 0.9, w, h: 0.74, round: 22000, fill: 'FFFFFF', line: tint(brand.dark, 0.6), paras: [{ runs: [{ text: '○  ', size: 11, color: brand.muted }, { text: item.label, size: item.label.length > 70 ? 9 : 10.5, bold: true, color: brand.text }, ...(item.body ? [{ text: `   → ${item.body}`, size: 9, color: brand.muted }] : [])] }], anchor: 'ctr', inset: 0.15, name: `Menú ${i + 1}` })
      })
      break
    }
    case 'ayuda': {
      shapes.push({ x: BODY.x, y: 1.4, w: BODY.w, h: 0.3, paras: [{ runs: [{ text: 'Antes de empezar', size: 8.5, bold: true, color: brand.accent, caps: true }] }], inset: 0.02 })
      const icons = ['←→', 'T1', '+', '✓', '≡', '?']
      const cards: Array<[string, string, string]> = els.length >= 3 ? els.slice(0, 6).map((e, i) => [icons[i], e.label, e.body]) : HELP_CARDS
      cards.forEach(([icon, title, text], i) => {
        const x = BODY.x + (i % 3) * 4.1
        const top = 1.9 + Math.floor(i / 3) * 2.1
        shapes.push({ x, y: top, w: 3.85, h: 1.9, round: 9000, fill: brand.soft, line: tint(brand.muted, 0.7) })
        shapes.push({ x: x + 0.18, y: top + 0.18, w: 0.55, h: 0.55, geom: 'ellipse', fill: brand.accent, paras: [{ runs: [{ text: icon, size: 10, bold: true, color: 'FFFFFF' }], align: 'ctr' }], anchor: 'ctr', inset: 0 })
        shapes.push({ x: x + 0.85, y: top + 0.18, w: 2.9, h: 0.55, paras: [{ runs: [{ text: `${i + 1} · ${title}`, size: 10.5, bold: true, color: brand.text }] }], anchor: 'ctr', inset: 0.02 })
        shapes.push({ x: x + 0.18, y: top + 0.85, w: 3.5, h: 0.95, paras: textParas([text], fitBox([text], 3.5, 0.95, 10, 7.5), brand.muted), inset: 0.02 })
      })
      shapes.push({ x: BODY.x, y: 6.08, w: BODY.w, h: 0.42, round: 20000, fill: brand.tint, paras: [{ runs: [{ text: screen.text.join(' ') || 'Tu avance se guarda automáticamente.', size: 9.5, bold: true, color: brand.dark }] }], anchor: 'ctr', inset: 0.12 })
      break
    }
    case 'comparacion': {
      lead()
      const rows = screen.table.length ? screen.table : els.map((e) => [e.label, e.body])
      if (rows.length) {
        const rowH = Math.max(0.28, Math.min(0.7, (6.0 - y - (screen.box ? 0.75 : 0)) / rows.length))
        const longest = Math.max(...rows.flat().map((c) => c.length))
        const size = rows.length > 8 || longest > 220 ? 8 : rows.length > 5 || longest > 140 ? 9 : 10.5
        shapes.push({ kind: 'table', x: BODY.x, y, w: BODY.w, rows, size, brand, rowH })
      }
      if (screen.box) shapes.push(...noteBox(screen.box, ctx, BODY.x, 5.35, BODY.w, 0.68))
      foot()
      break
    }
    case 'pestanas': {
      lead()
      const n = Math.max(1, Math.min(els.length, 6))
      const w = BODY.w / n
      els.slice(0, 6).forEach((e, i) => shapes.push({ x: BODY.x + i * w, y, w: w - 0.04, h: 0.48, fill: i === 0 ? brand.hl : brand.soft, line: i === 0 ? brand.hl : tint(brand.muted, 0.65), paras: [{ runs: [{ text: e.label, size: e.label.length > 30 ? 8.5 : 10, bold: true, color: brand.text }], align: 'ctr' }], anchor: 'ctr', inset: 0.05, name: `Pestaña ${i + 1}` }))
      y += 0.5
      const room = 6.02 - y
      const size = fitBox([els[0]?.body || ''], BODY.w, room, 13, 8)
      const h = Math.min(room, Math.max(1.4, needed([els[0]?.body || ''], BODY.w, size)))
      shapes.push({ x: BODY.x, y, w: BODY.w, h, fill: 'FFFFFF', line: brand.hl, lineW: 1.5, paras: textParas([els[0]?.body || '—'], size, brand.text), inset: 0.18, name: 'Panel' })
      foot()
      break
    }
    case 'acordeon': {
      lead()
      const room = Math.max(1.2, 6.02 - y - (els.length - 1) * 0.48 - 0.5)
      const openSize = fitBox([els[0]?.body || ''], BODY.w, room, 12.5, 8)
      const openH = Math.min(room, Math.max(1.2, needed([els[0]?.body || ''], BODY.w, openSize)))
      els.forEach((e, i) => {
        if (i === 0) {
          shapes.push({ x: BODY.x, y, w: BODY.w, h: 0.46, fill: brand.hl, paras: [{ runs: [{ text: `−  ${e.label}`, size: 10.5, bold: true, color: brand.text }] }], anchor: 'ctr', inset: 0.15 })
          y += 0.46
          shapes.push({ x: BODY.x, y, w: BODY.w, h: openH, fill: 'FFFFFF', line: brand.hl, paras: textParas([e.body || '—'], openSize, brand.text), inset: 0.16 })
          y += openH + 0.06
        } else if (y < 6.0) {
          shapes.push({ x: BODY.x, y, w: BODY.w, h: 0.42, fill: brand.soft, line: tint(brand.muted, 0.65), paras: [{ runs: [{ text: `+  ${e.label}`, size: 10, bold: true, color: brand.text }] }], anchor: 'ctr', inset: 0.15 })
          y += 0.48
        }
      })
      foot()
      break
    }
    case 'tarjetas': {
      lead()
      const n = Math.max(1, Math.min(els.length, 5))
      const w = (BODY.w - (n - 1) * 0.25) / n
      const h = Math.min(2.6, 6.0 - y - (screen.box ? 0.8 : 0))
      const top = y + Math.max(0, (6.0 - y - (screen.box ? 0.8 : 0) - h) / 2)
      els.slice(0, 5).forEach((e, i) => shapes.push({ x: BODY.x + i * (w + 0.25), y: top, w, h, round: 9000, fill: brand.tint, line: brand.hl, lineW: 1.5, paras: [{ runs: [{ text: e.label, size: e.label.length > 60 ? 10 : 12.5, bold: true, color: brand.text }], align: 'ctr' }, { runs: [{ text: 'Gira la tarjeta ↻', size: 8, color: brand.muted }], align: 'ctr' }], anchor: 'ctr', inset: 0.18, name: `Tarjeta ${i + 1}` }))
      if (screen.box) shapes.push(...noteBox(screen.box, ctx, BODY.x, 5.35, BODY.w, 0.68))
      break
    }
    case 'pasos':
    case 'infografia': {
      lead()
      const n = Math.max(1, Math.min(els.length, 6))
      const w = BODY.w / n
      els.slice(0, 6).forEach((e, i) => {
        shapes.push({ x: BODY.x + i * w, y, w: w + 0.12, h: 0.62, geom: i === 0 ? 'homePlate' : 'chevron', fill: i === 0 || screen.type === 'infografia' ? brand.hl : brand.soft, line: brand.hl, paras: [{ runs: [{ text: `${i + 1}. ${e.label}`, size: e.label.length > 28 ? 8.5 : 10, bold: true, color: brand.text }], align: 'ctr' }], anchor: 'ctr', inset: 0.2, name: `Paso ${i + 1}` })
      })
      y += 0.75
      if (screen.type === 'infografia') {
        els.slice(0, 6).forEach((e, i) => shapes.push({ x: BODY.x + i * w + 0.05, y, w: w - 0.1, h: 6.0 - y, paras: textParas([e.body], fitBox([e.body], w - 0.1, 6.0 - y, 11, 7.5), brand.text), inset: 0.06 }))
      } else {
        const room = 6.0 - y
        const size = fitBox([els[0]?.body || ''], BODY.w, room - 0.4, 13, 8)
        const h = Math.min(room, Math.max(1.4, needed([els[0]?.body || ''], BODY.w, size) + 0.35))
        shapes.push({ x: BODY.x, y, w: BODY.w, h, fill: 'FFFFFF', line: brand.hl, paras: [{ runs: [{ text: `1. ${els[0]?.label || ''}`, size: 11, bold: true, color: brand.dark }], after: 4 }, ...textParas([els[0]?.body || ''], size, brand.text)], inset: 0.18, name: 'Panel del paso' })
      }
      foot()
      break
    }
    case 'puntos': {
      let ly = BODY.y
      if (screen.instruction) { shapes.push(instructionBox(screen.instruction, ctx, BODY.x, ly, 5.4, 0.6)); ly += 0.65 }
      if (screen.text.length) shapes.push(proseBox(screen.text, ctx, BODY.x, ly, 5.4, 6.0 - ly, 13))
      const bx = 6.3, bw = 6.4, by = BODY.y, bh = 4.55
      shapes.push({ x: bx, y: by, w: bw, h: bh, fill: brand.soft, line: tint(brand.muted, 0.35), dash: true, paras: [{ runs: [{ text: screen.image || 'Esquema propio por producir', size: 9.5, italic: true, color: brand.muted }], align: 'ctr' }], anchor: 'ctr', inset: 0.7, name: 'Base de los puntos' })
      const spots = els.slice(0, 5)
      spots.forEach((e, i) => {
        const angle = (Math.PI * 2 * i) / Math.max(1, spots.length) - Math.PI / 2
        const cx = bx + bw / 2 + Math.cos(angle) * bw * 0.36
        const cy = by + bh / 2 + Math.sin(angle) * bh * 0.36
        shapes.push({ x: cx - 0.22, y: cy - 0.22, w: 0.44, h: 0.44, geom: 'ellipse', fill: brand.hl, line: 'FFFFFF', lineW: 2, paras: [{ runs: [{ text: String(i + 1), size: 11, bold: true, color: brand.text }], align: 'ctr' }], anchor: 'ctr', inset: 0, name: `Punto ${i + 1} · ${e.label}` })
      })
      shapes.push({ x: bx, y: by + bh + 0.08, w: bw, h: 0.4, paras: [{ runs: [{ text: spots.map((e, i) => `${i + 1} · ${e.label}`).join('    '), size: 8, color: brand.muted }] }], inset: 0.02 })
      break
    }
    case 'pregunta':
    case 'relacionar':
    case 'caso':
      shapes.push(...questionShapes(screen, ctx))
      break
    case 'actividad': {
      if (screen.instruction) { shapes.push(instructionBox(screen.instruction, ctx, BODY.x, y, BODY.w)); y += 0.46 }
      shapes.push({ x: BODY.x, y, w: 7.0, h: 0.3, paras: [{ runs: [{ text: 'Consigna', size: 10, bold: true, color: brand.dark }] }], inset: 0.02 })
      shapes.push(proseBox(screen.text, ctx, BODY.x, y + 0.32, 7.0, 6.0 - y - 0.32, 12.5))
      const crit = els.map((e) => (e.body ? `${e.label}: ${e.body}` : e.label))
      shapes.push({ x: 7.95, y, w: 4.75, h: Math.min(4.2, 5.45 - y), round: 12000, fill: brand.tint, paras: [{ runs: [{ text: 'Producto y criterios', size: 10, bold: true, color: brand.dark }], after: 4 }, ...textParas(crit.map((c) => `• ${c}`), fitBox(crit, 4.6, 3.6, 11, 7.5), brand.text)], inset: 0.2, name: 'Producto y criterios' })
      shapes.push({ x: 7.95, y: 5.55, w: 2.4, h: 0.44, round: 22000, fill: brand.dark, paras: [{ runs: [{ text: 'Responder', size: 9.5, bold: true, color: 'FFFFFF' }], align: 'ctr' }], anchor: 'ctr', inset: 0.02 })
      break
    }
    case 'video': {
      if (screen.instruction) { shapes.push(instructionBox(screen.instruction, ctx, BODY.x, y, BODY.w)); y += 0.46 }
      shapes.push({ x: BODY.x, y, w: 7.3, h: 4.1, fill: '1E2533', paras: [{ runs: [{ text: '▶', size: 26, color: 'FFFFFF' }], align: 'ctr' }, { runs: [{ text: `VIDEO · ${screen.id}-VID`, size: 10, bold: true, color: 'FFFFFF' }], align: 'ctr' }, { runs: [{ text: screen.image || screen.title, size: 9, color: 'C9D1E0' }], align: 'ctr' }], anchor: 'ctr', inset: 0.3, name: 'Reproductor' })
      shapes.push({ x: BODY.x, y: y + 4.18, w: 7.3, h: 0.34, paras: [{ runs: [{ text: 'Desactivar subtítulos   ·   Transcripción (PDF)', size: 8.5, bold: true, color: brand.dark }] }], inset: 0.02 })
      shapes.push(proseBox(screen.text, ctx, 8.2, y, 4.5, 6.0 - y, 12.5))
      break
    }
    case 'podcast': {
      if (screen.instruction) { shapes.push(instructionBox(screen.instruction, ctx, BODY.x, y, BODY.w)); y += 0.46 }
      shapes.push(proseBox(screen.text, ctx, BODY.x, y, 6.6, 6.0 - y, 13))
      shapes.push({ x: 7.5, y: y + 0.4, w: 5.2, h: 2.2, round: 12000, fill: brand.tint, paras: [{ runs: [{ text: '▶  Pódcast', size: 13, bold: true, color: brand.dark }] }, { runs: [{ text: '▁▃▅▂▆▃▁▄▆▂▅▃▁▃▅▂▆▃', size: 16, color: brand.accent }] }, { runs: [{ text: 'Ver transcripción', size: 9.5, bold: true, color: brand.dark }] }], anchor: 'ctr', inset: 0.3, name: 'Reproductor de audio' })
      break
    }
    case 'referencias': {
      const lines = screen.text.length ? screen.text : els.map((e) => (e.body ? `${e.label} ${e.body}` : e.label))
      shapes.push(proseBox(lines, ctx, BODY.x, BODY.y, BODY.w, BODY.h, 11, lines.join(' ').length > 1400 ? 2 : 1))
      break
    }
    default:
      if (screen.instruction) { shapes.push(instructionBox(screen.instruction, ctx, BODY.x, y, BODY.w)); y += 0.46 }
      shapes.push(...proseLayout(screen, ctx, y))
  }
  return shapes
}

function coverShapes(screen: Screen, ctx: Ctx): Shape[] {
  const { brand } = ctx
  const shapes = chrome(screen, ctx, { title: false, rule: 0.4 })
  const w = screen.image ? 7.2 : 10.9
  shapes.push({ x: 1.2, y: 1.35, w: 10.9, h: 0.4, paras: [{ runs: [{ text: ctx.kicker, size: 11, bold: true, color: brand.accent, caps: true }] }], inset: 0.02 })
  shapes.push({ x: 1.2, y: 1.85, w, h: 1.8, paras: [{ runs: [{ text: screen.title, size: screen.title.length > 70 ? 26 : 32, bold: true, color: brand.dark }] }], inset: 0.02 })
  if (screen.text.length) shapes.push({ x: 1.2, y: 3.7, w, h: 1.4, paras: textParas(screen.text, fitBox(screen.text, w, 1.4, 14, 9), brand.muted), inset: 0.02 })
  if (screen.image) shapes.push(...imageBox(screen, ctx, 8.75, 1.4, 3.95, 4.6))
  return shapes
}

function backCoverShapes(screen: Screen, ctx: Ctx): Shape[] {
  const { brand } = ctx
  const message = screen.text.join(' ') || '¡Excelente trabajo! Has finalizado la revisión de este recurso. Regresa al aula y continúa con el desarrollo de las actividades.'
  return [
    { x: 0, y: 0, w: 13.333, h: 7.5, fill: brand.dark },
    { x: 8.2, y: 0.12, w: 2.25, h: 0.3, round: 50000, fill: brand.hl, paras: [{ runs: [{ text: `${screen.id} · ${SCREEN_LABEL[screen.type]}`, size: 8.5, bold: true, color: brand.text }], align: 'ctr' }], anchor: 'ctr', inset: 0.03 },
    { x: 1.4, y: 1.9, w: 10.5, h: 0.5, paras: [{ runs: [{ text: screen.title || 'Fin del recurso', size: 13, bold: true, color: brand.hl, caps: true }], align: 'ctr' }], inset: 0.02 },
    { x: 1.4, y: 2.5, w: 10.5, h: 1.9, paras: [{ runs: [{ text: message, size: message.length > 160 ? 20 : 24, bold: true, color: 'FFFFFF' }], align: 'ctr' }], inset: 0.02, anchor: 'ctr' },
    { x: 4.6, y: 4.8, w: 1.9, h: 0.5, round: 22000, fill: 'FFFFFF', paras: [{ runs: [{ text: 'Regresar', size: 11, bold: true, color: brand.dark }], align: 'ctr' }], anchor: 'ctr', inset: 0.02 },
    { x: 6.8, y: 4.8, w: 2.1, h: 0.5, round: 22000, fill: brand.hl, paras: [{ runs: [{ text: 'Volver al inicio', size: 11, bold: true, color: brand.text }], align: 'ctr' }], anchor: 'ctr', inset: 0.02 },
    { x: 0.6, y: 6.7, w: 2, h: 0.3, paras: [{ runs: [{ text: `Pantalla ${screen.n} de ${ctx.total}`, size: 8, color: 'C9D1E0' }] }], inset: 0.02 },
  ]
}

function screenShapes(screen: Screen, ctx: Ctx): Shape[] {
  if (screen.type === 'portada') return [...coverShapes(screen, ctx), productionBox(screen)]
  if (screen.type === 'contraportada') return [...backCoverShapes(screen, ctx), productionBox(screen)]
  return [...chrome(screen, ctx), ...bodyShapes(screen, ctx), productionBox(screen)]
}

// ── Notas de producción del final ────────────────────────────────────────────

function annexHeader(title: string, ctx: Ctx): Shape[] {
  return [
    { x: 0, y: 0, w: 13.333, h: 0.55, fill: ctx.brand.dark, paras: [{ runs: [{ text: 'NOTAS DE PRODUCCIÓN · para el equipo de diseño y producción — no es una pantalla del recurso', size: 9, bold: true, color: 'FFFFFF' }] }], anchor: 'ctr', inset: 0.25 },
    { x: 0.6, y: 0.72, w: 12.1, h: 0.6, paras: [{ runs: [{ text: title, size: title.length > 90 ? 14 : 17, bold: true, color: ctx.brand.text }] }], anchor: 'ctr', inset: 0.02 },
  ]
}

function annexDivider(ctx: Ctx, screens: Screen[]): Shape[] {
  const interactive = screens.filter((s) => !['portada', 'menu', 'ayuda', 'expositiva', 'cierre', 'referencias', 'contraportada'].includes(s.type)).length
  const images = screens.filter((s) => s.image).length
  return [
    { x: 0, y: 0, w: 13.333, h: 7.5, fill: ctx.brand.dark },
    { x: 0.9, y: 1.3, w: 11.5, h: 0.5, paras: [{ runs: [{ text: `Fin del recurso · ${ctx.code}`, size: 12, bold: true, color: ctx.brand.hl, caps: true }] }], inset: 0.02 },
    { x: 0.9, y: 2.2, w: 11.5, h: 1.2, paras: [{ runs: [{ text: 'Notas de producción', size: 40, bold: true, color: 'FFFFFF' }] }], inset: 0.02 },
    { x: 0.9, y: 3.4, w: 11.5, h: 0.6, paras: [{ runs: [{ text: 'Para el equipo de diseño y producción', size: 18, color: 'DDE3FF' }] }], inset: 0.02 },
    {
      x: 0.9, y: 4.6, w: 11.5, h: 1.4, inset: 0.02,
      paras: [
        { runs: [{ text: `${screens.length} pantallas · ${interactive} con interacción · ${images} imágenes sugeridas`, size: 13, color: 'FFFFFF' }] },
        { runs: [{ text: 'Las notas de cada pantalla guardan solo su contenido oculto. Aquí siguen, pantalla por pantalla, el mecanismo, la decisión pedagógica, la navegación, los estados, los medios y la accesibilidad; después, la ficha, las rutas y el inventario de medios.', size: 11, color: 'C9D1E0' }] },
      ],
    },
  ]
}

function technicalShapes(screen: Screen, ctx: Ctx): Shape[] {
  const { brand } = ctx
  const left: Array<[string, string]> = [
    ['Mecanismo', SCREEN_LABEL[screen.type]],
    ['Decisión pedagógica', screen.decision],
    ['Instrucción', screen.instruction],
    ['Interacción y estados', screen.interaction],
    ['Navegación', screen.nav.map(([control, to]) => `${control} → ${to}`).join(' · ')],
    ['Imagen', screen.image ? `${screen.id}-IMG · ${screen.image}` : screen.noImage ? `Sin imagen: ${screen.noImage}` : 'Sin evaluar'],
  ]
  const right: Array<[string, string]> = [
    ['Accesibilidad', screen.accessibility],
    ['Fuente del contenido', screen.source],
    ['Fuente de la tabla', screen.tableSource],
    ...screen.extra.map((e): [string, string] => [e.label, e.text]),
  ]
  const column = (items: Array<[string, string]>, x: number): Box => {
    const filled = items.filter(([, text]) => text)
    const total = filled.reduce((n, [, t]) => n + t.length, 0)
    const size = total > 1800 ? 8 : total > 1100 ? 9 : 10.5
    return { x, y: 1.45, w: 6.0, h: 5.75, inset: 0.05, paras: filled.flatMap(([label, text]): Para[] => [{ runs: [{ text: label, size: size - 0.5, bold: true, color: brand.dark, caps: true }], after: 1 }, { runs: runs(text, size, brand.text), after: 6 }]) }
  }
  return [...annexHeader(`${screen.id} · ${SCREEN_LABEL[screen.type]} · ${screen.title}`, ctx), column(left, 0.6), column(right, 6.8)]
}

function tablePages(title: string, head: string[], rows: string[][], per: number, ctx: Ctx, widths?: number[], size = 9): Shape[][] {
  const pages: Shape[][] = []
  const count = Math.max(1, Math.ceil(rows.length / per))
  for (let i = 0; i < count; i += 1) {
    const chunk = rows.slice(i * per, (i + 1) * per)
    pages.push([...annexHeader(count > 1 ? `${title} (${i + 1}/${count})` : title, ctx), { kind: 'table', x: 0.6, y: 1.5, w: 12.1, rows: [head, ...chunk], size, brand: ctx.brand, widths, rowH: 0.36 }])
  }
  return pages
}

// ── El paquete ───────────────────────────────────────────────────────────────

const THEME = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Learning Builder"><a:themeElements><a:clrScheme name="LB"><a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1E293B"/></a:dk2><a:lt2><a:srgbClr val="F1F5F9"/></a:lt2><a:accent1><a:srgbClr val="4F46E5"/></a:accent1><a:accent2><a:srgbClr val="F5B301"/></a:accent2><a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="0EA5E9"/></a:accent4><a:accent5><a:srgbClr val="8B5CF6"/></a:accent5><a:accent6><a:srgbClr val="EF4444"/></a:accent6><a:hlink><a:srgbClr val="4F46E5"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme><a:fontScheme name="LB"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="LB"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const CLRMAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
const MASTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>${CLRMAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`
const LAYOUT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout ${NS} preserve="1"><p:cSld name="En blanco"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`
const NOTES_MASTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Imagen de diapositiva"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="381000" y="685800"/><a:ext cx="6096000" cy="3429000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notas"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4343400"/><a:ext cx="5486400" cy="4114800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720"/><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="es-CO"/><a:t>Notas</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>${CLRMAP}<p:notesStyle><a:lvl1pPr marL="0" algn="l" defTabSz="914400"><a:defRPr sz="1200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`

const rels = (items: Array<[string, string, string]>) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`

/** Ancho y alto de un PNG o un JPEG, leídos de su cabecera. */
export function imageSize(data: Buffer): { w: number; h: number; ext: 'png' | 'jpeg' } | null {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) return { w: data.readUInt32BE(16), h: data.readUInt32BE(20), ext: 'png' }
  if (data.length > 4 && data[0] === 0xff && data[1] === 0xd8) {
    let i = 2
    while (i + 9 < data.length) {
      if (data[i] !== 0xff) { i += 1; continue }
      const marker = data[i + 1]
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { h: data.readUInt16BE(i + 5), w: data.readUInt16BE(i + 7), ext: 'jpeg' }
      i += 2 + data.readUInt16BE(i + 2)
    }
  }
  return null
}

/** Para pruebas y para el editor: las pantallas ya numeradas, con su tema y su navegación. */
export function guionPlan(doc: LbDocNode) {
  return arrange(guionScreens(doc))
}

/** El .pptx del guion: las pantallas como maquetas y, al final, las notas de producción. */
export function guionToPptx(doc: LbDocNode, options: {
  title: string
  code?: string
  kicker?: string
  footer?: string
  logo?: Buffer | null
  brand?: { accent?: string; accentDark?: string; highlight?: string; text?: string; muted?: string; font?: string }
}): Buffer {
  const { screens, tabs } = guionPlan(doc)
  const b = options.brand || {}
  const hl = hex(b.highlight || '', 'F5B301')
  const named = (b.font || '').split(',')[0].replace(/["']/g, '').trim()
  const brand: Brand = {
    accent: hex(b.accent || '', '4F46E5'),
    dark: hex(b.accentDark || '', '1F2A44'),
    hl,
    text: hex(b.text || '', '0F172A'),
    muted: hex(b.muted || '', '64748B'),
    tint: tint(hl, 0.82),
    soft: 'F6F7FA',
    // La tipografía del cliente, si es una que PowerPoint conoce por nombre.
    font: named && !/^(system-ui|-apple-system|sans-serif|serif|ui-)/i.test(named) ? named : 'Calibri',
  }
  const logoInfo = options.logo ? imageSize(options.logo) : null
  const ctx: Ctx = {
    brand,
    kicker: options.kicker || options.title,
    footer: options.footer || '',
    total: screens.length,
    tabs,
    logo: logoInfo ? { rel: 'rIdLogo', w: logoInfo.w, h: logoInfo.h } : null,
    code: options.code || options.title,
  }

  const slides: Array<{ xml: string; notes: string }> = []
  for (const screen of screens) slides.push({ xml: slideXml(screenShapes(screen, ctx), brand.font), notes: hiddenOf(screen) || 'Sin contenido oculto en esta pantalla.' })
  slides.push({ xml: slideXml(annexDivider(ctx, screens), brand.font), notes: '' })
  for (const screen of screens) slides.push({ xml: slideXml(technicalShapes(screen, ctx), brand.font), notes: '' })
  const ficha: string[][] = [
    ['ID', ctx.code],
    ['Título', options.title],
    ['Curso y unidad', ctx.kicker],
    ['Pantallas', `${screens.length}: ${screens.map((s) => s.id).join(', ')}`.slice(0, 500)],
    ['Temas', tabs.map((t, i) => `T${i + 1} · ${t}`).join('\n') || '—'],
    ['Formato de destino', 'OVA por pantallas · SCORM 1.2 (HTML5) 16:9, adaptable y sin desplazamiento'],
    ['Convenciones', 'Navegación horizontal; Menú y Ayuda («?») siempre visibles; tratamiento de tú; un elemento consultado se marca «Consultado».'],
    ['Avance', '100 × componentes completados únicos / componentes requeridos. Volver a una pantalla no suma de nuevo.'],
    ['Notas de cada diapositiva', 'Solo contenido oculto: lo que se despliega tras un clic y las retroalimentaciones.'],
  ]
  for (const page of tablePages('Ficha del recurso', ['Campo', 'Valor'], ficha, 10, ctx, [1, 3.4], 10)) slides.push({ xml: slideXml(page, brand.font), notes: '' })
  const routes = screens.flatMap((s) => s.nav.map(([control, to]) => [s.id, control, to]))
  for (const page of tablePages('Rutas de navegación', ['Origen', 'Control', 'Destino'], routes, 13, ctx, [1, 1.4, 1.4])) slides.push({ xml: slideXml(page, brand.font), notes: '' })
  const media = screens.filter((s) => s.image).map((s) => [`${s.id}-IMG`, s.id, s.type === 'video' ? 'video' : 'imagen', s.image, 'propuesto'])
  if (media.length) for (const page of tablePages('Inventario de medios', ['ID', 'Pantalla', 'Tipo', 'Descripción y texto alternativo', 'Situación'], media, 7, ctx, [0.9, 0.7, 0.7, 5, 0.9], 8.5)) slides.push({ xml: slideXml(page, brand.font), notes: '' })

  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const logoExt = logoInfo?.ext === 'jpeg' ? 'jpeg' : 'png'
  const all = slides.map((slide, i) => ({ ...slide, i: i + 1, hasNotes: Boolean(slide.notes) }))

  return createZip([
    {
      path: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${all.map((s) => `<Override PartName="/ppt/slides/slide${s.i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>${s.hasNotes ? `<Override PartName="/ppt/notesSlides/notesSlide${s.i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>` : ''}`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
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
<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId3"/></p:notesMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    },
    {
      path: 'ppt/_rels/presentation.xml.rels',
      data: rels([
        ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
        ['rId2', 'theme', 'theme/theme1.xml'],
        ['rId3', 'notesMaster', 'notesMasters/notesMaster1.xml'],
        ...slides.map((_, i): [string, string, string] => [`rId${i + 10}`, 'slide', `slides/slide${i + 1}.xml`]),
      ]),
    },
    { path: 'ppt/theme/theme1.xml', data: THEME },
    { path: 'ppt/theme/theme2.xml', data: THEME },
    { path: 'ppt/slideMasters/slideMaster1.xml', data: MASTER },
    { path: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]) },
    { path: 'ppt/slideLayouts/slideLayout1.xml', data: LAYOUT },
    { path: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]) },
    { path: 'ppt/notesMasters/notesMaster1.xml', data: NOTES_MASTER },
    { path: 'ppt/notesMasters/_rels/notesMaster1.xml.rels', data: rels([['rId1', 'theme', '../theme/theme2.xml']]) },
    ...(options.logo && logoInfo ? [{ path: `ppt/media/logo.${logoExt}`, data: options.logo }] : []),
    ...all.flatMap((s) => {
      const slideRels: Array<[string, string, string]> = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]
      if (logoInfo && s.xml.includes('rIdLogo')) slideRels.push(['rIdLogo', 'image', `../media/logo.${logoExt}`])
      if (s.hasNotes) slideRels.push(['rIdNotes', 'notesSlide', `../notesSlides/notesSlide${s.i}.xml`])
      return [
        { path: `ppt/slides/slide${s.i}.xml`, data: s.xml },
        { path: `ppt/slides/_rels/slide${s.i}.xml.rels`, data: rels(slideRels) },
        ...(s.hasNotes
          ? [
              { path: `ppt/notesSlides/notesSlide${s.i}.xml`, data: notesXml(s.notes, brand.font) },
              { path: `ppt/notesSlides/_rels/notesSlide${s.i}.xml.rels`, data: rels([['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'], ['rId2', 'slide', `../slides/slide${s.i}.xml`]]) },
            ]
          : []),
      ]
    }),
  ])
}
