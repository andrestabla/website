/**
 * Learning Builder · las cortinillas del video.
 *
 * La de inicio presenta el video y la de cierre lo firma: animadas, con la
 * marca del workspace y sin locución. La página que sale de aquí es la misma
 * que ve quien edita y la que fotografía la Mac cuadro a cuadro, así que lo
 * que se previsualiza es lo que se monta.
 *
 * Lo importa la UI y también la Mac: no depende de React ni del navegador.
 */
import { colorVars } from './contrast.js'
import type { LbDirectives } from './directives.js'
import { fontsHref } from './fonts.js'
import type { LbShot } from './video.js'

/** El punto medio se queda con lo que tiene detrás: ningún renglón empieza por él. */
const esc = (s: string) => s.replace(/ · /g, ' · ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Los renglones de un rótulo: cada línea, o cada parte separada por una raya larga. */
export const labelLines = (text = '') => text.split(/\n+|\s+[—|]\s+/).map((line) => line.trim()).filter(Boolean).slice(0, 5)

/** «Video de presentación de la unidad: «La pregunta…»» se titula «La pregunta…»: que es un video ya se ve. */
export const bumperTitle = (title: string) => /^video\b[^:«»]{0,80}:\s*(.+)$/i.exec(title.trim())?.[1].replace(/^«([^«»]+)»\.?$/, '$1').trim() || title.trim()

/** Un fotograma del video entregado ya trae su cortinilla dibujada: muestra cómo quedó, pero no sirve de fondo para otra. */
export const isFilmFrame = (shot: LbShot) => /^Fotograma del (video|plano)\b/.test(shot.still?.alt || '')

export type BumperText = { closing: boolean; kicker?: string; lines: string[]; foot?: string }
/** Lo que dice una cortinilla: lo que se escribió en ella o, si no, el título del recurso. */
export function bumperText(shot: LbShot, about: { title: string; kicker?: string; course?: string; foot?: string }): BumperText {
  const closing = shot.kind === 'outro'
  const own = labelLines(shot.onScreen)
  const lines = own.length ? own : [bumperTitle(about.title) || 'Título del video']
  const said = (text?: string) => !!text && lines.some((line) => line.toLowerCase() === text.toLowerCase())
  const kicker = closing ? about.course : about.kicker || about.course
  return { closing, lines, kicker: said(kicker) ? undefined : kicker || undefined, foot: closing && !said(about.foot) ? about.foot || undefined : undefined }
}

export function bumperHtml(options: { text: BumperText; directives: LbDirectives; w: number; h: number; seconds: number; logo?: string | null; image?: string | null }): string {
  const { text, directives, w, h, seconds, logo, image } = options
  const brand = directives.graphic
  const tall = h > w
  const fonts = fontsHref([brand.headingFont, brand.bodyFont])
  const [main = '', ...rest] = text.lines
  const size = Math.round((main.length > 90 ? 64 : main.length > 48 ? 82 : 108) * (tall ? 0.84 : 1))
  // Cada palabra del título sube desde su renglón, una detrás de otra.
  const title = main.split(/\s+/).map((word, i) => `<span class="w"><span style="animation-delay:${(0.62 + Math.min(i, 12) * 0.055).toFixed(3)}s">${esc(word)}</span></span>`).join(' ')
  const mark = logo ? `<div class="logo in" style="--d:${text.closing ? 0.45 : 0.4}s"><img src="${esc(logo)}" alt=""></div>` : ''
  const art = image
    ? `<img class="photo" src="${esc(image)}" alt=""><div class="full veil"></div>`
    : `<div class="rings"><i style="--s:1;--d:.15s"></i><i style="--s:.72;--d:.27s"></i>${text.closing ? '' : '<i style="--s:.46;--d:.39s"></i><b></b>'}<em></em></div>`
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
${fonts ? `<link rel="stylesheet" href="${esc(fonts)}">` : ''}
<style>:root{${colorVars(brand)};--heading:${brand.headingFont};--body:${brand.bodyFont};--r:${Math.min(28, brand.corners * 1.6)}px;--t:${seconds.toFixed(2)}s}
*{box-sizing:border-box;margin:0}html,body{width:${w}px;height:${h}px;overflow:hidden;font-family:var(--body);color:#fff;-webkit-font-smoothing:antialiased}
.full{position:absolute;inset:0}
.dark{overflow:hidden;background:radial-gradient(120% 140% at 85% 0%,color-mix(in srgb,var(--lb-accent-ink) 72%,var(--lb-accent-dark)),var(--lb-accent-dark) 62%)}
.photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;animation:zoom var(--t) linear both}
.veil{background:linear-gradient(${text.closing ? '0deg' : tall ? '0deg' : '90deg'},color-mix(in srgb,var(--lb-accent-dark) 96%,transparent) ${text.closing ? 0 : tall ? 30 : 28}%,color-mix(in srgb,var(--lb-accent-dark) ${text.closing ? 88 : 80}%,transparent) 62%,color-mix(in srgb,var(--lb-accent-dark) ${text.closing ? 80 : 34}%,transparent))}
.rings{position:absolute;width:${tall ? 980 : 1040}px;height:${tall ? 980 : 1040}px;${text.closing ? `left:${w / 2 - (tall ? 490 : 520)}px;top:${h / 2 - (tall ? 490 : 520)}px;opacity:.5` : tall ? 'right:-300px;top:-160px' : `right:-210px;top:${h / 2 - 520}px`};animation:turn var(--t) linear both}
.rings i{position:absolute;inset:0;margin:auto;width:calc(100%*var(--s));height:calc(100%*var(--s));border-radius:50%;border:3px solid color-mix(in srgb,var(--lb-hl-on-dark) 55%,transparent);border-right-color:transparent;transform:rotate(calc(var(--s)*260deg));animation:pop .9s cubic-bezier(.2,.8,.2,1) var(--d) both}
.rings b{position:absolute;inset:0;margin:auto;width:24%;height:24%;border-radius:50%;background:var(--lb-hl-on-dark);animation:pop .8s cubic-bezier(.2,.8,.2,1) .5s both}
.rings em{position:absolute;left:50%;top:-11px;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:var(--lb-hl-on-dark);animation:pop .5s .9s both}
.band{position:absolute;top:-20%;height:140%;width:${tall ? 170 : 130}%;left:${tall ? -35 : -15}%;transform:skewX(-14deg) translateX(0);animation:sweep .95s cubic-bezier(.7,0,.2,1) both}
.copy{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:${text.closing || !tall ? 'center' : 'flex-end'};gap:${tall ? 40 : 32}px;${text.closing ? `align-items:center;text-align:center;padding:${tall ? '200px 90px' : '90px 280px'}` : `padding:${tall ? '220px 84px 420px' : '100px 700px 100px 130px'}`}}
.logo{background:#fff;border-radius:var(--r);padding:${text.closing ? '26px 38px' : '18px 26px'};${text.closing ? '' : 'align-self:flex-start;'}margin-bottom:${text.closing ? 18 : 14}px}.logo img{display:block;max-height:${text.closing ? 120 : 78}px;max-width:${text.closing ? 560 : 380}px}
.k{font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--lb-hl-on-dark);font-size:${tall ? 32 : 30}px}
h1{font-family:var(--heading);font-weight:800;line-height:1.1;letter-spacing:-.015em;text-wrap:balance;font-size:${size}px;overflow-wrap:anywhere}
.w{display:inline-block;overflow:hidden;vertical-align:top;padding:.06em .04em .16em;margin:-.06em -.04em -.16em;max-width:100%}.w>span{display:inline-block;max-width:100%;animation:rise .7s cubic-bezier(.16,1,.3,1) both}
.bar{height:10px;width:150px;border-radius:9px;background:var(--lb-hl-on-dark);transform-origin:${text.closing ? 'center' : 'left'};animation:grow .7s cubic-bezier(.16,1,.3,1) 1.15s both}
.in{animation:in .65s cubic-bezier(.16,1,.3,1) var(--d) both}
@keyframes in{from{opacity:0;transform:translateY(26px)}}@keyframes rise{from{transform:translateY(112%)}}@keyframes grow{from{transform:scaleX(0)}}
@keyframes pop{from{opacity:0;scale:.6}}@keyframes zoom{from{transform:scale(1.1)}to{transform:scale(1.01)}}@keyframes turn{from{transform:rotate(-16deg)}to{transform:rotate(12deg)}}
@keyframes sweep{to{transform:skewX(-14deg) translateX(118%)}}
@media (prefers-reduced-motion:reduce){*{animation-delay:-60s!important}}
</style></head><body><div class="full dark">${art}
<div class="copy">
${mark}
${text.kicker ? `<p class="k in" style="--d:.5s">${esc(text.kicker)}</p>` : ''}
<h1>${title}</h1><div class="bar"></div>
${rest.map((line, i) => `<p class="in" style="--d:${(1.2 + i * 0.12).toFixed(2)}s;font-size:${tall ? 42 : 40}px;line-height:1.35;font-weight:500">${esc(line)}</p>`).join('')}
${text.foot ? `<p class="in" style="--d:1.35s;font-size:28px;line-height:1.4;opacity:.9">${esc(text.foot)}</p>` : ''}
</div>
<div class="band" style="background:var(--lb-hl-on-dark);animation-delay:.12s"></div><div class="band" style="background:var(--lb-accent-dark)"></div>
</div></body></html>`
}
