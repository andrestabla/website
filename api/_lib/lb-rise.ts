/**
 * Learning Builder · entender un paquete de Articulate Rise.
 *
 * Un Rise no es un sitio de páginas: es una aplicación que pinta el curso
 * entero desde un solo archivo de datos, `scormcontent/runtime-data.js`. Sus
 * archivos HTML son el armazón —el arranque, el marco del bloque, la
 * despedida—, no las lecciones. Listarlos como «páginas» es enseñarle al
 * editor las tripas en vez del contenido.
 *
 * Las lecciones están dentro de ese archivo, y en los cursos de Algoritmo T
 * cada lección es un documento HTML completo incrustado como bloque `html`.
 * Eso encaja con el resto del módulo sin forzar nada: cada lección se sirve y
 * se corrige como cualquier otra página, y al publicar se vuelven a meter en
 * los datos del Rise.
 *
 * El archivo de datos es un JSONP con el JSON en base64:
 *
 *     __jsonp("runtime-data.js","eyJjb3Vyc2UiOn...")
 */

import { LB_RISE_COVER, type LbPatch } from '../../src/learning/lib/final.js'
import { applyCoverEdits } from './lb-rise-cover.js'
import { applyNativeEdits, isNativeLesson, nativeLessonPage } from './lb-rise-native.js'

/** Dónde vive el contenido de un Rise dentro del paquete. */
export const RISE_DATA_PATH = 'scormcontent/runtime-data.js'

/**
 * Los bloques HTML de un Rise se pintan dentro de este marco, así que sus
 * rutas relativas —«../../lib/fonts/…»— se resuelven desde aquí. Servir una
 * lección suelta con otra base la dejaría sin tipografías.
 */
export const RISE_SANDBOX_DIR = 'scormcontent/lib/sandbox/'

const JSONP = /^__jsonp\(\s*"([^"]+)"\s*,\s*"([A-Za-z0-9+/=]+)"\s*\)\s*;?\s*$/

export type RiseLesson = {
  id: string
  title: string
  /** El documento HTML de la lección, cuando es un bloque `html`. */
  html: string | null
}

export type RiseData = {
  name: string
  course: any
  raw: any
}

export function isRiseData(text: string): boolean {
  return JSONP.test(text.trim())
}

export function parseRise(text: string): RiseData | null {
  const match = JSONP.exec(text.trim())
  if (!match) return null
  try {
    const raw = JSON.parse(Buffer.from(match[2], 'base64').toString('utf8'))
    if (!raw?.course) return null
    return { name: match[1], course: raw.course, raw }
  } catch {
    return null
  }
}

export function encodeRise(data: RiseData): string {
  const json = JSON.stringify({ ...data.raw, course: data.course })
  return `__jsonp("${data.name}","${Buffer.from(json, 'utf8').toString('base64')}")`
}

/**
 * El primer bloque `html` de una lección. Los cursos de Algoritmo T tienen
 * exactamente uno y ahí está todo el contenido; si algún día hubiera más de
 * uno, se edita el primero y los demás quedan como estaban, que es preferible
 * a no dejar editar nada.
 */
function htmlHolder(lesson: any): { holder: any; index: number } | null {
  for (const block of lesson?.items || []) {
    if (block?.type !== 'html') continue
    const inner = block.items || []
    const index = inner.findIndex((row: any) => typeof row?.srcdoc === 'string')
    if (index >= 0) return { holder: inner[index], index }
  }
  return null
}

/**
 * Las lecciones cuyo documento HTML se puede abrir como código: las que son
 * un bloque HTML y nada más. Las hechas con bloques de Rise no tienen código
 * que editar; se trabajan con sus propios mandos.
 */
export function riseCodeLessons(data: RiseData): Array<{ id: string; title: string; bytes: number }> {
  return (data.course?.lessons || [])
    .filter((lesson: any) => !isNativeLesson(lesson) && htmlHolder(lesson))
    .map((lesson: any) => ({
      id: String(lesson.id || ''),
      title: String(lesson.title || 'Lección sin título'),
      bytes: Buffer.byteLength(htmlHolder(lesson)!.holder.srcdoc, 'utf8'),
    }))
    .filter((lesson: { id: string }) => lesson.id)
}

/** El HTML de una lección, tal como está guardado; null si no es de las que se abren como código. */
export function riseLessonSource(data: RiseData, lessonId: string): string | null {
  const lesson = (data.course?.lessons || []).find((row: any) => String(row?.id || '') === lessonId)
  if (!lesson || isNativeLesson(lesson)) return null
  return htmlHolder(lesson)?.holder?.srcdoc ?? null
}

/** Los datos del curso con el HTML de esa lección cambiado; el original no se toca. */
export function riseWithLessonSource(data: RiseData, lessonId: string, html: string): RiseData {
  const lessons = (data.course?.lessons || []).map((lesson: any) => {
    if (String(lesson?.id || '') !== lessonId) return lesson
    const found = htmlHolder(lesson)
    if (!found) return lesson
    const items = lesson.items.map((block: any) => {
      if (block?.type !== 'html') return block
      return { ...block, items: (block.items || []).map((row: any) => (row === found.holder ? { ...row, srcdoc: html } : row)) }
    })
    return { ...lesson, items }
  })
  return { ...data, course: { ...data.course, lessons } }
}

/**
 * El documento que se abre para retocar una lección: el suyo, si la lección es
 * un bloque HTML; o la página de trabajo con sus textos, si está hecha con los
 * bloques del propio Rise (lb-rise-native.ts). null si la lección no existe.
 */
export function riseLessonDocument(data: RiseData, lessonId: string, patches: LbPatch[] = []): string | null {
  const lesson = (data.course?.lessons || []).find((row: any) => String(row?.id || '') === lessonId)
  if (!lesson) return null
  if (isNativeLesson(lesson)) return nativeLessonPage(data.course, lessonId, patches)
  return htmlHolder(lesson)?.holder?.srcdoc ?? null
}

export function riseLessons(data: RiseData): RiseLesson[] {
  return (data.course?.lessons || []).map((lesson: any) => ({
    id: String(lesson?.id || ''),
    title: String(lesson?.title || 'Lección sin título'),
    html: htmlHolder(lesson)?.holder?.srcdoc ?? null,
  })).filter((lesson: RiseLesson) => lesson.id)
}

// ── Rutas virtuales de las lecciones ─────────────────────────────────────────

/**
 * Una lección no es un archivo, así que se le da una ruta que no pueda
 * chocar con ninguna del paquete. El prefijo la identifica sin ambigüedad
 * para quien sirve y para quien exporta.
 */
const LESSON = /^~leccion\/([A-Za-z0-9_-]+)\.html$/

export function riseLessonPath(id: string): string {
  return `~leccion/${id}.html`
}

export function riseLessonId(path: string): string {
  return LESSON.exec(path)?.[1] || ''
}

export function isRiseLessonPath(path: string): boolean {
  return LESSON.test(path)
}

/**
 * Devuelve los datos con las correcciones metidas dentro de cada lección.
 *
 * No se reescribe el HTML aquí: se le añade el mismo script que aplica las
 * ediciones en el navegador, el que usa todo lo demás. Una sola forma de
 * aplicar una corrección, y por tanto una sola forma de equivocarse.
 */
export function riseWithEdits(
  data: RiseData,
  patches: Record<string, LbPatch[]>,
  inject: (html: string, pagePatches: LbPatch[]) => string
): RiseData {
  // Las lecciones hechas con bloques de Rise no llevan documento donde meter
  // un script: sus correcciones se escriben en los propios datos. Como parte de
  // ese texto vive fuera de la lección (las tarjetas, en course.mondrian), se
  // trabaja sobre una copia del curso entero y el original no se toca.
  const cover = patches[LB_RISE_COVER]
  if (cover?.length) {
    // La portada sale del curso y de las etiquetas del idioma: se copian los dos.
    const raw = { ...data.raw, course: structuredClone(data.course), labelSet: structuredClone(data.raw.labelSet) }
    applyCoverEdits(raw, cover)
    data = { ...data, raw, course: raw.course }
  }

  const natives = (data.course?.lessons || []).filter(
    (lesson: any) => patches[riseLessonPath(String(lesson?.id || ''))]?.length && isNativeLesson(lesson)
  )
  if (natives.length) {
    const course = structuredClone(data.course)
    for (const lesson of natives) {
      const id = String(lesson.id)
      applyNativeEdits(course, id, patches[riseLessonPath(id)])
    }
    data = { ...data, course }
  }

  const lessons = (data.course?.lessons || []).map((lesson: any) => {
    const pagePatches = patches[riseLessonPath(String(lesson?.id || ''))]
    if (!pagePatches?.length || isNativeLesson(lesson)) return lesson
    const found = htmlHolder(lesson)
    if (!found) return lesson

    const items = lesson.items.map((block: any) => {
      if (block?.type !== 'html') return block
      const inner = (block.items || []).map((row: any) =>
        row === found.holder ? { ...row, srcdoc: inject(row.srcdoc, pagePatches) } : row
      )
      return { ...block, items: inner }
    })
    return { ...lesson, items }
  })
  return { ...data, course: { ...data.course, lessons } }
}
