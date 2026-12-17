/**
 * Learning Builder · los cuadros del video, dibujados con la marca del workspace.
 *
 * ffmpeg solo une imágenes quietas. Todo lo que lleva tipografía o composición
 * —una placa, un rótulo, un subtítulo, la foto a sangre, el
 * esquema con su aire— se compone aquí como una página y se fotografía con el
 * Chrome de la Mac, con los mismos colores y letras que los demás recursos.
 *
 * Las cortinillas (src/learning/lib/bumper.ts) son lo único animado: se
 * fotografían cuadro a cuadro y se vuelven un clip.
 *
 * Los textos los escriben los usuarios: entran escapados, la página no ejecuta
 * scripts y solo puede leer su propia carpeta y las tipografías de Google.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'
import { bumperHtml, labelLines, type BumperText } from '../src/learning/lib/bumper.js'
import { colorVars, safeColors } from '../src/learning/lib/contrast.js'
import type { LbDirectives } from '../src/learning/lib/directives.js'
import { fontsHref } from '../src/learning/lib/fonts.js'
import { FORMATS, FPS, ffmpeg, type Format, type Visual } from './lb-video-montaje.js'

const CHROME = process.env.LB_WORKER_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** El punto medio se queda con lo que tiene detrás: ningún renglón empieza por él. */
const esc = (s: string) => s.replace(/ · /g, '\u00a0· ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')


export type Frame =
  /** Foto a cuadro completo; `detail` acerca su parte central. */
  | { kind: 'photo'; image: string; detail?: boolean }
  /** Esquema o dibujo con rótulos: entero, sobre blanco. */
  | { kind: 'figure'; image: string; label?: boolean }
  /** Apertura, cierre o plano sin imagen: el texto es el cuadro. */
  | { kind: 'card'; lines: string[]; kicker?: string; foot?: string; image?: string; closing?: boolean }
  /** El fondo donde se coloca un video propio. */
  | { kind: 'base' }

export class Plates {
  private made = new Map<string, Promise<string>>()
  private constructor(private browser: any, private dir: string, private directives: LbDirectives, private logo: string | null, private burn: boolean) {}

  static async open(options: { dir: string; directives: LbDirectives; logo: string | null; burn: boolean }): Promise<Plates> {
    const browser = await puppeteer.launch({
      executablePath: CHROME, headless: true, userDataDir: join(options.dir, 'chrome'),
      args: ['--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb'],
    })
    return new Plates(browser, options.dir, options.directives, options.logo, options.burn)
  }
  async close() { await this.browser.close().catch(() => undefined) }
  get ink() { return safeColors(this.directives.graphic).accentDark.replace('#', '0x') }

  frame(format: Format, frame: Frame) { return this.shoot(format, frame, this.frameHtml(format, frame), true) }
  label(format: Format, text: string) { return this.shoot(format, { label: text }, this.labelHtml(format, text), false) }
  cue(format: Format, text: string) { return this.shoot(format, { cue: text }, this.cueHtml(format, text), false) }

  /** Cada cuadro se dibuja una vez, aunque lo pidan varios planos. */
  private shoot(format: Format, spec: unknown, body: string, opaque: boolean): Promise<string> {
    const key = createHash('sha1').update(format + JSON.stringify(spec)).digest('hex').slice(0, 16)
    const hit = this.made.get(key)
    if (hit) return hit
    const work = this.draw(format, body, join(this.dir, `placa-${key}`), opaque)
    this.made.set(key, work)
    return work
  }

  /** Una cortinilla animada: cada cuadro, en su instante exacto. */
  async bumper(format: Format, text: BumperText, seconds: number, image: string | null): Promise<Visual> {
    const { w, h } = FORMATS[format]
    const length = Math.min(8, seconds)
    const name = `cortinilla-${createHash('sha1').update(format + JSON.stringify([text, length, image])).digest('hex').slice(0, 12)}`
    const folder = join(this.dir, name)
    mkdirSync(folder, { recursive: true })
    const count = Math.round(length * FPS)
    await this.open(format, bumperHtml({ text, directives: this.directives, w, h, seconds: length, logo: this.logo, image }), join(this.dir, name), async (page) => {
      for (let n = 0; n < count; n += 1) {
        await page.evaluate(`document.getAnimations().forEach(function(a){a.pause();a.currentTime=${((n * 1000) / FPS).toFixed(3)}})`)
        await page.screenshot({ path: join(folder, `${String(n).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 95 })
      }
    })
    const last = join(folder, `${String(count - 1).padStart(4, '0')}.jpg`)
    if (!existsSync(last)) throw new Error('No se pudo dibujar una de las cortinillas del video.')
    const clip = `${folder}.mp4`
    await ffmpeg(['-framerate', String(FPS), '-i', join(folder, '%04d.jpg'), '-vf', 'scale=out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'fast', '-crf', '14', clip])
    return { still: last, clip, last }
  }

  private async draw(format: Format, body: string, path: string, opaque: boolean): Promise<string> {
    const { w, h } = FORMATS[format]
    const brand = this.directives.graphic
    const fonts = fontsHref([brand.headingFont, brand.bodyFont])
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8">
${fonts ? `<link rel="stylesheet" href="${esc(fonts)}">` : ''}
<style>:root{${colorVars(brand)};--heading:${brand.headingFont};--body:${brand.bodyFont};--r:${Math.min(28, brand.corners * 1.6)}px}
*{box-sizing:border-box;margin:0}html,body{width:${w}px;height:${h}px;overflow:hidden;background:${opaque ? '#fff' : 'transparent'};font-family:var(--body);color:var(--lb-text);-webkit-font-smoothing:antialiased}
.full{position:absolute;inset:0}.cover{width:100%;height:100%;object-fit:cover;display:block}
.dark{background:radial-gradient(120% 140% at 85% 0%,color-mix(in srgb,var(--lb-accent-ink) 72%,var(--lb-accent-dark)),var(--lb-accent-dark) 62%);color:#fff}
.logo{display:inline-flex;background:#fff;border-radius:var(--r);padding:18px 26px}.logo img{display:block;max-height:74px;max-width:360px}
h1{font-family:var(--heading);font-weight:800;line-height:1.08;letter-spacing:-.015em;text-wrap:balance;overflow-wrap:anywhere}
.k{font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--lb-hl-on-dark)}.bar{height:10px;width:132px;border-radius:9px;background:var(--lb-hl-on-dark)}
</style></head><body>${body}</body></html>`
    await this.open(format, html, path, (page) => page.screenshot({ path: `${path}.png`, omitBackground: !opaque }))
    if (!existsSync(`${path}.png`)) throw new Error('No se pudo dibujar uno de los cuadros del video.')
    return `${path}.png`
  }

  /** Abre una página sin scripts ni más red que las tipografías, ya con sus letras y sus imágenes. */
  private async open(format: Format, html: string, path: string, use: (page: any) => Promise<unknown>): Promise<void> {
    const { w, h } = FORMATS[format]
    const file = `${path}.html`
    writeFileSync(file, html)
    const page = await this.browser.newPage()
    try {
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 })
      await page.setJavaScriptEnabled(false)
      await page.setRequestInterception(true)
      page.on('request', (request: any) => {
        const url = String(request.url())
        const ok = url.startsWith('data:') || decodeURI(url).startsWith(`file://${this.dir}/`) || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)
        Promise.resolve(ok ? request.continue() : request.abort()).catch(() => undefined)
      })
      await page.goto(`file://${encodeURI(file)}`, { waitUntil: 'load', timeout: 60_000 })
      await page.evaluate('Promise.all([document.fonts.ready].concat(Array.from(document.images).map(function(i){return i.decode().catch(function(){})}))).then(function(){})')
      await use(page)
    } finally { await page.close().catch(() => undefined) }
  }

  private logoHtml(style = '') { return this.logo ? `<span class="logo" style="${style}"><img src="${esc(this.logo)}" alt=""></span>` : '' }

  private frameHtml(format: Format, frame: Frame): string {
    const tall = format === 'vertical'
    const { box } = FORMATS[format]
    if (frame.kind === 'card') {
      const [main = '', ...rest] = frame.lines
      const size = Math.round((main.length > 90 ? 62 : main.length > 48 ? 78 : 100) * (tall ? 0.86 : 1))
      const back = frame.image
        ? `<img class="full cover" src="${esc(frame.image)}" alt=""><div class="full" style="background:linear-gradient(${tall ? '0deg' : '90deg'},color-mix(in srgb,var(--lb-accent-dark) 96%,transparent) ${tall ? 30 : 25}%,color-mix(in srgb,var(--lb-accent-dark) 84%,transparent) 62%,color-mix(in srgb,var(--lb-accent-dark) 42%,transparent))"></div>`
        : ''
      return `<div class="full dark">${back}
<div class="full" style="display:flex;flex-direction:column;justify-content:${frame.closing ? 'center' : tall ? 'flex-end' : 'center'};gap:${tall ? 40 : 34}px;padding:${tall ? `220px 84px ${this.burn || frame.closing ? 420 : 320}px` : `110px 620px ${this.burn ? 190 : 110}px 130px`}">
${frame.closing ? '' : this.logoHtml('align-self:flex-start;margin-bottom:18px')}
${frame.kicker ? `<p class="k" style="font-size:${tall ? 30 : 28}px">${esc(frame.kicker)}</p>` : ''}
<h1 style="font-size:${size}px">${esc(main)}</h1><div class="bar"></div>
${rest.map((line) => `<p style="font-size:${tall ? 40 : 38}px;line-height:1.35;font-weight:500">${esc(line)}</p>`).join('')}
${frame.closing ? this.logoHtml('align-self:flex-start;margin-top:26px') : ''}
${frame.foot ? `<p style="font-size:26px;opacity:.86">${esc(frame.foot)}</p>` : ''}
</div></div>`
    }
    const place = `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;overflow:hidden`
    const shell = tall ? `<div class="full dark"></div>${this.logo ? `<div style="position:absolute;left:0;right:0;bottom:150px;text-align:center">${this.logoHtml()}</div>` : ''}` : ''
    if (frame.kind === 'base') return `${tall ? shell : '<div class="full dark"></div>'}`
    if (frame.kind === 'photo') {
      return `${shell}<div style="${place};background:var(--lb-accent-dark)"><img class="cover" src="${esc(frame.image)}" alt=""${frame.detail ? ' style="transform:scale(1.42);transform-origin:50% 40%"' : ''}></div>`
    }
    // Un esquema se deja leer entero: aire a los lados y, en horizontal, sitio para el rótulo y el subtítulo.
    const pad = tall ? '14px 18px' : `${frame.label ? 168 : 56}px 90px ${this.burn ? 178 : 56}px`
    return `${shell}<div style="${place};background:#fff;padding:${pad}"><img src="${esc(frame.image)}" alt="" style="width:100%;height:100%;object-fit:contain;display:block"></div>`
  }

  /** El rótulo: una tarjeta clara arriba a la izquierda, que se lee sobre cualquier foto. */
  private labelHtml(format: Format, text: string): string {
    const lines = labelLines(text)
    const tall = format === 'vertical'
    const even = lines.length > 2
    const size = lines[0] && lines[0].length > 60 ? 34 : 44
    return `<div style="position:absolute;${tall ? 'left:60px;right:60px;bottom:1400px' : 'left:64px;top:56px;max-width:1180px'};display:${tall ? 'block' : 'inline-block'};background:#fff;border-radius:var(--r);border-left:12px solid var(--lb-hl);padding:24px 36px 26px 32px;box-shadow:0 14px 44px rgba(2,6,23,.28)">
${lines.map((line, i) => `<p style="font-family:${i && !even ? 'var(--body)' : 'var(--heading)'};font-weight:${i && !even ? 500 : 800};font-size:${i && !even ? 30 : even ? 34 : size}px;line-height:1.22;color:${i && !even ? 'var(--lb-muted)' : 'var(--lb-accent-dark)'};${i ? 'margin-top:10px' : ''};overflow-wrap:anywhere">${esc(line)}</p>`).join('')}</div>`
  }

  private cueHtml(format: Format, text: string): string {
    const tall = format === 'vertical'
    return `<div style="position:absolute;left:${tall ? 60 : 200}px;right:${tall ? 60 : 200}px;${tall ? 'top:1220px' : 'bottom:56px'};text-align:center"><span style="display:inline-block;background:rgba(2,6,23,.84);color:#fff;border-radius:16px;padding:14px 30px 16px;font-weight:600;font-size:${tall ? 46 : 42}px;line-height:1.28;text-wrap:balance">${esc(text)}</span></div>`
  }
}
