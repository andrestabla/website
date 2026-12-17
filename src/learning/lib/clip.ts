/**
 * Learning Builder · lo copiado, entre secciones y entre recursos.
 *
 * Vive en el navegador de quien copia: así se lleva de una pestaña a otra sin
 * pasar por el servidor. Al portapapeles del sistema va el texto, para pegarlo
 * en cualquier parte.
 */
import type { LbBlock, LbItem } from './blocks.js'
import { newId } from './blocks.js'

const KEY = 'lbCopiado'
export type Clip = { family: string; row: Record<string, unknown> }

export function putClip(family: string, row: object): boolean {
  try { localStorage.setItem(KEY, JSON.stringify({ family, row })); return true } catch { return false }
}

export function readClip(family: string): Record<string, unknown> | null {
  try {
    const clip = JSON.parse(localStorage.getItem(KEY) || 'null') as Clip | null
    return clip && clip.family === family && clip.row && typeof clip.row === 'object' ? clip.row : null
  } catch { return null }
}

/** La copia de un componente, con identificadores nuevos también dentro. */
export function freshBlock(block: LbBlock): LbBlock {
  const copy = structuredClone(block)
  copy.id = newId('b')
  const piles = new Map<string, string>()
  if (copy.piles) copy.piles = copy.piles.map((pile) => { const id = newId('p'); piles.set(pile.id, id); return { ...pile, id } })
  if (copy.items) copy.items = copy.items.map((item): LbItem => ({ ...item, id: newId('i'), ...(item.pileId ? { pileId: piles.get(item.pileId) || item.pileId } : {}) }))
  return copy
}
