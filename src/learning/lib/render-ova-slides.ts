/**
 * Learning Builder · el OVA como presentación interactiva.
 *
 * El mismo contenido que el OVA tipo Rise —portada, lecciones, bloques— puesto
 * en pantallas de proporción fija (16:9), como un guion entregado en PowerPoint
 * por pantallas: portada con foto, menú «Tu recorrido», ayuda de navegación,
 * una pantalla de apertura por tema, las pantallas del tema y un cierre. Abajo,
 * pestañas de tema (T1, T2…), «Pantalla N de M» y los botones Atrás, Menú y
 * Siguiente; a los lados, flechas.
 *
 * Las pantallas se derivan de los bloques de cada lección: un título abre
 * pantalla, cada interacción ocupa la suya y la prosa se reparte para que
 * ninguna pantalla pida desplazarse. Así el autor no mantiene dos guiones.
 *
 * La escena se dibuja a 1280×720 y se escala al marco que haya —el portátil,
 * el proyector, el iframe del LMS—; en un teléfono vertical pasa a una columna.
 */
import { fontLinks } from './fonts.js'
import { coverMedia, plural } from './common.js'
import type { LbBlock, LbContent, LbLesson } from './blocks.js'
import type { LbDirectives } from './directives.js'
import {
  ICON,
  blocksCss,
  cleanTitle,
  brandVars,
  escapeHtml,
  inline,
  mediaTag,
  prose,
  renderBlock,
  widgetsScript,
  type LbRenderMeta,
  type LbRenderMode,
} from './render-ova.js'

// ── De bloques a pantallas ───────────────────────────────────────────────────

/** Interacciones: una por pantalla, como mucho. */
const INTERACTIVE = new Set(['accordion', 'tabs', 'process', 'timeline', 'flashcards', 'sorting', 'check', 'table', 'video', 'carousel', 'hotspots', 'scenario', 'reveal', 'truefalse', 'compare', 'audio', 'embed', 'gallery'])

/**
 * Alto útil del cuerpo de una pantalla, en px de la escena de 1280×720: lo que
 * queda entre el título y el pie. Las pantallas se llenan hasta aquí.
 */
const BUDGET = 470

export type LbSlide = {
  /** Lección a la que pertenece (null para portada, menú, ayuda y cierre). */
  lesson: number | null
  kind: 'cover' | 'menu' | 'help' | 'intro' | 'opener' | 'content' | 'statement' | 'closing'
  title: string
  blocks: LbBlock[]
  /** Imagen que acompaña la pantalla a un lado. */
  media?: { url: string; alt?: string }
  /** Poca prosa y nada más: se compone centrada, como pantalla de foco. */
  sparse?: boolean
  /** Texto e instrucción a la izquierda, el interactivo a la derecha, en mitades iguales. */
  split?: boolean
  /** Tratamiento de la foto (se alternan para que el recorrido no repita el mismo recorte). */
  photo?: number
}

/** Interactivos que se leen bien en media pantalla junto a su texto. */
const HALF = new Set(['tabs', 'accordion', 'flashcards', 'check', 'timeline', 'video'])

/**
 * Mitades simétricas: si una pantalla trae prosa y un solo interactivo que
 * caben cada uno en media pantalla, el texto con su instrucción va a la
 * izquierda y el interactivo a la derecha, como en los OVA producidos.
 */
function halves(slide: LbSlide): boolean {
  if (slide.media || slide.kind !== 'content') return false
  const side = slide.blocks.filter((block) => INTERACTIVE.has(block.type))
  const copy = slide.blocks.filter((block) => !INTERACTIVE.has(block.type))
  if (side.length !== 1 || !copy.length || !HALF.has(side[0].type)) return false
  if (side[0].type === 'flashcards' && (side[0].items || []).length > 4) return false
  const copyHeight = copy.reduce((sum, block) => sum + blockHeight(block), 0) * 2.05
  const sideHeight = blockHeight(side[0]) * (side[0].type === 'flashcards' ? 1.2 : 1.7)
  return copyHeight <= BUDGET && sideHeight <= BUDGET + 40
}

/** Líneas que ocupa un texto en una columna de `width` caracteres. */
const lines = (text: string | undefined, width: number) => Math.max(1, Math.ceil(String(text || '').length / width))

/**
 * Alto estimado de un bloque en la escena, con la columna completa (≈125
 * caracteres por línea). Un acordeón cerrado ocupa sus filas; unas pestañas,
 * la más larga; una pregunta, su enunciado y sus opciones.
 */
function blockHeight(block: LbBlock): number {
  const list = block.items || []
  const longest = list.reduce((max, item) => Math.max(max, (item.description || '').length), 0)
  switch (block.type) {
    case 'heading': return 44
    case 'paragraph':
      return String(block.text || '').split(/\n{2,}/).reduce((sum, p) => sum + lines(p, 125) * 29 + 17, 0)
    case 'list': return list.reduce((sum, item) => sum + lines(item.title, 112) * 29 + 10, 16)
    case 'note': return lines(block.text, 108) * 28 + 74
    case 'accordion': return list.reduce((sum, item) => sum + lines(item.title, 95) * 24 + 36, 16)
    case 'tabs': return 60 + lines('x'.repeat(longest), 112) * 29 + 60
    case 'process': return 150 + lines('x'.repeat(longest), 105) * 29
    case 'timeline': return list.reduce((sum, item) => sum + 56 + lines(item.description, 110) * 29, 0)
    case 'flashcards': return Math.ceil(list.length / 4) * 186
    case 'check': return 150 + lines(block.text, 80) * 28 + list.reduce((sum, item) => sum + lines(item.title, 88) * 26 + 32, 0)
    case 'sorting': return 400
    case 'table':
      // Dos columnas: la primera, un tercio del ancho; la segunda, el resto.
      return 54 + list.reduce((sum, item) => sum + Math.max(lines(item.title, 40), lines(item.description, 80)) * 24 + 30, 0)
    case 'video': return 450
    default: return lines(block.text, 120) * 29 + 20
  }
}

const hasInteraction = (slide: LbSlide) => slide.blocks.some((block) => INTERACTIVE.has(block.type))

/** Reparte los bloques de una lección en pantallas. */
export function lessonSlides(lesson: LbLesson, index: number): LbSlide[] {
  const slides: LbSlide[] = []
  let title = lesson.title
  let current: LbSlide | null = null
  const open = (): LbSlide => {
    const slide: LbSlide = { lesson: index, kind: 'content', title, blocks: [] }
    slides.push(slide)
    current = slide
    return slide
  }
  // Con imagen al lado, el texto va en algo más de media columna: crece.
  const used = (slide: LbSlide) =>
    slide.blocks.reduce((sum, block) => sum + blockHeight(block), 0) * (slide.media ? 1.85 : 1)

  /**
   * Lo que anuncia a la interacción que llega —un subtítulo, una entrada
   * corta— se va con ella a su pantalla en lugar de quedarse colgando.
   */
  const takeLead = (from: LbSlide): LbBlock[] => {
    const lead: LbBlock[] = []
    const tail = from.blocks[from.blocks.length - 1]
    const before = from.blocks[from.blocks.length - 2]
    if (tail?.type === 'paragraph' && blockHeight(tail) < 110 && (before?.type === 'heading' || from.blocks.length === 1)) {
      lead.unshift(from.blocks.pop() as LbBlock)
    }
    const head = from.blocks[from.blocks.length - 1]
    if (head?.type === 'heading') lead.unshift(from.blocks.pop() as LbBlock)
    return lead
  }
  const drop = (slide: LbSlide) => {
    if (!slide.blocks.length && !slide.media) slides.splice(slides.indexOf(slide), 1)
  }

  for (const block of lesson.blocks) {
    const at = current as LbSlide | null
    if (block.type === 'continue' || block.type === 'divider') {
      current = null
      continue
    }
    if (block.type === 'heading' && block.variant !== 'h3') {
      title = String(block.text || lesson.title)
      current = null
      continue
    }
    if (block.type === 'statement' || block.type === 'quote') {
      slides.push({ lesson: index, kind: 'statement', title, blocks: [block] })
      current = null
      continue
    }
    if (block.type === 'image' && block.media?.url) {
      // Una imagen se queda junto a la prosa de su pantalla, a un lado.
      const host = at && !at.media && !hasInteraction(at) && used(at) * 1.85 < BUDGET ? at : open()
      host.media = block.media
      if (block.variant === 'aside' && block.text) host.blocks.push({ id: block.id, type: 'paragraph', text: block.text })
      continue
    }
    const size = blockHeight(block) * (at?.media ? 1.85 : 1)
    if (INTERACTIVE.has(block.type)) {
      const fits = at && !at.media && !hasInteraction(at) && block.type !== 'check' && used(at) + size <= BUDGET
      if (fits) {
        at.blocks.push(block)
      } else if (block.type === 'table' && blockHeight(block) > BUDGET) {
        // Una tabla más alta que una pantalla sigue en la siguiente, con su encabezado.
        const rows = block.items || []
        let part: typeof rows = []
        const parts: Array<typeof rows> = []
        for (const row of rows) {
          if (part.length && blockHeight({ ...block, items: [...part, row] }) > BUDGET - 40) {
            parts.push(part)
            part = []
          }
          part.push(row)
        }
        if (part.length) parts.push(part)
        parts.forEach((items, k) => open().blocks.push({ ...block, id: `${block.id}~${k}`, items }))
      } else {
        const lead = at ? takeLead(at) : []
        const leadHeight = lead.reduce((sum, item) => sum + blockHeight(item), 0)
        // La entrada solo viaja si cabe con la interacción; si no, se queda.
        if (at && lead.length && leadHeight + size > BUDGET) at.blocks.push(...lead.splice(0))
        if (at) drop(at)
        const slide = open()
        slide.blocks.push(...lead, block)
      }
      // Una pregunta cierra su pantalla: lo que sigue es otra cosa.
      if (block.type === 'check') current = null
      continue
    }
    // Prosa: entra en la pantalla abierta si cabe; si no, abre otra.
    const target = at && used(at) + size <= BUDGET ? at : null
    if (block.type === 'paragraph' && blockHeight(block) > BUDGET * 0.85) {
      // Un párrafo más largo que una pantalla se parte por sus párrafos.
      let slide = target || open()
      let chunk: string[] = []
      const flush = () => {
        if (!chunk.length) return
        slide.blocks.push({ id: `${block.id}~${slide.blocks.length}`, type: 'paragraph', text: chunk.join('\n\n') })
        chunk = []
      }
      for (const part of String(block.text || '').split(/\n{2,}/)) {
        const next = blockHeight({ id: '', type: 'paragraph', text: [...chunk, part].join('\n\n') })
        if (chunk.length && used(slide) + next * (slide.media ? 1.85 : 1) > BUDGET) {
          flush()
          slide = open()
        }
        chunk.push(part)
      }
      flush()
      continue
    }
    // Un subtítulo que no cabe con nada debajo empieza pantalla nueva.
    const host = target && !(block.type === 'heading' && used(target) + size + 110 > BUDGET) ? target : open()
    host.blocks.push(block)
  }
  const kept = slides.filter((slide) => slide.blocks.length || slide.media)
  for (const slide of kept) {
    if (!slide.media && !hasInteraction(slide) && used(slide) < BUDGET * 0.4) slide.sparse = true
    if (halves(slide)) slide.split = true
  }
  return kept
}

export function deckSlides(content: LbContent): LbSlide[] {
  const lessons = content.lessons || []
  const cover = content.cover || {}
  const deck: LbSlide[] = [
    { lesson: null, kind: 'cover', title: cover.title || '', blocks: [] },
    { lesson: null, kind: 'menu', title: 'Tu recorrido por la unidad', blocks: [] },
    { lesson: null, kind: 'help', title: 'Así se recorre esta unidad', blocks: [] },
  ]
  if (cover.summary || (cover.outcomes || []).length) deck.push({ lesson: null, kind: 'intro', title: 'Antes de empezar', blocks: [] })
  lessons.forEach((lesson, i) => {
    deck.push({ lesson: i, kind: 'opener', title: lesson.title, blocks: [] })
    deck.push(...lessonSlides(lesson, i))
  })
  deck.push({ lesson: null, kind: 'closing', title: 'Terminaste el recorrido', blocks: [] })
  let photo = 0
  for (const slide of deck) if (slide.media) slide.photo = photo++
  return deck
}

// ── Estilo ───────────────────────────────────────────────────────────────────

function slidesCss(): string {
  return `
html,body{height:100%;overflow:hidden;background:#0c1222}
body{font-size:17px}
.sl-viewport{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at 30% 20%,color-mix(in srgb,var(--lb-accent-dark) 55%,#0c1222),#0c1222 70%)}
.sl-stage{position:relative;width:1280px;height:720px;flex:none;transform-origin:center center;background:#fff;border-radius:6px;overflow:hidden;box-shadow:0 30px 80px -20px rgba(0,0,0,.6);display:flex;flex-direction:column}

/* Barra superior */
.sl-top{flex:none;height:64px;display:flex;align-items:center;gap:16px;padding:0 34px 0 54px;position:relative;z-index:5}
.sl-top::before{content:"";position:absolute;left:34px;top:18px;bottom:18px;width:4px;border-radius:4px;background:var(--lb-hl)}
.sl-stage.is-cover .sl-top::before,.sl-stage.is-cover .sl-crumb{opacity:0}
.sl-crumb{flex:1;min-width:0;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--lb-accent-dark);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-help{flex:none;width:36px;height:36px;border-radius:999px;border:2px solid var(--lb-accent);background:#fff;color:var(--lb-accent-dark);display:grid;place-items:center;cursor:pointer;transition:all .2s}
.sl-help:hover{background:var(--lb-accent-ink);color:#fff}
.sl-logo{flex:none;max-height:40px;max-width:180px;width:auto}
.sl-client{flex:none;font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--lb-muted)}

/* Pantallas */
.sl-screens{position:relative;flex:1;min-height:0}
.sl-screen{position:absolute;inset:0;display:none;padding:6px 96px 0;overflow:hidden}
.sl-screen.is-active{display:block;animation:sl-in .38s cubic-bezier(.2,.7,.2,1)}
.sl-screen.is-back{animation-name:sl-in-back}
@keyframes sl-in{from{opacity:0;transform:translateX(28px)}to{opacity:1;transform:none}}
@keyframes sl-in-back{from{opacity:0;transform:translateX(-28px)}to{opacity:1;transform:none}}
.sl-title{font-size:34px;font-weight:800;color:var(--lb-text);margin:4px 0 18px;max-width:1000px;line-height:1.15}
.sl-body{position:absolute;left:96px;right:96px;top:72px;bottom:12px;overflow-y:auto;overflow-x:hidden;padding-right:6px;font-size:17px;scrollbar-width:thin}
.sl-body .lb-block{margin:0 0 16px}
.sl-body .lb-prose{font-size:17.5px;line-height:1.66}
.sl-body .lb-h3{font-size:20px;margin-top:4px}
.sl-body .lb-note{padding:16px 18px}
.sl-body .lb-check{padding:18px 24px 16px}
.sl-body .lb-check__foot{margin-top:12px}
.sl-body .lb-options{gap:7px}
.sl-body .lb-check__prompt{margin:8px 0 14px;font-size:19px}
.sl-body .lb-option{padding:9px 14px;font-size:15.5px;line-height:1.45}
.sl-body .lb-cards{grid-template-columns:repeat(auto-fill,minmax(230px,1fr))}
.sl-body .lb-card{min-height:170px}
.sl-body .lb-accordion__item summary{padding:15px 4px}
.sl-body .lb-tabs__panel{padding:20px 24px}
.sl-body .lb-table td:first-child{width:auto}
.sl-body .lb-table th,.sl-body .lb-table td{padding:11px 16px;font-size:15px;line-height:1.45}
.sl-body .lb-video iframe,.sl-body .lb-video video{max-height:430px}
.sl-split{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:44px;align-items:start;height:100%}
.sl-split .sl-copy{min-width:0;overflow-y:auto;max-height:100%;padding-right:6px}
.sl-photo{position:relative;padding:14px 14px 0 0}
.sl-photo::before{content:"";position:absolute;right:0;top:0;width:62%;height:70%;border-radius:calc(var(--lb-radius) + 6px);background:var(--lb-hl)}
.sl-photo img{position:relative;width:100%;aspect-ratio:4/3.3;object-fit:cover;border-radius:calc(var(--lb-radius) + 6px);box-shadow:0 18px 40px -18px rgba(15,23,42,.45)}
.sl-photo figcaption{position:relative;font-size:12px;color:var(--lb-muted);margin-top:8px}
/* Tratamientos alternados: bloque de color desplazado, foto pegada con cinta y marco de línea. */
.sl-photo--1{padding:18px 6px 0}
.sl-photo--1::before{left:50%;right:auto;top:4px;width:132px;height:34px;transform:translateX(-50%) rotate(-3deg);border-radius:3px;background:color-mix(in srgb,var(--lb-hl) 70%,transparent);z-index:2}
.sl-photo--1 img{border-radius:4px;border:10px solid #fff;transform:rotate(1.2deg);box-shadow:0 22px 44px -20px rgba(15,23,42,.5)}
.sl-photo--2{padding:0 18px 18px 0}
.sl-photo--2::before{left:18px;right:0;top:18px;width:auto;height:auto;bottom:0;background:none;border:3px solid var(--lb-accent)}
.sl-split--half{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:48px;align-items:center}
.sl-split--half .sl-copy,.sl-split--half .sl-int{min-width:0;max-height:100%;overflow-y:auto;padding-right:6px;scrollbar-width:thin}
.sl-split--half .sl-int .lb-block:last-child,.sl-split--half .sl-copy .lb-block:last-child{margin-bottom:0}
.sl-split--half .lb-cards{grid-template-columns:repeat(2,minmax(0,1fr))}

/* Pantalla de foco: poca prosa, centrada y más grande */
.sl-screen--sparse .sl-body{display:flex;flex-direction:column;justify-content:center;padding-bottom:40px}
.sl-screen--sparse .sl-body>.lb-block{max-width:900px;width:100%;margin-left:auto;margin-right:auto}
.sl-screen--sparse .lb-prose{font-size:21px;line-height:1.6}
.sl-screen--sparse .lb-note{padding:28px 32px;gap:22px;box-shadow:0 18px 40px -26px rgba(15,23,42,.35)}
.sl-screen--sparse .lb-note .lb-prose{font-size:19.5px}
.sl-screen--sparse .lb-note__icon{width:54px;height:54px}
.sl-screen--sparse .lb-list{font-size:19px;gap:14px}

/* Portada */
.sl-screen--cover{padding:0}
.sl-cover{position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);background:#fff}
.sl-cover__text{position:relative;z-index:2;display:flex;flex-direction:column;justify-content:center;padding:0 40px 40px 96px}
.sl-cover__text::before{content:"";position:absolute;left:62px;top:28%;height:44%;width:6px;border-radius:6px;background:var(--lb-hl)}
.sl-cover__kicker{font-size:13px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:var(--lb-accent-ink)}
.sl-cover h1{font-size:50px;font-weight:800;line-height:1.08;color:var(--lb-text);margin:16px 0 0}
.sl-cover__sub{font-size:20px;color:var(--lb-muted);margin:18px 0 0;max-width:520px;line-height:1.5}
.sl-start{align-self:flex-start;margin-top:36px;display:inline-flex;align-items:center;gap:12px;border:0;cursor:pointer;background:var(--lb-hl);color:var(--lb-on-hl);border-radius:999px;padding:17px 36px;font-family:var(--lb-heading);font-weight:800;font-size:15px;letter-spacing:.12em;text-transform:uppercase;box-shadow:0 14px 30px -14px color-mix(in srgb,var(--lb-hl) 90%,#000);transition:transform .2s}
.sl-start:hover{transform:translateY(-2px)}
.sl-cover__art{position:relative;overflow:hidden;background:linear-gradient(150deg,var(--lb-accent),var(--lb-accent-dark));clip-path:polygon(16% 0,100% 0,100% 100%,0 100%)}
.sl-cover__art img{width:100%;height:100%;object-fit:cover}
.sl-cover__art::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,color-mix(in srgb,var(--lb-accent-dark) 45%,transparent),transparent 50%)}
.sl-cover__art.is-empty::before{content:"";position:absolute;width:70%;aspect-ratio:1;border-radius:999px;right:-10%;top:-10%;background:rgba(255,255,255,.1)}
.sl-cover__badge{position:absolute;left:96px;bottom:38px;z-index:3;display:flex;gap:10px;font-size:13px;color:var(--lb-muted)}
.sl-cover__badge b{color:var(--lb-text)}

/* Menú */
.sl-lead{font-size:18px;color:var(--lb-muted);margin:-8px 0 22px;max-width:900px}
.sl-menu{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.sl-menu__item{display:flex;align-items:center;gap:16px;text-align:left;border:1.5px solid var(--lb-line);background:#fff;border-radius:calc(var(--lb-radius) + 4px);padding:16px 18px;cursor:pointer;transition:all .2s;min-height:78px}
.sl-menu__item:hover{border-color:var(--lb-accent);box-shadow:0 12px 26px -16px rgba(15,23,42,.35);transform:translateY(-1px)}
.sl-menu__n{flex:none;width:46px;height:46px;border-radius:14px;display:grid;place-items:center;background:var(--lb-tint-2);color:var(--lb-accent-dark);font-family:var(--lb-heading);font-weight:800;font-size:15px}
.sl-menu__t{flex:1;min-width:0;font-family:var(--lb-heading);font-weight:700;font-size:16px;line-height:1.3;color:var(--lb-text)}
.sl-menu__t small{display:block;font-family:var(--lb-body);font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--lb-muted);margin-bottom:3px}
.sl-menu__s{flex:none;display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--lb-muted)}
.sl-menu__s .lb-status{width:22px;height:22px}
.sl-menu--dense{grid-template-columns:repeat(3,1fr);gap:10px}
.sl-menu--dense .sl-menu__item{min-height:64px;padding:10px 12px;gap:12px}
.sl-menu--dense .sl-menu__n{width:38px;height:38px;border-radius:11px;font-size:13px}
.sl-menu--dense .sl-menu__t{font-size:14px}
.sl-menu--dense .sl-menu__state{display:none}
.sl-menu__item.is-done{border-color:color-mix(in srgb,var(--lb-accent) 40%,#fff);background:var(--lb-tint)}
.sl-menu__item.is-done .sl-menu__n{background:var(--lb-accent-ink);color:#fff}
.sl-menu__item.is-done .sl-menu__s{color:var(--lb-accent-dark)}

/* Ayuda */
.sl-help-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.sl-help-card{border-radius:calc(var(--lb-radius) + 4px);background:var(--lb-soft);padding:20px 20px 18px;border:1px solid var(--lb-line)}
.sl-help-card__head{display:flex;align-items:center;gap:12px;margin-bottom:10px}
.sl-help-card__icon{flex:none;width:44px;height:44px;border-radius:999px;display:grid;place-items:center;background:var(--lb-accent-ink);color:#fff;font-weight:800;font-size:14px}
.sl-help-card h3{font-size:16px;font-weight:800}
.sl-help-card p{margin:0;font-size:14.5px;line-height:1.5;color:var(--lb-muted)}
.sl-help-note{margin-top:16px;border-radius:calc(var(--lb-radius) + 4px);padding:13px 18px;font-size:14px;background:var(--lb-tint);color:var(--lb-accent-dark);font-weight:600}

/* Presentación de la unidad */
.sl-intro{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:40px;align-items:start}
.sl-outcomes{background:linear-gradient(150deg,var(--lb-accent-dark),var(--lb-accent-ink));color:#fff;border-radius:calc(var(--lb-radius) + 6px);padding:26px 28px}
.sl-outcomes h3{font-size:12px;letter-spacing:.18em;text-transform:uppercase;margin-bottom:14px;color:var(--lb-hl-on-dark)}
.sl-outcomes ul{list-style:none;margin:0;padding:0;display:grid;gap:12px;font-size:15.5px;line-height:1.45}
.sl-outcomes li{display:flex;gap:10px}
.sl-outcomes li .lb-i{color:var(--lb-hl-on-dark);margin-top:2px}

/* Apertura de tema */
.sl-screen--opener{padding:0}
.sl-opener{position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr);background:linear-gradient(140deg,var(--lb-accent-dark),var(--lb-accent-ink));color:#fff;overflow:hidden}
.sl-opener::before{content:"";position:absolute;left:-120px;bottom:-200px;width:520px;height:520px;border-radius:999px;background:rgba(255,255,255,.06)}
.sl-opener__text{position:relative;display:flex;flex-direction:column;justify-content:center;padding:0 40px 30px 96px}
.sl-opener__n{font-family:var(--lb-heading);font-size:150px;font-weight:200;line-height:.9;color:var(--lb-hl-on-dark);letter-spacing:-.04em}
.sl-opener__k{font-size:13px;font-weight:800;letter-spacing:.22em;text-transform:uppercase;margin-top:18px}
.sl-opener h2{font-size:44px;font-weight:800;line-height:1.12;margin-top:10px}
.sl-opener__count{margin-top:22px;font-size:14px}
.sl-opener__art{position:relative;margin:56px 56px 56px 0;border-radius:24px 24px 120px 24px;overflow:hidden;background:rgba(255,255,255,.08)}
.sl-opener__art img{width:100%;height:100%;object-fit:cover}
.sl-opener__art.is-empty{background:none;display:grid;place-items:center}
.sl-opener__art.is-empty::before{content:"";width:220px;height:220px;border-radius:999px;border:18px solid rgba(255,255,255,.12)}

/* Frase destacada */
.sl-statement{position:absolute;inset:10px 96px 20px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center}
.sl-statement .lb-statement,.sl-statement .lb-quote{font-size:34px;max-width:980px}
.sl-statement .lb-statement--c{font-size:30px;padding:46px 54px}
.sl-statement .lb-quote{font-size:28px;text-align:left}

/* Cierre */
.sl-closing{position:absolute;inset:0 96px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center}
.sl-closing__badge{width:96px;height:96px;border-radius:999px;background:var(--lb-accent-ink);color:#fff;display:grid;place-items:center;box-shadow:0 0 0 14px var(--lb-tint-2)}
.sl-closing__badge .lb-i{width:46px;height:46px;stroke-width:2.6}
.sl-closing h2{font-size:42px;font-weight:800;margin-top:34px}
.sl-closing p{font-size:19px;color:var(--lb-muted);max-width:720px;margin:14px 0 0}
.sl-closing__stats{display:flex;gap:18px;margin-top:28px}
.sl-closing__stat{border-radius:16px;background:var(--lb-soft);padding:14px 22px;min-width:150px}
.sl-closing__stat b{display:block;font-family:var(--lb-heading);font-size:28px;color:var(--lb-accent-dark)}
.sl-closing__actions{display:flex;gap:12px;margin-top:26px}
.sl-closing__stat span{font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--lb-muted)}

/* Pie */
.sl-foot{flex:none;height:76px;display:flex;align-items:center;gap:18px;padding:0 34px 0 54px;border-top:1px solid var(--lb-line);position:relative;background:#fff;z-index:5}
.sl-progress{position:absolute;left:0;right:0;top:-1px;height:3px;background:transparent}
.sl-progress span{display:block;height:100%;width:0;background:var(--lb-stripe);transition:width .35s ease}
.sl-count{flex:none;font-size:13px;font-weight:700;color:var(--lb-muted);min-width:136px}
.sl-count b{color:var(--lb-text)}
.sl-topics{display:flex;gap:6px;flex-wrap:wrap}
.sl-topic{min-width:42px;height:30px;padding:0 10px;border-radius:9px;border:1.5px solid var(--lb-line);background:#fff;color:var(--lb-muted);font-weight:800;font-size:12.5px;cursor:pointer;transition:all .2s}
.sl-topic:hover{border-color:var(--lb-accent);color:var(--lb-accent-dark)}
.sl-topic.is-done{background:var(--lb-tint);border-color:color-mix(in srgb,var(--lb-accent) 35%,#fff);color:var(--lb-accent-dark)}
.sl-topic.is-active{background:var(--lb-accent-ink);border-color:var(--lb-accent-ink);color:#fff}
.sl-actions{margin-left:auto;display:flex;gap:10px}
.sl-btn{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 20px;border-radius:999px;border:1.5px solid var(--lb-line);background:#fff;color:var(--lb-text);font-weight:800;font-size:14px;cursor:pointer;transition:all .2s}
.sl-btn:hover{border-color:var(--lb-accent);color:var(--lb-accent-dark)}
.sl-btn--primary{background:var(--lb-accent-ink);border-color:var(--lb-accent-ink);color:#fff;padding:0 26px}
.sl-btn--primary:hover{background:var(--lb-accent-dark);color:#fff}
.sl-btn[disabled]{opacity:.4;cursor:not-allowed}
.sl-btn[hidden]{display:none}
.sl-arrow{position:absolute;top:50%;transform:translateY(-50%);z-index:6;width:52px;height:52px;border-radius:999px;border:0;background:#fff;color:var(--lb-accent-dark);display:grid;place-items:center;cursor:pointer;box-shadow:0 8px 22px -8px rgba(15,23,42,.35);transition:all .2s}
.sl-arrow:hover{background:var(--lb-accent-ink);color:#fff}
.sl-arrow[disabled]{opacity:0;pointer-events:none}
.sl-arrow--prev{left:22px}
.sl-arrow--next{right:22px}
.sl-arrow .lb-i{width:24px;height:24px}
.sl-legal{flex:none;padding:7px 34px;font-size:10.5px;line-height:1.35;color:#fff;background:var(--lb-accent-dark);text-align:center}
.sl-lock{display:none;font-size:12.5px;font-weight:700;color:#b45309}
.sl-lock.is-on{display:inline}

/* Teléfono vertical: una columna que se desplaza */
.is-fluid html,.is-fluid body{overflow:auto;height:auto}
html.is-fluid,html.is-fluid body{overflow:auto;height:auto}
.is-fluid .sl-viewport{position:static;display:block;background:#fff}
.is-fluid .sl-stage{width:100%;height:auto;min-height:100vh;transform:none !important;border-radius:0;box-shadow:none}
.is-fluid .sl-top{padding:0 16px 0 30px;height:56px}
.is-fluid .sl-top::before{left:16px}
.is-fluid .sl-client{display:none}
.is-fluid .sl-screens{flex:1}
.is-fluid .sl-screen{position:static;padding:4px 18px 26px}
.is-fluid .sl-body{position:static;overflow:visible;padding:0}
.is-fluid .sl-title{font-size:26px}
.is-fluid .sl-split,.is-fluid .sl-intro,.is-fluid .sl-cover,.is-fluid .sl-opener{grid-template-columns:minmax(0,1fr)}
.is-fluid .sl-split .sl-copy,.is-fluid .sl-split .sl-int{max-height:none;overflow:visible}
.is-fluid .sl-cover,.is-fluid .sl-opener{position:static}
.is-fluid .sl-cover__art{height:240px;clip-path:none;order:-1}
.is-fluid .sl-cover__text{padding:28px 22px 40px 40px}
.is-fluid .sl-cover__text::before{left:20px}
.is-fluid .sl-cover h1{font-size:34px}
.is-fluid .sl-cover__badge{position:static;padding:0 22px 20px}
.is-fluid .sl-opener__text{padding:40px 22px}
.is-fluid .sl-opener__n{font-size:96px}
.is-fluid .sl-opener h2{font-size:30px}
.is-fluid .sl-opener__art{display:none}
.is-fluid .sl-menu,.is-fluid .sl-help-grid{grid-template-columns:minmax(0,1fr)}
.is-fluid .sl-statement,.is-fluid .sl-closing{position:static;padding:40px 0}
.is-fluid .sl-statement .lb-statement,.is-fluid .sl-statement .lb-quote{font-size:24px}
.is-fluid .sl-arrow{display:none}
.is-fluid .sl-foot{position:sticky;bottom:0;height:auto;flex-wrap:wrap;padding:10px 14px;gap:10px}
.is-fluid .sl-topics{order:3;width:100%}
.is-fluid .sl-count{min-width:0}
.is-fluid .sl-btn{height:40px;padding:0 14px}
@media print{
  html,body{overflow:visible;height:auto}
  .sl-viewport{position:static;display:block}
  .sl-stage{transform:none !important;box-shadow:none}
  .sl-screen{display:block !important;position:relative;height:580px;page-break-after:always}
  .sl-foot,.sl-arrow,.sl-help{display:none}
}
`
}

// ── Pantallas ────────────────────────────────────────────────────────────────

function blocksHtml(blocks: LbBlock[]): string {
  return blocks
    .map((block, j) => {
      const inner = renderBlock(block, j)
      return inner ? `<div class="lb-block" data-lb-anchor="block:${escapeHtml(String(block.id || '').replace(/~\d+$/, ''))}">${inner}</div>` : ''
    })
    .join('')
}

function lessonImage(lesson: LbLesson | undefined) {
  return lesson?.blocks.find((block) => block.type === 'image' && block.media?.url)?.media
}

function slideHtml(slide: LbSlide, n: number, ctx: {
  content: LbContent
  meta: LbRenderMeta
  label: string
  slides: LbSlide[]
}): string {
  const { content, meta, label } = ctx
  const cover = content.cover || {}
  const lessons = content.lessons || []
  const attrs = `data-screen="${n}" data-kind="${slide.kind}"${slide.lesson !== null ? ` data-lesson="${slide.lesson}"` : ''}`
  const anchor = slide.lesson !== null ? ` data-lb-anchor="lesson:${escapeHtml(lessons[slide.lesson].id)}"` : slide.kind === 'cover' ? ' data-lb-anchor="cover"' : ''

  switch (slide.kind) {
    case 'cover':
      return `<section class="sl-screen sl-screen--cover" ${attrs}${anchor} aria-label="Portada">
        <div class="sl-cover">
          <div class="sl-cover__text">
            ${cover.kicker || meta.course ? `<div class="sl-cover__kicker">${inline(cover.kicker || meta.course)}</div>` : ''}
            <h1>${inline(cover.title || meta.title)}</h1>
            ${cover.subtitle || meta.subtitle ? `<p class="sl-cover__sub">${inline(cover.subtitle || meta.subtitle)}</p>` : ''}
            <button type="button" class="sl-start" data-next>Iniciar ${ICON.right}</button>
          </div>
          <div class="sl-cover__art${coverMedia(cover) ? '' : ' is-empty'}">${mediaTag(coverMedia(cover))}</div>
        </div>
        ${lessons.length ? `<div class="sl-cover__badge"><span><b>${lessons.length}</b> ${escapeHtml(plural(label, lessons.length).toLowerCase())}</span><span>·</span><span><b>${ctx.slides.length}</b> pantallas</span></div>` : ''}
      </section>`

    case 'menu':
      return `<section class="sl-screen" ${attrs} aria-label="Menú">
        <h2 class="sl-title">${escapeHtml(slide.title)}</h2>
        <div class="sl-body">
          <p class="sl-lead">Sigue el orden propuesto o elige una sección. Cada una se marca como «Consultado» cuando la visitas.</p>
          <div class="sl-menu${lessons.length > 8 ? ' sl-menu--dense' : ''}">${lessons
            .map(
              (lesson, i) => `<button type="button" class="sl-menu__item" data-topic="${i}">
                <span class="sl-menu__n">T${i + 1}</span>
                <span class="sl-menu__t"><small>${escapeHtml(label)} ${i + 1}</small>${inline(cleanTitle(lesson.title, label))}</span>
                <span class="sl-menu__s"><span class="sl-menu__state">Pendiente</span><span class="lb-status">${ICON.check}</span></span>
              </button>`
            )
            .join('')}</div>
        </div>
      </section>`

    case 'help': {
      const cards: Array<[string, string, string]> = [
        ['←→', 'Avanza y retrocede', 'Usa las flechas laterales, las teclas ← → o desliza el dedo en tu celular.'],
        ['T1', 'Salta entre temas', 'Las pestañas inferiores te llevan al inicio de cada tema. La resaltada es la actual.'],
        ['+', 'Toca lo interactivo', 'Los botones + abren información, las tarjetas se giran y los pasos se recorren en orden.'],
        ['✓', 'Comprueba lo aprendido', 'Las preguntas te dicen al instante si acertaste y por qué.'],
        ['≡', 'Vuelve al menú', 'El botón «Menú» te lleva al recorrido completo, con lo que ya consultaste.'],
        ['?', 'Vuelve a esta ayuda', 'El botón «?» de la barra superior abre esta pantalla en cualquier momento.'],
      ]
      return `<section class="sl-screen" ${attrs} aria-label="Ayuda">
        <h2 class="sl-title">${escapeHtml(slide.title)}</h2>
        <div class="sl-body">
          <div class="sl-help-grid">${cards
            .map(
              ([icon, title, text], i) => `<div class="sl-help-card"><div class="sl-help-card__head"><span class="sl-help-card__icon">${escapeHtml(icon)}</span><h3>${i + 1} · ${escapeHtml(title)}</h3></div><p>${escapeHtml(text)}</p></div>`
            )
            .join('')}</div>
          <div class="sl-help-note">Tu avance se guarda automáticamente.</div>
        </div>
      </section>`
    }

    case 'intro': {
      const outcomes = cover.outcomes || []
      return `<section class="sl-screen" ${attrs} data-lb-anchor="cover" aria-label="Presentación">
        <h2 class="sl-title">${escapeHtml(slide.title)}</h2>
        <div class="sl-body">
          <div class="sl-intro">
            <div class="lb-prose">${prose(cover.summary)}</div>
            ${outcomes.length ? `<div class="sl-outcomes"><h3>Lo que lograrás</h3><ul>${outcomes.map((o) => `<li>${ICON.check}<span>${inline(o)}</span></li>`).join('')}</ul></div>` : ''}
          </div>
        </div>
      </section>`
    }

    case 'opener': {
      const lesson = lessons[slide.lesson as number]
      const image = lessonImage(lesson)
      const count = ctx.slides.filter((s) => s.lesson === slide.lesson && s.kind !== 'opener').length
      return `<section class="sl-screen sl-screen--opener" ${attrs}${anchor} aria-label="${escapeHtml(label)} ${(slide.lesson as number) + 1}">
        <div class="sl-opener">
          <div class="sl-opener__text">
            <div class="sl-opener__n">${String((slide.lesson as number) + 1).padStart(2, '0')}</div>
            <div class="sl-opener__k">${escapeHtml(label)} ${(slide.lesson as number) + 1} de ${lessons.length}</div>
            <h2>${inline(cleanTitle(lesson.title, label))}</h2>
            <div class="sl-opener__count">${count} ${count === 1 ? 'pantalla' : 'pantallas'}</div>
          </div>
          <div class="sl-opener__art${image ? '' : ' is-empty'}">${mediaTag(image)}</div>
        </div>
      </section>`
    }

    case 'statement':
      return `<section class="sl-screen" ${attrs}${anchor}>
        <div class="sl-statement">${blocksHtml(slide.blocks)}</div>
      </section>`

    case 'closing':
      return `<section class="sl-screen" ${attrs} aria-label="Cierre">
        <div class="sl-closing">
          <div class="sl-closing__badge">${ICON.check}</div>
          <h2>¡Excelente trabajo!</h2>
          <p>Has finalizado la revisión de ${escapeHtml(cover.title || meta.title)}. Regresa al aula y continúa con el desarrollo de las actividades. Si quieres repasar, vuelve al menú y elige cualquier ${escapeHtml(label.toLowerCase())}.</p>
          <div class="sl-closing__stats">
            <div class="sl-closing__stat"><b class="sl-stat-seen">0</b><span>Pantallas vistas</span></div>
            <div class="sl-closing__stat"><b class="sl-stat-checks">0</b><span>Preguntas acertadas</span></div>
          </div>
          <div class="sl-closing__actions">
            <button type="button" class="sl-btn" data-go-menu>${ICON.menu} Volver al menú</button>
            <button type="button" class="sl-btn sl-btn--primary" data-go-start>Volver al inicio</button>
          </div>
        </div>
      </section>`

    default: {
      const body = slide.media
        ? `<div class="sl-split"><div class="sl-copy">${blocksHtml(slide.blocks)}</div><figure class="sl-photo sl-photo--${(slide.photo || 0) % 3}">${mediaTag(slide.media)}</figure></div>`
        : slide.split
          ? `<div class="sl-split sl-split--half"><div class="sl-copy">${blocksHtml(slide.blocks.filter((block) => !INTERACTIVE.has(block.type)))}</div><div class="sl-int">${blocksHtml(slide.blocks.filter((block) => INTERACTIVE.has(block.type)))}</div></div>`
          : blocksHtml(slide.blocks)
      return `<section class="sl-screen${slide.sparse ? ' sl-screen--sparse' : ''}" ${attrs}${anchor}>
        <h2 class="sl-title">${inline(cleanTitle(slide.title, label))}</h2>
        <div class="sl-body">${body}</div>
      </section>`
    }
  }
}

// ── Reproductor ──────────────────────────────────────────────────────────────

function slidesScript(mode: LbRenderMode, completion: LbDirectives['exports']['completion'], crumbs: string[]): string {
  const scorm = mode === 'scorm'
  return `
(function(){
  var root = document.documentElement;
  var stage = document.querySelector('.sl-stage');
  var screens = Array.prototype.slice.call(document.querySelectorAll('.sl-screen'));
  var topics = Array.prototype.slice.call(document.querySelectorAll('.sl-topic'));
  var menuItems = Array.prototype.slice.call(document.querySelectorAll('.sl-menu__item'));
  var prevBtns = document.querySelectorAll('[data-prev]');
  var nextBtns = document.querySelectorAll('[data-next]');
  var crumb = document.querySelector('.sl-crumb');
  var count = document.querySelector('.sl-count');
  var bar = document.querySelector('.sl-progress span');
  var lock = document.querySelector('.sl-lock');
  var crumbs = ${JSON.stringify(crumbs)};
  var visited = {}, passed = {}, current = 0, helpReturn = null, completed = false;
  var checksTotal = document.querySelectorAll('.lb-check').length;
  var MENU = screens.findIndex(function(s){ return s.getAttribute('data-kind') === 'menu'; });
  var HELP = screens.findIndex(function(s){ return s.getAttribute('data-kind') === 'help'; });

  function fit(){
    var fluid = window.innerWidth < 760 && window.innerHeight > window.innerWidth;
    root.classList.toggle('is-fluid', fluid);
    if (fluid) { stage.style.transform = ''; return; }
    var scale = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
    stage.style.transform = 'scale(' + scale + ')';
  }
  window.addEventListener('resize', fit);
  fit();

  function lessonOf(i){ var v = screens[i] && screens[i].getAttribute('data-lesson'); return v === null || v === undefined ? -1 : parseInt(v, 10); }

  function blocked(i){
    var req = screens[i].querySelectorAll('.lb-check[data-required="1"]');
    for (var k = 0; k < req.length; k++) if (req[k].getAttribute('data-passed') !== '1') return true;
    return false;
  }

  function maybeComplete(){
    if (completed) return;
    var rule = ${JSON.stringify(completion)};
    var ok = rule === 'immediate' ? true
      : rule === 'checks-passed' ? (checksTotal === 0 ? Object.keys(visited).length === screens.length : Object.keys(passed).length >= checksTotal)
      : Object.keys(visited).length === screens.length;
    if (!ok) return;
    completed = true;
    if (window.LBSCORM) window.LBSCORM.complete();
  }

  function refresh(){
    var lesson = lessonOf(current);
    var kind = screens[current].getAttribute('data-kind');
    if (crumb) crumb.textContent = crumbs[current] || '';
    stage.classList.toggle('is-cover', kind === 'cover');
    if (count) count.innerHTML = 'Pantalla <b>' + (current + 1) + '</b> de ' + screens.length;
    if (bar) bar.style.width = Math.round((current + 1) / screens.length * 100) + '%';
    topics.forEach(function(t, i){ t.classList.toggle('is-active', i === lesson); });
    var isBlocked = blocked(current);
    prevBtns.forEach(function(b){ b.disabled = current === 0; });
    nextBtns.forEach(function(b){ b.disabled = current >= screens.length - 1 || isBlocked; });
    if (lock) lock.classList.toggle('is-on', isBlocked);
    document.querySelectorAll('[data-go-menu]').forEach(function(b){ b.hidden = kind === 'cover' || kind === 'menu'; });
    var seen = document.querySelector('.sl-stat-seen'); if (seen) seen.textContent = Object.keys(visited).length + ' de ' + screens.length;
    var ok = document.querySelector('.sl-stat-checks'); if (ok) ok.textContent = Object.keys(passed).length + ' de ' + checksTotal;
  }

  function markLesson(lesson){
    if (lesson < 0) return;
    if (topics[lesson]) topics[lesson].classList.add('is-done');
    var item = menuItems[lesson];
    if (item) { item.classList.add('is-done'); var s = item.querySelector('.sl-menu__state'); if (s) s.textContent = 'Consultado'; }
  }

  function show(i, back){
    if (i < 0 || i >= screens.length) return;
    if (i === HELP && current !== HELP && current > HELP) helpReturn = current;
    var forward = i > current;
    current = i;
    screens.forEach(function(s, k){
      var on = k === i;
      s.classList.toggle('is-active', on);
      if (on) s.classList.toggle('is-back', !!back || !forward);
    });
    visited[i] = true;
    // Las fotos de esta pantalla y de las dos siguientes se piden ya: al avanzar no aparecen tarde.
    [i, i + 1, i + 2].forEach(function(k){
      if (screens[k]) screens[k].querySelectorAll('img[loading="lazy"]').forEach(function(img){ img.loading = 'eager'; });
    });
    markLesson(lessonOf(i));
    refresh();
    maybeComplete();
    if (window.LBSCORM) window.LBSCORM.bookmark(String(i));
    var body = screens[i].querySelector('.sl-body'); if (body) body.scrollTop = 0;
    if (root.classList.contains('is-fluid')) window.scrollTo(0, 0);
  }

  // El editor en línea vuelve a la pantalla en la que se estaba tras cada cambio.
  window.__lbShow = show; window.__lbAt = function(){ return current; };

  function next(){
    if (blocked(current)) return;
    // Después de la ayuda del primer recorrido se sigue adelante; si se abrió
    // desde una pantalla, se vuelve a ella.
    if (current === HELP && helpReturn !== null) { var r = helpReturn; helpReturn = null; show(r, true); return; }
    show(current + 1);
  }
  function prev(){ show(current - 1, true); }

  document.addEventListener('click', function(event){
    var t = event.target;
    if (t.closest('[data-next]')) { next(); return; }
    if (t.closest('[data-prev]')) { prev(); return; }
    if (t.closest('[data-go-menu]')) { show(MENU, true); return; }
    if (t.closest('[data-go-start]')) { show(0, true); return; }
    if (t.closest('[data-go-help]')) { if (current !== HELP) { helpReturn = current; show(HELP); } return; }
    var topic = t.closest('[data-topic]');
    if (topic) {
      var lesson = topic.getAttribute('data-topic');
      var target = screens.findIndex(function(s){ return s.getAttribute('data-kind') === 'opener' && s.getAttribute('data-lesson') === lesson; });
      if (target >= 0) show(target, target < current);
    }
  });
  document.addEventListener('keydown', function(event){
    var tag = (event.target && event.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    if (event.key === 'ArrowRight' || event.key === 'PageDown') { next(); event.preventDefault(); }
    if (event.key === 'ArrowLeft' || event.key === 'PageUp') { prev(); event.preventDefault(); }
  });
  var touchX = null;
  document.addEventListener('touchstart', function(e){ touchX = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', function(e){
    if (touchX === null) return;
    var dx = e.changedTouches[0].clientX - touchX; touchX = null;
    if (root.classList.contains('is-fluid')) return;
    if (Math.abs(dx) > 60) { if (dx < 0) next(); else prev(); }
  });
  document.addEventListener('lb:pass', function(event){ passed[event.detail.index] = true; refresh(); maybeComplete(); });
  document.addEventListener('lb:continue', function(){ next(); });

  ${scorm ? 'var resume = window.LBSCORM ? window.LBSCORM.start() : ""; show(resume ? parseInt(resume, 10) || 0 : 0);' : 'show(0);'}
  ${scorm ? "window.addEventListener('beforeunload', function(){ if (window.LBSCORM) window.LBSCORM.finish(); });" : ''}
})();
`
}

export function renderOvaSlidesHtml(options: {
  meta: LbRenderMeta
  content: LbContent
  directives: LbDirectives
  mode: LbRenderMode
}): string {
  const { meta, content, directives, mode } = options
  const lessons = content.lessons || []
  const label = directives.instructional.lessonLabel
  const cover = content.cover || {}
  const slides = deckSlides(content)
  const docTitle = cover.title || meta.title
  const base = [cover.kicker || meta.course || meta.workspaceName].filter(Boolean).join('')

  // Miga de cada pantalla: «CURSO · TEMA 2 · TÍTULO DEL TEMA».
  const crumbs = slides.map((slide) => {
    if (slide.kind === 'cover') return ''
    if (slide.kind === 'help') return `${base} · Cómo navegar`
    if (slide.lesson === null) return base
    return `${base} · ${label} ${slide.lesson + 1} · ${cleanTitle(lessons[slide.lesson].title, label)}`
  })

  const ctx = { content, meta, label, slides }
  const screens = slides.map((slide, i) => slideHtml(slide, i, ctx)).join('')
  const scormShim = mode === 'scorm' ? '<script src="scorm-api.js"></script>' : ''
  const noindex = mode === 'public' ? '' : '<meta name="robots" content="noindex">'
  const logo = directives.graphic.logoUrl
    ? `<img class="sl-logo" src="${escapeHtml(directives.graphic.logoUrl)}" alt="${escapeHtml(meta.workspaceName)}">`
    : `<span class="sl-client">${escapeHtml(meta.workspaceName)}</span>`

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(docTitle)}</title>
${noindex}
${fontLinks(directives)}
<meta name="description" content="${escapeHtml(cover.summary || meta.subtitle || '')}">
<style>${brandVars(directives)}${blocksCss()}${slidesCss()}</style>
</head>
<body>
<div class="sl-viewport">
  <div class="sl-stage" role="application" aria-roledescription="presentación" aria-label="${escapeHtml(docTitle)}">
    <header class="sl-top">
      <div class="sl-crumb"></div>
      <button type="button" class="sl-help" data-go-help aria-label="Ayuda de navegación">${ICON.help}</button>
      ${logo}
    </header>
    <div class="sl-screens">
      ${screens}
      <button type="button" class="sl-arrow sl-arrow--prev" data-prev aria-label="Pantalla anterior">${ICON.left}</button>
      <button type="button" class="sl-arrow sl-arrow--next" data-next aria-label="Pantalla siguiente">${ICON.right}</button>
    </div>
    <footer class="sl-foot">
      <div class="sl-progress"><span></span></div>
      <div class="sl-count" aria-live="polite"></div>
      ${lessons.length ? `<div class="sl-topics" role="tablist" aria-label="Temas">${lessons
        .map((lesson, i) => `<button type="button" class="sl-topic" data-topic="${i}" title="${escapeHtml(lesson.title)}">T${i + 1}</button>`)
        .join('')}</div>` : ''}
      <span class="sl-lock">Responde la pregunta para seguir.</span>
      <div class="sl-actions">
        <button type="button" class="sl-btn" data-prev>${ICON.left} Atrás</button>
        <button type="button" class="sl-btn" data-go-menu>${ICON.menu} Menú</button>
        <button type="button" class="sl-btn sl-btn--primary" data-next>Siguiente ${ICON.right}</button>
      </div>
    </footer>
    ${directives.graphic.footerText ? `<div class="sl-legal">${escapeHtml(directives.graphic.footerText)}</div>` : ''}
  </div>
</div>
${scormShim}
<script>${widgetsScript()}</script>
<script>${slidesScript(mode, directives.exports.completion, crumbs)}</script>
</body>
</html>`
}
