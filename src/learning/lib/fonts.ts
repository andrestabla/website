/**
 * Learning Builder — el catálogo de tipografías de un workspace.
 *
 * Las directivas guardan la tipografía como una pila CSS («'Open Sans',
 * system-ui, sans-serif»), así que lo que ya estaba guardado sigue valiendo.
 * Este catálogo dice cuáles se pueden elegir y, para las que no vienen con el
 * sistema, de dónde se cargan: sin esa carga, una tipografía solo se vería en
 * los equipos que la tuvieran instalada.
 *
 * Los pesos de cada una están comprobados contra Google Fonts: pedir uno que
 * no existe hace fallar la hoja entera.
 */
import type { LbDirectives } from './directives.js'

export type LbFontGroup = 'sans' | 'serif' | 'display' | 'system'

export type LbFont = {
  name: string
  group: LbFontGroup
  /** Lo que se ve mientras carga, o si no llega a cargar. */
  fallback: string
  /** Pesos que se piden a Google Fonts; sin ellos, la tipografía es del sistema y no se carga nada. */
  weights?: string
}

export const LB_FONT_GROUP_LABEL: Record<LbFontGroup, string> = {
  sans: 'Sin serifa',
  serif: 'Con serifa',
  display: 'De título',
  system: 'Del sistema (no se descargan)',
}

export const LB_FONTS: LbFont[] = [
  { name: 'Montserrat', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Inter', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Poppins', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Roboto', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;700;900' },
  { name: 'Open Sans', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Lato', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;700;900' },
  { name: 'Nunito', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Nunito Sans', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Raleway', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Work Sans', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'DM Sans', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Manrope', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Plus Jakarta Sans', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Outfit', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Rubik', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Source Sans 3', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Mulish', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Barlow', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Figtree', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Lexend', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Atkinson Hyperlegible', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;700' },
  { name: 'IBM Plex Sans', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700' },
  { name: 'Space Grotesk', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700' },
  { name: 'Urbanist', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700;800' },
  { name: 'Quicksand', group: 'sans', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700' },
  { name: 'Playfair Display', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;500;600;700;800' },
  { name: 'Merriweather', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;700' },
  { name: 'Lora', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;500;600;700' },
  { name: 'Source Serif 4', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;500;600;700;800' },
  { name: 'Libre Baskerville', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;700' },
  { name: 'PT Serif', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;700' },
  { name: 'Roboto Slab', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;500;600;700;800' },
  { name: 'Fraunces', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;500;600;700;800' },
  { name: 'Bitter', group: 'serif', fallback: "Georgia, 'Times New Roman', serif", weights: '400;500;600;700;800' },
  { name: 'Oswald', group: 'display', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400;500;600;700' },
  { name: 'Bebas Neue', group: 'display', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400' },
  { name: 'Archivo Black', group: 'display', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400' },
  { name: 'Anton', group: 'display', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif", weights: '400' },
  { name: 'Del sistema', group: 'system', fallback: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
  { name: 'Arial', group: 'system', fallback: 'Helvetica, sans-serif' },
  { name: 'Verdana', group: 'system', fallback: 'Geneva, sans-serif' },
  { name: 'Georgia', group: 'system', fallback: "'Times New Roman', serif" },
  { name: 'Times New Roman', group: 'system', fallback: 'Times, serif' },
]

/** La pila CSS que se guarda al elegir una tipografía. */
export function fontStack(font: LbFont): string {
  if (font.name === 'Del sistema') return font.fallback
  return `${/\s/.test(font.name) ? `'${font.name}'` : font.name}, ${font.fallback}`
}

/** La tipografía del catálogo a la que corresponde una pila guardada, por su primera familia. */
export function fontOf(stack: string): LbFont | null {
  const first = String(stack || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '').toLowerCase()
  if (!first) return null
  if (first === 'system-ui' || first === '-apple-system') return LB_FONTS.find((font) => font.name === 'Del sistema') || null
  return LB_FONTS.find((font) => font.name.toLowerCase() === first) || null
}

/** La dirección de la hoja de Google Fonts para unas pilas; vacía si todas son del sistema. */
export function fontsHref(stacks: string[]): string {
  const families = new Map<string, string>()
  for (const stack of stacks) {
    const font = fontOf(stack)
    if (font?.weights) families.set(font.name, font.weights)
  }
  if (!families.size) return ''
  const query = [...families].map(([name, weights]) => `family=${name.replace(/ /g, '+')}:wght@${weights}`).join('&')
  return `https://fonts.googleapis.com/css2?${query}&display=swap`
}

/** Las etiquetas que cargan las tipografías del workspace en un recurso. */
export function fontLinks(directives: LbDirectives): string {
  const href = fontsHref([directives.graphic.headingFont, directives.graphic.bodyFont])
  if (!href) return ''
  return `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${href.replace(/&/g, '&amp;')}">`
}
