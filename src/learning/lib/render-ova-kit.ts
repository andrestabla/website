/**
 * Learning Builder — la segunda biblioteca de componentes del OVA y el diseño
 * de lecciones tipo Rise.
 *
 * El modelo es el OVA de lecciones que ya se produce a mano: cabecera con el
 * número y la frase de la lección, apartados numerados sobre fondos que se
 * alternan, notas en bandas a todo el ancho y actividades con forma propia.
 * Aquí ese diseño se pinta con las variables de marca del workspace
 * (--lb-accent, --lb-accent-dark, --lb-hl…), así que cada cliente lo ve con
 * sus colores y su tipografía.
 */
import type { LbBlock, LbItem } from './blocks.js'
import { ICON, escapeHtml, inline, mediaTag, prose } from './render-ova.js'

const list = (block: LbBlock): LbItem[] => (Array.isArray(block.items) ? block.items : [])

const svg = (path: string, size = 18) =>
  `<svg class="lb-i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`

export const KIT_ICON = {
  target: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
  compass: svg('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>'),
  pin: svg('<path d="M12 17v5M5 17h14l-2-5V5a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v7z"/>'),
  leaf: svg('<path d="M11 20A7 7 0 0 1 4 13c0-6 6-9 16-9 0 10-3 16-9 16z"/><path d="M4 20c3-5 6-8 10-10"/>'),
  link: svg('<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>'),
  external: svg('<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>', 16),
  headphones: svg('<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-7h3zM3 19a2 2 0 0 0 2 2h1v-7H3z"/>', 22),
  close: svg('<path d="M18 6 6 18M6 6l12 12"/>', 16),
  scale: svg('<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3.5 3.5 0 0 0 6 0zM19 7l-3 7a3.5 3.5 0 0 0 6 0z"/>'),
  doc: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
  building: svg('<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M3 21h18M8 7h4M8 11h4M8 15h4"/>'),
  clipboard: svg('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 12h6M9 16h6"/>'),
  chart: svg('<path d="M3 3v18h18"/><path d="m7 15 4-5 3 3 5-7"/>'),
  calendar: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
}

/** El icono de los apartados cambia de una lección a otra, no dentro de ella. */
export function sectionIcon(lessonIndex: number): string {
  // Dentro de la función: este módulo y render-ova se importan entre sí.
  const icons = [ICON.touch, KIT_ICON.building, KIT_ICON.doc, KIT_ICON.scale, KIT_ICON.clipboard, KIT_ICON.chart, ICON.check, KIT_ICON.calendar, ICON.book, ICON.bulb]
  return icons[lessonIndex % icons.length]
}

/** Las notas que se pintan como banda a todo el ancho, con su rótulo y su icono. */
export const BAND_NOTE_LABEL: Record<string, string> = {
  key: 'Idea clave',
  important: 'Importante',
  question: 'Pregunta orientadora',
  remember: 'Para recordar',
  case: 'Aplicación al caso',
}

function bandIcon(variant: string): string {
  return variant === 'important' ? ICON.alert : variant === 'question' ? KIT_ICON.compass : variant === 'remember' ? KIT_ICON.pin : variant === 'case' ? KIT_ICON.leaf : ICON.bulb
}

export function renderBandNote(block: LbBlock): string {
  const variant = String(block.variant || 'key')
  return `<aside class="lb-bandnote lb-bandnote--${escapeHtml(variant)}">
    <div class="lb-bandnote__label">${bandIcon(variant)}<span>${escapeHtml(BAND_NOTE_LABEL[variant] || 'Nota')}</span></div>
    ${block.caption ? `<div class="lb-bandnote__title">${inline(block.caption)}</div>` : ''}
    <div class="lb-prose">${prose(block.text)}</div>
  </aside>`
}

export function renderProcessCards(block: LbBlock): string {
  return `<ol class="lb-process--cards">${list(block)
    .map((step, i) => `<li><span class="lb-process__n">${i + 1}</span><div><strong>${inline(step.title)}</strong><div class="lb-prose">${prose(step.description)}</div></div></li>`)
    .join('')}</ol>`
}

/** Un texto con un rasgo por línea se lee mejor como lista. */
function lines(value: unknown): string {
  const rows = String(value || '').split(/\n+/).map((row) => row.replace(/^[-•·]\s*/, '').trim()).filter(Boolean)
  if (rows.length < 2) return `<div class="lb-prose">${prose(value)}</div>`
  return `<ul class="lb-ticks">${rows.map((row) => `<li>${ICON.check}<span>${inline(row)}</span></li>`).join('')}</ul>`
}

function embedSrc(url: string): string {
  return /^https:\/\//i.test(url) ? url : ''
}

/** Los bloques de la segunda biblioteca. Devuelve null si el tipo no es suyo. */
export function renderKitBlock(block: LbBlock, key: string): string | null {
  switch (block.type) {
    case 'objectives':
      return `<div class="lb-objs">${block.text ? `<h3 class="lb-objs__title">${KIT_ICON.target}<span>${inline(block.text)}</span></h3>` : ''}<ol>${list(block)
        .map((item, i) => `<li><span class="lb-objs__n">${i + 1}</span><span>${inline(item.title)}</span></li>`)
        .join('')}</ol></div>`

    case 'carousel': {
      const slides = list(block)
      return `<div class="lb-carousel lb-carousel--${escapeHtml(block.variant || 'band')}" data-lb="carousel">
        ${block.text ? `<h3 class="lb-carousel__title">${inline(block.text)}</h3>` : ''}
        ${block.caption ? `<p class="lb-carousel__hint">${inline(block.caption)}</p>` : ''}
        <div class="lb-carousel__stage">${slides
          .map(
            (slide, i) => `<div class="lb-carousel__slide${i === 0 ? ' is-active' : ''}" data-index="${i}">
              ${mediaTag(slide.media, 'lb-carousel__media')}
              ${slide.title ? `<h4>${inline(slide.title)}</h4>` : ''}
              <div class="lb-prose">${prose(slide.description)}</div>
            </div>`
          )
          .join('')}</div>
        <div class="lb-carousel__bar">
          <button type="button" class="lb-carousel__arrow" data-step="prev" aria-label="Lámina anterior" disabled>${ICON.left}</button>
          <div class="lb-carousel__dots">${slides.map((_, i) => `<i class="${i === 0 ? 'is-active' : ''}"></i>`).join('')}</div>
          <button type="button" class="lb-carousel__arrow" data-step="next" aria-label="Lámina siguiente"${slides.length < 2 ? ' disabled' : ''}>${ICON.right}</button>
          <span class="lb-carousel__count"><b>1</b> / ${slides.length}</span>
        </div>
      </div>`
    }

    case 'audio':
      return `<figure class="lb-audio">
        <span class="lb-audio__icon">${KIT_ICON.headphones}</span>
        <div class="lb-audio__body">
          <div class="lb-audio__kicker">Pódcast</div>
          ${block.text ? `<div class="lb-audio__title">${inline(block.text)}</div>` : ''}
          ${block.media?.url ? `<audio controls preload="metadata" src="${escapeHtml(block.media.url)}"></audio>` : '<div class="lb-audio__empty">Falta el archivo de audio.</div>'}
          ${block.caption ? `<details class="lb-audio__text"><summary>Descripción o transcripción</summary><div class="lb-prose">${prose(block.caption)}</div></details>` : ''}
        </div>
      </figure>`

    case 'gallery':
      return `<div class="lb-gallery">${list(block)
        .filter((item) => item.media?.url)
        .map((item) => `<figure>${mediaTag(item.media)}${item.title ? `<figcaption>${inline(item.title)}</figcaption>` : ''}</figure>`)
        .join('')}</div>`

    case 'hotspots': {
      const points = list(block)
      // Sin la imagen no hay dónde poner los puntos: se leen como una lista.
      if (!block.media?.url) return points.length ? renderProcessCards(block) : ''
      return `<div class="lb-hotspots" data-lb="hotspots">
        ${block.caption ? `<p class="lb-hotspots__hint">${ICON.touch} ${inline(block.caption)}</p>` : ''}
        <div class="lb-hotspots__frame">
          ${mediaTag(block.media)}
          ${points
            .map((point, i) => `<button type="button" class="lb-hotspots__pin" data-index="${i}" style="left:${point.x ?? 12 + ((i * 19) % 76)}%;top:${point.y ?? 16 + ((i * 23) % 68)}%" aria-label="${escapeHtml(point.title || `Punto ${i + 1}`)}">${i + 1}</button>`)
            .join('')}
        </div>
        <div class="lb-hotspots__panels">${points
          .map(
            (point, i) => `<div class="lb-hotspots__panel" data-index="${i}" hidden>
              <span class="lb-hotspots__n">${i + 1}</span>
              <div><h4>${inline(point.title)}</h4><div class="lb-prose">${prose(point.description)}</div></div>
            </div>`
          )
          .join('')}</div>
      </div>`
    }

    case 'links':
      return `<div class="lb-links">${block.text ? `<h3 class="lb-links__title">${KIT_ICON.link}<span>${inline(block.text)}</span></h3>` : ''}${list(block)
        .filter((item) => item.url)
        .map(
          (item) => `<a class="lb-links__row" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
            <span><strong>${inline(item.title || item.url)}</strong>${item.description ? `<small>${inline(item.description)}</small>` : ''}</span>
            <i>${KIT_ICON.external}</i>
          </a>`
        )
        .join('')}</div>`

    case 'stats':
      return `<div class="lb-stats"><div class="lb-stats__grid">${list(block)
        .map((item) => `<div class="lb-stats__cell"><b>${inline(item.title)}</b><span>${inline(item.description)}</span></div>`)
        .join('')}</div>${block.caption ? `<p class="lb-stats__source">${inline(block.caption)}</p>` : ''}</div>`

    case 'compare':
      return `<div class="lb-compare">${block.text ? `<h3 class="lb-compare__title">${inline(block.text)}</h3>` : ''}<div class="lb-compare__grid">${list(block)
        .slice(0, 3)
        .map((item, i) => `<div class="lb-compare__col lb-compare__col--${i}"><h4>${inline(item.title)}</h4>${lines(item.description)}</div>`)
        .join('')}</div></div>`

    case 'embed': {
      const src = embedSrc(block.media?.url || '')
      return `<figure class="lb-embed">${src
        ? `<div class="lb-embed__frame"><iframe src="${escapeHtml(src)}" title="${escapeHtml(block.text || 'Contenido incrustado')}" loading="lazy" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer" allowfullscreen></iframe></div>`
        : '<div class="lb-audio__empty">Falta la dirección (https) de la página que se incrusta.</div>'}${block.caption ? `<figcaption>${inline(block.caption)}</figcaption>` : ''}</figure>`
    }

    case 'scenario':
      return `<div class="lb-scenario" data-lb="scenario" data-block="${key}">
        <div class="lb-act__tag">${ICON.flag} Escenario</div>
        <div class="lb-scenario__story lb-prose">${prose(block.text)}</div>
        <div class="lb-scenario__ask">${inline(block.caption || '¿Qué decides?')}</div>
        <div class="lb-scenario__options">${list(block)
          .map(
            (option, i) => `<button type="button" class="lb-scenario__option" data-index="${i}" data-correct="${option.correct ? '1' : '0'}">
              <span class="lb-scenario__letter">${String.fromCharCode(65 + i)}</span><span>${inline(option.title)}</span>
            </button>`
          )
          .join('')}</div>
        ${list(block)
          .map((option, i) => `<div class="lb-scenario__result" data-index="${i}" data-correct="${option.correct ? '1' : '0'}" hidden><strong>${option.correct ? 'Buena decisión.' : 'Mira lo que ocurre.'}</strong> ${inline(option.feedback)}</div>`)
          .join('')}
        <button type="button" class="lb-btn lb-btn--ghost lb-scenario__retry" hidden>Probar otra decisión</button>
      </div>`

    case 'reveal':
      return `<div class="lb-reveal" data-lb="reveal">
        <div class="lb-act__tag">${ICON.flag} Actividad</div>
        ${block.text ? `<div class="lb-act__prompt">${inline(block.text)}</div>` : ''}
        <div class="lb-reveal__grid">${list(block)
          .map((item) => {
            const front = escapeHtml(item.title || '')
            const answer = `<b class="lb-reveal__answer">${inline(item.back)}</b>`
            const gap = /_{3,}/
            return `<button type="button" class="lb-reveal__card" aria-pressed="false">
              <span class="lb-reveal__face lb-reveal__face--a">${gap.test(front) ? front.replace(gap, '<i class="lb-reveal__gap"></i>') : front}<small>${ICON.flip} Toca para ver la respuesta</small></span>
              <span class="lb-reveal__face lb-reveal__face--b">${gap.test(front) ? front.replace(gap, answer) : `${front}${answer}`}</span>
            </button>`
          })
          .join('')}</div>
      </div>`

    case 'truefalse':
      return `<div class="lb-tf" data-lb="truefalse">
        <div class="lb-act__tag">${ICON.flag} Verdadero o falso</div>
        ${block.text ? `<div class="lb-act__prompt">${inline(block.text)}</div>` : ''}
        ${list(block)
          .map(
            (item) => `<div class="lb-tf__row" data-answer="${item.correct ? '1' : '0'}">
              <div class="lb-tf__text">${inline(item.title)}</div>
              <div class="lb-tf__buttons"><button type="button" data-value="1">Verdadero</button><button type="button" data-value="0">Falso</button></div>
              <div class="lb-tf__fb" hidden>${inline(item.feedback)}</div>
            </div>`
          )
          .join('')}
        <div class="lb-tf__score" role="status"></div>
      </div>`

    default:
      return null
  }
}

/** Estilo de la segunda biblioteca. Lo comparten las dos puestas en página y el editor. */
export function kitCss(): string {
  return `
.lb-ticks{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.lb-ticks li{display:flex;gap:10px;align-items:flex-start;line-height:1.5}
.lb-ticks .lb-i{margin-top:.28em;width:15px;height:15px;color:var(--lb-accent-ink);stroke-width:3}
.lb-act__tag{display:inline-flex;align-items:center;gap:8px;font-size:.7em;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--lb-accent-ink)}
.lb-act__tag .lb-i{width:15px;height:15px}
.lb-act__prompt{font-family:var(--lb-heading);font-size:1.2em;font-weight:700;line-height:1.42;margin:12px 0 20px;color:var(--lb-text)}

.lb-objs__title{display:flex;align-items:center;gap:10px;font-size:1.05em;font-weight:800;color:var(--lb-accent-dark);margin:0 0 14px}
.lb-objs ol{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.lb-objs li{display:flex;gap:16px;align-items:center;background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 2px);padding:14px 18px;box-shadow:var(--lb-shadow)}
.lb-objs__n{flex:none;width:38px;height:38px;border-radius:999px;display:grid;place-items:center;background:var(--lb-tint-2);color:var(--lb-accent-dark);font-family:var(--lb-heading);font-weight:800}

.lb-carousel{position:relative}
.lb-carousel__title{font-family:var(--lb-heading);font-size:1.25em;font-weight:800;margin:0 0 6px}
.lb-carousel__hint{font-style:italic;margin:0 0 16px;font-size:.95em}
.lb-carousel__slide{display:none;border-radius:calc(var(--lb-radius) + 4px);padding:24px 26px;background:var(--lb-surface);box-shadow:var(--lb-shadow)}
.lb-carousel__slide.is-active{display:block;animation:lb-fade .3s ease}
.lb-carousel__slide h4{font-size:1.12em;margin:0 0 8px;color:var(--lb-accent-dark)}
.lb-carousel__media{border-radius:var(--lb-radius);margin:0 0 14px;max-height:280px;width:100%;object-fit:cover}
.lb-carousel__bar{display:flex;align-items:center;gap:14px;margin-top:16px}
.lb-carousel__dots{flex:1;display:flex;justify-content:center;gap:7px}
.lb-carousel__dots i{width:8px;height:8px;border-radius:999px;background:currentColor;opacity:.3;transition:all .2s}
.lb-carousel__dots i.is-active{opacity:1;transform:scale(1.25)}
.lb-carousel__arrow{width:44px;height:44px;border-radius:999px;border:1.5px solid currentColor;background:transparent;color:inherit;display:grid;place-items:center;cursor:pointer;transition:all .2s}
.lb-carousel__arrow:not([disabled]):hover{background:var(--lb-accent-ink);border-color:var(--lb-accent-ink);color:#fff}
.lb-carousel__arrow[disabled]{opacity:.3;cursor:default}
.lb-carousel__count{font-size:.8em;min-width:44px;text-align:right}
.lb-carousel--band{color:#fff;padding:26px 28px;border-radius:calc(var(--lb-radius) + 4px);background:linear-gradient(130deg,var(--lb-accent-dark),var(--lb-accent-ink))}
.lb-block--bandcar .lb-carousel--band{padding:0;border-radius:0;background:none}
.lb-carousel--band .lb-carousel__slide{background:rgba(15,23,42,.2);border:1px solid rgba(255,255,255,.22);box-shadow:none}
.lb-carousel--band .lb-carousel__slide h4,.lb-carousel--band .lb-prose,.lb-carousel--band .lb-prose strong{color:#fff}
.lb-carousel--band .lb-carousel__slide .lb-prose{font-family:var(--lb-heading);font-weight:600;font-size:1.08em;line-height:1.55}
.lb-carousel--band .lb-carousel__arrow:not([disabled]):hover{background:#fff;border-color:#fff;color:var(--lb-accent-dark)}

.lb-audio{margin:0;display:flex;gap:18px;align-items:flex-start;border-radius:calc(var(--lb-radius) + 4px);padding:22px 24px;background:linear-gradient(130deg,var(--lb-accent-dark),var(--lb-accent-ink));color:#fff;box-shadow:var(--lb-shadow)}
.lb-audio__icon{flex:none;width:52px;height:52px;border-radius:999px;background:rgba(255,255,255,.16);display:grid;place-items:center}
.lb-audio__body{flex:1;min-width:0}
.lb-audio__kicker{font-size:.66em;font-weight:800;letter-spacing:.18em;text-transform:uppercase}
.lb-audio__title{font-family:var(--lb-heading);font-weight:800;font-size:1.15em;line-height:1.3;margin:2px 0 12px}
.lb-audio audio{width:100%;height:40px;display:block}
.lb-audio__text{margin-top:12px;font-size:.9em}
.lb-audio__text summary{cursor:pointer;font-weight:700}
.lb-audio__text .lb-prose,.lb-audio__text .lb-prose strong{color:#fff}
.lb-audio__text .lb-prose{margin-top:8px}
.lb-audio__empty{font-size:.86em;font-style:italic;opacity:.8;padding:10px 0}

.lb-gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px}
.lb-gallery figure{margin:0}
.lb-gallery img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:var(--lb-radius);box-shadow:var(--lb-shadow)}
.lb-gallery figcaption{font-size:.8em;color:var(--lb-muted);margin-top:8px;text-align:center}

.lb-hotspots__hint{display:flex;align-items:center;gap:8px;font-style:italic;color:var(--lb-muted);font-size:.92em;margin:0 0 12px}
.lb-hotspots__frame{position:relative;border-radius:var(--lb-radius);overflow:hidden;box-shadow:var(--lb-shadow);background:var(--lb-soft);min-height:120px}
.lb-hotspots__frame img{width:100%;display:block}
.lb-hotspots__pin{position:absolute;transform:translate(-50%,-50%);width:36px;height:36px;border-radius:999px;border:3px solid #fff;background:var(--lb-accent-ink);color:#fff;font-weight:800;font-size:.84em;cursor:pointer;box-shadow:0 4px 14px rgba(15,23,42,.35);transition:transform .2s,background .2s}
.lb-hotspots__pin::after{content:"";position:absolute;inset:-9px;border-radius:999px;border:2px solid var(--lb-accent);opacity:.55;animation:lb-pulse 1.8s ease-out infinite}
.lb-hotspots__pin.is-seen{background:var(--lb-accent-dark)}
.lb-hotspots__pin.is-seen::after{display:none}
.lb-hotspots__pin.is-active{transform:translate(-50%,-50%) scale(1.15);background:var(--lb-hl);color:var(--lb-on-hl)}
.lb-hotspots__panel{display:flex;gap:14px;align-items:flex-start;margin-top:14px;border-radius:var(--lb-radius);padding:16px 18px;background:var(--lb-surface);box-shadow:var(--lb-shadow);border-left:4px solid var(--lb-accent);animation:lb-fade .3s ease}
.lb-hotspots__panel h4{font-size:1.05em;margin:2px 0 6px}
.lb-hotspots__n{flex:none;width:30px;height:30px;border-radius:999px;display:grid;place-items:center;background:var(--lb-tint-2);color:var(--lb-accent-dark);font-weight:800;font-size:.84em}
@keyframes lb-pulse{from{transform:scale(.8);opacity:.6}to{transform:scale(1.5);opacity:0}}

.lb-links{display:grid;gap:10px}
.lb-links__title{display:flex;align-items:center;gap:10px;font-size:1.05em;font-weight:800;color:var(--lb-accent-dark);margin:0 0 4px}
.lb-links__row{display:flex;align-items:center;gap:16px;text-decoration:none;color:var(--lb-text);background:var(--lb-surface);border:1px solid var(--lb-line);border-radius:var(--lb-radius);padding:14px 18px;transition:all .2s}
.lb-links__row:hover{border-color:var(--lb-accent);box-shadow:var(--lb-shadow);transform:translateY(-1px)}
.lb-links__row span{flex:1;min-width:0}
.lb-links__row>span>strong{display:block;font-family:var(--lb-heading);line-height:1.35}
.lb-links__row small{display:block;color:var(--lb-muted);font-size:.86em;line-height:1.45;margin-top:2px}
.lb-links__row i{flex:none;width:36px;height:36px;border-radius:999px;display:grid;place-items:center;background:var(--lb-tint-2);color:var(--lb-accent-dark)}
.lb-links__row:hover i{background:var(--lb-accent-ink);color:#fff}

.lb-stats__grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:16px}
.lb-stats__cell{background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 2px);padding:22px 20px;box-shadow:var(--lb-shadow);border-top:4px solid var(--lb-accent);text-align:center}
.lb-stats__cell:nth-child(2n){border-top-color:var(--lb-hl)}
.lb-stats__cell b{display:block;font-family:var(--lb-heading);font-size:2.2em;font-weight:800;line-height:1.1;color:var(--lb-accent-dark)}
.lb-stats__cell span{display:block;margin-top:8px;font-size:.9em;line-height:1.45;color:var(--lb-muted)}
.lb-stats__source{font-size:.78em;color:var(--lb-muted);margin:12px 0 0;text-align:center}

.lb-compare__title{font-size:1.15em;font-weight:800;color:var(--lb-accent-dark);margin:0 0 14px;text-align:center}
.lb-compare__grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
.lb-compare__col{background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 2px);padding:0 20px 20px;box-shadow:var(--lb-shadow);overflow:hidden}
.lb-compare__col h4{margin:0 -20px 16px;padding:14px 20px;font-size:1.02em;color:#fff;background:var(--lb-accent-ink)}
.lb-compare__col--1 h4{background:var(--lb-accent-dark)}
.lb-compare__col--2 h4{background:color-mix(in srgb,var(--lb-accent-ink) 55%,#334155)}

.lb-embed{margin:0}
.lb-embed__frame{position:relative;border-radius:var(--lb-radius);overflow:hidden;box-shadow:var(--lb-shadow);background:var(--lb-soft);aspect-ratio:16/10}
.lb-embed__frame iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.lb-embed figcaption{font-size:.8em;color:var(--lb-muted);margin-top:8px;text-align:center}

.lb-scenario,.lb-reveal,.lb-tf{background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 4px);box-shadow:var(--lb-shadow);padding:26px 26px 28px;position:relative;overflow:hidden}
.lb-scenario::before,.lb-reveal::before,.lb-tf::before{content:"";position:absolute;left:0;right:0;top:0;height:5px;background:var(--lb-stripe)}
.lb-scenario__story{margin:12px 0 16px;padding:16px 18px;border-radius:var(--lb-radius);background:var(--lb-soft);border-left:4px solid var(--lb-hl)}
.lb-scenario__ask{font-family:var(--lb-heading);font-weight:700;font-size:1.12em;margin:0 0 14px}
.lb-scenario__options{display:grid;gap:10px}
.lb-scenario__option{display:flex;gap:14px;align-items:center;text-align:left;border:1.5px solid var(--lb-line);background:#fff;border-radius:var(--lb-radius);padding:14px 16px;cursor:pointer;transition:all .2s}
.lb-scenario__option:hover{border-color:var(--lb-accent);background:var(--lb-tint)}
.lb-scenario__option.is-chosen{border-color:var(--lb-accent);background:var(--lb-tint)}
.lb-scenario__option.is-dim{opacity:.5}
.lb-scenario__letter{flex:none;width:32px;height:32px;border-radius:999px;display:grid;place-items:center;background:var(--lb-tint-2);color:var(--lb-accent-dark);font-weight:800}
.lb-scenario__result{margin-top:16px;border-radius:var(--lb-radius);padding:16px 18px;background:#fff4e5;border-left:4px solid #e59a00;line-height:1.6;animation:lb-fade .3s ease}
.lb-scenario__result[data-correct="1"]{background:#ecfbf3;border-left-color:#109e5c}
.lb-scenario__retry{margin-top:16px}

.lb-reveal__grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}
.lb-reveal__card{position:relative;min-height:150px;border:0;padding:0;background:none;cursor:pointer;perspective:1000px;text-align:left;font:inherit;color:inherit}
.lb-reveal__face{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;gap:10px;padding:18px 20px;border-radius:var(--lb-radius);backface-visibility:hidden;transition:transform .5s;line-height:1.5;border:1.5px solid var(--lb-line);background:#fff}
.lb-reveal__face small{display:flex;align-items:center;gap:6px;font-size:.7em;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--lb-accent-ink)}
.lb-reveal__face--b{transform:rotateY(180deg);background:var(--lb-tint);border-color:var(--lb-accent)}
.lb-reveal__card.is-flipped .lb-reveal__face--a{transform:rotateY(-180deg)}
.lb-reveal__card.is-flipped .lb-reveal__face--b{transform:rotateY(0)}
.lb-reveal__gap{display:inline-block;width:72px;border-bottom:2.5px solid var(--lb-accent);vertical-align:baseline;margin:0 3px}
.lb-reveal__answer{display:inline;color:var(--lb-accent-dark);background:var(--lb-hl-soft);border-radius:5px;padding:1px 7px;margin:0 2px}
.lb-reveal__face--b>.lb-reveal__answer:last-child{display:block;margin:8px 0 0;padding:6px 10px}

.lb-tf__row{border:1.5px solid var(--lb-line);border-radius:var(--lb-radius);padding:14px 16px;margin-top:10px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px 16px;align-items:center;transition:all .2s}
.lb-tf__text{line-height:1.5}
.lb-tf__buttons{display:flex;gap:8px}
.lb-tf__buttons button{border:1.5px solid var(--lb-line);background:#fff;border-radius:999px;padding:8px 16px;font-weight:700;font-size:.84em;cursor:pointer;transition:all .2s}
.lb-tf__buttons button:hover{border-color:var(--lb-accent);color:var(--lb-accent-dark)}
.lb-tf__buttons button.is-picked{background:var(--lb-accent-ink);border-color:var(--lb-accent-ink);color:#fff}
.lb-tf__row.is-ok{border-color:#10b981;background:#ecfdf5}
.lb-tf__row.is-bad{border-color:#ef4444;background:#fef2f2}
.lb-tf__fb{grid-column:1/-1;font-size:.9em;line-height:1.55;color:color-mix(in srgb,var(--lb-text) 80%,#fff)}
.lb-tf__score{margin-top:14px;font-weight:700;font-size:.92em;color:var(--lb-accent-dark)}

.lb-process--cards{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.lb-process--cards li{display:flex;gap:16px;align-items:flex-start;background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 2px);padding:16px 20px;box-shadow:var(--lb-shadow)}
.lb-process--cards .lb-process__n{flex:none;width:38px;height:38px;border-radius:999px;display:grid;place-items:center;background:var(--lb-tint-2);color:var(--lb-accent-dark);font-family:var(--lb-heading);font-weight:800}
.lb-process--cards li>div>strong{display:block;font-family:var(--lb-heading);color:var(--lb-text);line-height:1.35;margin:6px 0 2px}
.lb-process--cards li>div{flex:1;min-width:0}

.lb-bandnote__label{display:flex;align-items:center;gap:10px;font-size:.72em;font-weight:800;letter-spacing:.2em;text-transform:uppercase;margin-bottom:10px}
.lb-bandnote__label .lb-i{width:17px;height:17px}
.lb-bandnote__title{font-family:var(--lb-heading);font-weight:800;font-size:1.2em;line-height:1.35;margin:0 0 8px}
.lb-bandnote{border-radius:calc(var(--lb-radius) + 2px);padding:22px 24px;color:#fff;background:linear-gradient(120deg,var(--lb-band-a,var(--lb-accent-dark)),var(--lb-band-b,var(--lb-accent-ink)))}
.lb-bandnote .lb-prose,.lb-bandnote .lb-prose strong{color:#fff}
.lb-bandnote .lb-prose{font-family:var(--lb-heading);font-weight:600;font-size:1.12em;line-height:1.55}
.lb-bandnote--key{--lb-band-a:var(--lb-accent-dark);--lb-band-b:var(--lb-accent-ink)}
.lb-bandnote--important{--lb-band-a:color-mix(in srgb,#b23a52 78%,var(--lb-accent-dark));--lb-band-b:#b8455c}
.lb-bandnote--question{--lb-band-a:color-mix(in srgb,#00676c 80%,var(--lb-accent-dark));--lb-band-b:#24777d}
.lb-bandnote--remember{--lb-band-a:color-mix(in srgb,#59357c 80%,var(--lb-accent-dark));--lb-band-b:#7d55a6}
.lb-bandnote--case{--lb-band-a:var(--lb-accent-dark);--lb-band-b:color-mix(in srgb,var(--lb-accent-ink) 55%,#0b6c94)}

@media (max-width:720px){
  .lb-tf__row{grid-template-columns:minmax(0,1fr)}
  .lb-audio{flex-direction:column}
}
`
}

/** Lo que el diseño de lecciones añade a la hoja del OVA tipo Rise. */
export function riseDesignCss(): string {
  return `
/* Cabecera de lección: número, antetítulo, título y la frase que la abre */
.lb-lesson__hero{padding:84px 0 132px}
.lb-lesson__hero h1{font-size:clamp(1.7em,3.1vw,2.5em);margin:0 auto}
.lb-lesson__kicker{margin-top:44px;gap:14px}
.lb-lesson__chip{width:44px;height:44px;border-radius:999px;display:grid;place-items:center;background:rgba(255,255,255,.14);color:#fff}
.lb-lesson__num{font-size:3.4em;font-weight:800}
.lb-lesson__lead{font-family:var(--lb-heading);font-weight:700;font-size:clamp(1.15em,1.9vw,1.5em);line-height:1.4;max-width:620px;margin:16px auto 0}
.lb-lesson__stripe{margin-top:24px;width:190px}

/* Apartados: cada título abre uno, numerado, sobre fondos que se alternan */
.lb-row--a{background:#fff}
.lb-row--b{background:color-mix(in srgb,var(--lb-accent) 6%,#fff)}
.lb-row--c{background:color-mix(in srgb,var(--lb-accent) 11%,#fff)}
.lb-block--shead{padding-top:calc(var(--lb-gap) * 3);position:relative;overflow:hidden}
.lb-block--shead::before{content:"";position:absolute;right:-70px;top:-70px;width:210px;height:210px;border-radius:999px;background:color-mix(in srgb,var(--lb-accent) 8%,transparent);pointer-events:none}
.lb-block--secend{padding-bottom:calc(var(--lb-gap) * 2.2)}
.lb-shead{text-align:center}
.lb-shead__n{display:block;font-family:var(--lb-heading);font-size:.74em;font-weight:700;letter-spacing:.34em;color:var(--lb-accent-ink)}
.lb-shead__ic{display:inline-grid;place-items:center;width:58px;height:40px;border-radius:999px;margin:10px 0 14px;background:var(--lb-tint-2);color:var(--lb-accent-ink)}
.lb-shead h2{font-size:1.75em;font-weight:800;color:var(--lb-accent-dark);margin:0 0 .3em}
.lb-h3{color:var(--lb-accent-ink)}

/* Bandas de nota a todo el ancho */
.lb-block--bandnote{padding:calc(var(--lb-gap) * 1.9) 0;margin:0;position:relative;overflow:hidden;color:#fff;background:linear-gradient(120deg,var(--lb-band-a,var(--lb-accent-dark)),var(--lb-band-b,var(--lb-accent-ink)))}
.lb-block--bandnote::before{content:"";position:absolute;left:-90px;bottom:-130px;width:300px;height:300px;border-radius:999px;background:rgba(255,255,255,.08);pointer-events:none}
.lb-block--bandnote::after{content:"";position:absolute;right:-70px;top:-90px;width:230px;height:230px;border-radius:999px;background:rgba(255,255,255,.1);pointer-events:none}
.lb-block--bandnote .lb-col{position:relative;z-index:1}
.lb-block--bandnote .lb-bandnote{background:none;padding:0;border-radius:0}
.lb-block--band,.lb-block--soft{margin:0}
.lb-block--bandcar{padding:calc(var(--lb-gap) * 1.9) 0;position:relative;overflow:hidden;background:linear-gradient(130deg,var(--lb-accent-dark),color-mix(in srgb,var(--lb-accent-ink) 55%,#0b6c94))}
.lb-block--bandcar::after{content:"";position:absolute;right:-70px;top:-90px;width:230px;height:230px;border-radius:999px;background:rgba(255,255,255,.1);pointer-events:none}
.lb-block--bandcar .lb-col{position:relative;z-index:1}

/* Aire alrededor de las bandas */
.lb-block--bandnote+.lb-block:not([class*="band"]),.lb-block--bandcar+.lb-block:not([class*="band"]),.lb-block--band+.lb-block:not([class*="band"]){padding-top:calc(var(--lb-gap) * 1.5)}
.lb-block:not([class*="band"]):has(+.lb-block--bandnote),.lb-block:not([class*="band"]):has(+.lb-block--bandcar),.lb-block:not([class*="band"]):has(+.lb-block--band){padding-bottom:calc(var(--lb-gap) * 1.5)}

/* Imagen al lado: círculo con su arco y sus puntos, como en el recurso modelo */
.lb-figure--aside .lb-arch img{border-radius:999px;aspect-ratio:1}
.lb-figure--aside .lb-deco--ring{left:6px;top:6px;right:6px;bottom:auto;width:auto;height:auto;aspect-ratio:1;border:3px solid var(--lb-accent-dark);border-right-color:transparent;border-bottom-color:transparent;transform:rotate(-20deg);border-radius:999px}
.lb-figure--aside .lb-deco--tri{right:14px;top:22%;width:22px;height:22px;border:0;background-image:radial-gradient(color-mix(in srgb,var(--lb-accent) 60%,#8a63b3) 2px,transparent 2.4px);background-size:7px 7px}
.lb-figure--aside .lb-deco--dot{left:14px;right:auto;bottom:16%;width:22px;height:22px;background:color-mix(in srgb,var(--lb-accent) 45%,#6fd0f0)}

`
}

/** Interacciones de la segunda biblioteca. */
export function kitScript(): string {
  return `
(function(){
  // ── Carrusel ──
  document.querySelectorAll('[data-lb="carousel"]').forEach(function(root){
    var slides = root.querySelectorAll('.lb-carousel__slide');
    var dots = root.querySelectorAll('.lb-carousel__dots i');
    var prev = root.querySelector('[data-step="prev"]');
    var next = root.querySelector('[data-step="next"]');
    var count = root.querySelector('.lb-carousel__count b');
    var current = 0;
    function go(index){
      current = Math.max(0, Math.min(slides.length - 1, index));
      slides.forEach(function(slide, i){ slide.classList.toggle('is-active', i === current); });
      dots.forEach(function(dot, i){ dot.classList.toggle('is-active', i === current); });
      if (prev) prev.disabled = current === 0;
      if (next) next.disabled = current === slides.length - 1;
      if (count) count.textContent = String(current + 1);
    }
    if (prev) prev.addEventListener('click', function(){ go(current - 1); });
    if (next) next.addEventListener('click', function(){ go(current + 1); });
  });

  // ── Imagen con puntos ──
  document.querySelectorAll('[data-lb="hotspots"]').forEach(function(root){
    var pins = root.querySelectorAll('.lb-hotspots__pin');
    var panels = root.querySelectorAll('.lb-hotspots__panel');
    pins.forEach(function(pin){
      pin.addEventListener('click', function(){
        var index = pin.getAttribute('data-index');
        var open = pin.classList.contains('is-active');
        pins.forEach(function(other){ other.classList.remove('is-active'); });
        panels.forEach(function(panel){ panel.hidden = open || panel.getAttribute('data-index') !== index; });
        if (!open) { pin.classList.add('is-active', 'is-seen'); }
      });
    });
  });

  // ── Escenario ──
  document.querySelectorAll('[data-lb="scenario"]').forEach(function(root){
    var options = root.querySelectorAll('.lb-scenario__option');
    var results = root.querySelectorAll('.lb-scenario__result');
    var retry = root.querySelector('.lb-scenario__retry');
    options.forEach(function(option){
      option.addEventListener('click', function(){
        var index = option.getAttribute('data-index');
        options.forEach(function(other){ other.classList.toggle('is-chosen', other === option); other.classList.toggle('is-dim', other !== option); });
        results.forEach(function(result){ result.hidden = result.getAttribute('data-index') !== index; });
        if (retry) retry.hidden = false;
      });
    });
    if (retry) retry.addEventListener('click', function(){
      options.forEach(function(other){ other.classList.remove('is-chosen', 'is-dim'); });
      results.forEach(function(result){ result.hidden = true; });
      retry.hidden = true;
    });
  });

  // ── Tarjetas de respuesta ──
  document.querySelectorAll('[data-lb="reveal"] .lb-reveal__card').forEach(function(card){
    card.addEventListener('click', function(){
      var on = card.classList.toggle('is-flipped');
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  });

  // ── Verdadero o falso ──
  document.querySelectorAll('[data-lb="truefalse"]').forEach(function(root){
    var rows = root.querySelectorAll('.lb-tf__row');
    var score = root.querySelector('.lb-tf__score');
    rows.forEach(function(row){
      row.querySelectorAll('button').forEach(function(button){
        button.addEventListener('click', function(){
          var ok = button.getAttribute('data-value') === row.getAttribute('data-answer');
          row.querySelectorAll('button').forEach(function(other){ other.classList.toggle('is-picked', other === button); });
          row.classList.toggle('is-ok', ok);
          row.classList.toggle('is-bad', !ok);
          var note = row.querySelector('.lb-tf__fb');
          if (note && note.textContent.trim()) note.hidden = false;
          var done = root.querySelectorAll('.lb-tf__row.is-ok,.lb-tf__row.is-bad').length;
          var right = root.querySelectorAll('.lb-tf__row.is-ok').length;
          if (score) score.textContent = done === rows.length ? right + ' de ' + rows.length + ' bien juzgadas.' : '';
        });
      });
    });
  });
})();
`
}

// ── Componentes dentro de una pieza producida ───────────────────────────────

/** Marca del envoltorio de un componente insertado en una pieza importada. */
export const KIT_MARK = 'data-lb-kit'

/**
 * Lo que el envoltorio necesita para que un componente de la biblioteca se vea
 * bien dentro de una página ajena: las variables que la portada de marca no
 * trae y un mínimo de aislamiento frente a la hoja de la pieza.
 */
export function kitHostCss(): string {
  return `
.lb-kit{--lb-accent-ink:color-mix(in srgb,var(--lb-accent) 72%,#000);--lb-on-hl:#1f2937;--lb-hl-on-dark:#ffe08a;--lb-hl-soft:color-mix(in srgb,var(--lb-hl) 35%,#fff);--lb-line:#e3e7ee;--lb-soft:#f5f7fb;--lb-tint:color-mix(in srgb,var(--lb-accent) 9%,#fff);--lb-tint-2:color-mix(in srgb,var(--lb-accent) 18%,#fff);--lb-gap:26px;--lb-size:17px;--lb-heading:inherit;--lb-body:inherit;--lb-stripe:linear-gradient(90deg,var(--lb-accent-dark) 0 20%,var(--lb-accent) 20% 40%,color-mix(in srgb,var(--lb-accent) 45%,#fff) 40% 60%,var(--lb-hl) 60% 80%,color-mix(in srgb,var(--lb-hl) 55%,var(--lb-accent-dark)) 80%);--lb-shadow:0 1px 2px rgba(15,23,42,.05),0 10px 30px -14px rgba(15,23,42,.22);
  position:relative;margin:28px 0;font-size:17px;line-height:1.72;color:var(--lb-text);text-align:left}
.lb-kit,.lb-kit *,.lb-kit *::before,.lb-kit *::after{box-sizing:border-box}
.lb-kit h2,.lb-kit h3,.lb-kit h4{margin:0;line-height:1.18;letter-spacing:-.015em}
.lb-kit img{max-width:100%;height:auto;display:block}
.lb-kit button{font:inherit;color:inherit}
.lb-kit .lb-i{flex:none;display:inline-block;vertical-align:middle}
.lb-kit [hidden]{display:none !important}
.lb-kit>.lb-carousel--band{padding:26px 28px;border-radius:calc(var(--lb-radius) + 4px);background:linear-gradient(130deg,var(--lb-accent-dark),var(--lb-accent-ink))}
.lb-kitbar{position:absolute;top:-13px;right:10px;display:none;gap:1px;z-index:2147483000;background:#4f46e5;border-radius:6px;padding:1px}
.lb-kit:hover>.lb-kitbar{display:flex}
.lb-kit:hover{outline:1px dashed rgba(79,70,229,.5);outline-offset:6px}
.lb-kitbar button{all:unset;cursor:pointer;color:#fff;font:600 11px/1 system-ui;padding:6px 8px;border-radius:4px}
.lb-kitbar button:hover{background:rgba(255,255,255,.28)}
`
}
