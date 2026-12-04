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
import type { LbPatch } from '../../src/learning/lib/final.js'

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
}

type Found = ScriptString & { start: number; end: number; quote: string; json: boolean }

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi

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
function scan(code: string, base: number, json: boolean): Found[] | null {
  const found: Found[] = []
  const stack: string[] = []
  /** Los dos últimos elementos significativos: una palabra, una cadena ('"') o un signo. */
  let prev = ''
  let prev2 = ''
  let prevKey = ''
  const push = (token: string) => { prev2 = prev; prev = token }
  let i = 0
  const n = code.length

  while (i < n) {
    const ch = code[i]
    if (/\s/.test(ch)) { i += 1; continue }
    if (ch === '/' && code[i + 1] === '/') { const end = code.indexOf('\n', i); i = end < 0 ? n : end; continue }
    if (ch === '/' && code[i + 1] === '*') { const end = code.indexOf('*/', i + 2); if (end < 0) return null; i = end + 2; continue }
    if (ch === '<' && code.startsWith('<!--', i)) { const end = code.indexOf('\n', i); i = end < 0 ? n : end; continue }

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
            at: 0, value, label: prev === ':' ? prevKey : '', internal: kind === 'internal',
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
          found.push({ at: 0, value, label: prev === ':' ? prevKey : '', internal: false, start: base + i + 1, end: base + j, quote: '`', json })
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
      // Una clave sin comillas: palabra seguida de «:» donde va una clave.
      let k = j
      while (k < n && /\s/.test(code[k])) k += 1
      if (code[k] === ':' && stack[stack.length - 1] === '{' && (prev === '{' || prev === ',')) prevKey = word
      push(word.split('.').pop() || word)
      i = j
      continue
    }

    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch)
    else if (ch === ')' || ch === ']' || ch === '}') stack.pop()
    // «===», «!==», «=>»… cuentan como un solo signo.
    let j = i + 1
    if (/[=!<>&|+\-*?]/.test(ch)) while (j < n && /[=&|>?]/.test(code[j]) && j - i < 3) j += 1
    push(code.slice(i, j))
    i = j
  }
  return found
}

/** Todas las cadenas de texto de los scripts incrustados de una página, en orden. */
function findAll(html: string): Found[] {
  const all: Found[] = []
  for (const match of html.matchAll(SCRIPT)) {
    const attrs = match[1] || ''
    // Un script con `src` no trae código aquí; y los de la propia plataforma no son de la pieza.
    if (/\bsrc\s*=/.test(attrs) || /\bdata-lb-own\b/.test(attrs)) continue
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() || ''
    const json = /json/.test(type)
    if (type && !json && !/javascript|ecmascript|module/.test(type)) continue
    const code = match[2]
    if (!code.trim()) continue
    const base = (match.index || 0) + match[0].indexOf('>') + 1
    const found = scan(code, base, json)
    if (found) all.push(...found)
  }
  all.forEach((row, index) => { row.at = index })
  return all
}

export function scriptStrings(html: string): ScriptString[] {
  return findAll(html).map(({ at, value, label, internal }) => ({ at, value, label, internal }))
}

/**
 * La página con sus cadenas retocadas. Se reescribe de atrás hacia delante,
 * para que cada posición siga siendo la del original mientras se trabaja.
 */
export function applyScriptEdits(html: string, patches: LbPatch[]): string {
  const wanted = new Map<number, string>()
  for (const patch of patches) if (patch.op === 'script') wanted.set(patch.at, patch.value)
  if (!wanted.size) return html
  const found = findAll(html)
  let out = html
  for (let index = found.length - 1; index >= 0; index -= 1) {
    const row = found[index]
    const value = wanted.get(row.at)
    if (value === undefined || value === row.value) continue
    out = out.slice(0, row.start) + escapeFor(value, row.quote, row.json) + out.slice(row.end)
  }
  return out
}
