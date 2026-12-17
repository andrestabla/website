/**
 * Learning Builder · buscar y reemplazar en un recurso.
 *
 * Recorre el contenido de cualquier tipo —OVA, lectura, interactiva, pódcast,
 * video o ruta— y mira solo lo que alguien lee o dice: ni direcciones, ni
 * identificadores, ni los destinos de los enlaces. Lo importa la interfaz, pero
 * no depende de ella.
 */

/** Los campos que son texto de personas. Lo que no está aquí no se toca. */
const TEXT_KEYS = new Set([
  'kicker', 'title', 'subtitle', 'summary', 'closing', 'outcomes', 'text', 'caption', 'description', 'back', 'feedback', 'match', 'date', 'brief', 'alt',
  'label', 'intro', 'body', 'name', 'visual', 'narration', 'onScreen', 'notes', 'outcome', 'evidence', 'assessment', 'competencies',
  'audience', 'prerequisites',
])

/** Las listas cuyas partes se pueden señalar en el recurso, y con qué ancla. */
const ANCHORS: Record<string, string> = { lessons: 'lesson', blocks: 'block', scenes: 'scene', cues: 'cue', shots: 'shot', modules: 'module' }

export type FindOptions = { matchCase?: boolean; whole?: boolean }
export type Found = { path: string; anchor: string; before: string; hit: string; after: string; count: number }

/** El destino de un enlace: [texto](destino). Se salta para no romperlo. */
const LINK_TARGET = /(\]\((?:https?:\/\/|mailto:)[^\s)]+\))/g

function pattern(query: string, options: FindOptions): RegExp | null {
  if (!query.trim()) return null
  const literal = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
  return new RegExp(options.whole ? `(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])` : literal, options.matchCase ? 'gu' : 'giu')
}

/** Escribe como estaba escrito: «Estudiante» pasa a «Participante» aunque se pida en minúsculas. */
function dress(hit: string, put: string, options: FindOptions): string {
  if (options.matchCase || !put) return put
  const letters = hit.replace(/[^\p{L}]/gu, '')
  if (letters.length > 1 && letters === letters.toUpperCase()) return put.toUpperCase()
  const first = hit.match(/\p{L}/u)?.[0]
  return first && first !== first.toLowerCase() ? put.replace(/\p{L}/u, (letter) => letter.toUpperCase()) : put
}

function walk(node: unknown, path: string[], anchor: string, visit: (text: string, path: string[], anchor: string) => string): unknown {
  if (typeof node === 'string') return visit(node, path, anchor)
  if (Array.isArray(node)) {
    const mark = ANCHORS[path[path.length - 1]]
    let changed = false
    const next = node.map((row, i) => {
      const id = row && typeof row === 'object' ? (row as { id?: string }).id : undefined
      const out = walk(row, [...path, id || String(i)], mark && id ? `${mark}:${id}` : anchor, visit)
      if (out !== row) changed = true
      return out
    })
    return changed ? next : node
  }
  if (!node || typeof node !== 'object') return node
  let next = node as Record<string, unknown>
  for (const [key, value] of Object.entries(node)) {
    // Un texto suelto, o una lista de textos, solo si su campo se lee; dentro de lo demás se sigue buscando.
    const texts = typeof value === 'string' || (Array.isArray(value) && typeof value[0] === 'string')
    if (texts ? !TEXT_KEYS.has(key) : !value || typeof value !== 'object') continue
    const out = walk(value, [...path, key], key === 'cover' && !path.length ? 'cover' : anchor, visit)
    if (out !== value) next = { ...next, [key]: out }
  }
  return next
}

export function findInContent(content: unknown, query: string, options: FindOptions = {}): Found[] {
  const rule = pattern(query, options)
  if (!rule) return []
  const found: Found[] = []
  walk(content, [], '', (text, path, anchor) => {
    const readable = text.replace(LINK_TARGET, ']')
    const hits = [...readable.matchAll(rule)]
    if (hits.length) {
      const at = hits[0].index ?? 0, end = at + hits[0][0].length
      const tidy = (part: string) => part.replace(/\s+/g, ' ')
      found.push({
        path: path.join('/'), anchor, count: hits.length, hit: hits[0][0],
        before: (at > 36 ? '…' : '') + tidy(readable.slice(Math.max(0, at - 36), at)),
        after: tidy(readable.slice(end, end + 60)) + (readable.length > end + 60 ? '…' : ''),
      })
    }
    return text
  })
  return found
}

/** Reemplaza en todo el recurso o, con `only`, en un solo texto. No muta lo que recibe. */
export function replaceInContent<T>(content: T, query: string, put: string, options: FindOptions = {}, only?: string): { content: T; count: number } {
  const rule = pattern(query, options)
  let count = 0
  if (!rule) return { content, count }
  const next = walk(content, [], '', (text, path) => {
    if (only !== undefined && path.join('/') !== only) return text
    return text.split(LINK_TARGET).map((part, i) => (i % 2 ? part : part.replace(rule, (hit) => { count += 1; return dress(hit, put, options) }))).join('')
  })
  return { content: next as T, count }
}

// ── Los textos de una sola parte, para ajustarlos con el asistente ───────────

/** Cómo se llama cada campo para quien lo lee; lo que no está aquí no se le pide a la IA. */
const FIELD_LABEL: Record<string, string> = {
  kicker: 'Antetítulo', title: 'Título', subtitle: 'Subtítulo', summary: 'Presentación', closing: 'Cierre', outcomes: 'Resultado', text: 'Texto', caption: 'Pie',
  description: 'Descripción', back: 'Reverso', feedback: 'Retroalimentación', match: 'Pareja', label: 'Rótulo', intro: 'Entrada', body: 'Explicación',
  visual: 'Qué se ve', narration: 'Qué se dice', onScreen: 'En pantalla', outcome: 'Resultado', evidence: 'Evidencia', assessment: 'Evaluación',
  competencies: 'Competencia', audience: 'A quién va dirigido', prerequisites: 'Requisitos',
}

export type PartText = { path: string; label: string; text: string }

/** Los textos de la parte señalada y lo que la rodea, para que el ajuste no desentone. */
export function partTexts(content: unknown, anchor: string): { texts: PartText[]; around: string; approved: boolean } {
  const all: Array<PartText & { anchor: string }> = []
  // La locución que viene del guion aprobado se cambia en el guion, no aquí.
  const locked = !!(content as { script?: unknown } | null)?.script
  let approved = false
  walk(content, [], '', (text, path, at) => {
    const key = [...path].reverse().find((part) => part in FIELD_LABEL) || ''
    const named = key && (path[path.length - 1] === key || path[path.length - 2] === key)
    if (named && text.trim()) {
      if (locked && key === 'narration' && at === anchor) approved = true
      else all.push({ path: path.join('/'), label: FIELD_LABEL[key], text, anchor: at })
    }
    return text
  })
  const mine = all.map((row, i) => (row.anchor === anchor ? i : -1)).filter((i) => i >= 0)
  const near = mine.length ? [...all.slice(Math.max(0, mine[0] - 4), mine[0]), ...all.slice(mine[mine.length - 1] + 1, mine[mine.length - 1] + 4)] : []
  return {
    texts: mine.map((i) => ({ path: all[i].path, label: all[i].label, text: all[i].text })),
    around: near.filter((row) => row.anchor !== anchor).map((row) => row.text.replace(/\s+/g, ' ').slice(0, 400)).join('\n'),
    approved,
  }
}

/** Pone los textos aceptados, salvo los que alguien cambió mientras tanto. No muta lo que recibe. */
export function putTexts<T>(content: T, changes: Array<{ path: string; from: string; to: string }>): { content: T; put: number } {
  const byPath = new Map(changes.map((row) => [row.path, row]))
  let put = 0
  const next = walk(content, [], '', (text, path) => {
    const row = byPath.get(path.join('/'))
    if (!row || row.from !== text) return text
    put += 1
    return row.to
  })
  return { content: next as T, put }
}

export type DiffBit = { kind: 'same' | 'new' | 'old'; text: string }
/** Qué palabras entran y cuáles salen entre dos versiones de un texto. */
export function wordDiff(from: string, to: string): DiffBit[] {
  const a = from.match(/\s+|[^\s]+/g) || [], b = to.match(/\s+|[^\s]+/g) || []
  if (a.length * b.length > 4_000_000) return [{ kind: 'old', text: from }, { kind: 'new', text: to }]
  const width = b.length + 1
  const best = new Uint16Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) {
    best[i * width + j] = a[i] === b[j] ? best[(i + 1) * width + j + 1] + 1 : Math.max(best[(i + 1) * width + j], best[i * width + j + 1])
  }
  const out: DiffBit[] = []
  const add = (kind: DiffBit['kind'], text: string) => { const last = out[out.length - 1]; if (last?.kind === kind) last.text += text; else out.push({ kind, text }) }
  let i = 0, j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { add('same', a[i]); i += 1; j += 1 }
    else if (i < a.length && (j >= b.length || best[(i + 1) * width + j] >= best[i * width + j + 1])) { add('old', a[i]); i += 1 }
    else { add('new', b[j]); j += 1 }
  }
  return out
}
