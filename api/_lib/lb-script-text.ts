/**
 * Learning Builder · los textos que una pieza guarda dentro de su programa.
 *
 * No todo lo que una pieza dice está en su HTML. Una actividad interactiva
 * lleva en su script lo que solo aparece al responder: la retroalimentación de
 * cada ítem, los avisos, el rótulo de los resultados. Esos textos no son nodos
 * del documento —el programa los pinta cuando hace falta—, así que la capa que
 * retoca nodos (lb-mirror-html.ts) no llega a ellos.
 *
 * Aquí se leen los scripts incrustados de la página, se localizan sus cadenas
 * de texto y se numeran en orden. Un retoque `script` dice «la cadena N vale
 * ahora esto», y al servir la página se reescribe esa cadena en el propio
 * script, antes de que se ejecute: el programa ni se entera de que lo que
 * muestra ya no es lo que traía.
 *
 * A diferencia de los nodos del documento, esta numeración la hace el
 * servidor y solo el servidor —el editor recibe la lista ya hecha—, de modo
 * que no hay dos recorridos que puedan discrepar.
 *
 * Lo delicado es no tocar el programa. Se reescribe únicamente el interior de
 * una cadena, con las mismas comillas y bien escapado; y si un script no se
 * deja leer con seguridad (termina a media cadena, por ejemplo), no se ofrece
 * ninguna de sus cadenas.
 */
import type { LbListItem, LbPatch } from '../../src/learning/lib/final.js'

export type ScriptString = {
  /** Posición en la numeración de la página. */
  at: number
  /** Lo que la cadena dice, ya sin escapes. */
  value: string
  /** La clave bajo la que está, si es el valor de una («fb», «titulo»). */
  label: string
  /**
   * true si parece un valor del programa y no un texto para leer (un modo,
   * una clave): se puede cambiar, pero cambiarlo puede romper la pieza.
   */
  internal: boolean
  /**
   * Dónde está dentro de los datos del programa, cuando está en ellos:
   * `['PARTES', 0, 'items', 2, 'fb']` es la retroalimentación del tercer ítem
   * de la primera parte. Con esto el editor arma fichas —una por ítem, con sus
   * campos— en vez de una lista suelta. null si no cuelga de ningún dato
   * declarado (un aviso escrito dentro de una función, por ejemplo).
   */
  path: Array<string | number> | null
  /** Dónde está en la página: sirve para ordenar los campos de una ficha como en el programa. */
  pos: number
  /** El archivo del que se trajo, si no era un script de la propia página. */
  file?: string
}

type Found = Omit<ScriptString, 'pos'> & { start: number; end: number; quote: string; json: boolean }

/**
 * Una regla del programa: un número o un sí/no del que depende cómo se
 * comporta la pieza —el umbral para aprobar, los intentos, cuántos aciertos
 * abren cada banda de resultados—. No son textos, así que llevan su propia
 * numeración y su propio retoque (`rule`).
 */
export type ScriptRule = {
  at: number
  value: string
  kind: 'number' | 'boolean'
  /** De dónde es: el nombre de la constante, la clave, o la comparación en que aparece. */
  label: string
  /** true si parece un contador o una variable de trabajo del programa, no una regla de la pieza. */
  internal: boolean
  /** Dónde está dentro de los datos del programa; ver `ScriptString.path`. */
  path: Array<string | number> | null
  pos: number
  file?: string
}
type FoundRule = Omit<ScriptRule, 'pos'> & { start: number; end: number }

/**
 * Una lista de los datos del programa —las partes, los ítems de una parte,
 * las opciones de una pregunta—. Se numeran como los textos, y con su número
 * un retoque `list` dice qué elementos quedan, en qué orden, y cuáles son
 * copias nuevas: así se añaden y se quitan ítems sin tocar el código.
 */
export type ScriptList = {
  at: number
  /** Dónde está dentro de los datos: `['PARTES', 0, 'items']`. */
  path: Array<string | number>
  /** Dónde abre y cierra en la página, y dónde está cada elemento. */
  open: number
  close: number
  elems: Array<[number, number]>
  file?: string
}

type Scan = { strings: Found[]; rules: FoundRule[]; lists: ScriptList[] }

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
/** Un script traído de un archivo aparte; ver `lb-inline-scripts`. */
const BROUGHT = /\bdata-lb-src\s*=/

/** Tras estas palabras, una barra abre una expresión regular y no divide. */
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'void', 'delete', 'throw', 'new', 'instanceof', 'yield', 'await'])

/** Llamadas cuyo argumento es un selector, un evento o un nombre: nunca texto para leer. */
const NOT_TEXT_CALLS = new Set([
  'querySelector', 'querySelectorAll', 'closest', 'matches', 'getElementById', 'getElementsByClassName',
  'getElementsByTagName', 'getElementsByName', 'createElement', 'createElementNS', 'addEventListener',
  'removeEventListener', 'setAttribute', 'getAttribute', 'removeAttribute', 'hasAttribute', 'toggleAttribute',
  'add', 'remove', 'toggle', 'contains', 'getItem', 'setItem', 'removeItem', 'setProperty', 'getPropertyValue',
  'require', 'import', 'getContext', 'dispatchEvent', 'Event', 'CustomEvent', 'RegExp', 'setData', 'getData',
  'LMSGetValue', 'LMSSetValue', 'GetValue', 'SetValue', 'fetch', 'open', 'postMessage', 'animate', 'insertAdjacentHTML',
])

function unescape(body: string): string {
  return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])/g, (_m, esc: string) => {
    if (esc[0] === 'u' && esc[1] === '{') return String.fromCodePoint(parseInt(esc.slice(2, -1), 16))
    if (esc[0] === 'u' && esc.length === 5) return String.fromCharCode(parseInt(esc.slice(1), 16))
    if (esc[0] === 'x' && esc.length === 3) return String.fromCharCode(parseInt(esc.slice(1), 16))
    if (esc === '\n' || esc === '\r\n' || esc === '\r') return ''
    return ({ n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' } as Record<string, string>)[esc] ?? esc
  })
}

/** El interior de una cadena con el texto nuevo, escapado para sus comillas. */
function escapeFor(value: string, quote: string, json: boolean): string {
  let out = value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/\t/g, '\\t')
  out = out.split(quote).join(`\\${quote}`)
  if (quote === '`') out = out.replace(/\$\{/g, '\\${')
  // Un «</script» dentro de una cadena cerraría la etiqueta que la contiene.
  out = json ? out.replace(/<\//g, '<\\/') : out.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')
  return out.replace(new RegExp('[\\u2028\\u2029]', 'g'), (ch) => `\\u${ch.charCodeAt(0).toString(16)}`)
}

/** ¿Es texto para leer, o un valor del programa? */
function classify(value: string): 'text' | 'internal' | 'no' {
  const text = value.trim()
  if (!/\p{L}{2}/u.test(text)) return 'no'
  if (/^(https?:|data:|#[0-9a-f]{3,8}$|\.{0,2}\/)/i.test(text)) return 'no'
  const bare = text.replace(/<[^>]*>/g, ' ').trim()
  if (!/\p{L}{2}/u.test(bare)) return 'no'
  if (!/\s/.test(bare)) {
    // Una sola palabra: «Dato», «Información» son rótulos; «clasificar», «fbmodal» son del programa.
    return /^[\p{Lu}¿¡][\p{Ll}]+[.:!?…]*$/u.test(bare) ? 'text' : 'internal'
  }
  // Con espacios, casi siempre es para leer; salvo estilos y selectores.
  if (/^[.#\[]|^[a-z-]+\s*:\s*[^:]+;?\s*$|[{}]|^\w+(\s*[,>+~]\s*[\w.#\[\]="'-]+)+$/.test(bare)) return 'internal'
  return 'text'
}

/**
 * Las cadenas de un script, o null si no se puede leer con seguridad.
 * `base` es dónde empieza el script dentro de la página.
 */
function scan(code: string, base: number, json: boolean): Scan | null {
  const found: Found[] = []
  const rules: FoundRule[] = []
  const lists: ScriptList[] = []
  const stack: string[] = []
  /** El tercero hacia atrás, para reconocer «const NOMBRE = 10». */
  let prev3 = ''
  /** La última constante o variable declarada: da nombre a los números de su lista. */
  let lastDecl = ''
  /** Los dos últimos elementos significativos: una palabra, una cadena ('"') o un signo. */
  let prev = ''
  let prev2 = ''
  let prevKey = ''
  const push = (token: string) => { prev3 = prev2; prev2 = prev; prev = token }

  // Además de los paréntesis, se lleva la cuenta de en qué dato se está: una
  // lista o un objeto declarado con nombre («const PARTES = [») y todo lo que
  // cuelga de él. Lo que no es dato —el cuerpo de una función, los argumentos
  // de una llamada— corta la cadena.
  type Frame = {
  data: boolean; root: boolean; array: boolean; label: string | number | null; i: number
  /** Para las listas: dónde abre, dónde empieza el elemento en curso, dónde acabó lo último leído. */
  open: number; cur: number; last: number; elems: Array<[number, number]>
}
  const frames: Frame[] = []
  /** El camino hasta el valor que se está leyendo, o null si no cuelga de un dato con nombre. */
  const pathHere = (): Array<string | number> | null => {
    const top = frames[frames.length - 1]
    if (!top) return prev === '=' && /^(const|let|var)$/.test(prev3) ? [prev2] : null
    if (!top.data) return prev === '=' && /^(const|let|var)$/.test(prev3) ? [prev2] : null
    let from = frames.length - 1
    while (!frames[from].root) {
      from -= 1
      if (from < 0 || !frames[from].data) return null
    }
    const leaf = top.array ? top.i : prev === ':' ? prevKey : null
    if (leaf === null || leaf === '') return null
    return [...frames.slice(from).map((frame) => frame.label as string | number), leaf]
  }
  /** La última palabra leída, entera: «window.OVA» y no solo «OVA». */
  let fullWord = ''
  let i = 0
  const n = code.length

  // Dónde empieza y acaba cada elemento de una lista de datos. Cada vuelta del
  // bucle que no es espacio ni comentario lee una pieza entera del código; al
  // empezar la siguiente se sabe dónde acabó.
  let wasToken = false
  let tokenFrame: Frame | null = null
  const tokenEnd = (end: number) => {
    const frame = tokenFrame ?? frames[frames.length - 1]
    if (frame?.array) frame.last = end
  }
  const tokenStart = (at: number, ch: string) => {
    const top = frames[frames.length - 1]
    wasToken = true
    // Lo que cierra pertenece a quien queda debajo; se resuelve al acabar.
    tokenFrame = ch === ')' || ch === ']' || ch === '}' ? null : top ?? null
    if (!top?.array || !top.data) return
    if (ch === ',' || ch === ']') {
      if (top.cur >= 0) top.elems.push([base + top.cur, base + top.last])
      top.cur = -1
      if (ch === ']') {
        let from = frames.length - 1
        while (from >= 0 && !frames[from].root) from -= 1
        if (from >= 0 && top.elems.length) {
          lists.push({ at: 0, path: frames.slice(from).map((frame) => frame.label as string | number), open: base + top.open, close: base + at, elems: top.elems })
        }
      }
    } else if (top.cur < 0) top.cur = at
  }

  while (i < n) {
    if (wasToken) { tokenEnd(i); wasToken = false }
    const ch = code[i]
    if (/\s/.test(ch)) { i += 1; continue }
    if (ch === '/' && code[i + 1] === '/') { const end = code.indexOf('\n', i); i = end < 0 ? n : end; continue }
    if (ch === '/' && code[i + 1] === '*') { const end = code.indexOf('*/', i + 2); if (end < 0) return null; i = end + 2; continue }
    if (ch === '<' && code.startsWith('<!--', i)) { const end = code.indexOf('\n', i); i = end < 0 ? n : end; continue }
    tokenStart(i, ch)

    if (ch === '"' || ch === "'") {
      let j = i + 1
      while (j < n && code[j] !== ch) {
        if (code[j] === '\\') j += 1
        else if (code[j] === '\n') return null
        j += 1
      }
      if (j >= n) return null
      const body = code.slice(i + 1, j)
      // ¿Es la clave de un objeto? Lo es si le sigue «:» y está donde va una clave.
      let k = j + 1
      while (k < n && /\s/.test(code[k])) k += 1
      const isKey = code[k] === ':' && stack[stack.length - 1] === '{' && (prev === '{' || prev === ',')
      if (isKey) prevKey = unescape(body)
      else {
        const value = unescape(body)
        const kind = classify(value)
        const top = stack[stack.length - 1]
        const data = prev === ':' || ((prev === '[' || prev === ',') && top === '[')
        const call = prev === '(' ? prev2 : ''
        const allowed = kind !== 'no' && !NOT_TEXT_CALLS.has(call) && !/^(===?|!==?|case)$/.test(prev) && (kind === 'text' ? /\s/.test(value.trim()) || data : data)
        if (allowed) {
          found.push({
            at: 0, value, label: prev === ':' ? prevKey : '', internal: kind === 'internal', path: pathHere(),
            start: base + i + 1, end: base + j, quote: ch, json,
          })
        }
        // La clave ya tuvo su valor: el «:» de un ternario no debe heredarla.
        if (prev === ':') prevKey = ''
      }
      push('"')
      i = j + 1
      continue
    }

    if (ch === '`') {
      // Plantilla: se ofrece solo si no lleva expresiones dentro.
      let j = i + 1
      let depth = 0
      let plain = true
      while (j < n) {
        if (code[j] === '\\') { j += 2; continue }
        if (depth === 0 && code[j] === '`') break
        if (code[j] === '$' && code[j + 1] === '{') { plain = false; depth += 1; j += 2; continue }
        if (depth > 0 && code[j] === '{') depth += 1
        if (depth > 0 && code[j] === '}') depth -= 1
        j += 1
      }
      if (j >= n) return null
      if (plain) {
        const value = unescape(code.slice(i + 1, j))
        const kind = classify(value)
        if (kind === 'text' && /\s/.test(value.trim()) && !NOT_TEXT_CALLS.has(prev === '(' ? prev2 : '')) {
          found.push({ at: 0, value, label: prev === ':' ? prevKey : '', internal: false, path: pathHere(), start: base + i + 1, end: base + j, quote: '`', json })
        }
      }
      push('"')
      i = j + 1
      continue
    }

    if (ch === '/') {
      const regex = prev === '' || /^[(,=:[!&|?{};+\-*%<>~^]$/.test(prev) || prev.endsWith('=') || BEFORE_REGEX.has(prev)
      if (regex) {
        let j = i + 1
        let inClass = false
        while (j < n) {
          if (code[j] === '\\') { j += 2; continue }
          if (code[j] === '\n') return null
          if (code[j] === '[') inClass = true
          else if (code[j] === ']') inClass = false
          else if (code[j] === '/' && !inClass) break
          j += 1
        }
        if (j >= n) return null
        j += 1
        while (j < n && /[a-z]/i.test(code[j])) j += 1
        push('re')
        i = j
        continue
      }
    }

    if (/[\p{L}_$\d]/u.test(ch)) {
      let j = i + 1
      while (j < n && /[\p{L}_$\d.]/u.test(code[j])) j += 1
      const word = code.slice(i, j)
      // Un número o un sí/no en sitio de dato es una regla del programa.
      const isNumber = /^\d+(\.\d+)?$/.test(word)
      if (isNumber || word === 'true' || word === 'false') {
        const top = stack[stack.length - 1]
        const declared = prev === '=' && /^(const|let|var)$/.test(prev3)
        const compared = isNumber && /^(>=|<=|>|<|===|!==|==|!=)$/.test(prev) && Number(word) >= 2
        const label =
          declared ? prev2
            : prev === ':' && top === '{' ? prevKey
            : (prev === '[' || prev === ',') && top === '[' ? (lastDecl ? `${lastDecl} · lista` : 'lista')
            : compared ? `${/^[\p{L}_$][\w$.]*$/u.test(prev2) ? prev2 : 'valor'} ${prev} … (comparación)`
            : ''
        if (label) {
          const internal = declared && (prev3 !== 'const' || prev2.length <= 2)
          rules.push({ at: 0, value: word, kind: isNumber ? 'number' : 'boolean', label, internal, path: compared ? null : pathHere(), start: base + i, end: base + j })
        }
        if (prev === ':') prevKey = ''
        push(word)
        i = j
        continue
      }
      if (/^(const|let|var)$/.test(prev)) lastDecl = word
      // Una clave sin comillas: palabra seguida de «:» donde va una clave.
      let k = j
      while (k < n && /\s/.test(code[k])) k += 1
      if (code[k] === ':' && stack[stack.length - 1] === '{' && (prev === '{' || prev === ',')) prevKey = word
      fullWord = word
      push(word.split('.').pop() || word)
      i = j
      continue
    }

    if (ch === '(' || ch === '[' || ch === '{') {
      stack.push(ch)
      const top = frames[frames.length - 1]
      const frame: Frame = { data: false, root: false, array: ch === '[', label: null, i: 0, open: i, cur: -1, last: i, elems: [] }
      if (ch !== '(') {
        // «window.OVA = {…}» o, fuera de toda función, «DATOS = […]»: también son los datos de la pieza.
        const assigned = prev === '=' && fullWord.split('.').pop() === prev2 &&
          (stack.length === 1 || /^(window|self|globalThis)\./.test(fullWord))
        if ((prev === '=' && /^(const|let|var)$/.test(prev3)) || assigned || (json && !frames.length)) {
          frame.data = true; frame.root = true; frame.label = json && !frames.length ? 'datos' : prev2
        } else if (top?.data && !top.array && prev === ':' && prevKey) {
          frame.data = true; frame.label = prevKey; prevKey = ''
        } else if (top?.data && top.array && (prev === '[' || prev === ',')) {
          frame.data = true; frame.label = top.i
        }
      }
      frames.push(frame)
    } else if (ch === ')' || ch === ']' || ch === '}') { stack.pop(); frames.pop() }
    else if (ch === ',') { const top = frames[frames.length - 1]; if (top?.data && top.array) top.i += 1 }
    // «===», «!==», «=>»… cuentan como un solo signo.
    let j = i + 1
    if (/[=!<>&|+\-*?]/.test(ch)) while (j < n && /[=&|>?]/.test(code[j]) && j - i < 3) j += 1
    push(code.slice(i, j))
    i = j
  }
  if (wasToken) tokenEnd(n)
  return { strings: found, rules, lists }
}

/** Todas las cadenas de texto y las reglas de los scripts incrustados de una página, en orden. */
function findAll(html: string): Scan {
  const all: Found[] = []
  const rules: FoundRule[] = []
  const lists: ScriptList[] = []
  // Primero los scripts que la página ya traía y después los que se trajeron
  // de archivos aparte (`data-lb-src`): así la numeración de los primeros es
  // la misma con o sin los segundos, y un retoque guardado no cambia de sitio.
  const matches = [...html.matchAll(SCRIPT)]
  const ordered = [...matches.filter((m) => !BROUGHT.test(m[1] || '')), ...matches.filter((m) => BROUGHT.test(m[1] || ''))]
  for (const match of ordered) {
    const attrs = match[1] || ''
    // Un script con `src` no trae código aquí; y los de la propia plataforma no son de la pieza.
    if (/(?<![\w-])src\s*=/.test(attrs) || /\bdata-lb-own\b/.test(attrs)) continue
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() || ''
    const json = /json/.test(type)
    if (type && !json && !/javascript|ecmascript|module/.test(type)) continue
    const code = match[2]
    if (!code.trim()) continue
    const base = (match.index || 0) + match[0].indexOf('>') + 1
    const found = scan(code, base, json)
    if (found) {
      const file = /\bdata-lb-src\s*=\s*"([^"]*)"/.exec(attrs)?.[1]
      if (file) { for (const row of [...found.strings, ...found.rules, ...found.lists]) row.file = file }
      all.push(...found.strings); rules.push(...found.rules); lists.push(...found.lists)
    }
  }
  all.forEach((row, index) => { row.at = index })
  rules.forEach((row, index) => { row.at = index })
  lists.forEach((row, index) => { row.at = index })
  return { strings: all, rules, lists }
}

/**
 * Cuántos scripts incrustados tiene la página y cuántos no se dejaron leer con
 * seguridad. De los que no, no se ofrece ningún texto ni regla: quedan para
 * el editor de código.
 */
export function scriptHealth(html: string): { scripts: number; unreadable: number; external: number } {
  let scripts = 0, unreadable = 0, external = 0
  for (const match of html.matchAll(SCRIPT)) {
    const attrs = match[1] || ''
    if (/\bdata-lb-own\b/.test(attrs)) continue
    if (/(?<![\w-])src\s*=/.test(attrs)) { external += 1; continue }
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() || ''
    const json = /json/.test(type)
    if (type && !json && !/javascript|ecmascript|module/.test(type)) continue
    if (!match[2].trim()) continue
    scripts += 1
    if (!scan(match[2], 0, json)) unreadable += 1
  }
  return { scripts, unreadable, external }
}

export function scriptStrings(html: string): ScriptString[] {
  return findAll(html).strings.map(({ at, value, label, internal, path, start, file }) => ({ at, value, label, internal, path, pos: start, file }))
}

/**
 * La página con sus cadenas retocadas. Se reescribe de atrás hacia delante,
 * para que cada posición siga siendo la del original mientras se trabaja.
 */
export function applyScriptEdits(html: string, patches: LbPatch[]): string {
  const texts = new Map<number, string>()
  const rules = new Map<number, string>()
  const lists = new Map<number, LbListItem[]>()
  for (const patch of patches) {
    if (patch.op === 'script') texts.set(patch.at, patch.value)
    if (patch.op === 'rule') rules.set(patch.at, patch.value)
    if (patch.op === 'list') lists.set(patch.at, patch.items)
  }
  if (!texts.size && !rules.size && !lists.size) return html
  const found = findAll(html)
  // Una regla solo admite lo que es: un número por un número, un sí/no por un sí/no.
  const validRule = (row: FoundRule, value: string) =>
    row.kind === 'number' ? /^\d{1,9}(\.\d{1,6})?$/.test(value) : value === 'true' || value === 'false'

  type Edit = { start: number; end: number; text?: string; list?: ScriptList; items?: LbListItem[] }
  const edits: Edit[] = []
  for (const row of found.strings) {
    const value = texts.get(row.at)
    if (value !== undefined && value !== row.value) edits.push({ start: row.start, end: row.end, text: escapeFor(value, row.quote, row.json) })
  }
  for (const row of found.rules) {
    const value = rules.get(row.at)
    if (value !== undefined && value !== row.value && validRule(row, value)) edits.push({ start: row.start, end: row.end, text: value })
  }
  for (const row of found.lists) {
    const items = lists.get(row.at)
    if (!items) continue
    const from = (item: LbListItem) => (typeof item === 'number' ? item : item.from)
    // Un elemento que la lista no tiene deja el retoque sin efecto: la pieza cambió por debajo.
    if (items.some((item) => from(item) >= row.elems.length)) continue
    if (items.length === row.elems.length && items.every((item, index) => item === index)) continue
    edits.push({ start: row.open + 1, end: row.close, list: row, items })
  }
  if (!edits.length) return html
  // Los cambios se anidan —un texto dentro de un ítem, un ítem dentro de una
  // parte que también se reordena—, así que cada tramo se escribe con lo que
  // lleva dentro ya resuelto.
  edits.sort((a, b) => a.start - b.start || b.end - a.end)

  const render = (from: number, to: number): string => {
    let out = ''
    let pos = from
    for (const edit of edits) {
      if (edit.start < pos || edit.start < from || edit.end > to) continue
      // El propio tramo no es un cambio dentro de sí mismo.
      if (edit.list && edit.start === from && edit.end === to) continue
      out += html.slice(pos, edit.start) + (edit.list ? renderList(edit.list, edit.items || []) : edit.text || '')
      pos = edit.end
    }
    return out + html.slice(pos, to)
  }

  /** Una copia nueva de un elemento: el original tal cual, con los textos y valores que la copia cambia. */
  const renderCopy = (range: [number, number], item: Exclude<LbListItem, number>): string => {
    const own: Array<{ start: number; end: number; text: string }> = []
    const inside = <T extends { start: number; end: number }>(rows: T[]) => rows.filter((row) => row.start >= range[0] && row.end <= range[1]).sort((a, b) => a.start - b.start)
    inside(found.strings).forEach((row, index) => {
      const value = item.texts?.[String(index)]
      if (value !== undefined && value !== row.value) own.push({ start: row.start, end: row.end, text: escapeFor(value, row.quote, row.json) })
    })
    inside(found.rules).forEach((row, index) => {
      const value = item.rules?.[String(index)]
      if (value !== undefined && value !== row.value && validRule(row, value)) own.push({ start: row.start, end: row.end, text: value })
    })
    own.sort((a, b) => b.start - a.start)
    let out = html.slice(range[0], range[1])
    for (const edit of own) out = out.slice(0, edit.start - range[0]) + edit.text + out.slice(edit.end - range[0])
    return out
  }

  const renderList = (list: ScriptList, items: LbListItem[]): string => {
    // Vacía del todo: ni la coma final, que dejaría un hueco.
    if (!items.length) return ''
    const first = list.elems[0]
    const last = list.elems[list.elems.length - 1]
    const lead = html.slice(list.open + 1, first[0])
    // Entre elementos, lo mismo que la pieza ya usa: su coma, su salto y su sangría.
    const gap = list.elems.length > 1 ? html.slice(first[1], list.elems[1][0]) : `,${/\n/.test(lead) ? lead.slice(lead.lastIndexOf('\n')) : ' '}`
    const tail = html.slice(last[1], list.close)
    const parts = items.map((item) => (typeof item === 'number' ? render(list.elems[item][0], list.elems[item][1]) : renderCopy(list.elems[item.from], item)))
    return lead + parts.join(gap) + tail
  }

  return render(0, html.length)
}

/** Las listas de los datos del programa, en orden. */
export function scriptLists(html: string): ScriptList[] {
  return findAll(html).lists
}

export function scriptRules(html: string): ScriptRule[] {
  return findAll(html).rules.map(({ at, value, kind, label, internal, path, start, file }) => ({ at, value, kind, label, internal, path, pos: start, file }))
}

// ═════════════════════════════════════════════════════════════════════════════
// EL ESTILO
// ═════════════════════════════════════════════════════════════════════════════
// Lo mismo que con el programa, con la hoja de estilo: los colores y medidas
// que la pieza declara como variables, y las imágenes que pone de fondo, están
// en su CSS y no en ningún nodo. Se numeran aquí y se reescriben al servir.

export type StyleVar = { at: number; name: string; value: string; color: boolean }
/** `image` es false en lo que la hoja trae con url() y no es una imagen: una tipografía, una marca del constructor. */
export type StyleImage = { at: number; url: string; image: boolean }

const STYLE = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi
const CSS_VAR = /(--[a-zA-Z0-9_-]+)(\s*:\s*)([^;{}]+?)(?=\s*[;}])/g
const CSS_URL = /url\(\s*(["']?)([^"')]+)\1\s*\)/g
const COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

type FoundVar = StyleVar & { start: number; end: number }
type FoundImage = StyleImage & { start: number; end: number }

function findStyles(html: string): { vars: FoundVar[]; images: FoundImage[] } {
  const vars: FoundVar[] = []
  const images: FoundImage[] = []
  // Un «<style>» escrito dentro del código de un script traído no es la hoja de estilo de la página.
  const brought = [...html.matchAll(SCRIPT)].filter((m) => BROUGHT.test(m[1] || '')).map((m) => [m.index || 0, (m.index || 0) + m[0].length])
  for (const match of html.matchAll(STYLE)) {
    const where = match.index || 0
    if (brought.some(([from, to]) => where >= from && where < to)) continue
    const css = match[1]
    const base = (match.index || 0) + match[0].indexOf('>') + 1
    for (const found of css.matchAll(CSS_VAR)) {
      const value = found[3].trim()
      // Solo valores sencillos: una variable que guarda una imagen o un cálculo no es para un campo.
      if (!value || value.length > 60 || /url\(|var\(|calc\(/.test(value)) continue
      const start = base + (found.index || 0) + found[1].length + found[2].length
      vars.push({ at: 0, name: found[1], value, color: COLOR.test(value), start, end: start + found[3].length })
    }
    for (const found of css.matchAll(CSS_URL)) {
      const start = base + (found.index || 0)
      images.push({ at: 0, url: found[2], image: /^data:image\/|\.(png|jpe?g|gif|webp|svg|avif)(\?|#|$)/i.test(found[2]), start, end: start + found[0].length })
    }
  }
  vars.forEach((row, index) => { row.at = index })
  images.forEach((row, index) => { row.at = index })
  return { vars, images }
}

export function styleVars(html: string): StyleVar[] {
  return findStyles(html).vars.map(({ at, name, value, color }) => ({ at, name, value, color }))
}

export function styleImages(html: string): StyleImage[] {
  return findStyles(html).images.map(({ at, url, image }) => ({ at, url, image }))
}

export function applyStyleEdits(html: string, patches: LbPatch[]): string {
  const vars = new Map<number, string>()
  const images = new Map<number, string>()
  for (const patch of patches) {
    if (patch.op === 'style') vars.set(patch.at, patch.value)
    if (patch.op === 'bg') images.set(patch.at, patch.url)
  }
  if (!vars.size && !images.size) return html
  const found = findStyles(html)
  const edits: Array<{ start: number; end: number; text: string }> = []
  for (const row of found.vars) {
    const value = vars.get(row.at)
    if (value !== undefined && value !== row.value && /^[#\w\s.,%()'"\/-]{1,80}$/.test(value)) edits.push({ start: row.start, end: row.end, text: value })
  }
  for (const row of found.images) {
    const url = images.get(row.at)
    if (url && /^https:\/\/[^\s"'()<>]+$/.test(url)) edits.push({ start: row.start, end: row.end, text: `url("${url}")` })
  }
  edits.sort((a, b) => b.start - a.start)
  let out = html
  for (const edit of edits) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  return out
}

// ═════════════════════════════════════════════════════════════════════════════
// LOS DATOS QUE LA PÁGINA LLEVA EN SUS ELEMENTOS
// ═════════════════════════════════════════════════════════════════════════════
// Una actividad hecha a mano no siempre guarda sus reglas en el script. Muchas
// las llevan escritas en el propio HTML, como atributos `data-…`: cuál opción
// es la correcta (`data-ok="1"`), a qué categoría va una ficha (`data-c="2"`).
// Son funcionamiento, no texto, y tampoco son nodos: se numeran aquí, en el
// orden del documento, y se reescriben al servir.

export type PageAttr = { at: number; name: string; value: string }
type FoundAttr = PageAttr & { start: number; end: number }

const TAG = /<(script|style)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->|<[a-zA-Z][^<>]*>/gi
const DATA_ATTR = /\s(data-[a-z0-9-]+)\s*=\s*"([^"<>]{0,60})"/gi

function findAttrs(html: string): FoundAttr[] {
  const found: FoundAttr[] = []
  for (const tag of html.matchAll(TAG)) {
    // Lo que hay dentro de un script o un estilo, o comentado, no es un elemento.
    if (tag[1] || tag[0].startsWith('<!--')) continue
    for (const attr of tag[0].matchAll(DATA_ATTR)) {
      const name = attr[1].toLowerCase()
      if (name.startsWith('data-lb-')) continue
      const start = (tag.index || 0) + (attr.index || 0) + attr[0].lastIndexOf('"', attr[0].length - 2) + 1
      found.push({ at: found.length, name, value: attr[2], start, end: start + attr[2].length })
    }
  }
  return found
}

export function pageAttrs(html: string): PageAttr[] {
  return findAttrs(html).map(({ at, name, value }) => ({ at, name, value }))
}

export function applyAttrEdits(html: string, patches: LbPatch[]): string {
  const wanted = new Map<number, string>()
  for (const patch of patches) if (patch.op === 'attr') wanted.set(patch.at, patch.value)
  if (!wanted.size) return html
  const found = findAttrs(html)
  let out = html
  for (let index = found.length - 1; index >= 0; index -= 1) {
    const row = found[index]
    const value = wanted.get(row.at)
    if (value === undefined || value === row.value || !/^[\w .,:;#%\/-]{0,60}$/.test(value)) continue
    out = out.slice(0, row.start) + value + out.slice(row.end)
  }
  return out
}
