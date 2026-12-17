/**
 * Learning Builder · el PDF que acompaña a una pieza, al día con sus retoques.
 *
 * Muchas lecturas se entregan como una página HTML y su PDF, impreso desde
 * ella al producirla. Los retoques se aplican sobre la página, pero el PDF es
 * un archivo aparte que nadie volvía a imprimir: la descarga llevaba la página
 * corregida y el PDF viejo. Aquí se imprime otra vez desde la página corregida.
 *
 * Se genera siempre que el PDF diga lo mismo que la página, aunque se hubiera
 * hecho de otra forma. Para saberlo se imprime también el original. Si además
 * coincide en el sitio del texto, es su impresión, y la nueva
 * conserva el encabezado y el pie que se le estamparon. Solo se entrega como
 * llegó el que trae otro contenido: una guía anexa, un certificado.
 *
 * Componerlo tarda unos segundos, así que el resultado se guarda junto al
 * recurso con la marca de la página, el PDF y los retoques de los que salió:
 * al cambiar cualquiera de ellos se compone otra vez.
 */
import { allowed, launch } from './lb-pdf.js'
import { contentTypeFor, patchedSpots, printEdits } from './lb-mirror-html.js'
import { hyphenBreaks, hyphenProgram, trimProgram } from './lb-hyphens.js'
import { familyOf, missingFonts } from './lb-piece-fonts.js'
import { copyStamps, findStamps, type PdfText } from './lb-pdf-stamp.js'
import { ensurePdfRuntime } from './quote-attachments.js'
import { folderOf, storePdf, storedPdfs, type Job, type PieceAt, type PiecePdf } from './lb-piece-pdf-store.js'
import type { LbPatch } from '../../src/learning/lib/final.js'

/** Un servidor que no existe: lo que la página pida ahí sale del paquete. */
const HERE = 'https://pieza.invalid/'

async function readPdf(data: Buffer): Promise<{ texts: PdfText[][]; heights: number[]; width: number; letters: string; families: Map<string, number>; breaks: string[] }> {
  await ensurePdfRuntime()
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(data), verbosity: 0 })
  try {
    const doc = await task.promise
    const texts: PdfText[][] = [], heights: number[] = []
    const families = new Map<string, number>(), flow: string[] = []
    let width = 0
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i)
      const size = page.getViewport({ scale: 1 })
      heights.push(size.height)
      width ||= size.width
      const content = await page.getTextContent()
      // Las tipografías solo quedan a mano después de leer las órdenes de la página.
      await page.getOperatorList()
      for (const item of content.items) {
        if (!('str' in item) || !page.commonObjs.has(item.fontName)) continue
        const letters = item.str.replace(/[^\p{L}]/gu, '').length
        const family = familyOf(String(page.commonObjs.get(item.fontName)?.name || ''))
        if (letters) families.set(family, (families.get(family) || 0) + letters)
      }
      for (const item of content.items) if ('str' in item) flow.push(item.hasEOL ? `${item.str}\n` : item.str)
      texts.push(content.items.flatMap((item) => ('str' in item ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, size: Math.hypot(item.transform[2], item.transform[3]) }] : [])))
    }
    return { texts, heights, width, families, breaks: hyphenBreaks(flow.join('')), letters: texts.flat().map((row) => row.text).join('').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') }
  } finally {
    await task.destroy().catch(() => undefined)
  }
}

/** Qué parte de lo que dice la impresión está también en el PDF entregado. */
function shared(printed: string, delivered: string): number {
  const SIZE = 12
  if (printed.length < SIZE * 4) return 0
  const seen = new Set<string>()
  for (let i = 0; i + SIZE <= delivered.length; i += 1) seen.add(delivered.slice(i, i + SIZE))
  let hits = 0, total = 0
  for (let i = 0; i + SIZE <= printed.length; i += 1) { total += 1; if (seen.has(printed.slice(i, i + SIZE))) hits += 1 }
  return hits / total
}

/** Qué parte de los textos impresos está en el mismo sitio del PDF entregado: si es su impresión o solo dice lo mismo. */
function aligned(printed: PdfText[][], delivered: PdfText[][]): number {
  let hits = 0, total = 0
  printed.forEach((rows, i) => {
    const spots = new Set((delivered[i] || []).flatMap((row) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => `${Math.round(row.x / 2) + dx},${Math.round(row.y / 2) + dy}`))))
    for (const row of rows) if (row.text.trim()) { total += 1; if (spots.has(`${Math.round(row.x / 2)},${Math.round(row.y / 2)}`)) hits += 1 }
  })
  return total ? hits / total : 0
}

/** Qué parte de las letras impresas usa una tipografía del PDF entregado. */
function sameType(printed: Map<string, number>, delivered: Map<string, number>): number {
  if (!printed.size || !delivered.size) return 1
  let hits = 0, total = 0
  for (const [family, letters] of printed) { total += letters; if (delivered.has(family)) hits += letters }
  return total ? hits / total : 0
}

type Paper = { width: string; height: string; margin?: { top: string; right: string; bottom: string; left: string } }

/**
 * El papel del PDF entregado. Si la página no dice sus márgenes se toman de
 * dónde empieza y acaba el texto, o saldría impresa de borde a borde.
 */
function paperOf(html: string, pdf: { texts: PdfText[][]; heights: number[]; width: number }): Paper {
  const height = pdf.heights[0]
  const paper = { width: `${pdf.width / 72}in`, height: `${height / 72}in` }
  const rows = pdf.texts.flat().filter((row) => row.text.trim())
  if (/@page/.test(html)) return paper
  // Un PDF hecho de capturas tiene el tamaño de la pantalla, no el de la hoja para la que se diseñó la página.
  if (!rows.length) return { width: '210mm', height: '297mm' }
  const inches = (points: number) => `${Math.max(18, Math.min(90, points)) / 72}in`
  const edge = (pick: (row: PdfText) => number) => rows.reduce((least, row) => Math.min(least, pick(row)), 90)
  return { ...paper, margin: { left: inches(edge((row) => row.x)), right: inches(edge((row) => pdf.width - row.x - row.width)), top: inches(edge((row) => height - row.y - row.size)), bottom: inches(edge((row) => row.y)) } }
}

const PLAIN_PAPER = `@media print{html,body{background:#fff!important}body>*{max-width:none!important;margin:0!important;padding:0!important;box-shadow:none!important;border-radius:0!important}
button,a[download],a[href$=".pdf"]{display:none!important}h1,h2,h3,h4{break-after:avoid}p,li,figure,tr,blockquote{break-inside:avoid}}`

/**
 * Imprime una página del paquete con sus propios archivos a mano. Sin ejecutar
 * sus scripts, salvo que sean ellos los que dibujan el contenido (`scripts`):
 * entonces corren sin poder conectarse a ningún sitio.
 */
async function print(browser: any, html: string, path: string, read: (path: string) => Promise<Buffer | null>, paper: Paper, fonts: string, program = '', scripts = false): Promise<Buffer> {
  const page = await browser.newPage()
  try {
    await page.setJavaScriptEnabled(scripts)
    await page.setRequestInterception(true)
    page.on('request', (request: any) => {
      const address: string = request.url()
      const act = (async () => {
        if (!address.startsWith(HERE)) return allowed(address, request.resourceType()) ? request.continue() : request.abort()
        const wanted = decodeURIComponent(new URL(address).pathname.slice(1))
        const body = await read(wanted)
        if (!body) return request.respond({ status: 404, body: '' })
        return request.respond({ status: 200, contentType: contentTypeFor(wanted), headers: { 'Access-Control-Allow-Origin': '*' }, body })
      })()
      act.catch(() => request.abort().catch(() => undefined))
    })
    await page.emulateMediaType('print')
    // Con scripts, los retoques se aplican en el mismo momento en que los numera el editor.
    const live = scripts ? `<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; frame-src 'none'; worker-src 'none'">${program ? `<script>document.addEventListener('DOMContentLoaded',function(){${program.replace(/<\/script/gi, '<\\/script')}})</script>` : ''}` : ''
    const base = `<base href="${HERE}${folderOf(path)}">${live}<style>${fonts}</style>`
    // Una página que no previó imprimirse saldría con su fondo de pantalla, su sombra y sus botones.
    const plain = /@media\s+print|@page/.test(html) ? '' : `<style>${PLAIN_PAPER}</style>`
    const ready = `${html.replace(/ loading="lazy"/g, '')}${plain}`
    await page.setContent(/<head[^>]*>/i.test(ready) ? ready.replace(/<head[^>]*>/i, (match) => `${match}${base}`) : `${base}${ready}`, { waitUntil: 'load', timeout: 25_000 })
    if (program && !scripts) await page.evaluate(program)
    const marked = Number(await page.evaluate(hyphenProgram())) || 0
    await page.evaluate(`Promise.race([
      Promise.all([document.fonts.ready].concat(Array.from(document.images).map(function(img){ return img.decode().catch(function(){}) }))),
      new Promise(function(done){ setTimeout(done, 12000) })
    ]).then(function(){})`)
    // Con una tipografía a medias el texto se correría: mejor intentarlo en otro momento.
    if (await page.evaluate(`Array.from(document.fonts).some(function(face){ return face.status === 'error' || face.status === 'loading' })`)) throw new Error('No cargaron las tipografías de la pieza')
    const toPdf = async () => Buffer.from(await page.pdf({ ...paper, printBackground: true, preferCSSPageSize: true, tagged: true, outline: true, timeout: 45_000 }))
    if (!marked) return await toPdf()
    // Cada corte marcado trocea la palabra en el PDF y ya no se encuentra al buscarla: se dejan solo los que se usaron.
    await page.evaluate(trimProgram((await readPdf(await toPdf())).breaks))
    return await toPdf()
  } finally {
    await page.close().catch(() => undefined)
  }
}

/**
 * ¿Caen los retoques en el mismo sitio con los scripts de la pieza encendidos,
 * que es como los numeró el editor, y apagados, que es como se imprime? Si su
 * programa dibuja contenido al abrir, podrían correrse. Se comprueba sin red:
 * la página solo puede leer sus propios scripts.
 */
async function sameSpots(browser: any, html: string, path: string, patches: LbPatch[], read: (path: string) => Promise<Buffer | null>): Promise<boolean> {
  if (!/<script\b/i.test(html)) return true
  const count = async (scripts: boolean): Promise<string> => {
    const page = await browser.newPage()
    try {
      await page.setJavaScriptEnabled(scripts)
      await page.setRequestInterception(true)
      page.on('request', (request: any) => {
        const address: string = request.url()
        const act = (async () => {
          if (address.startsWith('data:') || address === 'about:blank') return request.continue()
          const body = address.startsWith(HERE) && request.resourceType() === 'script' ? await read(decodeURIComponent(new URL(address).pathname.slice(1))) : null
          return body ? request.respond({ status: 200, contentType: 'text/javascript', body }) : request.abort()
        })()
        act.catch(() => request.abort().catch(() => undefined))
      })
      const probe = patchedSpots(patches)
      const head = `<base href="${HERE}${folderOf(path)}"><meta http-equiv="Content-Security-Policy" content="connect-src 'none'; frame-src 'none'; worker-src 'none'">${scripts ? `<script>document.addEventListener('DOMContentLoaded',function(){window.__lbCuenta=${probe}})</script>` : ''}`
      await page.setContent(/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (match) => `${match}${head}`) : `${head}${html}`, { waitUntil: 'domcontentloaded', timeout: 15_000 })
      return String(await page.evaluate(scripts ? 'window.__lbCuenta' : probe))
    } finally {
      await page.close().catch(() => undefined)
    }
  }
  return (await count(true)) === (await count(false))
}

export type Reprint = { done: { data: Buffer; repaged: boolean } | null; why: Record<string, unknown> }

/** Compone el PDF al día; sin `done`, el entregado trae otro contenido que la página. `why` guarda las medidas. */
export async function reprint(browser: any, job: Pick<Job, 'html' | 'pdf' | 'page' | 'path' | 'patches'>, read: (path: string) => Promise<Buffer | null>): Promise<Reprint> {
  const delivered = await readPdf(job.pdf)
  const paper = paperOf(job.html, delivered)
  const fonts = await missingFonts(job.html)
  // Si el programa de la página dibuja contenido, los retoques se cuentan con él encendido.
  const scripts = !(await sameSpots(browser, job.html, job.page, job.patches, read))
  const before = await readPdf(await print(browser, job.html, job.page, read, paper, fonts, '', scripts))
  const pages = [before.heights.length, delivered.heights.length]
  const said = shared(before.letters, delivered.letters), kept = shared(delivered.letters, before.letters)
  const place = aligned(before.texts, delivered.texts)
  const type = sameType(before.families, delivered.families)
  const why = { pages, said, kept, place, type, scripts, fonts: [[...before.families], [...delivered.families]] }
  // Un PDF con las letras convertidas en dibujo no se puede leer: es el suyo si la propia página lo ofrece para descargar.
  const own = job.html.includes(job.path.slice(job.path.lastIndexOf('/') + 1))
  const same = delivered.letters.length < 200 ? own : said >= 0.6 && kept >= 0.9
  if (!same) return { done: null, why }
  const edits = printEdits(job.html, job.patches)
  const fresh = await print(browser, edits.html, job.page, read, paper, fonts, edits.program, scripts)
  // El sello solo se pasa a la impresión que calca a la entregada: en otra caería sobre el texto.
  const exact = Math.abs(pages[0] - pages[1]) <= 1 && said >= 0.95 && place >= 0.5
  const data = exact ? await copyStamps(fresh, job.pdf, findStamps(delivered.texts, before.texts, delivered.heights)) : fresh
  const after = await readPdf(data)
  return { done: { data, repaged: after.heights.length !== pages[1] }, why }
}

/** Los PDF de una versión al día, componiendo los que falten. */
export async function piecePdfs(at: PieceAt): Promise<PiecePdf[]> {
  const { pdfs, jobs, load } = await storedPdfs(at)
  if (!jobs.length) return pdfs
  const browser = await launch()
  try {
    for (const job of jobs) {
      const { done, why } = await reprint(browser, job, load)
      const url = await storePdf(at.bucket, job, done, why)
      pdfs.push(done ? { path: job.path, state: 'updated', ...done, url } : { path: job.path, state: 'original' })
    }
  } finally {
    await browser.close().catch(() => undefined)
  }
  return pdfs
}
