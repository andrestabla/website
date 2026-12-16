/**
 * Learning Builder · las figuras que dibuja Claude.
 *
 * Claude no pinta fotos, pero sí escribe SVG, y lo que piden los guiones casi
 * siempre es eso: esquemas, pirámides, niveles, comparaciones. Aquí está el
 * encargo que se le hace y la aduana por la que pasa lo que devuelve: un SVG
 * puede llevar código, así que solo entra lo que está en la lista.
 */
// Por dentro y no por la entrada del paquete: sus tipos arrastran los del navegador al API.
import xmldomParser from '@xmldom/xmldom/lib/dom-parser.js'
import xmldomTree from '@xmldom/xmldom/lib/dom.js'
import type { LbDirectives } from '../../src/learning/lib/directives.js'

const { DOMParser } = xmldomParser as { DOMParser: new (options?: unknown) => { parseFromString(xml: string, type: string): any } }
const { XMLSerializer } = xmldomTree as { XMLSerializer: new () => { serializeToString(node: any): string } }

const MAX_SVG_CHARS = 300_000

const TAGS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'marker', 'pattern',
])
const ATTRIBUTE = /^(xmlns|id|class|role|aria-[a-z]+|viewBox|preserveAspectRatio|width|height|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|fx|fy|d|points|dx|dy|rotate|transform|offset|href|xlink:href|fill|stroke|color|opacity|visibility|display|overflow|fill-[a-z]+|stroke-[a-z]+|stop-[a-z]+|clip-path|clip-rule|clipPathUnits|mask|maskUnits|maskContentUnits|marker-[a-z]+|markerWidth|markerHeight|markerUnits|orient|refX|refY|gradientUnits|gradientTransform|spreadMethod|patternUnits|patternContentUnits|patternTransform|font-[a-z]+|text-[a-z]+|textLength|lengthAdjust|letter-spacing|word-spacing|dominant-baseline|alignment-baseline|baseline-shift|paint-order|vector-effect|style|xml:space)$/

/** Una referencia solo puede apuntar dentro del propio dibujo. */
const outside = (value: string) =>
  /url\(\s*['"]?(?!['"]?#)/i.test(value) || /javascript:|data:|expression\(|@import|\\/i.test(value)

function scrub(node: any): void {
  for (const child of Array.from(node.childNodes || []) as any[]) {
    if (child.nodeType === 3) continue
    if (child.nodeType !== 1 || !TAGS.has(child.nodeName)) { node.removeChild(child); continue }
    scrub(child)
  }
  for (const attribute of Array.from(node.attributes || []) as any[]) {
    const { name, value } = attribute
    const link = name === 'href' || name === 'xlink:href'
    if (name === 'xmlns:xlink') continue
    if (!ATTRIBUTE.test(name) || outside(value) || (link && !value.startsWith('#'))) node.removeAttribute(name)
  }
}

/** El SVG que venga en la respuesta, limpio y con su tamaño; null si no hay uno utilizable. */
export function cleanSvg(answer: string): string | null {
  const match = /<svg[\s>][\s\S]*<\/svg>/i.exec(String(answer || ''))
  if (!match || match[0].length > MAX_SVG_CHARS) return null
  const broken: string[] = []
  const quiet = { warning() {}, error(message: string) { broken.push(message) }, fatalError(message: string) { broken.push(message) } }
  let root: any
  try {
    root = new DOMParser({ errorHandler: quiet }).parseFromString(match[0], 'image/svg+xml')?.documentElement
  } catch { return null }
  if (!root || root.nodeName !== 'svg' || broken.length) return null
  scrub(root)
  const box = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
  if (box.length !== 4 || box.some((n: number) => !Number.isFinite(n)) || box[2] <= 0 || box[3] <= 0) return null
  if (!root.getElementsByTagName('*').length) return null
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  // Con medidas propias se ve a buen tamaño también fuera de la página (Word, descarga).
  root.setAttribute('width', String(box[2]))
  root.setAttribute('height', String(box[3]))
  return new XMLSerializer().serializeToString(root)
}

/** El encargo de una figura, con la paleta del workspace. */
export function figurePrompt(brief: string, brand: LbDirectives['graphic']): string {
  return `Dibuja en SVG la figura que describe esta indicación, para un recurso educativo universitario en español.

INDICACIÓN:
${brief}

PALETA: principal ${brand.accent}; oscuro ${brand.accentDark}; resalte ${brand.highlight || '#f5b301'}; texto ${brand.text}; texto suave ${brand.muted}; y tintes muy claros de esos colores para los fondos de las piezas. Fondo general blanco.

CÓMO SE DIBUJA
- viewBox="0 0 1200 800" (o 1200 de ancho y entre 600 y 900 de alto si la figura lo pide). Deja 40 de margen por los cuatro lados: nada lo invade.
- Ilustración vectorial plana y cuidada: formas limpias, línea de 3 a 4, esquinas redondeadas, mucho aire. Los objetos y las personas se dibujan con formas simples y reconocibles, no con letras ni emojis.
- Un solo mensaje, que se entienda en tres segundos. El orden visual (tamaño, color, posición) dice qué es lo importante.
- Textos: los que pide la indicación, con sus palabras y su ortografía, y como mucho los rótulos imprescindibles. No añadas título ni pie a la figura, ni datos que la indicación no traiga.
- font-family="Arial, Helvetica, sans-serif". Ningún texto por debajo de 24; los rótulos principales, entre 30 y 40.
- El SVG no parte renglones: pártelos tú con <tspan>. Calcula el ancho de cada renglón (letras × tamaño × 0,58; en negrita × 0,62) y comprueba que cabe en su caja con 20 de holgura a cada lado. Si no cabe, agranda la caja o parte el renglón; no achiques la letra.
- Contraste: texto blanco solo sobre el color principal o el oscuro; sobre tintes claros y sobre el resalte, texto oscuro.
- Las líneas y flechas llegan al borde de las piezas y no pasan por encima de ningún texto. Nada se encima por accidente.
- Usa solo formas, texto, degradados y <marker>. Sin <image>, <foreignObject>, <style>, <script>, filtros, animaciones ni fuentes externas.

Antes de responder, repasa las coordenadas: alineaciones, textos dentro de sus cajas, simetrías y márgenes.
Responde SOLO con el SVG, desde <svg hasta </svg>.`
}
