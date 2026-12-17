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
