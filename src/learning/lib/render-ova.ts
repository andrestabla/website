/**
 * Learning Builder · motor de render del OVA.
 *
 * Produce un documento HTML completo y autocontenido a partir del guion y de
 * las directivas del workspace. Es el único renderizador: lo usan la vista
 * previa del editor, el enlace público, la descarga HTML y el index.html del
 * paquete SCORM. Por eso lo que el diseñador ve previsualizado es exactamente
 * lo que se publica y lo que se sube al campus.
 *
 * Tiene dos puestas en página sobre el mismo contenido:
 *  - `rise`: lecciones que se leen hacia abajo, con índice lateral, portada
 *    con imagen y cabecera de lección a todo el ancho (este archivo).
 *  - `slides`: presentación por pantallas de proporción fija, con menú, ayuda,
 *    pestañas de tema y flechas (render-ova-slides.ts).
 * Las dos pintan cada bloque con el mismo `renderBlock` y comparten el mismo
 * JavaScript de interacciones, así que un bloque se comporta igual en ambas.
 *
 * No depende de red: todo el CSS y el JS van en línea.
 *
 * Vive en el dominio compartido, y no en api/, porque el editor pinta cada
 * bloque con este mismo `renderBlock` y esta misma hoja de estilo. Si fueran
 * dos implementaciones, la caja del editor y la del alumno se irían separando
 * a cada cambio; siendo una sola, no pueden.
 */
import { fontLinks } from './fonts.js'
import { plural } from './common.js'
import type { LbBlock, LbContent, LbItem } from './blocks.js'
import { colorVars } from './contrast.js'
import type { LbDirectives } from './directives.js'
import { renderOvaSlidesHtml } from './render-ova-slides.js'
import { BAND_NOTE_LABEL, kitCss, kitScript, renderBandNote, renderKitBlock, renderProcessCards, riseDesignCss, sectionIcon } from './render-ova-kit.js'

export type LbRenderMeta = {
  title: string
  subtitle?: string | null
  course?: string | null
  unit?: string | null
  workspaceName: string
}

export type LbRenderMode = 'preview' | 'public' | 'html' | 'scorm'

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Markdown mínimo del editor: **negrita**, *cursiva* y saltos de párrafo. */
export function inline(value: unknown): string {
  return escapeHtml(value)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
}

export function prose(value: unknown): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  return text
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${inline(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/**
 * ¿Es un dibujo —esquema, infografía, captura— y no una foto? Un dibujo lleva
 * rótulos hasta el borde: se enseña entero, nunca recortado por un marco.
 */
export function isFigure(url: string | undefined): boolean {
  const path = String(url || '').split(/[?#]/)[0]
  return !/^data:/i.test(path) && (/\.(svg|png|gif)$/i.test(path) || /\/figura-[^/]*$/i.test(path))
}

export function mediaTag(media: { url: string; alt?: string } | undefined, className = ''): string {
  if (!media?.url) return ''
  const cls = [className, isFigure(media.url) ? 'lb-fig' : ''].filter(Boolean).join(' ')
  return `<img src="${escapeHtml(media.url)}" alt="${escapeHtml(media.alt || '')}"${cls ? ` class="${cls}"` : ''} loading="lazy">`
}

/** Convierte una URL de video en algo reproducible dentro del OVA. */
function videoEmbed(url: string): string {
  const youtube = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{6,})/)
  if (youtube) {
    return `<iframe src="https://www.youtube-nocookie.com/embed/${escapeHtml(youtube[1])}" title="Video" allowfullscreen loading="lazy"></iframe>`
  }
  const vimeo = url.match(/vimeo\.com\/(\d+)/)
  if (vimeo) {
    return `<iframe src="https://player.vimeo.com/video/${escapeHtml(vimeo[1])}" title="Video" allowfullscreen loading="lazy"></iframe>`
  }
  return `<video controls preload="metadata" src="${escapeHtml(url)}"></video>`
}

/**
 * Marca un texto de un componente con el campo del bloque del que sale
 * («text», «caption», «items/ID/description»), para escribir sobre él en el
 * editor. En el recurso publicado es un atributo más, sin efecto.
 */
function f(path: string, multi = false): string {
  return ` data-lb-f="${escapeHtml(path)}"${multi ? ' data-lb-multi="1"' : ''}`
}
/** El campo de un ítem: por su id o, si no lo tiene, por su posición. */
function fi(item: LbItem, index: number, field: string, multi = false): string {
  return f(`items/${item.id || index}/${field}`, multi)
}

function items(block: LbBlock): LbItem[] {
  return Array.isArray(block.items) ? block.items : []
}

// ── Iconos ───────────────────────────────────────────────────────────────────
// Trazo, sin relleno, heredan el color del texto. Pocos y siempre los mismos:
// un icono que cambia de una lección a otra deja de significar algo.

const svg = (path: string, size = 18) =>
  `<svg class="lb-i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`

export const ICON = {
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
  alert: svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
  check: svg('<path d="M20 6 9 17l-5-5"/>'),
  bulb: svg('<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z"/>'),
  book: svg('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>'),
  flag: svg('<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  left: svg('<path d="m15 18-6-6 6-6"/>'),
  right: svg('<path d="m9 18 6-6-6-6"/>'),
  menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>'),
  quote: svg('<path d="M3 21c3 0 7-1 7-8V5H3v8h4M14 21c3 0 7-1 7-8V5h-7v8h4"/>', 28),
  flip: svg('<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>', 16),
  home: svg('<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  touch: svg('<path d="M9 11V5a2 2 0 0 1 4 0v6M13 10a2 2 0 0 1 4 0v2M17 11a2 2 0 0 1 4 0v4a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.4L4 15a2 2 0 0 1 3.4-2L9 15"/>'),
  play: svg('<polygon points="6 4 20 12 6 20 6 4"/>'),
}

const NOTE_ICON: Record<string, string> = {
  info: ICON.info,
  warning: ICON.alert,
  success: ICON.check,
  example: ICON.bulb,
}

const NOTE_LABEL: Record<string, string> = {
  info: 'Dato clave',
  warning: 'Atención',
  success: 'Buena práctica',
  example: 'Ejemplo',
}

// ── Bloques ──────────────────────────────────────────────────────────────────

export function renderBlock(block: LbBlock, index: number): string {
  const key = escapeHtml(block.id || `b${index}`)

  switch (block.type) {
    case 'heading':
      return block.variant === 'h3'
        ? `<h3 class="lb-h3">${inline(block.text)}</h3>`
        : `<h2 class="lb-h2"><span class="lb-h2__mark" aria-hidden="true"></span>${inline(block.text)}</h2>`

    case 'paragraph':
      return `<div class="lb-prose">${prose(block.text)}</div>`

    case 'statement':
      return `<div class="lb-statement lb-statement--${escapeHtml(block.variant || 'a')}"><span${f('text')}>${inline(block.text)}</span></div>`

    case 'note': {
      const variant = block.variant || 'info'
      if (BAND_NOTE_LABEL[variant]) return renderBandNote(block)
      // La escena o las notas del caso se leen como una ficha manuscrita pegada a la pantalla.
      const scene = /\b(caso|escena)\b/i.test(String(block.caption || '')) ? ' lb-note--case' : ''
      return `<aside class="lb-note lb-note--${escapeHtml(variant)}${scene}">
        <span class="lb-note__icon">${NOTE_ICON[variant] || ICON.info}</span>
        <div class="lb-note__body">
          <div class="lb-note__title"${block.caption ? f('caption') : ''}>${block.caption ? inline(block.caption) : NOTE_LABEL[variant] || 'Nota'}</div>
          <div class="lb-prose"${f('text', true)}>${prose(block.text)}</div>
        </div>
      </aside>`
    }

    case 'list': {
      const rows = items(block)
        .map((item, i) =>
          block.variant === 'numbered'
            ? `<li><span class="lb-list__n">${i + 1}</span><span${fi(item, i, 'title')}>${inline(item.title)}</span></li>`
            : block.variant === 'checklist'
              ? `<li><span class="lb-list__c">${ICON.check}</span><span${fi(item, i, 'title')}>${inline(item.title)}</span></li>`
              : `<li><span class="lb-list__b" aria-hidden="true"></span><span${fi(item, i, 'title')}>${inline(item.title)}</span></li>`
        )
        .join('')
      if (block.variant === 'numbered') return `<ol class="lb-list lb-list--num">${rows}</ol>`
      if (block.variant === 'checklist') return `<ul class="lb-list lb-list--check">${rows}</ul>`
      return `<ul class="lb-list">${rows}</ul>`
    }

    case 'table': {
      const headers = String(block.text || '').split('|').map((cell) => cell.trim())
      const head = headers.filter(Boolean).length
        ? `<thead><tr>${headers.map((cell) => `<th>${inline(cell)}</th>`).join('')}</tr></thead>`
        : ''
      // Con más de dos encabezados, la descripción trae el resto de las columnas separadas por «|».
      const extra = Math.max(1, headers.filter(Boolean).length - 1)
      const body = items(block)
        .map((item) => {
          const rest = String(item.description || '').split('|').map((cell) => cell.trim())
          const cells = extra > 1 ? Array.from({ length: extra }, (_, i) => (i === extra - 1 ? rest.slice(i).join(' | ') : rest[i] || '')) : [String(item.description || '')]
          return `<tr><td>${inline(item.title)}</td>${cells.map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`
        })
        .join('')
      return `<div class="lb-tablewrap"><table class="lb-table">${head}<tbody>${body}</tbody></table></div>`
    }

    case 'quote':
      return `<blockquote class="lb-quote"><span class="lb-quote__mark">${ICON.quote}</span><div><span${f('text')}>${inline(block.text)}</span>${block.caption ? `<cite${f('caption')}>${inline(block.caption)}</cite>` : ''}</div></blockquote>`

    case 'image': {
      // Un hueco de imagen no se publica: si traía prosa al lado, queda la prosa.
      if (!block.media?.url) return block.variant === 'aside' && block.text ? `<div class="lb-prose">${prose(block.text)}</div>` : ''
      if (block.variant === 'aside' && isFigure(block.media.url)) {
        // Un dibujo en una columna estrecha no se lee: va debajo del texto, a todo el ancho.
        return `<figure class="lb-figure lb-figure--stack">
          <div class="lb-prose"${f('text', true)}>${prose(block.text)}</div>
          <div class="lb-figure__frame">${mediaTag(block.media)}</div>
          ${block.caption ? `<figcaption${f('caption')}>${inline(block.caption)}</figcaption>` : ''}
        </figure>`
      }
      if (block.variant === 'aside') {
        return `<figure class="lb-figure lb-figure--aside">
          <div class="lb-prose"${f('text', true)}>${prose(block.text)}</div>
          <div class="lb-figure__media">
            <div class="lb-arch">${mediaTag(block.media)}<i class="lb-deco lb-deco--ring"></i><i class="lb-deco lb-deco--tri"></i><i class="lb-deco lb-deco--dot"></i></div>
            ${block.caption ? `<figcaption${f('caption')}>${inline(block.caption)}</figcaption>` : ''}
          </div>
        </figure>`
      }
      return `<figure class="lb-figure"><div class="lb-figure__frame">${mediaTag(block.media)}</div>${block.caption ? `<figcaption${f('caption')}>${inline(block.caption)}</figcaption>` : ''}</figure>`
    }

    case 'video':
      return `<figure class="lb-video"><div class="lb-figure__frame">${block.media?.url ? videoEmbed(block.media.url) : ''}</div>${block.caption ? `<figcaption${f('caption')}>${inline(block.caption)}</figcaption>` : ''}</figure>`

    case 'accordion':
      return `<div class="lb-accordion" data-lb="accordion">${items(block)
        .map(
          (item, i) => `<details class="lb-accordion__item">
            <summary><span${fi(item, i, 'title')}>${inline(item.title)}</span><span class="lb-accordion__sign">${ICON.plus}</span></summary>
            <div class="lb-accordion__body">${mediaTag(item.media, 'lb-accordion__media')}<div class="lb-prose"${fi(item, i, 'description', true)}>${prose(item.description)}</div></div>
          </details>`
        )
        .join('')}</div>`

    case 'tabs': {
      const list = items(block)
      return `<div class="lb-tabs" data-lb="tabs">
        <div class="lb-tabs__bar" role="tablist">${list
          .map(
            (item, i) =>
              `<button type="button" role="tab" class="lb-tabs__tab${i === 0 ? ' is-active' : ''}" aria-selected="${i === 0}" data-index="${i}">${inline(item.title)}</button>`
          )
          .join('')}</div>
        ${list
          .map(
            (item, i) => `<div class="lb-tabs__panel${i === 0 ? ' is-active' : ''}" role="tabpanel" data-index="${i}" data-title="${escapeHtml(String(item.title || '').replace(/\*/g, ''))}">
              ${mediaTag(item.media, 'lb-tabs__media')}
              <div class="lb-prose"${fi(item, i, 'description', true)}>${prose(item.description)}</div>
            </div>`
          )
          .join('')}
      </div>`
    }

    case 'process': {
      if (block.variant === 'cards') return renderProcessCards(block)
      const steps = items(block)
      return `<div class="lb-process" data-lb="process">
        <div class="lb-process__rail">${steps
          .map((step, i) => `<button type="button" class="lb-process__dot${i === 0 ? ' is-active' : ''}" data-index="${i}" aria-label="${escapeHtml(step.title || `Paso ${i + 1}`)}">${i + 1}</button>`)
          .join('')}</div>
        <div class="lb-process__stage">
          <button type="button" class="lb-process__arrow" data-step="prev" aria-label="Paso anterior">${ICON.left}</button>
          <div class="lb-process__panels">${steps
            .map(
              (step, i) => `<div class="lb-process__panel${i === 0 ? ' is-active' : ''}" data-index="${i}">
                <div class="lb-process__label">${step.kind === 'intro' ? 'Inicio' : step.kind === 'summary' ? 'Síntesis' : `Paso ${i + 1} de ${steps.length}`}</div>
                <h4${fi(step, i, 'title')}>${inline(step.title)}</h4>
                ${mediaTag(step.media, 'lb-process__media')}
                <div class="lb-prose"${fi(step, i, 'description', true)}>${prose(step.description)}</div>
              </div>`
            )
            .join('')}</div>
          <button type="button" class="lb-process__arrow" data-step="next" aria-label="Paso siguiente">${ICON.right}</button>
        </div>
      </div>`
    }

    case 'timeline':
      return `<ol class="lb-timeline">${items(block)
        .map(
          (item, i) => `<li><span class="lb-timeline__dot" aria-hidden="true"></span><div class="lb-timeline__date"${fi(item, i, 'date')}>${inline(item.date)}</div>
            <div class="lb-timeline__body"><h4${fi(item, i, 'title')}>${inline(item.title)}</h4><div class="lb-prose"${fi(item, i, 'description', true)}>${prose(item.description)}</div></div></li>`
        )
        .join('')}</ol>`

    case 'flashcards':
      return `<div class="lb-cards" data-lb="flashcards">${items(block)
        .map(
          (item) => `<button type="button" class="lb-card" aria-label="Voltear tarjeta">
            <span class="lb-card__face lb-card__face--front">${mediaTag(item.media)}<span class="lb-card__text">${inline(item.title)}</span><span class="lb-card__hint">${ICON.flip} Voltear</span></span>
            <span class="lb-card__face lb-card__face--back"><span class="lb-card__text">${inline(item.back)}</span></span>
          </button>`
        )
        .join('')}</div>`

    case 'sorting': {
      const piles = block.piles || []
      return `<div class="lb-sorting" data-lb="sorting" data-block="${key}">
        <div class="lb-sorting__hint">${ICON.touch} Toca una tarjeta y luego la columna a la que pertenece.</div>
        <div class="lb-sorting__pool">${items(block)
          .map((item) => `<button type="button" class="lb-chip" data-pile="${escapeHtml(item.pileId || '')}">${inline(item.title)}</button>`)
          .join('')}</div>
        <div class="lb-sorting__piles">${piles
          .map((pile) => `<div class="lb-pile" data-pile="${escapeHtml(pile.id)}"><div class="lb-pile__title">${inline(pile.title)}</div><div class="lb-pile__drop"></div></div>`)
          .join('')}</div>
        <div class="lb-sorting__foot">
          <button type="button" class="lb-btn" data-action="check">Comprobar</button>
          <button type="button" class="lb-btn lb-btn--ghost" data-action="reset">Reiniciar</button>
          <span class="lb-feedback" role="status"></span>
        </div>
      </div>`
    }

    case 'check':
      return renderCheck(block, key)

    case 'continue':
      return `<div class="lb-continue" data-lb="continue">
        <button type="button" class="lb-continue__btn">${inline(block.text || 'Continuar')}</button>
        ${block.caption ? `<div class="lb-continue__hint"${f('caption')}>${inline(block.caption)}</div>` : ''}
      </div>`

    case 'divider':
      return block.variant === 'line' ? '<hr class="lb-rule">' : '<div class="lb-space"></div>'

    default:
      return renderKitBlock(block, key) ?? ''
  }
}

function renderCheck(block: LbBlock, key: string): string {
  const variant = block.variant || 'choice'
  const list = items(block)
  const tag = variant === 'multiple' ? 'Selección múltiple' : variant === 'matching' ? 'Emparejar' : variant === 'fillin' ? 'Completar' : 'Pregunta'
  const head = `<div class="lb-check__head"><span class="lb-check__tag">${ICON.flag} Comprueba lo aprendido · ${tag}</span><div class="lb-check__prompt"${f('text')}>${inline(block.text)}</div></div>`

  let body = ''
  if (variant === 'matching') {
    const rights = list.map((item) => item.match || '')
    // Orden estable e independiente del de la izquierda, para que no se resuelva por posición.
    const options = [...new Set(rights)].sort((a, b) => a.localeCompare(b, 'es'))
    body = `<div class="lb-match">${list
      .map(
        (item, i) => `<div class="lb-match__row">
          <div class="lb-match__left">${inline(item.title)}</div>
          <select class="lb-match__select" data-answer="${escapeHtml(item.match || '')}" aria-label="Pareja de ${escapeHtml(item.title || `elemento ${i + 1}`)}">
            <option value="">Elige…</option>
            ${options.map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join('')}
          </select>
        </div>`
      )
      .join('')}</div>`
  } else if (variant === 'fillin') {
    const accepted = list.map((item) => String(item.title || '').trim()).filter(Boolean)
    body = `<div class="lb-fillin">
      <input type="text" class="lb-input" data-accepted="${escapeHtml(JSON.stringify(accepted))}" placeholder="Escribe tu respuesta" aria-label="Respuesta">
    </div>`
  } else {
    const type = variant === 'multiple' ? 'checkbox' : 'radio'
    body = `<div class="lb-options">${list
      .map(
        (item, i) => `<label class="lb-option">
          <input type="${type}" name="${key}" value="${i}" data-correct="${item.correct ? '1' : '0'}">
          <span class="lb-option__mark lb-option__mark--${type}" aria-hidden="true"></span>
          <span class="lb-option__text">${inline(item.title)}
          ${item.feedback ? `<span class="lb-option__fb" hidden>${inline(item.feedback)}</span>` : ''}</span>
        </label>`
      )
      .join('')}</div>`
  }

  return `<div class="lb-check" data-lb="check" data-variant="${escapeHtml(variant)}"${block.required ? ' data-required="1"' : ''}>
    ${head}
    ${body}
    <div class="lb-check__foot">
      <button type="button" class="lb-btn" data-action="submit">Comprobar</button>
      <button type="button" class="lb-btn lb-btn--ghost" data-action="retry" hidden>Intentar de nuevo</button>
      <span class="lb-feedback" role="status"></span>
    </div>
  </div>`
}

// ── Hoja de estilo de los bloques ────────────────────────────────────────────

/** Variables de marca, compartidas por las dos puestas en página. */
export function brandVars(directives: LbDirectives): string {
  const brand = directives.graphic
  const scale = brand.density === 'compact' ? 16 : brand.density === 'airy' ? 18 : 17
  const gap = brand.density === 'compact' ? 18 : brand.density === 'airy' ? 34 : 26
  return `
:root,:host{
  ${colorVars(brand)};
  --lb-radius:${brand.corners}px;
  --lb-heading:${brand.headingFont};
  --lb-body:${brand.bodyFont};
  --lb-line:#e3e7ee;
  --lb-soft:#f5f7fb;
  --lb-tint:color-mix(in srgb,var(--lb-accent) 9%,#fff);
  --lb-tint-2:color-mix(in srgb,var(--lb-accent) 18%,#fff);
  --lb-gap:${gap}px;
  --lb-size:${scale}px;
  --lb-stripe:linear-gradient(90deg,var(--lb-accent-dark) 0 20%,var(--lb-accent) 20% 40%,color-mix(in srgb,var(--lb-accent) 45%,#fff) 40% 60%,var(--lb-hl) 60% 80%,color-mix(in srgb,var(--lb-hl) 55%,var(--lb-accent-dark)) 80%);
  --lb-shadow:0 1px 2px rgba(15,23,42,.05),0 10px 30px -14px rgba(15,23,42,.22);
}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0}
body{color:var(--lb-text);font-family:var(--lb-body);font-size:var(--lb-size);line-height:1.72;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
h1,h2,h3,h4{font-family:var(--lb-heading);line-height:1.18;letter-spacing:-.015em;margin:0}
img{max-width:100%;height:auto;display:block}
button{font:inherit;color:inherit}
.lb-i{flex:none;display:inline-block;vertical-align:middle}
[hidden]{display:none !important}
:focus-visible{outline:3px solid color-mix(in srgb,var(--lb-accent) 55%,transparent);outline-offset:2px}
`
}

/** Estilo de cada bloque. Lo comparten el OVA, la presentación y el editor. */
export function blocksCss(): string {
  return `
.lb-h2{display:flex;align-items:center;gap:14px;font-size:1.65em;font-weight:800;color:var(--lb-accent-dark);margin:.4em 0 .55em}
.lb-h2__mark{flex:none;width:34px;height:34px;border-radius:10px;background:var(--lb-tint-2);position:relative}
.lb-h2__mark::after{content:"";position:absolute;inset:10px;border-radius:4px;background:var(--lb-accent)}
.lb-h3{font-size:1.22em;font-weight:800;color:var(--lb-text);margin:.6em 0 .4em}
.lb-prose{color:color-mix(in srgb,var(--lb-text) 82%,#fff)}
.lb-prose,.lb-list li{overflow-wrap:anywhere}
.lb-prose p{margin:0 0 1em}
.lb-prose p:last-child{margin-bottom:0}
.lb-prose strong{color:var(--lb-text);font-weight:700}

.lb-statement{font-family:var(--lb-heading);font-size:1.6em;line-height:1.38;font-weight:700;text-align:center;color:var(--lb-text);padding:.5em 0}
.lb-statement--a span{display:block;position:relative;padding:.7em 0}
.lb-statement--a span::before,.lb-statement--a span::after{content:"";display:block;width:64px;height:4px;border-radius:4px;background:var(--lb-accent);margin:0 auto}
.lb-statement--a span::before{margin-bottom:.7em}
.lb-statement--a span::after{margin-top:.7em;background:var(--lb-hl)}
.lb-statement--b{text-align:left;border-left:6px solid var(--lb-accent);padding:.3em 0 .3em 26px;font-size:1.45em}
.lb-statement--c{background:linear-gradient(120deg,var(--lb-accent-dark),var(--lb-accent-ink));color:#fff;border-radius:var(--lb-radius);padding:1.4em 1.3em;text-align:left;position:relative;overflow:hidden}
.lb-statement--c strong,.lb-statement--c em{color:inherit}
.lb-statement--c::after{content:"";position:absolute;right:-60px;bottom:-80px;width:220px;height:220px;border-radius:999px;background:rgba(255,255,255,.08)}

.lb-note{display:flex;gap:16px;align-items:flex-start;border-radius:var(--lb-radius);padding:20px 22px;background:var(--lb-tint);border:1px solid color-mix(in srgb,var(--lb-accent) 18%,#fff)}
.lb-note--case{position:relative;background:color-mix(in srgb,var(--lb-hl) 22%,#fffdf6);border:0;border-radius:4px;transform:rotate(-.6deg);box-shadow:0 14px 28px -18px rgba(15,23,42,.45)}
.lb-note--case::before{content:"";position:absolute;left:50%;top:-9px;width:90px;height:20px;transform:translateX(-50%) rotate(2deg);background:color-mix(in srgb,var(--lb-hl) 55%,transparent);border-radius:2px}
.lb-note--case .lb-note__icon{display:none}
.lb-note--case .lb-note__title{font-family:"Caveat","Segoe Print","Bradley Hand","Comic Neue",cursive;font-size:1.45em;font-weight:700;color:var(--lb-accent-dark);letter-spacing:0;text-transform:none}
.lb-note__icon{flex:none;width:40px;height:40px;border-radius:999px;display:grid;place-items:center;background:var(--lb-accent-ink);color:#fff}
.lb-note__body{min-width:0;flex:1}
.lb-note__title{font-family:var(--lb-heading);font-weight:800;font-size:.78em;text-transform:uppercase;letter-spacing:.12em;color:var(--lb-accent-dark);margin:6px 0 6px}
.lb-note--warning{background:#fff8e6;border-color:#fde7ad}
.lb-note--warning .lb-note__icon{background:#e59a00}
.lb-note--warning .lb-note__title{color:#8a5a00}
.lb-note--success{background:#ecfbf3;border-color:#bfeed4}
.lb-note--success .lb-note__icon{background:#109e5c}
.lb-note--success .lb-note__title{color:#0b6b3f}
.lb-note--example{background:var(--lb-soft);border-color:var(--lb-line)}
.lb-note--example .lb-note__icon{background:var(--lb-hl);color:var(--lb-on-hl)}
.lb-note--example .lb-note__title{color:var(--lb-muted)}

.lb-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.lb-list li{display:flex;gap:14px;align-items:flex-start}
.lb-list__b{flex:none;width:9px;height:9px;border-radius:999px;background:var(--lb-accent);margin-top:.62em}
.lb-list__n{flex:none;width:30px;height:30px;border-radius:999px;display:grid;place-items:center;background:var(--lb-accent-ink);color:#fff;font-weight:800;font-size:.82em;font-family:var(--lb-heading);margin-top:.05em}
.lb-list__c{flex:none;width:26px;height:26px;border-radius:8px;display:grid;place-items:center;background:var(--lb-tint-2);color:var(--lb-accent-dark);margin-top:.1em}
.lb-list__c .lb-i{width:15px;height:15px}

.lb-tablewrap{overflow-x:auto;border-radius:var(--lb-radius);box-shadow:var(--lb-shadow)}
.lb-table{width:100%;border-collapse:collapse;background:var(--lb-surface);font-size:.92em}
.lb-table th,.lb-table td{text-align:left;padding:14px 18px;vertical-align:top}
.lb-table th{background:var(--lb-accent-dark);color:#fff;font-family:var(--lb-heading);font-size:.8em;text-transform:uppercase;letter-spacing:.08em}
.lb-table tbody tr:nth-child(even) td{background:var(--lb-soft)}
.lb-table td:first-child{font-weight:700;color:var(--lb-accent-dark);width:34%}

.lb-quote{margin:0;display:flex;gap:18px;align-items:flex-start;font-family:var(--lb-heading);font-size:1.28em;line-height:1.5;font-weight:600;color:var(--lb-text)}
.lb-quote__mark{flex:none;color:var(--lb-accent-ink);opacity:.9;margin-top:.1em}
.lb-quote cite{display:block;margin-top:14px;font-family:var(--lb-body);font-size:.68em;font-style:normal;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--lb-muted)}

.lb-figure,.lb-video{margin:0}
.lb-figure__frame{position:relative;border-radius:calc(var(--lb-radius) + 4px);overflow:hidden;background:var(--lb-soft);box-shadow:var(--lb-shadow)}
.lb-figure__frame::after{content:"";position:absolute;left:0;right:0;bottom:0;height:5px;background:var(--lb-stripe)}
.lb-figure__frame img{width:100%}
.lb-figure figcaption,.lb-video figcaption{font-size:.8em;color:var(--lb-muted);margin-top:12px;text-align:center;font-style:italic}
.lb-figure--aside{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,.9fr);gap:40px;align-items:center}
.lb-arch{position:relative;padding:18px}
.lb-arch img{border-radius:999px 999px 18px 18px;aspect-ratio:4/5;object-fit:cover;width:100%;box-shadow:var(--lb-shadow)}
.lb-figure--stack>.lb-prose{margin-bottom:22px}
.lb-fig{background:#fff}
.lb-gallery .lb-fig,.lb-carousel__media.lb-fig,.lb-tabs__media.lb-fig,.lb-process__media.lb-fig,.lb-accordion__media.lb-fig,.lb-card__face .lb-fig,.lc-figure .lb-fig,.lb-cover__blob .lb-fig,.sl-photo .lb-fig,.sl-cover__art .lb-fig{object-fit:contain}
.lb-deco{position:absolute;pointer-events:none}
.lb-deco--ring{left:0;top:0;width:30px;height:30px;border-radius:999px;border:3px solid var(--lb-accent)}
.lb-deco--tri{right:4px;top:10px;width:0;height:0;border-left:14px solid transparent;border-right:14px solid transparent;border-bottom:24px solid color-mix(in srgb,var(--lb-accent) 55%,#fff)}
.lb-deco--dot{right:10px;bottom:6px;width:26px;height:26px;border-radius:999px;background:var(--lb-hl)}
.lb-video iframe,.lb-video video{width:100%;aspect-ratio:16/9;border:0;display:block;background:#000}

.lb-accordion{border-top:1px solid var(--lb-line)}
.lb-accordion__item{border-bottom:1px solid var(--lb-line)}
.lb-accordion__item summary{cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:20px 4px;font-family:var(--lb-heading);font-weight:700;font-size:1.02em;list-style:none;color:var(--lb-text)}
.lb-accordion__item summary::-webkit-details-marker{display:none}
.lb-accordion__item summary:hover{color:var(--lb-accent-dark)}
.lb-accordion__sign{flex:none;width:32px;height:32px;border-radius:999px;display:grid;place-items:center;background:var(--lb-tint-2);color:var(--lb-accent-dark);transition:transform .25s ease,background .25s}
.lb-accordion__item[open] .lb-accordion__sign{transform:rotate(45deg);background:var(--lb-accent-ink);color:#fff}
.lb-accordion__body{padding:0 4px 22px}
.lb-accordion__media{border-radius:var(--lb-radius);margin-bottom:14px}

.lb-tabs{background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 4px);box-shadow:var(--lb-shadow);overflow:hidden}
.lb-tabs__bar{display:flex;flex-wrap:wrap;border-bottom:1px solid var(--lb-line);padding:0 10px}
.lb-tabs__tab{border:0;background:none;padding:16px 16px 14px;cursor:pointer;font-family:var(--lb-heading);font-weight:700;font-size:.9em;color:var(--lb-muted);border-bottom:3px solid transparent;margin-bottom:-1px}
.lb-tabs__tab:hover{color:var(--lb-text)}
.lb-tabs__tab.is-active{color:var(--lb-accent-dark);border-bottom-color:var(--lb-accent)}
.lb-tabs__panel{display:none;padding:26px 28px}
.lb-tabs__panel.is-active{display:block;animation:lb-fade .3s ease}
.lb-tabs__media{border-radius:var(--lb-radius);margin-bottom:16px}

.lb-process{background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 4px);box-shadow:var(--lb-shadow);padding:24px 18px 26px;position:relative;overflow:hidden}
.lb-process::before{content:"";position:absolute;left:0;right:0;top:0;height:5px;background:var(--lb-stripe)}
.lb-process__rail{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin:6px 0 18px}
.lb-process__dot{width:34px;height:34px;border-radius:999px;border:2px solid var(--lb-line);background:#fff;color:var(--lb-muted);font-weight:800;cursor:pointer;font-size:.82em;transition:all .2s}
.lb-process__dot.is-active{background:var(--lb-accent-ink);border-color:var(--lb-accent-ink);color:#fff;transform:scale(1.08)}
.lb-process__stage{display:grid;grid-template-columns:44px minmax(0,1fr) 44px;gap:10px;align-items:center}
.lb-process__arrow{width:44px;height:44px;border-radius:999px;border:0;background:var(--lb-tint-2);color:var(--lb-accent-dark);display:grid;place-items:center;cursor:pointer;transition:background .2s}
.lb-process__arrow:hover{background:var(--lb-accent-ink);color:#fff}
.lb-process__panel{display:none;text-align:center;padding:4px 10px}
.lb-process__panel.is-active{display:block;animation:lb-fade .3s ease}
.lb-process__panel .lb-prose{text-align:left}
.lb-process__label{font-size:.72em;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--lb-accent-ink)}
.lb-process__panel h4{font-size:1.3em;margin:8px 0 14px;color:var(--lb-text)}
.lb-process__media{border-radius:var(--lb-radius);margin:0 auto 14px;max-height:260px;object-fit:cover}

.lb-timeline{list-style:none;margin:0;padding:0;position:relative}
.lb-timeline::before{content:"";position:absolute;left:11px;top:6px;bottom:6px;width:2px;background:linear-gradient(var(--lb-accent),var(--lb-hl))}
.lb-timeline li{position:relative;padding:0 0 26px 46px}
.lb-timeline li:last-child{padding-bottom:0}
.lb-timeline__dot{position:absolute;left:3px;top:4px;width:18px;height:18px;border-radius:999px;background:#fff;border:4px solid var(--lb-accent)}
.lb-timeline__date{display:inline-block;font-size:.72em;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--lb-accent-dark);background:var(--lb-tint-2);border-radius:999px;padding:3px 10px}
.lb-timeline__body h4{font-size:1.12em;margin:8px 0 6px}

.lb-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:16px}
.lb-card{position:relative;min-height:190px;border:0;padding:0;background:none;cursor:pointer;perspective:1000px;text-align:center}
.lb-card__face{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:22px;border-radius:calc(var(--lb-radius) + 4px);backface-visibility:hidden;-webkit-backface-visibility:hidden;transition:transform .55s cubic-bezier(.2,.7,.2,1);font-weight:600;line-height:1.45}
.lb-card__face--front{background:var(--lb-surface);box-shadow:var(--lb-shadow);border-top:5px solid var(--lb-accent)}
.lb-card__face--front img{max-height:80px;width:auto;border-radius:10px}
.lb-card__face--front .lb-card__text{font-family:var(--lb-heading);font-weight:800;font-size:1.02em;color:var(--lb-text)}
.lb-card__hint{display:inline-flex;align-items:center;gap:6px;font-size:.7em;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--lb-accent-ink)}
.lb-card__face--back{background:linear-gradient(140deg,var(--lb-accent-dark),var(--lb-accent-ink));color:#fff;transform:rotateY(180deg);font-size:.92em;font-weight:500}
.lb-card.is-flipped .lb-card__face--front{transform:rotateY(-180deg)}
.lb-card.is-flipped .lb-card__face--back{transform:rotateY(0)}

.lb-sorting{background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 4px);box-shadow:var(--lb-shadow);padding:24px}
.lb-sorting__hint{display:flex;align-items:center;gap:8px;font-size:.82em;color:var(--lb-muted);margin-bottom:12px}
.lb-sorting__pool{display:flex;flex-wrap:wrap;gap:8px;min-height:52px;padding:12px;border:2px dashed var(--lb-line);border-radius:var(--lb-radius);background:var(--lb-soft)}
.lb-chip{border:1px solid var(--lb-line);background:#fff;border-radius:999px;padding:8px 16px;cursor:pointer;font-size:.88em;font-weight:600;box-shadow:0 1px 2px rgba(15,23,42,.06);transition:transform .15s}
.lb-chip:hover{transform:translateY(-1px);border-color:var(--lb-accent)}
.lb-chip.is-ok{border-color:#10b981;background:#ecfdf5}
.lb-chip.is-bad{border-color:#ef4444;background:#fef2f2}
.lb-sorting__piles{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-top:14px}
.lb-pile{border:1px solid var(--lb-line);border-radius:var(--lb-radius);padding:12px;background:#fff;cursor:pointer;transition:box-shadow .2s,border-color .2s}
.lb-pile.is-target{border-color:var(--lb-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--lb-accent) 22%,transparent)}
.lb-pile__title{font-family:var(--lb-heading);font-weight:800;font-size:.8em;text-transform:uppercase;letter-spacing:.08em;color:var(--lb-accent-dark);margin-bottom:10px}
.lb-pile__drop{display:flex;flex-wrap:wrap;gap:6px;min-height:46px}
.lb-sorting__foot{display:flex;align-items:center;gap:10px;margin-top:16px;flex-wrap:wrap}

.lb-check{background:var(--lb-surface);border-radius:calc(var(--lb-radius) + 4px);box-shadow:var(--lb-shadow);padding:30px 30px 26px;position:relative;overflow:hidden}
.lb-check::before{content:"";position:absolute;left:0;right:0;top:0;height:5px;background:var(--lb-stripe)}
.lb-check__tag{display:inline-flex;align-items:center;gap:8px;font-size:.7em;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--lb-accent-ink)}
.lb-check__tag .lb-i{width:15px;height:15px}
.lb-check__prompt{font-family:var(--lb-heading);font-size:1.2em;font-weight:700;line-height:1.42;margin:12px 0 20px;color:var(--lb-text)}
.lb-options{display:grid;gap:10px}
.lb-option{display:flex;gap:14px;align-items:flex-start;border:1.5px solid var(--lb-line);border-radius:var(--lb-radius);padding:14px 16px;cursor:pointer;transition:border-color .15s,background .15s}
.lb-option:hover{border-color:var(--lb-accent);background:var(--lb-tint)}
.lb-option input{position:absolute;opacity:0;pointer-events:none}
.lb-option__mark{flex:none;width:22px;height:22px;border:2px solid #b8c0cc;margin-top:.12em;display:grid;place-items:center;transition:all .15s}
.lb-option__mark--radio{border-radius:999px}
.lb-option__mark--checkbox{border-radius:6px}
.lb-option input:checked + .lb-option__mark{border-color:var(--lb-accent);background:var(--lb-accent);box-shadow:inset 0 0 0 4px #fff}
.lb-option input:focus-visible + .lb-option__mark{outline:3px solid color-mix(in srgb,var(--lb-accent) 45%,transparent)}
.lb-option__text{flex:1;min-width:0}
.lb-option.is-ok{border-color:#10b981;background:#ecfdf5}
.lb-option.is-bad{border-color:#ef4444;background:#fef2f2}
.lb-option__fb{display:block;width:100%;font-size:.86em;color:var(--lb-muted);margin-top:6px}
.lb-match__row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,240px);gap:12px;align-items:center;margin-bottom:10px;padding:10px 14px;border-radius:var(--lb-radius);background:var(--lb-soft)}
.lb-match__left{font-weight:600}
.lb-match__select,.lb-input{border:1.5px solid var(--lb-line);border-radius:calc(var(--lb-radius) * .7);padding:11px 13px;font-size:.92em;width:100%;background:#fff;color:inherit;font-family:inherit}
.lb-check__foot{display:flex;align-items:center;gap:12px;margin-top:20px;flex-wrap:wrap}
.lb-feedback{font-size:.9em;font-weight:700}
.lb-feedback.is-ok{color:#047857}
.lb-feedback.is-bad{color:#b91c1c}

.lb-continue{text-align:center}
.lb-continue__btn{width:100%;border:0;background:var(--lb-accent-ink);color:#fff;font-family:var(--lb-heading);font-weight:800;letter-spacing:.16em;text-transform:uppercase;font-size:.85em;padding:20px;border-radius:var(--lb-radius);cursor:pointer;transition:background .2s,transform .2s}
.lb-continue__btn:hover{background:var(--lb-accent-dark)}
.lb-continue__hint{font-size:.82em;color:var(--lb-muted);margin-top:10px}
.lb-rule{border:0;height:4px;width:80px;border-radius:4px;background:var(--lb-stripe);margin:10px auto}
.lb-space{height:20px}

.lb-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:var(--lb-accent-ink);color:#fff;border:0;border-radius:999px;padding:12px 24px;font-weight:800;font-size:.86em;letter-spacing:.04em;cursor:pointer;transition:background .2s,transform .15s}
.lb-btn:hover{background:var(--lb-accent-dark)}
.lb-btn:active{transform:translateY(1px)}
.lb-btn--ghost{background:transparent;color:var(--lb-muted);border:1.5px solid var(--lb-line)}
.lb-btn--ghost:hover{background:var(--lb-soft);color:var(--lb-text)}
.lb-btn[disabled]{opacity:.45;cursor:not-allowed}
@keyframes lb-fade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (max-width:760px){
  .lb-figure--aside{grid-template-columns:minmax(0,1fr);gap:18px}
  .lb-match__row{grid-template-columns:minmax(0,1fr)}
  .lb-check{padding:24px 18px 20px}
  .lb-process__stage{grid-template-columns:minmax(0,1fr)}
  .lb-process__arrow{display:none}
}
` + kitCss()
}

/**
 * Hoja completa del OVA tipo Rise. El editor la usa también para pintar cada
 * bloque suelto, por eso los bloques no dependen del armazón de lección.
 */
export function ovaCss(directives: LbDirectives): string {
  return brandVars(directives) + blocksCss() + riseCss() + riseDesignCss()
}

function riseCss(): string {
  return `
body{background:#fff}
.lb-app{display:grid;grid-template-columns:340px minmax(0,1fr);min-height:100vh;transition:grid-template-columns .3s ease}
.lb-app.is-collapsed{grid-template-columns:0 minmax(0,1fr)}
.lb-app.is-collapsed .lb-nav{visibility:hidden}

/* Índice lateral */
.lb-nav{position:sticky;top:0;height:100vh;overflow-y:auto;background:#f4f5f8;border-right:1px solid var(--lb-line);display:flex;flex-direction:column}
.lb-nav__hero{position:relative;padding:26px 24px 22px;color:#fff;background:linear-gradient(150deg,var(--lb-accent-dark),var(--lb-accent-ink));overflow:hidden;flex:none}
.lb-nav__hero>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.lb-nav__hero.has-media::before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(10,16,30,.35),rgba(10,16,30,.82))}
.lb-nav__hero>*:not(img){position:relative;z-index:2}
.lb-nav__brand{display:flex;align-items:center;gap:10px;margin-bottom:18px}
.lb-nav__brand img{max-height:30px;width:auto}
.lb-nav__client{font-size:.62em;text-transform:uppercase;letter-spacing:.16em;font-weight:700}
.lb-nav__title{font-family:var(--lb-heading);font-weight:800;font-size:1.12em;line-height:1.25}
.lb-nav__progress{margin-top:16px;font-size:.62em;font-weight:800;letter-spacing:.16em;text-transform:uppercase}
.lb-nav__bar{height:6px;border-radius:999px;background:rgba(255,255,255,.28);margin-top:8px;overflow:hidden}
.lb-nav__bar span{display:block;height:100%;width:0;background:#fff;border-radius:999px;transition:width .4s ease}
.lb-nav__list{display:flex;flex-direction:column}
.lb-nav__item{position:relative;display:flex;gap:12px;align-items:flex-start;width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--lb-line);color:var(--lb-text);padding:16px 22px 16px 24px;cursor:pointer;font-size:.86em;line-height:1.4;transition:background .2s}
.lb-nav__item:hover{background:#fff}
.lb-nav__item.is-active{background:#fff;font-weight:700}
.lb-nav__item.is-active::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--lb-accent)}
.lb-nav__label{flex:1;min-width:0}
.lb-nav__kicker{display:block;font-size:.72em;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--lb-muted);margin-bottom:3px}
.lb-status{flex:none;width:20px;height:20px;border-radius:999px;border:2px solid #c3cad5;display:grid;place-items:center;margin-top:2px;transition:all .25s;background:#fff}
.lb-status .lb-i{width:12px;height:12px;opacity:0;color:#fff;stroke-width:3}
.is-done>.lb-status,.is-done .lb-status{background:var(--lb-accent);border-color:var(--lb-accent)}
.is-done>.lb-status .lb-i,.is-done .lb-status .lb-i{opacity:1}
.lb-nav__foot{margin-top:auto;padding:18px 24px;font-size:.7em;color:var(--lb-muted)}

.lb-main{position:relative;min-width:0;background:#fff}
.lb-toggle{position:fixed;z-index:25;top:14px;margin-left:14px;width:40px;height:40px;border-radius:12px;border:0;background:rgba(255,255,255,.92);color:var(--lb-text);display:grid;place-items:center;cursor:pointer;box-shadow:0 2px 10px rgba(15,23,42,.18)}

.lb-screen{display:none}
.lb-screen.is-active{display:block;animation:lb-fade .35s ease}
.lb-col{max-width:820px;margin:0 auto;padding:0 40px}
.lb-block{padding:calc(var(--lb-gap) * .5) 0}
.lb-block--first{padding-top:calc(var(--lb-gap) * 1.6)}

/* Bandas a todo el ancho: lo que Rise llama bloques de impacto */
.lb-block--band{padding:calc(var(--lb-gap) * 1.7) 0;margin:calc(var(--lb-gap) * .6) 0;background:linear-gradient(120deg,var(--lb-accent-dark),var(--lb-accent-ink));position:relative;overflow:hidden}
.lb-block--band::before{content:"";position:absolute;left:-80px;bottom:-120px;width:300px;height:300px;border-radius:999px;background:rgba(255,255,255,.07)}
.lb-block--band .lb-statement--c{background:none;padding:0;border-radius:0;font-size:1.5em;position:relative}
.lb-block--band .lb-statement--c::after{display:none}
.lb-block--soft{padding:calc(var(--lb-gap) * 1.4) 0;margin:calc(var(--lb-gap) * .6) 0;background:var(--lb-soft)}
.lb-block--wide .lb-col{max-width:1040px}

/* Portada */
.lb-cover__hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;min-height:86vh;gap:24px;padding:40px 0 40px 8vw;position:relative;overflow:hidden}
.lb-cover__text{position:relative;z-index:2;max-width:620px}
.lb-cover__kicker{display:inline-flex;align-items:center;gap:10px;font-size:.72em;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:var(--lb-accent-ink)}
.lb-cover__kicker::before{content:"";width:28px;height:3px;border-radius:3px;background:var(--lb-hl)}
.lb-cover h1{font-size:clamp(2.2em,4.4vw,3.5em);font-weight:800;margin:16px 0 0;color:var(--lb-text)}
.lb-cover__sub{color:var(--lb-muted);font-size:1.15em;margin:16px 0 0}
.lb-cover__start{margin-top:34px;display:inline-flex;align-items:center;gap:10px;border:0;cursor:pointer;background:var(--lb-accent-ink);color:#fff;border-radius:999px;padding:16px 34px;font-family:var(--lb-heading);font-weight:800;font-size:.8em;letter-spacing:.16em;text-transform:uppercase;box-shadow:0 12px 24px -12px color-mix(in srgb,var(--lb-accent-ink) 80%,transparent);transition:transform .2s,background .2s}
.lb-cover__start:hover{background:var(--lb-accent-dark);transform:translateY(-2px)}
.lb-cover__meta{display:flex;gap:18px;flex-wrap:wrap;margin-top:22px;font-size:.8em;color:var(--lb-muted)}
.lb-cover__meta b{color:var(--lb-text)}
.lb-cover__art{position:relative;height:100%;min-height:440px}
.lb-cover__blob{position:absolute;inset:0 -6vw 0 0;border-radius:52% 0 0 48% / 60% 0 0 40%;overflow:hidden;background:linear-gradient(150deg,var(--lb-accent),var(--lb-accent-dark))}
.lb-cover__blob img{width:100%;height:100%;object-fit:cover}
.lb-cover__blob.is-empty::before{content:"";position:absolute;width:62%;aspect-ratio:1;border-radius:999px;left:12%;top:16%;background:rgba(255,255,255,.1)}
.lb-cover__blob.is-empty::after{content:"";position:absolute;width:34%;aspect-ratio:1;border-radius:999px;right:12%;bottom:10%;background:color-mix(in srgb,var(--lb-hl) 80%,transparent)}
.lb-cover__dots{position:absolute;left:-28px;bottom:14%;width:84px;height:84px;background-image:radial-gradient(var(--lb-hl) 2.4px,transparent 2.6px);background-size:14px 14px;z-index:2}
.lb-cover__ring{position:absolute;left:-10px;top:12%;width:46px;height:46px;border-radius:999px;border:4px solid var(--lb-accent);z-index:2;background:#fff}
.lb-cover__body{padding:20px 0 90px}
.lb-cover__summary{font-size:1.06em}
.lb-outcomes{margin-top:40px;background:var(--lb-soft);border-radius:calc(var(--lb-radius) + 4px);padding:28px 30px}
.lb-outcomes h2{font-size:.74em;text-transform:uppercase;letter-spacing:.16em;color:var(--lb-accent-dark);margin-bottom:16px}
.lb-outcomes ul{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.lb-outcomes li{display:flex;gap:12px;align-items:flex-start}
.lb-outcomes li .lb-list__c{background:var(--lb-accent-ink);color:#fff}
.lb-toc{margin-top:44px}
.lb-toc h2{font-size:.74em;text-transform:uppercase;letter-spacing:.16em;color:var(--lb-muted);margin-bottom:10px}
.lb-toc__row{display:flex;align-items:center;gap:16px;width:100%;text-align:left;border:0;border-bottom:1px solid var(--lb-line);background:none;padding:18px 6px;cursor:pointer;transition:background .2s,padding .2s}
.lb-toc__row:hover{background:var(--lb-soft);padding-left:14px}
.lb-toc__n{flex:none;font-family:var(--lb-heading);font-weight:800;font-size:.8em;color:var(--lb-accent-ink);width:26px}
.lb-toc__t{flex:1;min-width:0;font-weight:600}

/* Lección */
.lb-lesson__hero{position:relative;background:linear-gradient(160deg,var(--lb-accent-dark) 10%,var(--lb-accent-ink));color:#fff;padding:96px 0 120px;overflow:hidden;text-align:center}
.lb-lesson__hero>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.22;mix-blend-mode:luminosity}
.lb-lesson__hero .lb-col{position:relative;z-index:2}
.lb-lesson__kicker{display:inline-flex;align-items:center;gap:12px;font-size:.72em;font-weight:800;letter-spacing:.22em;text-transform:uppercase}
.lb-lesson__num{font-family:var(--lb-heading);font-size:2.6em;font-weight:300;line-height:1;color:var(--lb-hl-on-dark);letter-spacing:0}
.lb-lesson__hero h1{font-size:clamp(1.9em,3.6vw,2.9em);font-weight:800;margin:18px auto 0;max-width:760px}
.lb-lesson__stripe{width:150px;height:5px;margin:28px auto 0;border-radius:5px;background:var(--lb-stripe)}
.lb-lesson__wave{position:absolute;left:0;right:0;bottom:-1px;width:100%;height:80px;display:block;z-index:1}
.lb-lesson__circle{position:absolute;right:-90px;top:-90px;width:300px;height:300px;border-radius:999px;background:rgba(255,255,255,.06)}

/* Cierre de lección */
.lb-next{padding:calc(var(--lb-gap) * 1.6) 0 100px}
.lb-next__card{display:flex;align-items:center;gap:20px;width:100%;text-align:left;border:0;cursor:pointer;border-radius:calc(var(--lb-radius) + 6px);background:linear-gradient(120deg,var(--lb-accent-dark),var(--lb-accent-ink));color:#fff;padding:26px 28px;box-shadow:var(--lb-shadow);transition:transform .2s}
.lb-next__card:hover{transform:translateY(-2px)}
.lb-next__card small{display:block;font-size:.66em;font-weight:800;letter-spacing:.18em;text-transform:uppercase;margin-bottom:4px}
.lb-next__card strong{font-family:var(--lb-heading);font-size:1.15em;line-height:1.3}
.lb-next__card .lb-next__go{margin-left:auto;flex:none;width:46px;height:46px;border-radius:999px;background:rgba(255,255,255,.16);display:grid;place-items:center}
.lb-next__hint{color:var(--lb-muted);margin:0 0 16px;text-align:center;font-size:.95em}
.lb-next__back{display:inline-flex;align-items:center;gap:6px;margin-top:16px;border:0;background:none;color:var(--lb-muted);cursor:pointer;font-size:.86em;font-weight:700}
.lb-next__back:hover{color:var(--lb-text)}
.lb-next__end{text-align:center;padding:34px 20px;border-radius:calc(var(--lb-radius) + 6px);background:var(--lb-soft)}
.lb-next__end strong{display:block;font-family:var(--lb-heading);font-size:1.3em;margin:10px 0 6px}
.lb-next__badge{width:58px;height:58px;border-radius:999px;margin:0 auto;background:var(--lb-accent-ink);color:#fff;display:grid;place-items:center}
.lb-next__badge .lb-i{width:28px;height:28px;stroke-width:3}
.lb-footnote{font-size:.72em;color:var(--lb-muted);text-align:center;padding:0 20px 30px}

@media (max-width:980px){
  .lb-app,.lb-app.is-collapsed{grid-template-columns:minmax(0,1fr)}
  .lb-nav{position:fixed;inset:0 auto 0 0;width:320px;max-width:88vw;transform:translateX(-100%);transition:transform .3s ease;z-index:30;visibility:visible !important}
  .lb-nav.is-open{transform:none;box-shadow:0 0 40px rgba(15,23,42,.3)}
  .lb-cover__hero{grid-template-columns:minmax(0,1fr);padding:84px 24px 20px;min-height:0}
  .lb-cover__art{min-height:260px;order:-1}
  .lb-cover__blob{inset:0;border-radius:calc(var(--lb-radius) + 10px)}
  .lb-cover__dots,.lb-cover__ring{display:none}
  .lb-col{padding:0 22px}
  .lb-lesson__hero{padding:84px 0 96px}
}
@media print{
  .lb-nav,.lb-toggle,.lb-check__foot,.lb-process__arrow,.lb-sorting__foot,.lb-next{display:none}
  .lb-app{display:block}
  .lb-screen{display:block !important;page-break-after:always}
  .lb-tabs__panel,.lb-process__panel{display:block !important}
}
`
}

// ── JavaScript ───────────────────────────────────────────────────────────────

/**
 * Interacciones de los bloques: pestañas, proceso, tarjetas, clasificación y
 * comprobaciones. No sabe nada de navegación: avisa con eventos al documento
 * (`lb:pass` cuando se acierta una comprobación, `lb:continue` cuando se pulsa
 * «Continuar») y cada puesta en página decide qué hacer con ellos.
 */
export function widgetsScript(): string {
  return `
(function(){
  function emit(name, detail){ document.dispatchEvent(new CustomEvent(name, { detail: detail })); }

  // ── Pestañas ──
  document.querySelectorAll('[data-lb="tabs"]').forEach(function(root){
    root.querySelectorAll('.lb-tabs__tab').forEach(function(tab){
      tab.addEventListener('click', function(){
        var index = tab.getAttribute('data-index');
        root.querySelectorAll('.lb-tabs__tab').forEach(function(other){
          var on = other === tab;
          other.classList.toggle('is-active', on);
          other.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        root.querySelectorAll('.lb-tabs__panel').forEach(function(panel){
          panel.classList.toggle('is-active', panel.getAttribute('data-index') === index);
        });
      });
    });
  });

  // ── Proceso ──
  document.querySelectorAll('[data-lb="process"]').forEach(function(root){
    var panels = root.querySelectorAll('.lb-process__panel');
    var dots = root.querySelectorAll('.lb-process__dot');
    var current = 0;
    function go(index){
      current = Math.max(0, Math.min(panels.length - 1, index));
      panels.forEach(function(panel, i){ panel.classList.toggle('is-active', i === current); });
      dots.forEach(function(dot, i){ dot.classList.toggle('is-active', i === current); });
    }
    dots.forEach(function(dot, i){ dot.addEventListener('click', function(){ go(i); }); });
    var prev = root.querySelector('[data-step="prev"]');
    var next = root.querySelector('[data-step="next"]');
    if (prev) prev.addEventListener('click', function(){ go(current - 1); });
    if (next) next.addEventListener('click', function(){ go(current + 1); });
  });

  // ── Tarjetas ──
  document.querySelectorAll('[data-lb="flashcards"] .lb-card').forEach(function(card){
    card.addEventListener('click', function(){ card.classList.toggle('is-flipped'); });
  });

  // ── Clasificación ──
  document.querySelectorAll('[data-lb="sorting"]').forEach(function(root){
    var pool = root.querySelector('.lb-sorting__pool');
    var selected = null;
    var feedback = root.querySelector('.lb-feedback');
    function select(chip){
      if (selected) selected.style.outline = '';
      selected = selected === chip ? null : chip;
      root.querySelectorAll('.lb-pile').forEach(function(pile){ pile.classList.toggle('is-target', !!selected); });
      if (selected) selected.style.outline = '2px solid var(--lb-accent)';
    }
    root.querySelectorAll('.lb-chip').forEach(function(chip){
      chip.addEventListener('click', function(event){ event.stopPropagation(); select(chip); });
    });
    root.querySelectorAll('.lb-pile').forEach(function(pile){
      pile.addEventListener('click', function(){
        if (!selected) return;
        pile.querySelector('.lb-pile__drop').appendChild(selected);
        selected.style.outline = '';
        selected = null;
        root.querySelectorAll('.lb-pile').forEach(function(other){ other.classList.remove('is-target'); });
      });
    });
    var check = root.querySelector('[data-action="check"]');
    if (check) check.addEventListener('click', function(){
      var right = 0, total = 0;
      root.querySelectorAll('.lb-pile').forEach(function(pile){
        var pileId = pile.getAttribute('data-pile');
        pile.querySelectorAll('.lb-chip').forEach(function(chip){
          total++;
          var ok = chip.getAttribute('data-pile') === pileId;
          chip.classList.toggle('is-ok', ok);
          chip.classList.toggle('is-bad', !ok);
          if (ok) right++;
        });
      });
      var pending = pool.querySelectorAll('.lb-chip').length;
      if (feedback) {
        var allOk = pending === 0 && right === total && total > 0;
        feedback.textContent = pending ? 'Quedan ' + pending + ' tarjeta(s) sin clasificar.' : right + ' de ' + total + ' bien clasificadas.';
        feedback.className = 'lb-feedback ' + (allOk ? 'is-ok' : 'is-bad');
      }
    });
    var reset = root.querySelector('[data-action="reset"]');
    if (reset) reset.addEventListener('click', function(){
      root.querySelectorAll('.lb-pile .lb-chip').forEach(function(chip){
        chip.classList.remove('is-ok', 'is-bad');
        pool.appendChild(chip);
      });
      if (feedback) { feedback.textContent = ''; feedback.className = 'lb-feedback'; }
    });
  });

  // ── Comprobaciones ──
  document.querySelectorAll('[data-lb="check"]').forEach(function(root, index){
    var variant = root.getAttribute('data-variant');
    var feedback = root.querySelector('.lb-feedback');
    var submit = root.querySelector('[data-action="submit"]');
    var retry = root.querySelector('[data-action="retry"]');

    function verdict(ok, message){
      if (feedback) {
        feedback.textContent = message;
        feedback.className = 'lb-feedback ' + (ok ? 'is-ok' : 'is-bad');
      }
      if (ok) { root.setAttribute('data-passed', '1'); emit('lb:pass', { index: index, root: root }); }
      if (submit) submit.hidden = true;
      if (retry) retry.hidden = false;
    }

    if (submit) submit.addEventListener('click', function(){
      if (variant === 'fillin') {
        var input = root.querySelector('.lb-input');
        var accepted = JSON.parse(input.getAttribute('data-accepted') || '[]');
        var value = String(input.value || '').trim().toLowerCase();
        var ok = accepted.some(function(answer){ return String(answer).trim().toLowerCase() === value; });
        verdict(ok, ok ? 'Correcto.' : 'Todavía no. Revisa la respuesta.');
        return;
      }
      if (variant === 'matching') {
        var rows = Array.prototype.slice.call(root.querySelectorAll('.lb-match__select'));
        var right = rows.filter(function(select){ return select.value && select.value === select.getAttribute('data-answer'); }).length;
        rows.forEach(function(select){
          select.style.borderColor = select.value === select.getAttribute('data-answer') ? '#10b981' : '#ef4444';
        });
        verdict(right === rows.length, right + ' de ' + rows.length + ' parejas correctas.');
        return;
      }
      var options = Array.prototype.slice.call(root.querySelectorAll('.lb-option'));
      var answered = options.some(function(option){ return option.querySelector('input').checked; });
      if (!answered) {
        if (feedback) { feedback.textContent = 'Elige una respuesta.'; feedback.className = 'lb-feedback is-bad'; }
        return;
      }
      var ok = true;
      options.forEach(function(option){
        var input = option.querySelector('input');
        var correct = input.getAttribute('data-correct') === '1';
        if (input.checked !== correct) ok = false;
        if (input.checked) {
          option.classList.toggle('is-ok', correct);
          option.classList.toggle('is-bad', !correct);
          var note = option.querySelector('.lb-option__fb');
          if (note) note.hidden = false;
        } else if (correct) {
          option.classList.add('is-ok');
        }
      });
      verdict(ok, ok ? 'Correcto.' : 'Revisa: la respuesta marcada en verde es la esperada.');
    });

    if (retry) retry.addEventListener('click', function(){
      root.querySelectorAll('.lb-option').forEach(function(option){
        option.classList.remove('is-ok', 'is-bad');
        option.querySelector('input').checked = false;
        var note = option.querySelector('.lb-option__fb');
        if (note) note.hidden = true;
      });
      root.querySelectorAll('.lb-match__select').forEach(function(select){ select.value = ''; select.style.borderColor = ''; });
      var input = root.querySelector('.lb-input');
      if (input) input.value = '';
      if (feedback) { feedback.textContent = ''; feedback.className = 'lb-feedback'; }
      if (submit) submit.hidden = false;
      retry.hidden = true;
    });
  });

  // ── Continuar ──
  document.querySelectorAll('[data-lb="continue"]').forEach(function(root){
    var button = root.querySelector('button');
    if (button) button.addEventListener('click', function(){ emit('lb:continue', { root: root }); });
  });
})();
` + kitScript()
}

/** Navegación del OVA tipo Rise: índice, avance y finalización. */
function riseScript(mode: LbRenderMode, completion: LbDirectives['exports']['completion']): string {
  const scorm = mode === 'scorm'
  return `
(function(){
  var app = document.querySelector('.lb-app');
  var screens = Array.prototype.slice.call(document.querySelectorAll('.lb-screen'));
  var navItems = Array.prototype.slice.call(document.querySelectorAll('.lb-nav__item'));
  var visited = {};
  var checksTotal = document.querySelectorAll('.lb-check').length;
  var checksPassed = {};
  var completed = false;
  var current = 0;

  function setProgress(){
    var done = Object.keys(visited).length;
    var pct = screens.length ? Math.round(done / screens.length * 100) : 0;
    var bar = document.querySelector('.lb-nav__bar span');
    var label = document.querySelector('.lb-nav__progress b');
    if (bar) bar.style.width = pct + '%';
    if (label) label.textContent = pct + '%';
    maybeComplete();
  }

  function maybeComplete(){
    if (completed) return;
    var rule = ${JSON.stringify(completion)};
    var ok = false;
    if (rule === 'immediate') ok = true;
    else if (rule === 'checks-passed') ok = checksTotal === 0 ? Object.keys(visited).length === screens.length : Object.keys(checksPassed).length >= checksTotal;
    else ok = Object.keys(visited).length === screens.length;
    if (!ok) return;
    completed = true;
    if (window.LBSCORM) window.LBSCORM.complete();
  }

  function mark(index){
    visited[index] = true;
    if (navItems[index]) navItems[index].classList.add('is-done');
    document.querySelectorAll('[data-toc="' + index + '"]').forEach(function(row){ row.classList.add('is-done'); });
  }

  function show(index){
    if (index < 0 || index >= screens.length) return;
    current = index;
    screens.forEach(function(screen, i){ screen.classList.toggle('is-active', i === index); });
    navItems.forEach(function(item, i){ item.classList.toggle('is-active', i === index); });
    mark(index);
    setProgress();
    var nav = document.querySelector('.lb-nav');
    if (nav) nav.classList.remove('is-open');
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (window.LBSCORM) window.LBSCORM.bookmark(String(index));
  }

  // El editor en línea vuelve a la pantalla en la que se estaba tras cada cambio.
  window.__lbShow = show; window.__lbAt = function(){ return current; };
  navItems.forEach(function(item, i){ item.addEventListener('click', function(){ show(i); }); });
  document.addEventListener('click', function(event){
    var go = event.target.closest('[data-go]');
    if (go) show(parseInt(go.getAttribute('data-go'), 10));
    var toggle = event.target.closest('[data-nav-toggle]');
    if (toggle) {
      var nav = document.querySelector('.lb-nav');
      if (window.matchMedia('(max-width:980px)').matches) { if (nav) nav.classList.toggle('is-open'); }
      else if (app) app.classList.toggle('is-collapsed');
    }
  });
  document.addEventListener('lb:pass', function(event){ checksPassed[event.detail.index] = true; maybeComplete(); });
  document.addEventListener('lb:continue', function(){ show(current + 1); });

  ${scorm ? 'var resume = window.LBSCORM ? window.LBSCORM.start() : ""; show(resume ? parseInt(resume, 10) || 0 : 0);' : 'show(0);'}
  ${scorm ? "window.addEventListener('beforeunload', function(){ if (window.LBSCORM) window.LBSCORM.finish(); });" : ''}
})();
`
}

// ── Documento tipo Rise ──────────────────────────────────────────────────────

const WAVE = `<svg class="lb-lesson__wave" viewBox="0 0 1440 80" preserveAspectRatio="none" aria-hidden="true"><path d="M0 46c160-34 320-40 480-18s300 44 480 30 320-52 480-40v62H0z" fill="#fff"/><path d="M0 62c200-26 380-26 560-6s340 24 520 6 260-30 360-26v44H0z" fill="#fff" opacity=".45"/></svg>`

/** Bloques que se pintan como banda a todo el ancho o con más ancho. */
function rowClass(block: LbBlock): string {
  if (block.type === 'statement' && block.variant === 'c') return ' lb-block--band'
  if (block.type === 'quote') return ' lb-block--soft'
  if (block.type === 'image' && block.variant !== 'aside') return ' lb-block--wide'
  if (block.type === 'video' || block.type === 'flashcards' || block.type === 'sorting') return ' lb-block--wide'
  if (block.type === 'note' && BAND_NOTE_LABEL[block.variant || '']) return ` lb-block--bandnote lb-bandnote--${block.variant}`
  if (block.type === 'carousel' && block.variant !== 'plain') return ' lb-block--bandcar'
  if (['gallery', 'hotspots', 'compare', 'stats', 'reveal', 'embed'].includes(block.type)) return ' lb-block--wide'
  return ''
}

/**
 * El título sin el rótulo que ya pone el diseño: «Lección 5 · Las cinco
 * fuerzas» se muestra «Las cinco fuerzas» bajo el antetítulo «Lección 5».
 */
export function cleanTitle(title: unknown, label: string): string {
  const text = String(title ?? '').trim()
  const words = [label, 'Lección', 'Leccion', 'Tema', 'Unidad', 'Módulo', 'Modulo', 'Momento', 'Sesión']
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  // Puede venir más de uno: «Lección 3. Tema 1. La matriz FODA».
  const rotulo = new RegExp(`^(?:${words})\\s*\\d+\\s*[·:.\\-–—]\\s*`, 'i')
  let stripped = text
  while (rotulo.test(stripped)) stripped = stripped.replace(rotulo, '')
  return stripped || text
}

function renderRiseCover(content: LbContent, meta: LbRenderMeta, label: string): string {
  const cover = content.cover || {}
  const outcomes = cover.outcomes || []
  const lessons = content.lessons || []
  const art = cover.media?.url
    ? `<div class="lb-cover__blob">${mediaTag(cover.media)}</div>`
    : '<div class="lb-cover__blob is-empty"></div>'
  return `<section class="lb-screen lb-cover" data-screen="0" id="lb-screen-0" data-lb-anchor="cover">
    <div class="lb-cover__hero">
      <div class="lb-cover__text">
        ${cover.kicker || meta.course ? `<div class="lb-cover__kicker">${inline(cover.kicker || meta.course)}</div>` : ''}
        <h1>${inline(cover.title || meta.title)}</h1>
        ${cover.subtitle || meta.subtitle ? `<p class="lb-cover__sub">${inline(cover.subtitle || meta.subtitle)}</p>` : ''}
        <button type="button" class="lb-cover__start" data-go="1">Comenzar ${ICON.right}</button>
        ${lessons.length ? `<div class="lb-cover__meta"><span><b>${lessons.length}</b> ${escapeHtml(plural(label, lessons.length).toLowerCase())}</span></div>` : ''}
      </div>
      <div class="lb-cover__art">${art}<i class="lb-cover__ring"></i><i class="lb-cover__dots"></i></div>
    </div>
    <div class="lb-cover__body"><div class="lb-col">
      ${cover.summary ? `<div class="lb-prose lb-cover__summary">${prose(cover.summary)}</div>` : ''}
      ${outcomes.length
        ? `<div class="lb-outcomes"><h2>Lo que lograrás</h2><ul>${outcomes.map((outcome) => `<li><span class="lb-list__c">${ICON.check}</span><span>${inline(outcome)}</span></li>`).join('')}</ul></div>`
        : ''}
      ${lessons.length
        ? `<div class="lb-toc"><h2>Contenido</h2>${lessons
            .map(
              (lesson, i) =>
                `<button type="button" class="lb-toc__row" data-go="${i + 1}" data-toc="${i + 1}"><span class="lb-toc__n">${String(i + 1).padStart(2, '0')}</span><span class="lb-toc__t">${inline(cleanTitle(lesson.title, label))}</span><span class="lb-status">${ICON.check}</span></button>`
            )
            .join('')}</div>`
        : ''}
    </div></div>
  </section>`
}

function renderRiseLesson(content: LbContent, index: number, label: string): string {
  const lessons = content.lessons
  const lesson = lessons[index]
  const n = index + 1
  // La primera imagen de la lección da textura a su cabecera.
  const firstImage = lesson.blocks.find((block) => block.type === 'image' && block.media?.url)?.media
  // Un «Continuar» al final sobra: la tarjeta de la lección siguiente hace lo
  // mismo. Su pista, si la tiene, se queda como entrada de esa tarjeta.
  const last = lesson.blocks[lesson.blocks.length - 1]
  const trailing = last?.type === 'continue' ? last : null
  let body = trailing ? lesson.blocks.slice(0, -1) : lesson.blocks
  // La frase que abre la lección sube a la cabecera, como en el recurso modelo.
  const lead = body[0]?.type === 'statement' ? body[0] : null
  if (lead) body = body.slice(1)
  // Cada título abre un apartado: va numerado y el fondo se alterna con él.
  const isHead = (block?: LbBlock) => block?.type === 'heading' && block.variant !== 'h3'
  let section = 0
  const rows = body
    .map((block, j) => {
      let inner = renderBlock(block, j)
      if (!inner) return ''
      let cls = rowClass(block)
      if (isHead(block)) {
        section += 1
        inner = `<div class="lb-shead"><span class="lb-shead__n">${String(section).padStart(2, '0')}</span><span class="lb-shead__ic">${sectionIcon(index)}</span><h2>${inline(block.text)}</h2></div>`
        cls += ' lb-block--shead'
      }
      if (!/band|soft/.test(cls)) cls += section % 2 ? ' lb-row--b' : ' lb-row--a'
      if (j === 0 && !isHead(block)) cls += ' lb-block--first'
      if (j === body.length - 1 || isHead(body[j + 1])) cls += ' lb-block--secend'
      return `<div class="lb-block lb-block--${escapeHtml(block.type)}${cls}" data-lb-anchor="block:${escapeHtml(block.id || '')}"><div class="lb-col">${inner}</div></div>`
    })
    .join('')
  const next = lessons[index + 1]
  const ending = next
    ? `<button type="button" class="lb-next__card" data-go="${n + 1}"><span><small>Siguiente · ${escapeHtml(label)} ${n + 1}</small><strong>${inline(cleanTitle(next.title, label))}</strong></span><span class="lb-next__go">${ICON.right}</span></button>`
    : `<div class="lb-next__end"><div class="lb-next__badge">${ICON.check}</div><strong>Terminaste el recorrido</strong><span class="lb-prose">Puedes volver a cualquier ${escapeHtml(label.toLowerCase())} desde el índice.</span></div>`
  return `<section class="lb-screen lb-lesson" data-screen="${n}" id="lb-screen-${n}" data-lb-anchor="lesson:${escapeHtml(lesson.id)}">
    <header class="lb-lesson__hero">
      ${firstImage ? mediaTag(firstImage) : ''}
      <i class="lb-lesson__circle"></i>
      <div class="lb-col">
        <h1>${inline(cleanTitle(lesson.title, label))}</h1>
        <div class="lb-lesson__kicker"><span class="lb-lesson__chip">${sectionIcon(index)}</span><span class="lb-lesson__num">${n}</span><span>${lesson.kicker ? inline(lesson.kicker) : `${escapeHtml(label)} ${n} de ${lessons.length}`}</span></div>
        ${lead ? `<p class="lb-lesson__lead" data-lb-anchor="block:${escapeHtml(lead.id || '')}">${inline(lead.text)}</p>` : ''}
        <div class="lb-lesson__stripe"></div>
      </div>
      ${WAVE}
    </header>
    ${rows}
    <div class="lb-next"><div class="lb-col">
      ${trailing?.caption ? `<p class="lb-next__hint">${inline(trailing.caption)}</p>` : ''}
      ${ending}
      <button type="button" class="lb-next__back" data-go="${index}">${ICON.left} ${index === 0 ? 'Volver a la portada' : 'Lección anterior'}</button>
    </div></div>
  </section>`
}

export function renderOvaHtml(options: {
  meta: LbRenderMeta
  content: LbContent
  directives: LbDirectives
  mode: LbRenderMode
}): string {
  if (options.content.layout === 'slides') return renderOvaSlidesHtml(options)
  const { meta, content, directives, mode } = options
  const lessons = content.lessons || []
  const label = directives.instructional.lessonLabel
  const cover = content.cover || {}

  const nav = [
    `<button type="button" class="lb-nav__item is-active"><span class="lb-nav__label"><span class="lb-nav__kicker">Inicio</span>Portada</span><span class="lb-status">${ICON.check}</span></button>`,
    ...lessons.map(
      (lesson, i) =>
        `<button type="button" class="lb-nav__item"><span class="lb-nav__label"><span class="lb-nav__kicker">${escapeHtml(label)} ${i + 1}</span>${escapeHtml(cleanTitle(lesson.title, label))}</span><span class="lb-status">${ICON.check}</span></button>`
    ),
  ].join('')

  const screens = [renderRiseCover(content, meta, label), ...lessons.map((_, i) => renderRiseLesson(content, i, label))].join('')

  const docTitle = cover.title || meta.title
  const scormShim = mode === 'scorm' ? '<script src="scorm-api.js"></script>' : ''
  const noindex = mode === 'public' ? '' : '<meta name="robots" content="noindex">'
  const heroMedia = cover.media?.url ? mediaTag(cover.media) : ''

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(docTitle)}</title>
${noindex}
${fontLinks(directives)}
<meta name="description" content="${escapeHtml(cover.summary || meta.subtitle || '')}">
<style>${ovaCss(directives)}</style>
</head>
<body>
<div class="lb-app">
  <nav class="lb-nav" aria-label="Índice del objeto de aprendizaje">
    <div class="lb-nav__hero${heroMedia ? ' has-media' : ''}">
      ${heroMedia}
      <div class="lb-nav__brand">
        ${directives.graphic.logoUrl ? `<img src="${escapeHtml(directives.graphic.logoUrl)}" alt="${escapeHtml(meta.workspaceName)}">` : ''}
        <div class="lb-nav__client">${escapeHtml(meta.workspaceName)}</div>
      </div>
      <div class="lb-nav__title">${escapeHtml(docTitle)}</div>
      <div class="lb-nav__progress"><b>0%</b> completado<div class="lb-nav__bar"><span></span></div></div>
    </div>
    <div class="lb-nav__list">${nav}</div>
    ${directives.graphic.footerText ? `<div class="lb-nav__foot">${escapeHtml(directives.graphic.footerText)}</div>` : ''}
  </nav>
  <main class="lb-main">
    <button type="button" class="lb-toggle" data-nav-toggle aria-label="Mostrar u ocultar el índice">${ICON.menu}</button>
    ${screens}
  </main>
</div>
${scormShim}
<script>${widgetsScript()}</script>
<script>${riseScript(mode, directives.exports.completion)}</script>
</body>
</html>`
}
