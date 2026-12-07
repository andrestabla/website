/**
 * Learning Builder — el contenido que una pieza guarda en archivos aparte.
 *
 * No toda pieza lleva sus datos dentro de la página. Un OVA armado con motor
 * propio los deja en un archivo vecino («contenido.js») y la página solo lo
 * enlaza: `<script src="contenido.js">`. Para el editor ese contenido es
 * invisible —no es un nodo ni un script incrustado— y, sin embargo, es
 * justo lo que hay que poder corregir.
 *
 * Aquí ese archivo se trae a la página: la etiqueta que lo enlazaba pasa a
 * contenerlo, marcada con `data-lb-src`. A partir de ahí es un script
 * incrustado más y todo lo que ya se sabe hacer con ellos —leer sus textos,
 * sus datos y sus reglas, y reescribirlos al servir— vale también para él.
 * Sus cadenas se numeran DESPUÉS de las de los scripts que la página ya
 * traía (ver `findAll`), de modo que ningún retoque guardado antes cambia de
 * sitio.
 *
 * Solo se traen los scripts que son de la pieza: locales, clásicos (sin
 * `defer`, `async` ni módulos, que cambiarían de momento de ejecución) y que
 * no sean una librería.
 */

const EXTERNAL = /<script\b([^>]*?)(?<![\w-])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))([^>]*)>\s*<\/script\s*>/gi
/** Librerías y conectores: código ajeno, sin contenido que editar. */
const NOT_CONTENT = /(^|\/)(vendor|vendors|lib|libs|node_modules)\/|\.min\.js$|scorm|jquery|katex|mathjax|pdf|bootstrap|gsap|howler|swiper|lottie|three|chart/i
/** Más grande que esto no es el contenido de una pieza. */
const MAX_BYTES = 400_000
/** Entre todos, para que la página no se vuelva inmanejable. */
const MAX_TOTAL = 900_000

/** La ruta dentro del paquete a la que apunta un `src` relativo, o null si sale de él o no es local. */
export function resolveLocal(pageDir: string, src: string): string | null {
  const clean = src.trim().split(/[?#]/)[0]
  if (!clean || /^([a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(clean)) return null
  const parts = pageDir.split('/').filter(Boolean)
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') { if (!parts.length) return null; parts.pop() } else parts.push(part)
  }
  return parts.join('/')
}

/** Los scripts de la página que se traerían, con su ruta en el paquete. */
export function contentScripts(html: string, pageDir: string): Array<{ src: string; path: string }> {
  const out: Array<{ src: string; path: string }> = []
  for (const match of html.matchAll(EXTERNAL)) {
    const attrs = `${match[1]} ${match[5]}`
    if (/\b(defer|async|data-lb-own|nomodule|integrity)\b/i.test(attrs) || /\btype\s*=\s*["']?module/i.test(attrs)) continue
    const src = match[2] ?? match[3] ?? match[4] ?? ''
    const path = resolveLocal(pageDir, src)
    if (!path || !/\.m?js$/i.test(path) || NOT_CONTENT.test(path)) continue
    out.push({ src, path })
  }
  return out
}

/**
 * La página con sus scripts de contenido dentro. `read` devuelve el archivo
 * del paquete o null si no está; un archivo que falta o no cabe se deja
 * enlazado como estaba.
 */
export async function inlineContentScripts(
  html: string,
  pageDir: string,
  read: (path: string) => Promise<string | null>,
): Promise<string> {
  const wanted = contentScripts(html, pageDir)
  if (!wanted.length) return html
  const code = new Map<string, string>()
  let total = 0
  for (const { path } of wanted) {
    if (code.has(path)) continue
    const text = await read(path)
    if (text === null || text.length > MAX_BYTES || total + text.length > MAX_TOTAL) continue
    // Un script que pregunta por su propia etiqueta o por su dirección no se comporta igual dentro de la página.
    if (/document\.currentScript|import\.meta/.test(text)) continue
    total += text.length
    code.set(path, text)
  }
  if (!code.size) return html
  return html.replace(EXTERNAL, (tag, before: string, a?: string, b?: string, c?: string, after?: string) => {
    const src = a ?? b ?? c ?? ''
    if (!wanted.some((row) => row.src === src)) return tag
    const path = resolveLocal(pageDir, src)
    const text = path ? code.get(path) : undefined
    if (text === undefined) return tag
    // Dentro de una etiqueta <script>, «</script» la cerraría y «<!--» cambia cómo se lee.
    const safe = text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')
    const rest = `${before || ''} ${after || ''}`.replace(/\s+/g, ' ').trim()
    return `<script data-lb-src="${src.replace(/"/g, '&quot;')}"${rest ? ` ${rest}` : ''}>\n${safe}\n</script>`
  })
}

/**
 * ¿Hace falta traerlos para servir esta página al público? Solo si algún
 * retoque los toca: una pieza sin retoques de programa se sirve tal cual es.
 */
export function needsContentScripts(patches: Array<{ op: string }>): boolean {
  return patches.some((patch) => patch.op === 'script' || patch.op === 'rule' || patch.op === 'list')
}
