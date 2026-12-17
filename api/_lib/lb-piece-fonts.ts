/**
 * Learning Builder · las tipografías con las que se vuelve a imprimir una pieza.
 *
 * Muchas piezas nombran su tipografía sin incluirla, porque estaba instalada en
 * el equipo donde se produjeron. El servidor no la tiene y la cambiaría por
 * otra. Aquí se traen de Google Fonts las que la página nombra y no trae; las
 * que no se pueden descargar (Helvetica, Georgia…) se suplen con la libre que
 * ocupa el mismo ancho, para que el texto no se mueva de sitio.
 */
import { LB_FONTS } from '../../src/learning/lib/fonts.js'

const STAND_INS: Record<string, string> = {
  'Helvetica Neue': 'Arimo', Helvetica: 'Arimo', Arial: 'Arimo',
  Georgia: 'Gelasio', 'Times New Roman': 'Tinos', Times: 'Tinos',
  Calibri: 'Carlito', Cambria: 'Caladea',
  Menlo: 'Cousine', Consolas: 'Cousine', 'Courier New': 'Cousine',
}
const OTHERS = ['JetBrains Mono', 'Caveat']

const styles = new Map<string, Promise<string>>()

/** La hoja de Google Fonts de una familia, con todos los pesos y cursivas que tenga. */
function sheet(family: string): Promise<string> {
  const kept = styles.get(family)
  if (kept) return kept
  const weights = (LB_FONTS.find((font) => font.name === family)?.weights || '400;700').split(';')
  const axes = [
    ':ital,wght@0,100..900;1,100..900',
    ':ital,wght@0,400..700;1,400..700',
    `:ital,wght@${[0, 1].flatMap((slant) => weights.map((weight) => `${slant},${weight}`)).join(';')}`,
    `:wght@${weights.join(';')}`,
    '',
  ]
  const asked = (async () => {
    for (const axis of axes) {
      const response = await fetch(`https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}${axis}`, { signal: AbortSignal.timeout(8000) })
      if (response.ok) return response.text()
      // 400 es «no tiene esos pesos»: se pide con menos. Lo demás es un fallo.
      if (response.status !== 400) break
    }
    throw new Error(`No se pudo cargar la tipografía ${family}`)
  })()
  styles.set(family, asked)
  asked.catch(() => styles.delete(family))
  return asked
}

/** Los @font-face de las tipografías que la página nombra y no trae. */
export async function missingFonts(html: string): Promise<string> {
  const plain = html.replace(/base64,[A-Za-z0-9+/=]+/g, '')
  const carried = [...plain.matchAll(/@font-face\s*{[^}]*?font-family:\s*["']?([^;"'}]+)/gi)].map((match) => match[1].trim().toLowerCase())
  const css = [...plain.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|style="([^"]*)"/gi)].map((match) => match[1] || match[2]).join('\n')
  const linked = decodeURIComponent([...plain.matchAll(/fonts\.googleapis\.com[^"')]*/g)].join(' ').replace(/\+/g, ' ').replace(/%(?![0-9a-f]{2})/gi, '')).toLowerCase()
  const names = [...LB_FONTS.filter((font) => font.weights).map((font) => font.name), ...OTHERS, ...Object.keys(STAND_INS)]
  const wanted = names.filter((name) => new RegExp(`(^|[,:'"\\s])${name}\\s*['"]?\\s*([,;}!]|$)`, 'm').test(css) && !carried.includes(name.toLowerCase()) && !linked.includes(`family=${name.toLowerCase()}`))
  const sheets = await Promise.all(wanted.map(async (name) => (await sheet(STAND_INS[name] || name)).replace(/font-family:\s*'[^']+'/g, `font-family: '${name}'`)))
  return sheets.join('\n')
}

/** El nombre de familia de una tipografía dentro de un PDF; las que se suplen entre sí cuentan como la misma. */
export function familyOf(name: string): string {
  const family = name.replace(/^[A-Z]{6}\+/, '').replace(/[-_,].*$/, '').replace(/(Roman|Italic)$/, '').replace(/(PS)?MT$|PS$/, '').toLowerCase()
  const same = Object.entries(STAND_INS).find(([from, to]) => from.replace(/ /g, '').toLowerCase() === family || to.toLowerCase() === family)
  return same ? same[1].toLowerCase() : family === 'timesnew' ? 'tinos' : family
}
