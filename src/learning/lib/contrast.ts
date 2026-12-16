/**
 * Learning Builder · contraste garantizado de la paleta de marca.
 *
 * Quien fija los colores del workspace piensa en su marca, no en si el blanco
 * se lee encima. Aquí se calcula, para cada recurso que se pinta, la versión
 * legible de esos colores: si ya cumplen quedan iguales, y si no se oscurecen
 * (o aclaran) lo justo, sin cambiar de tono, hasta llegar al 4,5 : 1 que pide
 * WCAG AA para texto. El acento original se conserva para lo decorativo.
 */
import type { LbGraphicDirectives } from './directives.js'

type Rgb = [number, number, number]
const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]
export const MIN_CONTRAST = 4.5
/** Se apunta algo más arriba: los fondos de los bloques no son exactamente los de aquí. */
const TARGET = 4.75

function parse(hex: string): Rgb | null {
  const raw = String(hex || '').trim().replace(/^#/, '')
  const full = raw.length === 3 || raw.length === 4 ? [...raw.slice(0, 3)].map((c) => c + c).join('') : raw.slice(0, 6)
  if (!/^[0-9a-f]{6}$/i.test(full)) return null
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as Rgb
}
const toHex = (color: Rgb) => `#${color.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function ratio(a: Rgb, b: Rgb): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

/** Contraste entre dos colores hexadecimales; 21 es el máximo. */
export function contrastRatio(a: string, b: string): number {
  const first = parse(a), second = parse(b)
  return first && second ? ratio(first, second) : 21
}

/** El mismo color, acercado a `end` solo lo necesario para cumplir `passes`. */
function nudge(color: Rgb, end: Rgb, passes: (c: Rgb) => boolean): Rgb {
  for (let t = 0; t < 1; t += 0.02) { const next = parse(toHex(mix(color, end, t))) as Rgb; if (passes(next)) return next }
  return end
}

export type SafeColors = {
  accent: string; accentInk: string; accentDark: string; highlight: string; onHighlight: string; highlightOnDark: string; highlightSoft: string
  surface: string; text: string; muted: string
}

/** La paleta del workspace, con cada color de texto legible sobre los fondos donde se usa. */
export function safeColors(brand: LbGraphicDirectives): SafeColors {
  const accent = parse(brand.accent) || (parse('#4f46e5') as Rgb)
  const hl = parse(brand.highlight) || (parse('#f5b301') as Rgb)
  // El fondo más oscuro de los claros: el tinte fuerte del acento.
  const tint = mix(accent, WHITE, 0.82)
  const onLight = (c: Rgb) => ratio(c, WHITE) >= TARGET && ratio(c, tint) >= TARGET
  const ink = nudge(accent, BLACK, onLight)
  const dark = nudge(parse(brand.accentDark) || ink, BLACK, (c) => onLight(c) && luminance(c) <= luminance(ink) + 0.02)
  // La prosa se pinta al 82 % del texto: también aclarada tiene que leerse.
  const text = nudge(parse(brand.text) || BLACK, BLACK, (c) => onLight(mix(c, WHITE, 0.18)))
  const muted = nudge(parse(brand.muted) || text, BLACK, onLight)
  const surface = parse(brand.surface) || WHITE
  const surfaceReads = [text, muted, ink, dark].every((c) => ratio(c, surface) >= MIN_CONTRAST)
  return {
    accent: toHex(accent),
    accentInk: toHex(ink),
    accentDark: toHex(dark),
    highlight: toHex(hl),
    onHighlight: ratio(parse('#1f2937') as Rgb, hl) >= MIN_CONTRAST ? '#1f2937' : ratio(WHITE, hl) >= MIN_CONTRAST ? '#ffffff' : '#000000',
    highlightOnDark: toHex(nudge(hl, WHITE, (c) => ratio(c, ink) >= MIN_CONTRAST && ratio(c, dark) >= MIN_CONTRAST)),
    highlightSoft: toHex(nudge(mix(hl, WHITE, 0.65), WHITE, (c) => ratio(c, dark) >= MIN_CONTRAST && ratio(c, text) >= MIN_CONTRAST)),
    surface: surfaceReads ? toHex(surface) : '#ffffff',
    text: toHex(text),
    muted: toHex(muted),
  }
}

/** Las variables de color que comparten todos los formatos. */
export function colorVars(brand: LbGraphicDirectives): string {
  const c = safeColors(brand)
  return [
    `--lb-accent:${c.accent}`, `--lb-accent-ink:${c.accentInk}`, `--lb-accent-dark:${c.accentDark}`,
    `--lb-hl:${c.highlight}`, `--lb-on-hl:${c.onHighlight}`, `--lb-hl-on-dark:${c.highlightOnDark}`, `--lb-hl-soft:${c.highlightSoft}`,
    `--lb-surface:${c.surface}`, `--lb-text:${c.text}`, `--lb-muted:${c.muted}`,
  ].join(';')
}

/** Qué colores elegidos se ajustan al pintar, para decírselo a quien los elige. */
export function adjustedColors(brand: LbGraphicDirectives): string[] {
  const c = safeColors(brand)
  const same = (a: string, b: string) => { const x = parse(a), y = parse(b); return !x || !y || toHex(x) === toHex(y) }
  return [
    !same(brand.accent, c.accentInk) && 'Acento',
    !same(brand.accentDark, c.accentDark) && 'Acento oscuro',
    !same(brand.surface, c.surface) && 'Superficie',
    !same(brand.text, c.text) && 'Texto',
    !same(brand.muted, c.muted) && 'Texto suave',
  ].filter(Boolean) as string[]
}
