/**
 * Learning Builder · cómo corrige el asistente cada hallazgo de las directivas.
 *
 *   figure → falta una imagen: se dibuja la que pide su indicación.
 *   alt    → la imagen está y le falta el texto alternativo: ya está escrito
 *            cerca (la indicación, el pie, lo que se ve en el plano).
 *   text   → lo demás se resuelve escribiendo: vuelve como propuesta.
 *   null   → no hay con qué: lo tiene que hacer una persona.
 */
import type { LbBlock, LbContent, LbIssue } from './blocks'
import { aiWritesFor, familyOf, type LbResourceContent } from './content'
import type { LbVideoContent } from './video'

export type AiFix =
  | { kind: 'figure'; blockId: string; brief: string }
  | { kind: 'alt'; blockId: string; alt: string }
  | { kind: 'text' }

/**
 * El texto alternativo que el guion dejó escrito en la indicación de la imagen
 * («Texto alternativo: «…»»); si no lo trae, la propia indicación.
 */
export function altFromBrief(brief: string): string {
  const match = /Texto alternativo:\s*«([^»]+)»/i.exec(brief)
  return (match ? match[1] : brief).trim().slice(0, 280)
}

/** Lo que hay que dibujar: la indicación y, si no la hay, lo que la rodea. */
function briefOf(block: LbBlock, lessonTitle: string): string {
  const own = (block.brief || '').trim()
  if (own.length >= 8) return own
  const around = [block.caption, block.text].map((part) => (part || '').replace(/<[^>]+>/g, ' ').trim()).filter(Boolean).join('. ')
  return around.length >= 8 ? `Figura que acompaña este texto de «${lessonTitle}»: ${around}`.slice(0, 1200) : ''
}

export function aiFixFor(kind: string, content: LbResourceContent, issue: LbIssue): AiFix | null {
  if (!aiWritesFor(kind)) return null
  const aboutAlt = /texto alternativo/i.test(issue.message)
  const family = familyOf(kind)
  if (family === 'blocks' && issue.blockId) {
    for (const lesson of (content as LbContent).lessons || []) {
      const block = lesson.blocks.find((row) => row.id === issue.blockId)
      if (!block || block.type !== 'image') continue
      if (!block.media?.url) {
        const brief = briefOf(block, lesson.title)
        return brief ? { kind: 'figure', blockId: block.id, brief } : null
      }
      if (!block.media.alt) {
        const alt = altFromBrief(block.brief || block.caption || '')
        return alt ? { kind: 'alt', blockId: block.id, alt } : null
      }
    }
  }
  if (aboutAlt) {
    if (family !== 'video') return null
    const shot = (content as LbVideoContent).shots?.find((row) => row.id === issue.blockId)
    const alt = (shot?.visual || '').trim().slice(0, 280)
    return alt && shot ? { kind: 'alt', blockId: shot.id, alt } : null
  }
  // Falta un archivo que solo se produce fuera: el audio locutado, el video, sus subtítulos.
  if (/audio|subtítulos|no tiene fondo|video es de prueba|video ya no coincide/i.test(issue.message)) return null
  return { kind: 'text' }
}

/** Pone la imagen —o su texto alternativo— en su sitio, sin pisar lo que alguien haya puesto entretanto. */
export function withMedia(kind: string, content: LbResourceContent, blockId: string, media: { url?: string; alt: string }): LbResourceContent {
  if (familyOf(kind) === 'video') {
    const video = content as LbVideoContent
    return { ...video, shots: video.shots.map((shot) => (shot.id === blockId && shot.still?.url && !shot.still.alt ? { ...shot, still: { ...shot.still, alt: media.alt } } : shot)) }
  }
  const ova = content as LbContent
  const place = (block: LbBlock): LbBlock => {
    if (block.id !== blockId) return block
    if (block.media?.url) return block.media.alt ? block : { ...block, media: { ...block.media, alt: media.alt } }
    return media.url ? { ...block, media: { url: media.url, alt: media.alt } } : block
  }
  return { ...ova, lessons: ova.lessons.map((lesson) => ({ ...lesson, blocks: lesson.blocks.map(place) })) }
}

/** El encargo de lo que se arregla escribiendo, con el sitio de cada hallazgo. */
export function fixInstruction(kind: string, content: LbResourceContent, issues: LbIssue[]): string {
  const lessons = familyOf(kind) === 'blocks' ? (content as LbContent).lessons || [] : []
  const lines = issues.map((issue) => {
    const lesson = lessons.find((row) => row.id === issue.lessonId)
    const where = [lesson ? `en «${lesson.title}»` : '', issue.blockId ? `pieza ${issue.blockId}` : ''].filter(Boolean).join(', ')
    return `- ${issue.message}${where ? ` (${where})` : ''}`
  })
  return `Corrige estos incumplimientos de las directivas y no cambies nada más: lo que no se menciona vuelve igual, con sus mismos id.\n${lines.join('\n')}`.slice(0, 7800)
}
