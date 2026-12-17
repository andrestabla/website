/**
 * Learning Builder · la portada de un Rise.
 *
 * La portada no es una lección: el reproductor la arma al abrir con datos del
 * curso —su título, su imagen, su descripción, los nombres de las lecciones— y
 * con el rótulo del botón, que vive con las etiquetas del idioma. Por eso no
 * aparecía entre las páginas que se editan.
 *
 * Aquí se pinta esa misma portada con las hojas de estilo y las tipografías que
 * el paquete ya trae, y se edita como cualquier otra página. Al entregar, cada
 * retoque se escribe en el dato del que salió lo que cambia.
 *
 * Igual que en las lecciones nativas, todo descansa en que el editor (que
 * numera con el navegador) y esta escritura cuenten lo mismo. El orden es: el
 * título, el botón, la descripción y los nombres de las lecciones. Solo la
 * descripción tiene bloques que mover, copiar o quitar; lo demás va marcado con
 * `data-lb-fijo`, que el editor respeta.
 */
import type { LbPatch } from '../../src/learning/lib/final.js'
import { attr, decode, esc, hexOf, keepEdges, replacedAssetName } from './lb-rise-native.js'

const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'figure', 'blockquote', 'img', 'video', 'hr', 'pre'])
const VOID = new Set(['br', 'hr', 'img', 'input', 'wbr'])
const TOKEN = /<!--[\s\S]*?-->|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^"'>])*>|[^<]+|</g
/** Lo que se ve donde el curso no trae descripción: un punto de partida para escribirla. */
const EMPTY = '<p>Escribe aquí la presentación del curso.</p>'

type Token = { raw: string; tag: string; close: boolean; text: boolean }

function tokensOf(html: string): Token[] {
  const tokens: Token[] = []
  for (const [raw] of html.matchAll(TOKEN)) {
    const name = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)/.exec(raw)
    const last = tokens[tokens.length - 1]
    if (name && raw.endsWith('>')) tokens.push({ raw, tag: name[2].toLowerCase(), close: !!name[1], text: false })
    else if (raw.startsWith('<!--')) tokens.push({ raw, tag: '', close: false, text: false })
    else if (last?.text) last.raw += raw
    else tokens.push({ raw, tag: '', close: false, text: true })
  }
  return tokens
}

/** Los bloques de la descripción, por dónde abren y cierran: los que no contienen a otro y tienen algo que ver. */
function blocksOf(tokens: Token[]): Array<{ open: number; close: number }> {
  const found: Array<{ open: number; close: number }> = []
  const stack: Array<{ tag: string; open: number; inner: boolean; text: boolean }> = []
  tokens.forEach((token, at) => {
    if (token.text) { if (decode(token.raw).trim()) stack.forEach((row) => { row.text = true }); return }
    if (!token.tag) return
    if (token.close) {
      const from = stack.map((row) => row.tag).lastIndexOf(token.tag)
      if (from < 0) return
      const [row] = stack.splice(from)
      if (BLOCKS.has(row.tag) && !row.inner && row.text) found.push({ open: row.open, close: at })
      return
    }
    if (BLOCKS.has(token.tag)) stack.forEach((row) => { row.inner = true })
    if (VOID.has(token.tag)) { if (BLOCKS.has(token.tag)) found.push({ open: at, close: at }); return }
    stack.push({ tag: token.tag, open: at, inner: false, text: false })
  })
  return found.sort((a, b) => a.open - b.open)
}

function withAttr(raw: string, name: string, value: string | null): string {
  const bare = raw.replace(new RegExp(`\\s${name}\\s*=\\s*("[^"]*"|'[^']*'|[^\\s>]+)`, 'i'), '')
  return value === null ? bare : bare.replace(/\s*\/?>$/, ` ${name}="${attr(value)}">`)
}

/** Lo que llega del editor —un bloque reescrito, una copia—, con solo lo que una descripción puede llevar. */
function clean(html: string): string {
  const keep = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'span', 'a', 'div'])
  return tokensOf(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')).map((token) => {
    if (token.text) return token.raw.replace(/</g, '&lt;')
    if (!keep.has(token.tag)) return ''
    if (token.close) return `</${token.tag}>`
    const read = (name: string) => decode((new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(token.raw)?.[1] || '').trim())
    const style = read('style'), href = token.tag === 'a' ? read('href') : ''
    return `<${token.tag}` +
      (style && !/url\(|expression|[<>{}]/i.test(style) ? ` style="${attr(style)}"` : '') +
      (/^(https?:|mailto:|tel:|#)/i.test(href) ? ` href="${attr(href)}"${read('target') === '_blank' ? ' target="_blank" rel="noopener"' : ''}` : '') +
      '>'
  }).join('')
}

type Field = { value: string; write: (value: string) => void }

/** El título, el botón y los nombres de las lecciones, con dónde se guarda cada uno. */
function fields(course: any, labels: any): { title: Field; start: Field; lessons: Field[] } {
  const field = (holder: any, key: string): Field => ({ value: String(holder?.[key] ?? ''), write: (value) => { holder[key] = keepEdges(String(holder[key] ?? ''), value) } })
  return {
    title: field(course, 'title'),
    start: field(labels, 'courseStart'),
    lessons: (Array.isArray(course?.lessons) ? course.lessons : []).map((lesson: any) => field(lesson, 'title')),
  }
}

const accentOf = (course: any) => hexOf(course?.theme?.colorAccent || course?.color) || '#2f4f9d'

/** Los textos en el orden en que los cuenta el navegador; un campo vacío no es ningún nodo. */
function leavesOf(course: any, labels: any, tokens: Token[]): Array<(value: string) => void> {
  const { title, start, lessons } = fields(course, labels)
  const shown = (rows: Field[]) => rows.filter((row) => row.value.trim()).map((row) => row.write)
  return [
    ...shown([title, start]),
    ...tokens.filter((token) => token.text && decode(token.raw).trim()).map((token) => (value: string) => { token.raw = esc(keepEdges(decode(token.raw), value)) }),
    ...shown(lessons),
  ]
}

const sourceOf = (course: any) => (String(course?.description || '').replace(/<[^>]*>/g, '').trim() ? String(course.description) : EMPTY)

/** Escribe los retoques de la portada en los datos del curso. Los datos se modifican: quien llama pasa una copia. */
export function applyCoverEdits(raw: any, patches: LbPatch[]): void {
  const course = raw.course
  const labels = raw.labelSet?.labels || {}
  const tokens = tokensOf(sourceOf(course))
  const blocks = blocksOf(tokens)
  const leaves = leavesOf(course, labels, tokens)
  const links = tokens.filter((token) => token.tag === 'a' && !token.close && /\shref\s*=/i.test(token.raw))
  // La imagen de la portada es el primer bloque y la primera imagen de la página.
  const blockAt = (at: number) => blocks[at - 1]
  const before = new Map<number, string[]>(), after = new Map<number, string[]>()
  const inside = new Map<number, string>(), gone = new Set<number>()
  let touched = false

  // En el orden en que los aplica el navegador (APPLY, en lb-mirror-html.ts).
  for (const patch of patches) {
    if (patch.op === 'link' && links[patch.at]) {
      const link = links[patch.at]
      link.raw = withAttr(link.raw, 'href', patch.url)
      if (patch.blank !== undefined) link.raw = withAttr(withAttr(link.raw, 'target', patch.blank ? '_blank' : null), 'rel', patch.blank ? 'noopener' : null)
      touched = true
    }
    if (patch.op === 'text' && leaves[patch.at]) { leaves[patch.at](patch.value); touched = true }
    if (patch.op === 'image' && patch.at === 0 && /^https:\/\//i.test(patch.url)) {
      const name = replacedAssetName(patch.url)
      const media = ((course.coverImage ||= {}).media ||= {})
      const { dimensions: _size, ...image } = media.image || { type: 'image', isSkipCrush: false, sourcedFrom: 'USER' }
      media.image = { ...image, key: name, crushedKey: name, originalUrl: name, useCrushedKey: true }
    }
    if (patch.op === 'prop' && patch.at === 0 && hexOf(patch.value)) {
      course.color = patch.value
      if (course.theme && typeof course.theme === 'object') course.theme.colorAccent = patch.value
    }
    const block = 'at' in patch ? blockAt(patch.at) : undefined
    if (!block) continue
    if (patch.op === 'html') { inside.set(block.open, clean(patch.html)); touched = true }
    if (patch.op === 'fmt') {
      const open = tokens[block.open]
      const style = decode(/\sstyle\s*=\s*"([^"]*)"/i.exec(open.raw)?.[1] || '').replace(/;?\s*$/, '')
      open.raw = withAttr(open.raw, 'style', [style, patch.value].filter(Boolean).join(';'))
      touched = true
    }
    if (patch.op === 'remove') { gone.add(block.open); touched = true }
    // Solo copias: los componentes de la biblioteca no existen dentro del reproductor de Rise.
    if (patch.op === 'insert' && patch.html.includes('data-lb-copia=')) {
      const html = clean(patch.html)
      if (patch.where === 'before') before.set(block.open, [...(before.get(block.open) || []), html])
      else after.set(block.close, [html, ...(after.get(block.close) || [])])
      touched = true
    }
  }
  if (!touched) return

  let html = '', skipTo = -1
  tokens.forEach((token, at) => {
    for (const piece of before.get(at) || []) html += piece
    const block = blocks.find((row) => row.open === at)
    if (block && gone.has(at)) skipTo = block.close
    else if (block && inside.has(at)) { html += `${token.raw}${inside.get(at)}${tokens[block.close].raw}`; skipTo = block.close }
    else if (at > skipTo) html += token.raw
    for (const piece of after.get(at) || []) html += piece
  })
  // Si lo único que cambió fue el título, el texto de ejemplo no se entrega.
  if (html !== EMPTY) course.description = html
}

/** Negro o blanco, lo que mejor se lea sobre el color del curso. */
const contrastOf = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#000' : '#fff'
}

const CLIP = 'M0.481,0.991 L0.908,0.825 C0.99,0.793,1,0.694,0.982,0.616 L0.68,0.075 C0.636,-0.003,0.534,-0.023,0.465,0.033 L0.055,0.364 C-0.007,0.414,-0.017,0.505,0.031,0.568 L0.316,0.944 C0.355,0.995,0.422,1,0.481,0.991'

const CSS = `
.cover__header-graphic{overflow:hidden}
.cover__header-graphic img{display:block;width:100%;height:100%;object-fit:cover;object-position:center;cursor:pointer}
.cover__header-graphic:hover img{filter:brightness(.82)}
.cover__header-content-title,.cover__header-content-action-link{cursor:text}
.cover .overview-list-item__link{cursor:text}
/* En un teléfono el reproductor usa otra composición, con el título sobre la foto: aquí basta con que se lea y se edite bien. */
@media (max-width:47.9375em){.cover__header-content-info,.cover__details-content-wrap{padding-inline:20px!important}.cover__header-content-title{font-size:32px!important;line-height:1.2!important}.cover__header{flex-direction:column}.cover__header-content{width:100%!important}.cover__header-graphic-container{position:relative!important;inset:auto!important;transform:none!important;width:100%!important;height:240px!important;margin-bottom:30px}.cover__header-graphic{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;transform:none!important;clip-path:none!important}.cover__header-content{min-height:0!important;padding-block:70px 30px!important}}
.lb-tono{position:absolute;z-index:5;right:14px;top:14px;display:flex;align-items:center;gap:8px;padding:7px 11px;border-radius:999px;background:#fff;box-shadow:0 2px 12px rgba(15,23,42,.22);font:600 12px/1 system-ui,sans-serif;color:#334155;cursor:pointer}
.lb-tono::before{content:'Color del botón y del menú'}
.lb-tono input{width:24px;height:24px;padding:0;border:1px solid #cbd5e1;border-radius:50%;background:none;cursor:pointer}
`

/** Al mover el color, la portada lo enseña al momento. */
const SCRIPT = `(function(){
  var c = document.querySelector('.lb-tono input'); if (!c) return;
  function pintar(){
    var h = c.value, n = [1,3,5].map(function(i){ return parseInt(h.slice(i, i + 2), 16); }), s = document.documentElement.style;
    s.setProperty('--color-theme', h); s.setProperty('--color-theme-rgb', n.join(','));
    s.setProperty('--color-theme-contrast', n[0] * .299 + n[1] * .587 + n[2] * .114 > 160 ? '#000' : '#fff');
  }
  c.addEventListener('input', pintar);
})();`

/**
 * La portada, como página. `styles` son las hojas del reproductor que trae el
 * paquete; todas las rutas salen de scormcontent/lib/sandbox/, la base con la
 * que se sirven las páginas de un Rise. Los retoques los pone el navegador,
 * como en el resto, salvo el color, que es de un mando y no del texto.
 */
export function coverPage(raw: any, styles: string[], patches: LbPatch[] = [], editable = false): string {
  const course = raw.course
  const { title, start, lessons } = fields(course, raw.labelSet?.labels || {})
  const image = course?.coverImage?.media?.image
  const name = String(image?.crushedKey || image?.originalUrl || '').split('/').pop() || ''
  const src = name ? `../../assets/${encodeURIComponent(name)}` : String(course?.theme?.coverImage || course?.theme?.coverImageDefault || '')
  const tone = patches.find((patch) => patch.op === 'prop' && patch.at === 0)
  const color = (tone?.op === 'prop' && hexOf(tone.value)) || accentOf(course)
  const theme = /^[a-z0-9-]+$/i.test(course?.theme?.themeId || '') ? course.theme.themeId : 'organic'
  const layout = String(course?.theme?.coverPageType || 'SPLIT_LEFT_IMAGE').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const faces = (Array.isArray(raw.fonts) ? raw.fonts : [])
    .filter((font: any) => font?.family && /^[\w .-]+$/.test(String(font.key || '')))
    .map((font: any) => `@font-face{font-family:'${String(font.family).replace(/[^\w -]/g, '')}';font-weight:${Number(font.weight) || 400};font-style:${font.style === 'italic' ? 'italic' : 'normal'};src:url("../fonts/${encodeURIComponent(font.key)}")}`)
    .join('')
  const family = (value: unknown, or: string) => `'${String(value || or).replace(/[^\w -]/g, '')}',sans-serif`
  const description = sourceOf(course).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    // Son marcas internas de Rise, no algo que se edite.
    .replace(/(<[a-z][^>]*?)\sdata-editor-id="[^"]*"/gi, '$1')
  const text = (value: string) => esc(value.trim() ? value : '')

  // Los colores y las letras del curso van en el propio elemento y no en una
  // hoja: en una hoja, el editor los ofrecería como variables sueltas que el
  // reproductor no lee. Aquí se cambian con su mando.
  const vars = [
    `--color-theme:${color}`, `--color-theme-rgb:${[1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)).join(',')}`, `--color-theme-contrast:${contrastOf(color)}`,
    `--font-family-body:${family(course?.bodyTypeface, 'Raleway')}`, `--font-family-head:${family(course?.headingTypeface, 'Montserrat')}`, `--font-family-ui:${family(course?.uiTypeface, 'Inter')}`,
  ].join(';')

  return `<!DOCTYPE html><html lang="es" style="${attr(vars)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title.value)}</title>
${styles.map((path) => `<link rel="stylesheet" href="../../../${attr(path)}">`).join('')}
<style>${faces}${CSS}.brand--linkColor a{color:var(--color-theme)!important}</style>
<script data-lb-own>window.__lbRisePortada = true;</script></head>
<body><div id="app"><div class="theme ${theme}" id="innerApp"><main><div class="cover-container"><div class="cover cover--layout-${layout}" id="cover">
<header class="cover__header" data-lb-fijo><div class="cover__header-content"><div class="cover__header-content-info"><div class="cover__author-published-wrap"></div>
<div class="cover__header-content-title" role="heading" aria-level="1">${text(title.value)}</div>
<div class="cover__header-content-action-wrapper"><a class="cover__header-content-action-link overview__button-enrolled"><span class="cover__header-content-action-link-text">${text(start.value)}</span></a></div>
</div></div><svg aria-hidden="true" class="svgPath" fill="none" focusable="false"><clipPath clipPathUnits="objectBoundingBox" id="cover-page-clip-path"><path d="${CLIP}"></path></clipPath></svg>
<div class="cover__header-graphic-container"><div class="cover__header-graphic"><img src="${attr(src)}" alt=""></div></div>
${editable ? `<label class="lb-tono" title="Es el color de todo el curso: el botón de la portada y el menú de lecciones"><input type="color" data-lb-p="0" value="${color}"></label>` : ''}</header>
<section class="cover__details"><div class="cover__details-content-wrap"><div class="cover__details-content"><div class="cover__details-description-outline"><div><section class="cover__details-content-section"><div class="cover__details-content-description brand--linkColor"><div class="fr-view rise-tiptap">${description}</div></div></section></div>
<section class="cover__details-content-section cover__details-content-section--type-outline" data-lb-fijo><nav class="overview-list"><section><ol class="overview-list__list overview-list__list--sectionless">${lessons.map((lesson) => `<li class="overview-list__li"><div class="overview-list-item"><a class="overview-list-item__link overview-list-item__link--theme-default"><div class="overview-list-item__progress-circle"><span class="overview-list-item__icon"></span><span class="overview-list-item__title">${text(lesson.value)}</span></div></a></div></li>`).join('')}</ol></section></nav></section>
</div></div></div></section></div></div></main></div></div>${editable ? `<script data-lb-own>${SCRIPT}</script>` : ''}</body></html>`
}
