/**
 * Learning Builder · el sello de un PDF entregado.
 *
 * Una lectura producida lleva en cada página un encabezado y un pie que no
 * están en su HTML: se estamparon sobre el PDF ya impreso. Al volver a
 * imprimirla con sus correcciones hay que pasarle ese mismo sello.
 *
 * Se copia solo lo que se pinta dentro de las franjas de arriba y de abajo.
 * Recortar la página entera no basta: el texto viejo quedaría escondido detrás
 * del recorte, y el buscador y el lector de pantalla lo encontrarían.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObjectCopier, PDFRawStream, PDFRef, StandardFonts, decodePDFRawStream, rgb, type PDFPage } from 'pdf-lib'

type Matrix = [number, number, number, number, number, number]
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
]

/** Un texto del PDF con su sitio en la página, en puntos desde abajo a la izquierda. */
export type PdfText = { text: string; x: number; y: number; width: number; size: number }

/** Qué franjas de cada página llevan sello: hasta dónde baja la de arriba y sube la de abajo. */
export type Stamp = { top: number; bottom: number; folio: PdfText | null } | null

/** Hasta dónde puede llegar un encabezado o un pie: un par de centímetros. */
const REACH = 62

/**
 * El sello de cada página: el texto del PDF entregado que cae en una franja
 * donde la impresión del mismo HTML no pone nada.
 */
export function findStamps(delivered: PdfText[][], printed: PdfText[][], heights: number[]): Stamp[] {
  return delivered.map((texts, i) => {
    const height = heights[i]
    const body = (printed[i] || []).filter((row) => row.text.trim())
    const highest = Math.max(0, ...body.map((row) => row.y + row.size))
    const lowest = Math.min(height, ...body.map((row) => row.y - row.size * 0.3))
    const top = Math.min(REACH, height - highest), bottom = Math.min(REACH, lowest)
    const above = texts.filter((row) => row.text.trim() && row.y > height - top)
    const below = texts.filter((row) => row.text.trim() && row.y < bottom)
    if (!above.length && !below.length) return null
    const folio = [...above, ...below].find((row) => /^\d{1,4}$/.test(row.text.trim())) || null
    return { top: above.length ? top : 0, bottom: below.length ? bottom : 0, folio }
  })
}

const TOKEN = /%[^\r\n]*|\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|<<|>>|<[0-9A-Fa-f\s]*>|[[\]]|\/[^\s/[\]<>()%{}]*|[-+]?(?:\d+\.?\d*|\.\d+)|[A-Za-z'"][A-Za-z0-9*'"]*/g

/** El contenido de una página sin lo que se pinta fuera de las franjas. */
function onlyStrips(source: string, keep: (x0: number, y0: number, x1: number, y1: number) => boolean): { content: string; names: Set<string> } | null {
  // Una imagen escrita dentro del contenido lleva bytes sueltos: no se puede leer por palabras.
  if (/\bBI\b[\s\S]*?\bID\b/.test(source)) return null
  const out: string[] = []
  const names = new Set<string>()
  let args: string[] = []
  let ctm: Matrix = [1, 0, 0, 1, 0, 0], font = ''
  const stack: Array<{ ctm: Matrix; font: string }> = []
  let text: Matrix = ctm, line: Matrix = ctm, leading = 0
  let box: [number, number, number, number] | null = null
  const num = (k: number) => Number(args[args.length - k]) || 0
  const reach = (x: number, y: number) => {
    const px = ctm[0] * x + ctm[2] * y + ctm[4], py = ctm[1] * x + ctm[3] * y + ctm[5]
    box = box ? [Math.min(box[0], px), Math.min(box[1], py), Math.max(box[2], px), Math.max(box[3], py)] : [px, py, px, py]
  }
  const move = (x: number, y: number) => { line = times([1, 0, 0, 1, x, y], line); text = line }
  const emit = (op: string) => out.push(...args, op)

  for (const [token] of source.matchAll(TOKEN)) {
    if (token[0] === '%') continue
    if (!/^[A-Za-z'"]/.test(token) || token === 'true' || token === 'false' || token === 'null') { args.push(token); continue }
    switch (token) {
      case 'q': stack.push({ ctm, font }); emit(token); break
      case 'Q': { const last = stack.pop(); if (last) { ctm = last.ctm; font = last.font } emit(token); break }
      case 'cm': ctm = times([num(6), num(5), num(4), num(3), num(2), num(1)], ctm); emit(token); break
      case 'm': case 'l': reach(num(2), num(1)); emit(token); break
      case 'c': reach(num(6), num(5)); reach(num(4), num(3)); reach(num(2), num(1)); emit(token); break
      case 'v': case 'y': reach(num(4), num(3)); reach(num(2), num(1)); emit(token); break
      case 're': reach(num(4), num(3)); reach(num(4) + num(2), num(3) + num(1)); emit(token); break
      case 'f': case 'F': case 'f*': case 'S': case 's': case 'B': case 'B*': case 'b': case 'b*': {
        // Un fondo de página cruza las franjas: solo cuenta lo que cabe en una.
        const b = box as [number, number, number, number] | null
        out.push(b && keep(...b) ? token : 'n'); box = null; break
      }
      case 'n': emit(token); box = null; break
      case 'BT': text = line = [1, 0, 0, 1, 0, 0]; emit(token); break
      case 'Tf': font = args[args.length - 2] || ''; emit(token); break
      case 'Tm': text = line = [num(6), num(5), num(4), num(3), num(2), num(1)]; emit(token); break
      case 'Td': move(num(2), num(1)); emit(token); break
      case 'TD': leading = -num(1); move(num(2), num(1)); emit(token); break
      case 'TL': leading = num(1); emit(token); break
      case 'T*': move(0, -leading); emit(token); break
      case 'Tj': case 'TJ': case "'": case '"': {
        if (token === "'" || token === '"') { move(0, -leading); out.push('T*') }
        const at = times(text, ctm)
        if (keep(at[4], at[5], at[4], at[5])) { out.push(args[args.length - 1] === ']' ? args.slice(args.lastIndexOf('[')).join(' ') : args[args.length - 1], token === 'TJ' ? 'TJ' : 'Tj'); names.add(font) }
        break
      }
      case 'Do': {
        box = null; reach(0, 0); reach(1, 1)
        const b = box as unknown as [number, number, number, number]
        if (keep(...b)) { emit(token); names.add(args[args.length - 1]) }
        box = null; break
      }
      // Las marcas de accesibilidad son del documento viejo y no viajan; un degradado llena la página.
      case 'BDC': case 'BMC': case 'EMC': case 'MP': case 'DP': case 'sh': break
      case 'gs': case 'cs': case 'CS': case 'scn': case 'SCN': for (const arg of args) if (arg[0] === '/') names.add(arg); emit(token); break
      default: emit(token)
    }
    args = []
  }
  return { content: out.join(' '), names }
}

function contentOf(page: PDFPage): string {
  const contents = page.node.Contents()
  const parts = contents instanceof PDFArray ? contents.asArray().map((ref) => page.doc.context.lookup(ref)) : [contents]
  return parts.map((part) => (part instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(part).decode()).toString('latin1') : '')).join('\n')
}

/**
 * Pasa el sello del PDF entregado al recién impreso. Si las correcciones
 * dieron más páginas, las que sobran repiten el encabezado con su número.
 */
export async function copyStamps(fresh: Buffer, delivered: Buffer, stamps: Stamp[]): Promise<Buffer> {
  const marked = stamps.map((stamp, i) => (stamp ? i : -1)).filter((i) => i >= 0)
  if (!marked.length) return fresh
  const from = await PDFDocument.load(delivered, { updateMetadata: false })
  const to = await PDFDocument.load(fresh, { updateMetadata: false })
  const pages = to.getPages()
  const lead = marked[0], tail = stamps.length - 1 - marked[marked.length - 1]
  const copier = PDFObjectCopier.for(from.context, to.context)
  const step = marked.length > 1 ? 1 : 0
  for (let i = lead; i < pages.length - tail; i += 1) {
    const extra = i - marked[marked.length - 1]
    const source = extra > 0 ? marked[marked.length - 1] : i
    const stamp = stamps[source]
    if (!stamp) continue
    const old = from.getPage(source)
    const { width, height } = old.getSize()
    const folio = extra > 0 ? stamp.folio : null
    const result = onlyStrips(contentOf(old), (x0, y0, x1, y1) => {
      if (folio && Math.abs(x0 - folio.x) < 1.5 && Math.abs(y0 - folio.y) < 1.5) return false
      return (stamp.top > 0 && y0 >= height - stamp.top && y1 <= height + 2) || (stamp.bottom > 0 && y1 <= stamp.bottom && y0 >= -2)
    })
    if (!result) throw new Error('No se pudo leer el encabezado del PDF entregado')
    // Solo viajan las letras y las imágenes que el sello usa.
    const resources = from.context.obj({})
    const own = old.node.Resources()
    for (const [group, value] of own?.entries() || []) {
      const dict = value instanceof PDFRef ? from.context.lookup(value) : value
      if (!(dict instanceof PDFDict)) continue
      const kept = from.context.obj({})
      for (const [name, entry] of dict.entries()) if (result.names.has(name.asString())) kept.set(name, entry)
      resources.set(group, kept)
    }
    const form = to.context.flateStream(Buffer.from(result.content, 'latin1'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, width, height] })
    form.dict.set(PDFName.of('Resources'), copier.copy(resources))
    const page = pages[i]
    const name = page.node.newXObject('LbSello', to.context.register(form))
    const call = to.context.register(to.context.flateStream(`/Artifact BMC q ${name.asString()} Do Q EMC`))
    page.node.wrapContentStreams(to.context.register(to.context.flateStream('q')), to.context.register(to.context.flateStream('Q')))
    page.node.addContentStream(call)
    if (folio) {
      const face = await to.embedFont(StandardFonts.HelveticaBold)
      const value = String(Number(folio.text) + extra * step)
      page.drawText(value, { x: folio.x + folio.width - face.widthOfTextAtSize(value, folio.size), y: folio.y, size: folio.size, font: face, color: rgb(0.12, 0.16, 0.24) })
    }
  }
  return Buffer.from(await to.save())
}
