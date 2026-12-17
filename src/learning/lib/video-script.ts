/**
 * Learning Builder · la locución del guion aprobado, en los planos del video.
 *
 * El video dice lo que dice el guion aprobado, palabra por palabra. Aquí se lee
 * ese documento —la tabla de escenas o, si vino corrido, sus párrafos—, se
 * separa lo que se locuta de las indicaciones que lo acompañan, y se pasa a los
 * planos sin perder sus imágenes. No interviene la IA: nada se reescribe.
 *
 * Lo importa la UI y también el API, así que no puede depender de React ni del navegador.
 */
import { clock, newLbId } from './common.js'
import type { LbDocNode } from './doc.js'
import { spokenSeconds, type LbShot, type LbVideoContent } from './video.js'

export type LbScriptScene = { title: string; narration: string; visual?: string; onScreen?: string; notes?: string; seconds?: number }
export type LbScript = {
  /** La versión aprobada del documento de la etapa Guion. */
  version: number
  /** tabla: cada escena es un plano. prosa: cada párrafo lo es. */
  shape: 'tabla' | 'prosa'
  scenes: LbScriptScene[]
  /** Escenas con más de una voz: el builder locuta con una sola. */
  voices: string[]
  /** Versión más nueva que nadie ha aprobado todavía. */
  newer?: number
}
/** Por qué no hay locución aprobada que usar. */
export type LbScriptGap = {
  gap: 'sin-guion' | 'sin-aprobar' | 'ilegible' | 'varios'
  message: string
  /** El texto del documento aprobado cuando no se supo repartir: lo que digan los planos tiene que estar ahí. */
  text?: string
}
export type LbScriptState = LbScript | LbScriptGap
export const hasScript = (state: LbScriptState | null | undefined): state is LbScript => !!state && 'scenes' in state

// ── Leer el HTML de la etapa (lo escriben lb-office.ts y doc.ts: bien formado) ──

type El = { tag: string; attrs: string; kids: Array<El | string> }
const VOID = new Set(['br', 'img', 'hr', 'col', 'input', 'meta', 'link', 'source'])
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (text: string) => text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
  if (code[0] !== '#') return NAMED[code.toLowerCase()] ?? whole
  const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
})

function parse(html: string): El {
  const root: El = { tag: '', attrs: '', kids: [] }
  const stack = [root]
  for (const token of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/gi)) {
    const top = stack[stack.length - 1]
    if (token[4] !== undefined) { top.kids.push(decode(token[4])); continue }
    if (!token[2]) continue
    const tag = token[2].toLowerCase()
    if (token[1]) {
      const at = stack.map((el) => el.tag).lastIndexOf(tag)
      if (at > 0) stack.length = at
      continue
    }
    const el: El = { tag, attrs: token[3] || '', kids: [] }
    top.kids.push(el)
    if (!VOID.has(tag) && !/\/\s*$/.test(el.attrs)) stack.push(el)
  }
  return root
}

const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'div', 'ul', 'ol', 'section', 'table', 'tr', 'td', 'th', 'tbody', 'aside', 'figure', 'pre'])
const SKIP = new Set(['style', 'script', 'svg', 'figcaption'])
type Line = { text: string; bold: string; tag: string }
type Note = { tone: string; text: string }
type Read = { lines: Line[]; notes: Note[] }
const tidy = (text: string) => text.normalize('NFC').replace(/[\s­​﻿]+/g, ' ').trim()

/** Los renglones de una parte del documento, con sus recuadros aparte y sin las tablas que lleve dentro. */
function read(el: El, tables?: El[]): Read {
  const out: Read = { lines: [], notes: [] }
  let line: Line | null = null
  const close = () => { if (line) { line.text = tidy(line.text); line.bold = tidy(line.bold); if (line.text) out.lines.push(line) } line = null }
  const visit = (node: El | string, tag: string, bold: boolean) => {
    if (typeof node === 'string') {
      if (!line) { if (!node.trim()) return; line = { text: '', bold: '', tag } }
      // Solo la negrita con la que abre el renglón: ahí va quién habla.
      if (bold && line.bold.length === line.text.length) line.bold += node
      line.text += node
      return
    }
    if (SKIP.has(node.tag)) return
    if (node.tag === 'br') { close(); return }
    if (node.tag === 'aside') {
      close()
      const tone = /data-nota="([^"]+)"/.exec(node.attrs)?.[1] || 'coment'
      const text = read({ ...node, tag: 'div' }).lines.map((row) => row.text).join('\n')
      if (text) out.notes.push({ tone, text })
      return
    }
    if (node.tag === 'table') { close(); if (tables) { tables.push(node); out.lines.push({ text: '', bold: '', tag: `table:${tables.length - 1}` }) } return }
    const block = BLOCKS.has(node.tag)
    if (block) close()
    const strong = bold || node.tag === 'strong' || node.tag === 'b' || /font-weight:\s*(700|bold)/.test(node.attrs)
    // Un párrafo dentro de un elemento de lista es ese elemento.
    for (const kid of node.kids) visit(kid, block && !(node.tag === 'p' && tag === 'li') ? node.tag : tag, strong)
    if (block) close()
  }
  for (const kid of el.kids) visit(kid, el.tag, false)
  close()
  return out
}

const find = (el: El, tag: string): El[] => el.kids.flatMap((kid) => (typeof kid === 'string' ? [] : kid.tag === tag ? [kid] : kid.tag === 'table' ? [] : find(kid, tag)))
const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim()

// ── Lo que se locuta ─────────────────────────────────────────────────────────

const NARRATOR = /^(?:narraci[oó]n|narrador(?:a|\(a\)|\/a)?(?: o narradora)?|voz(?: en)? off|voz|locuci[oó]n|locutor(?:a|\(a\)|\/a)?|audio)\s*(?:\([^)]*\))?\s*(?::|\s[—–-]\s)\s*/i
const SECTION = /^(?:introducci[oó]n|desarrollo|conclusi[oó]n(?:es)?|cierre|apertura|inicio|despedida|saludo|bienvenida)\s*[:.]?$/i
/** Acotaciones entre corchetes o paréntesis: se interpretan, no se leen. Una cita o una aclaración sí se lee. */
const CUE = /\[[^\]]*\]|\((?:[^)]*\b)?(?:voz en off|en off|off|pausa|m[uú]sica|silencio|[eé]nfasis|efecto|sonido|tono|suspira|r[ií]e|risas?|sonr[ií]e|entusiasta|c[aá]mara|fade|transici[oó]n)\b[^)]*\)/gi
const WHO = /^([\p{Lu}][\p{L} .]{1,40}?)(?:\s*\([^)]*\))?\s*:\s*(?=[«“"—–])/u
const ALONE = /^(\p{Lu}[^:.«“"]{1,60}):$/u
const OPENS = /^[«“"—–]/
const bare = (text: string) => tidy(text).replace(/^[«“"]\s*([^«»“”"]*)\s*[»”"]([.,]?)$/, (_, inner: string, dot: string) => inner.trim() + (/[.!?…]$/.test(inner.trim()) ? '' : dot || '.'))

function spokenOf(cell: Read): { text: string; title?: string; voices: string[]; cues: string[] } {
  const voices: string[] = []; const cues: string[] = []; const said: string[] = []
  let title: string | undefined
  // «Recuerda: «…»» también abre con mayúscula y dos puntos. Es un diálogo si
  // en la escena hay más de una intervención, o si el nombre trae su acotación.
  const turns = cell.lines.filter((line, i) => !NARRATOR.test(line.text) && (WHO.test(line.text) || (ALONE.test(line.text) && OPENS.test(cell.lines[i + 1]?.text || '')))).length
  const speaks = (name: string, whole: string) => words(name.replace(/\([^)]*\)/g, '')) <= 4 && (turns > 1 || /\([^)]*\)\s*:/.test(whole))
  for (const [i, line] of cell.lines.entries()) {
    const alone = ALONE.exec(line.text)
    if (alone && speaks(alone[1], line.text) && OPENS.test(cell.lines[i + 1]?.text || '')) { voices.push(tidy(alone[1].replace(/\(.*$/, ''))); continue }
    if (SECTION.test(line.text)) { title = title || line.text.replace(/[:.]$/, ''); continue }
    let text = tidy(line.text.replace(CUE, (cue) => { cues.push(cue.replace(/^[[(]|[\])]$/g, '').trim()); return ' ' })).replace(/\s+([,.;:!?])/g, '$1')
    const narrator = NARRATOR.exec(text)
    if (narrator) text = text.slice(narrator[0].length)
    else {
      // «Gerente: «¿Cuáles clientes…»»: el nombre dice quién habla, no se lee. Sin comillas, es texto.
const who = WHO.exec(text)
      if (who && speaks(who[1], who[0])) { if (!voices.includes(who[1].trim())) voices.push(who[1].trim()); text = text.slice(who[0].length).replace(/^[—–]\s*/, '') }
    }
    text = bare(text.replace(/^[•▪●·-]\s+/, ''))
    if (text) said.push(text)
  }
  return { text: said.join('\n'), title, voices, cues: cues.filter((cue) => !/^(?:voz )?(?:en )?off$/i.test(cue)) }
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length
const opening = (text: string) => { const all = text.replace(/\n/g, ' ').split(' '); const head = all.slice(0, 7).join(' ').replace(/[,.;:]$/, ''); return all.length > 7 ? `${head}…` : head }

/** «0:25–1:00», «00:05 a 00:11», «12 s». */
function clockRange(text: string): { from?: number; seconds?: number } {
  const marks = [...text.matchAll(/(\d{1,2}):(\d{2})(?::(\d{2}))?/g)].map((m) => (m[3] ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2]))
  if (marks.length >= 2 && marks[1] > marks[0]) return { from: marks[0], seconds: marks[1] - marks[0] }
  const alone = /(\d{1,3})\s*(?:s|seg|segundos?)\b/i.exec(text)
  return alone ? { seconds: +alone[1] } : marks.length ? { from: marks[0] } : {}
}

/** Los rótulos que la descripción de la imagen pone entre comillas. */
function labelsIn(visual: string): string {
  const labels = visual.split(/(?<=[.»])\s+(?=\p{Lu})|\n/u).filter((part) => /r[oó]tulo|en pantalla|texto:/i.test(part) && !/texto alternativo/i.test(part))
    .flatMap((part) => [...part.matchAll(/«([^«»]{2,90})»/g)].map((m) => m[1].trim()))
  return [...new Set(labels)].slice(0, 5).join('\n').slice(0, 400)
}

type Columns = { spoken: number; visual: number; screen: number; time: number; title: number }
const SPOKEN = /^(?:lo que se dice|que se dice|texto (?:a|para) (?:locutar|locucion|audios?|la locucion)|audios?|locucion|voz(?: en)? off|voz|narracion|narrador|dialogos?(?: de la escena)?|parlamento|texto del? (?:audio|narrador)|guion|guion literario|texto de la locucion)(?: |$|\/)/

function columnsOf(cells: string[]): Columns | null {
  const names = cells.map(plain)
  const spoken = names.findIndex((name) => name.length < 60 && SPOKEN.test(name))
  if (spoken < 0) return null
  const at = (rule: RegExp) => names.findIndex((name, i) => i !== spoken && rule.test(name))
  const screen = at(/texto en pantalla|rotulo|palabras? claves?|texto\/imagen|imagen\/texto|texto de apoyo/)
  const visual = names.findIndex((name, i) => i !== spoken && i !== screen && /lo que se ve|visual|descripcion|imagen|plano|video|apoyo|recursos? grafico/.test(name))
  const time = at(/tiempo|duracion|minut/)
  const title = names.findIndex((name, i) => ![spoken, screen, visual, time].includes(i) && /escena|momento|seccion|parte|bloque|plano|^n /.test(name))
  return { spoken, visual, screen, time, title }
}

const SPLIT_AT = 3500
/** Ningún plano admite más texto: lo que no cabe sigue en otro, cortado entre frases. */
function fit(scene: LbScriptScene): LbScriptScene[] {
  if (scene.narration.length <= SPLIT_AT) return [scene]
  const parts: string[] = []
  for (const sentence of scene.narration.split(/(?<=[.!?…])\s+/)) {
    const last = parts.length - 1
    if (last >= 0 && parts[last].length + sentence.length < SPLIT_AT) parts[last] += ` ${sentence}`
    else parts.push(sentence)
  }
  return parts.map((narration, i) => ({ ...scene, title: i ? `${scene.title} (${i + 1})` : scene.title, narration, seconds: undefined }))
}

/** Las filas con cada celda en su columna: una celda combinada ocupa las suyas, y su texto cuenta una sola vez. */
function grid(table: El): Array<Array<Read | undefined> & { wide?: boolean }> {
  const taken: number[] = []
  return find(table, 'tr').map((row) => {
    const cells: Array<Read | undefined> & { wide?: boolean } = []
    const own = row.kids.filter((kid): kid is El => typeof kid !== 'string' && (kid.tag === 'td' || kid.tag === 'th'))
    const span = (cell: El, name: string) => Math.max(1, Number(new RegExp(`${name}="(\\d+)"`).exec(cell.attrs)?.[1]) || 1)
    let at = 0
    const skip = () => { while (taken[at] > 0) { taken[at] -= 1; cells[at] = undefined; at += 1 } }
    for (const cell of own) {
      skip()
      const down = span(cell, 'rowspan') - 1
      cells[at] = read(cell)
      for (let i = span(cell, 'colspan'); i > 0; i -= 1) { taken[at] = down; if (!(at in cells)) cells[at] = undefined; at += 1 }
    }
    skip()
    // Una sola celda a todo lo ancho separa partes, o sigue diciendo el guion.
    cells.wide = own.length === 1 && at > 1 && cells.filter(Boolean).length === 1 && span(own[0], 'colspan') >= at
    return cells
  })
}

function fromTable(table: El): { scenes: LbScriptScene[]; voices: string[]; start?: number } | null {
  const rows = grid(table)
  const textOf = (cell?: Read) => (cell ? cell.lines.map((line) => line.text).join('\n') : '')
  let cols: Columns | null = null
  let first = 0
  for (let i = 0; i < Math.min(rows.length, 8) && !cols; i += 1) { cols = rows[i].length > 1 && !rows[i].wide ? columnsOf(Array.from(rows[i], textOf)) : null; if (cols) first = i + 1 }
  if (!cols) {
    // Dos columnas sin encabezado: la locución a la izquierda y las palabras clave a la derecha.
    const pairs = rows.filter((row) => row.length === 2 && !row.wide)
    const left = pairs.reduce((sum, row) => sum + words(textOf(row[0])), 0), right = pairs.reduce((sum, row) => sum + words(textOf(row[1])), 0)
    if (pairs.length < 3 || pairs.length < rows.length * 0.8 || left / pairs.length < 18 || left < right * 1.5) return null
    cols = { spoken: 0, visual: -1, screen: 1, time: -1, title: -1 }
  }
  const scenes: LbScriptScene[] = []; const voices: string[] = []
  let start: number | undefined, section = ''
  for (const row of rows.slice(first)) {
    if (/^(?:observaciones|referencias|bibliografia|creditos)\b/.test(plain(textOf(row.find((cell) => cell && cell.lines.length))))) break
    if (row.wide) {
      const only = textOf(row[0])
      if (words(only) < 12) { section = only.replace(/\n/g, ' '); continue }
      row[cols.spoken] = row[0]
      if (cols.spoken !== 0) row[0] = undefined
    }
    const said = spokenOf(row[cols.spoken] || { lines: [], notes: [] })
    const seen = row[cols.visual], shown = row[cols.screen]
    const time = clockRange(textOf(row[cols.time]))
    if (start === undefined && time.from !== undefined) start = time.from
    if (said.title) section = said.title
    let visual = [textOf(seen), ...(seen?.notes || []).filter((note) => /imagen|esquema/.test(note.tone)).map((note) => note.text)].filter(Boolean).join('\n')
    let onScreen = textOf(shown)
    // «Palabra clave o imagen de apoyo»: lo corto se rotula; lo largo describe la imagen.
    if (onScreen.length > 220) { visual = [visual, onScreen].filter(Boolean).join('\n'); onScreen = '' }
    if (!onScreen) onScreen = labelsIn([visual, ...(seen?.notes || []).filter((note) => note.tone === 'produccion').map((note) => note.text)].join('\n'))
    if (!said.text && !visual && !onScreen) continue
    if (said.voices.length) voices.push(...said.voices.filter((name) => !voices.includes(name)))
    const notes = [
      ...(said.voices.length ? [`Voces: ${said.voices.join(', ')}`] : []), ...said.cues,
      ...(row[cols.spoken]?.notes || []).map((note) => note.text), ...(seen?.notes || []).filter((note) => !/imagen|esquema/.test(note.tone)).map((note) => note.text),
    ].join('\n')
    const title = textOf(row[cols.title]).replace(/\n/g, ' ').trim()
    scenes.push({
      title: (/[a-záéíóúñ]{3}/i.test(title) ? title : section || (onScreen && onScreen.split('\n')[0].length <= 60 ? onScreen.split('\n')[0] : said.text ? opening(said.text) : `Escena ${scenes.length + 1}`)).slice(0, 200),
      narration: said.text,
      ...(visual ? { visual: visual.slice(0, 2000) } : {}), ...(onScreen ? { onScreen: onScreen.slice(0, 400) } : {}), ...(notes ? { notes: notes.slice(0, 2000) } : {}),
      ...(time.seconds ? { seconds: time.seconds } : {}),
    })
    section = ''
  }
  return scenes.some((scene) => scene.narration) ? { scenes, voices, start } : null
}

const DATA_LINE = /^(?:duraci[oó]n|formato|tipo|objetivo|recurso|curso|unidad|m[oó]dulo|corte|autor(?:a|es)?|versi[oó]n|fecha|video|t[ií]tulo|nombre|c[oó]digo|tono|m[uú]sica|p[uú]blico|voces?|estilo)\b[^:.]{0,60}:/i
const ENDS = /^(?:referencias?(?: bibliogr[aá]ficas)?|bibliograf[ií]a|fuentes?(?: consultadas)?|cr[eé]ditos|derechos de autor|notas? de producci[oó]n)\s*:?$/i

function fromProse(lines: Line[]): LbScriptScene[] {
  const scenes: LbScriptScene[] = []
  let heading = '', begun = false
  for (const line of lines) {
    if (ENDS.test(line.text)) break
    if (line.tag.startsWith('table:')) continue
    if (/^h[1-6]$/.test(line.tag) || SECTION.test(line.text) || (line.bold === line.text && words(line.text) < 14)) { heading = line.text.replace(/[:.]$/, ''); continue }
    const said = spokenOf({ lines: [line], notes: [] }).text
    if (!said) continue
    if (!begun) { if (words(said) < 12 || DATA_LINE.test(line.text)) continue; begun = true }
    const last = scenes[scenes.length - 1]
    // Los elementos de una lista y las frases sueltas siguen al párrafo que las presenta.
    if (last && !heading && (line.tag === 'li' || words(said) < 12) && last.narration.length + said.length < 900) { last.narration += `\n${said}`; continue }
    scenes.push({ title: (heading && begun && heading.length <= 90 ? heading : opening(said)).slice(0, 200), narration: said })
    heading = ''
  }
  return scenes
}

/** Lee el guion. null si el documento no trae una locución reconocible. */
export function readScript(html: string): { shape: LbScript['shape']; scenes: LbScriptScene[]; voices: string[] } | 'varios' | null {
  const tables: El[] = []
  const body = read(parse(html), tables)
  const found = tables.flatMap((table) => { const got = fromTable(table); return got ? [got] : [] })
  if (found.length) {
    // Cada tabla que vuelve a empezar en cero es otro video.
    if (found.filter((row) => row.start === 0).length > 1) return 'varios'
    return { shape: 'tabla', scenes: found.flatMap((row) => row.scenes).flatMap(fit), voices: [...new Set(found.flatMap((row) => row.voices))] }
  }
  const scenes = fromProse(body.lines)
  return scenes.reduce((sum, scene) => sum + words(scene.narration), 0) >= 40 ? { shape: 'prosa', scenes: scenes.flatMap(fit), voices: [] } : null
}

/** Todo el texto del documento, seguido. */
export const scriptText = (html: string): string => {
  const tables: El[] = []
  const of = (el: El): string => {
    return read(el, tables).lines.map((line) => (line.tag.startsWith('table:') ? find(tables[Number(line.tag.slice(6))], 'tr').map((row) => row.kids.map((cell) => (typeof cell === 'string' ? '' : of(cell))).join(' ')).join(' ') : line.text)).join(' ')
  }
  return tidy(of(parse(html)))
}

// ── En los planos ────────────────────────────────────────────────────────────

const flat = (text?: string) => tidy(text || '')
const joined = (rows: Array<{ narration?: string }>) => rows.map((row) => flat(row.narration)).filter(Boolean).join(' ')

/**
 * ¿Los planos dicen lo aprobado? Se compara la locución entera, seguida: partir
 * una escena en dos planos, o añadir uno sin voz, no la cambia.
 */
export function scriptDrift(content: LbVideoContent, script: LbScript): string[] {
  const now = joined(content.shots), due = joined(script.scenes)
  if (now === due) return []
  if (!now) return ['los planos todavía no tienen la locución']
  const missing = script.scenes.filter((scene) => scene.narration && !now.includes(flat(scene.narration))).map((scene) => scene.title)
  const extra = content.shots.filter((shot) => flat(shot.narration) && !due.includes(flat(shot.narration)) && !missing.includes(shot.title)).map((shot) => `«${shot.title}» dice algo que no está en el guion`)
  const all = [...missing.map((title) => `«${title}» no está como se aprobó`), ...extra]
  return all.length ? all : ['las escenas no siguen el orden del guion, o alguna se repite']
}

/** ¿Lo que dice este plano está en el guion aprobado? */
export const saysApproved = (shot: LbShot, script: LbScript): boolean => !flat(shot.narration) || joined(script.scenes).includes(flat(shot.narration))

/**
 * El guion que falta, escrito desde los planos: la tabla de escenas con lo que
 * hoy dicen, para revisarla y aprobarla en su etapa. Al volver a leerla, sale
 * la misma locución.
 */
export function scriptDoc(title: string, content: LbVideoContent): LbDocNode {
  const p = (text: string, bold = false): LbDocNode => ({ type: 'paragraph', content: text ? [{ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) }] : [] })
  const lines = (text?: string) => (text || '').split('\n').map(tidy).filter(Boolean).map((line) => p(line))
  const cell = (type: 'tableHeader' | 'tableCell', inside: LbDocNode[]): LbDocNode => ({ type, content: inside.length ? inside : [p('')] })
  let at = 0
  const rows = content.shots.flatMap((shot) => {
    const from = at; at += shot.seconds
    if (!flat(shot.narration) && (shot.kind === 'title' || shot.kind === 'outro')) return []
    const labels = (shot.onScreen || '').split('\n').map(tidy).filter(Boolean)
    return [{
      type: 'tableRow',
      content: [
        cell('tableCell', [p(shot.title)]),
        cell('tableCell', lines(shot.narration)),
        cell('tableCell', [
          ...lines(shot.visual), ...(labels.length ? [p(`En pantalla: ${labels.map((label) => `«${label}»`).join(', ')}.`)] : []),
          ...(flat(shot.notes) ? [{ type: 'nota', attrs: { tono: 'produccion' }, content: lines(shot.notes) }] : []),
        ]),
        cell('tableCell', [p(`${clock(Math.round(from))}–${clock(Math.round(at))}`)]),
      ],
    }]
  })
  return {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: `Guion técnico del video «${title}»` }] },
      ...lines(content.cover.summary),
      { type: 'table', content: [{ type: 'tableRow', content: ['Escena', 'Lo que se dice', 'Lo que se ve', 'Tiempo'].map((name) => cell('tableHeader', [p(name, true)])) }, ...rows] },
      p(`Duración total estimada: ${clock(Math.round(at))}.`),
    ],
  }
}

/** Por qué este contenido no puede ir a producción definitiva; null si dice lo aprobado. */
export function scriptBlock(content: LbVideoContent, state: LbScriptState): string | null {
  if (hasScript(state)) {
    const drift = scriptDrift(content, state)
    return drift.length ? `La locución no es la del guion aprobado (V${state.version}): ${drift.slice(0, 3).join('; ')}${drift.length > 3 ? ` y ${drift.length - 3} más` : ''}.` : null
  }
  if (!state.text) return state.message
  const said = content.shots.filter((shot) => flat(shot.narration))
  if (!said.length) return state.message
  const foreign = said.filter((shot) => !state.text!.includes(flat(shot.narration)))
  return foreign.length ? `${foreign.slice(0, 3).map((shot) => `«${shot.title}»`).join(', ')}${foreign.length > 3 ? ` y ${foreign.length - 3} más` : ''} ${foreign.length === 1 ? 'dice' : 'dicen'} algo que no está en el guion aprobado.` : null
}

const overlap = (a: string, b: string) => {
  const one = new Set(plain(a).split(' ').filter((word) => word.length > 3)), two = new Set(plain(b).split(' ').filter((word) => word.length > 3))
  return one.size && two.size ? [...one].filter((word) => two.has(word)).length / Math.min(one.size, two.size) : 0
}

function kindOf(scene: LbScriptScene): LbShot['kind'] {
  const seen = plain(`${scene.visual || ''}`)
  if (/captura de|navegador|recorrido por la plataforma/.test(seen)) return 'screencast'
  return /animaci|animad|infografia|esquema|grafico|diagrama/.test(seen) ? 'animation' : 'broll'
}

/** Pasa la locución aprobada a los planos. Cada escena conserva la imagen, el video y el id del plano que ya la contaba. */
export function applyScript(content: LbVideoContent, script: LbScript): LbVideoContent {
  if (!scriptDrift(content, script).length) return { ...content, script: { version: script.version } }
  const old = content.shots
  const used = new Set<LbShot>()
  const shots: LbShot[] = []
  const home = new Map<LbShot, number>()
  const spoken = old.filter((shot) => flat(shot.narration))

  for (const scene of script.scenes) {
    const due = flat(scene.narration)
    // Los planos seguidos que ya dicen esta escena completa se quedan como están.
    const run = due ? spoken.map((_, i) => { const row: LbShot[] = []; for (let j = i; j < spoken.length && joined(row).length < due.length; j += 1) row.push(spoken[j]); return row }).find((row) => row.length && joined(row) === due && row.every((shot) => !used.has(shot))) : undefined
    if (run) { for (const shot of run) { used.add(shot); shots.push(shot); home.set(shot, shots.length) } continue }
    const free = old.filter((shot) => !used.has(shot) && shot.kind !== 'title' && shot.kind !== 'outro')
    const scored = free.map((shot) => ({ shot, score: shot.title === scene.title ? 1 : due ? overlap(shot.narration || '', due) : 0 })).sort((a, b) => b.score - a.score)
    const was = scored[0]?.score >= 0.5 ? scored[0].shot : undefined
    if (was) used.add(was)
    const says = spokenSeconds(scene.narration)
    shots.push({
      ...(was || { id: newLbId('p'), kind: kindOf(scene), seconds: 10 }),
      title: scene.title,
      narration: scene.narration || undefined,
      visual: scene.visual || was?.visual,
      onScreen: scene.onScreen || was?.onScreen,
      notes: scene.notes || was?.notes,
      seconds: says ? Math.max(3, says + 1) : scene.seconds || was?.seconds || 5,
    })
    if (was) home.set(was, shots.length)
  }
  // Lo que se montó sin voz —una imagen, un video— no es locución: se queda tras el plano al que seguía.
  let shift = 0, after = 0
  for (const shot of old) {
    if (home.has(shot)) { after = home.get(shot)!; continue }
    if (used.has(shot) || flat(shot.narration) || shot.kind === 'title' || shot.kind === 'outro' || !(shot.still || shot.clip)) continue
    shots.splice(after + shift, 0, shot); shift += 1
  }
  const title = old.find((shot) => shot.kind === 'title' && !flat(shot.narration)), end = [...old].reverse().find((shot) => shot.kind === 'outro' && !flat(shot.narration))
  return {
    ...content,
    script: { version: script.version },
    shots: [
      title || { id: newLbId('p'), title: 'Cabecera', kind: 'title', seconds: 4, onScreen: content.cover.title || '' },
      ...shots,
      end || { id: newLbId('p'), title: 'Cierre', kind: 'outro', seconds: 4, onScreen: content.cover.title || '' },
    ],
  }
}
