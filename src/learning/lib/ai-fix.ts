/**
 * Learning Builder · atender comentarios con el asistente.
 *
 * El panel de una etapa elige qué hilos se atienden; quien escribe es el
 * editor en línea, que vive en otra pestaña del builder. Entre uno y otro solo
 * viaja esta lista: qué se comentó, dónde y sobre qué texto. El editor la
 * recoge al abrirse, pide el cambio al asistente y pone la propuesta en el
 * área de trabajo, como cualquier otra.
 */
import { LB_TARGET_LABEL, type LbReviewTarget } from './review'

export type AiFixItem = { id: string; where: string; quote: string; body: string }

let pending: { resourceId: string; stage: string; items: AiFixItem[] } | null = null

export function queueAiFix(resourceId: string, stage: string, items: AiFixItem[]): void {
  pending = items.length ? { resourceId, stage, items } : null
}

/** Lo que quedó pedido para este documento; se entrega una sola vez. */
export function takeAiFix(resourceId: string, stage: string): AiFixItem[] | null {
  if (!pending || pending.resourceId !== resourceId || pending.stage !== stage) return null
  const items = pending.items
  pending = null
  return items
}

const BLOCK_LABEL: Partial<Record<LbReviewTarget['kind'], string>> = { text: 'Párrafo', element: 'Bloque', interactive: 'Bloque' }

/**
 * A qué parte del documento apunta un comentario: a un bloque —un párrafo,
 * una lista, una tabla, una imagen—, a una unidad entera —cuando se señaló su
 * título— o al documento completo.
 */
export function commentPlace(target: LbReviewTarget | null | undefined): { scope: 'documento' | 'unidad' | 'bloque'; label: string; unit: string } {
  if (!target) return { scope: 'documento', label: 'Todo el documento', unit: '' }
  if (target.kind === 'heading') return { scope: 'unidad', label: 'Unidad', unit: target.text || target.section || '' }
  return { scope: 'bloque', label: BLOCK_LABEL[target.kind] || LB_TARGET_LABEL[target.kind] || 'Bloque', unit: target.section || '' }
}

const clip = (value: string, max: number) => {
  const flat = value.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

/** La indicación que recibe el asistente: cada comentario con su lugar y su texto. */
export function aiFixInstruction(items: AiFixItem[]): string {
  const lines = items.map((item, index) => {
    const quote = item.quote ? ` Texto señalado: «${clip(item.quote, 220)}».` : ''
    return `${index + 1}. [${item.where}]${quote} Comentario: ${clip(item.body, 600)}`
  })
  return [
    `Atiende ${items.length === 1 ? 'este comentario de revisión' : `estos ${items.length} comentarios de revisión`} sobre el documento.`,
    'Cambia solo lo que cada comentario pide, en el lugar que señala, y deja intacto todo lo demás.',
    'Si un comentario dice que algo no se entiende, reescribe ese pasaje con más claridad sin cambiar lo que afirma. Si pide un dato que no puedes comprobar, aplica el cambio tal como lo pide.',
    'En las notas di, comentario por comentario, qué cambiaste.',
    '',
    ...lines,
  ].join('\n')
}
