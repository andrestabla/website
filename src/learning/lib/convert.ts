/**
 * Learning Builder · convertir un componente en otro.
 *
 * Una lista que pide ser acordeón, un párrafo que es un recuadro: se cambia de
 * forma sin volver a escribir. Solo se ofrecen los destinos en los que cabe lo
 * que hay; lo que el nuevo no sabe guardar sale al lado, como título o como
 * párrafo, y lo único que se puede perder —una imagen— se avisa antes.
 *
 * Las evaluaciones quedan fuera: sus respuestas no tienen dónde ir.
 */
import { LB_BLOCK_SPECS, defaultVariant, newId, type LbBlock, type LbBlockType, type LbItem } from './blocks.js'

const TEXT: LbBlockType[] = ['paragraph', 'note', 'statement', 'quote', 'heading']
/** Cómo guarda cada componente de elementos su segundo texto. */
const ROWS: Partial<Record<LbBlockType, 'title' | 'description' | 'back'>> = {
  list: 'title', objectives: 'title', accordion: 'description', tabs: 'description', process: 'description', timeline: 'description',
  carousel: 'description', compare: 'description', table: 'description', flashcards: 'back', reveal: 'back',
}
const MAX_TITLE = 600
const MAX_BACK = 1000

type Row = { id: string; title: string; body: string; media?: LbItem['media'] }
export type Conversion = { type: LbBlockType; loses?: string }

const bare = (text: string) => text.replace(/\*\*/g, '').trim()

/** «**Título.** resto» o «Título: resto» se separan; lo demás es un solo texto. */
function split(text: string): { title: string; body: string } {
  const bold = /^\s*\*\*([^*]{2,120}?)\s*[.:]?\*\*\s*[.:–—-]?\s*([\s\S]+)$/.exec(text)
  if (bold) return { title: bold[1].trim(), body: bold[2].trim() }
  const colon = /^\s*([^:.\n[\]]{2,70}):\s+([\s\S]+)$/.exec(text)
  return colon ? { title: bare(colon[1]), body: colon[2].trim() } : { title: text.trim(), body: '' }
}
const join = (row: Row) => (row.body ? `**${bare(row.title).replace(/[.:]$/, '')}:** ${row.body}` : row.title)

function rowsOf(block: LbBlock): Row[] {
  const field = ROWS[block.type]
  if (field) {
    return (block.items || []).map((item) => {
      const title = [item.date, item.title].filter(Boolean).join(' · ')
      const body = (field === 'title' ? '' : item[field]) || ''
      return { id: item.id, ...(field === 'title' ? split(title) : { title, body }), media: item.media }
    }).filter((row) => row.title || row.body || row.media)
  }
  const text = (block.text || '').trim()
  let parts = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
  // Varios renglones, o varias frases de un mismo párrafo: cada una, un elemento.
  if (parts.length === 1) parts = text.split(/\n/).map((part) => part.trim()).filter(Boolean)
  if (parts.length === 1) parts = text.split(/(?<=[^\s.]{3}[.!?])\s+(?=[¿¡«"*\p{Lu}])/u).map((part) => part.trim()).filter(Boolean)
  return parts.map((part) => ({ id: newId('i'), ...split(part.replace(/^[-•]\s+/, '')) }))
}

/** En qué se puede convertir este componente, dentro de lo que admite el workspace. */
export function conversionsFor(block: LbBlock, allowed: LbBlockType[]): Conversion[] {
  const isText = TEXT.includes(block.type)
  if (!isText && !ROWS[block.type]) return []
  // Una tabla de más de dos columnas no cabe en pares de título y texto.
  if (block.type === 'table' && ((block.text || '').split('|').length > 2 || (block.items || []).some((item) => / \| /.test(item.description || '')))) return []
  const rows = rowsOf(block)
  if (!rows.length) return []
  const images = rows.some((row) => row.media)
  return allowed.filter((type) => type !== block.type && (TEXT.includes(type) || ROWS[type])).filter((type) => {
    if (type === 'heading' || type === 'statement') return isText && !/\n/.test((block.text || '').trim()) && (block.text || '').length <= (type === 'heading' ? 140 : 320)
    if (type === 'quote') return isText
    if (TEXT.includes(type)) return true
    const field = ROWS[type]!
    if (field === 'title') return rows.every((row) => join(row).length <= MAX_TITLE)
    if (rows.some((row) => row.title.length > MAX_TITLE || (field === 'back' && row.body.length > MAX_BACK) || (type === 'table' && /\|/.test(row.title + row.body)))) return false
    if (type === 'compare' && (rows.length < 2 || rows.length > 3)) return false
    // De un texto corrido solo se hacen paneles cuando sus partes traen título: no se inventan.
    return !isText || (rows.length > 1 && rows.every((row) => row.body))
  }).map((type) => (images && !LB_BLOCK_SPECS[type].itemFields?.includes('media') ? { type, loses: 'sus imágenes' } : { type }))
}

/** El componente ya convertido. Conserva su id —y con él sus comentarios— y puede venir con compañía. */
export function convertBlock(block: LbBlock, type: LbBlockType): LbBlock[] {
  const isText = TEXT.includes(block.type)
  const spec = LB_BLOCK_SPECS[type]
  const next: LbBlock = { id: block.id, type }
  const variant = defaultVariant(type)
  if (variant) next.variant = variant
  const field = ROWS[type]
  const before: LbBlock[] = []
  const after: LbBlock[] = []

  if (TEXT.includes(type)) {
    next.text = isText ? (type === 'heading' ? bare(block.text || '') : block.text || '') : rowsOf(block).map(join).join('\n\n')
  } else {
    next.items = rowsOf(block).map((row) => {
      if (field === 'title') return { id: row.id, title: join(row) }
      return { id: row.id, title: bare(row.title), [field!]: row.body, ...(row.media && spec.itemFields?.includes('media') ? { media: row.media } : {}) }
    })
    if (type === 'table') next.text = 'Concepto | Descripción'
  }
  // El título y el segundo texto del componente anterior se conservan, dentro o al lado.
  const heading = isText || block.type === 'table' ? '' : (block.text || '').trim()
  if (heading) {
    if (!TEXT.includes(type) && type !== 'table' && spec.fields.includes('text')) next.text = heading
    else before.push({ id: newId('b'), type: 'heading', variant: 'h3', text: heading })
  }
  const caption = (block.caption || '').trim()
  if (caption) {
    if (spec.fields.includes('caption')) next.caption = caption
    else after.push({ id: newId('b'), type: 'paragraph', text: caption })
  }
  return [...before, next, ...after]
}
