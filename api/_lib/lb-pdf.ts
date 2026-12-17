/**
 * Learning Builder · de la lectura al PDF.
 *
 * Abre el HTML de la lectura en un Chromium sin cabeza y lo imprime con su
 * propia hoja de impresión (render-lectura-print.ts). Se imprime dos veces: la
 * primera dice en qué página cae cada sección y la segunda lleva esos números
 * en la tabla de contenido.
 *
 * El contenido lo escriben los usuarios, así que el navegador trabaja con lo
 * justo: sin ejecutar scripts de la página y pidiendo solo imágenes, hojas de
 * estilo y tipografías por https. Ni marcos, ni videos, ni direcciones internas.
 */
import { isIP } from 'node:net'

export async function launch(): Promise<any> {
  const puppeteer: any = await import('puppeteer-core')
  const local = process.env.PUPPETEER_EXECUTABLE_PATH
  if (local) return puppeteer.launch({ executablePath: local, headless: true, protocolTimeout: 50_000, args: ['--no-sandbox'] })
  const chromium: any = (await import('@sparticuz/chromium')).default
  return puppeteer.launch({
    args: [...chromium.args, '--font-render-hinting=none'],
    executablePath: await chromium.executablePath(),
    headless: true,
    protocolTimeout: 50_000,
  })
}

export function allowed(address: string, kind: string): boolean {
  if (address.startsWith('data:') || address === 'about:blank') return true
  if (!['image', 'stylesheet', 'font'].includes(kind)) return false
  try {
    const url = new URL(address)
    return url.protocol === 'https:' && !isIP(url.hostname.replace(/^\[|\]$/g, '')) && url.hostname.includes('.') && !/\.(internal|local|localhost)$/i.test(url.hostname)
  } catch { return false }
}

/**
 * En qué página cae cada sección. Chromium escribe en el PDF los destinos de
 * los enlaces internos y el árbol de páginas sin comprimir; si algún día
 * dejara de hacerlo, la tabla de contenido sale sin números y nada más.
 */
export function pagesOf(pdf: Buffer): Record<string, number> {
  const raw = pdf.toString('latin1')
  const objects = new Map<string, string>()
  for (const match of raw.matchAll(/(?:^|\n)(\d+) 0 obj\s*([\s\S]*?)\s*endobj/g)) objects.set(match[1], match[2].split('stream')[0])
  const order: string[] = []
  const walk = (id: string, depth = 0) => {
    const body = objects.get(id)
    if (!body || depth > 40) return
    const kids = /\/Kids\s*\[([^\]]*)\]/.exec(body)
    if (kids) { for (const kid of kids[1].matchAll(/(\d+) 0 R/g)) walk(kid[1], depth + 1) }
    else if (/\/Type\s*\/Page\b/.test(body)) order.push(id)
  }
  const catalog = [...objects.values()].find((body) => /\/Type\s*\/Catalog\b/.test(body)) || ''
  const root = /\/Pages (\d+) 0 R/.exec(catalog)
  if (root) walk(root[1])
  const pages: Record<string, number> = {}
  for (const body of objects.values()) {
    for (const match of body.matchAll(/[/(](lb-screen-\d+)\)?\s*\[(\d+) 0 R/g)) {
      const at = order.indexOf(match[2])
      if (at >= 0) pages[match[1]] = at + 1
    }
  }
  return pages
}

export async function lecturaPdf(html: string): Promise<Buffer> {
  let browser: any = null
  try {
    browser = await launch()
    const page = await browser.newPage()
    // Los scripts de la pieza no hacen falta en papel; los `evaluate` de aquí sí siguen funcionando.
    await page.setJavaScriptEnabled(false)
    await page.setRequestInterception(true)
    page.on('request', (request: any) => {
      const act = allowed(request.url(), request.resourceType()) ? request.continue() : request.abort()
      Promise.resolve(act).catch(() => undefined)
    })
    await page.emulateMediaType('print')
    await page.setContent(html.replace(/ loading="lazy"/g, '').replace(/<details /g, '<details open '), { waitUntil: 'load', timeout: 30_000 })
    await page.evaluate(`Promise.race([
      Promise.all([document.fonts.ready].concat(Array.from(document.images).map(function(img){ return img.decode().catch(function(){}) }))),
      new Promise(function(done){ setTimeout(done, 12000) })
    ]).then(function(){})`)
    const print = async () => Buffer.from(await page.pdf({ printBackground: true, preferCSSPageSize: true, tagged: true, outline: true, timeout: 45_000 }))
    const first = await print()
    const pages = pagesOf(first)
    if (!Object.keys(pages).length) return first
    await page.evaluate(`(function(pages){
      document.querySelectorAll('[data-page]').forEach(function(el){ el.textContent = pages[el.getAttribute('data-page')] || '' })
    })(${JSON.stringify(pages)})`)
    return await print()
  } finally {
    if (browser) await browser.close().catch(() => undefined)
  }
}
