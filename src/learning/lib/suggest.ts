/**
 * Qué crear a partir de la planeación pedagógica.
 *
 * La planeación ya dice qué actividades hace quien aprende y con qué recursos:
 * al crear un recurso no hay que volver a pensarlo, basta con leerla. Aquí no
 * hay IA: se lee lo escrito, se le pone el tipo que sus palabras indican y se
 * propone un título. Quien crea decide, y puede cambiarlo todo.
 */
import type { LbPlanning } from './planning'
import type { LbResourceKind } from './resources'

export type LbSuggestion = {
  kind: LbResourceKind
  title: string
  /** La línea de la planeación de la que sale, entera. */
  from: string
  /** De qué campo de la planeación viene. */
  field: 'activities' | 'tools'
  /** La carpeta cuya planeación lo dice. */
  folderName: string
}

const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/** Lo que una línea pide, por las palabras que usa. El orden importa: gana lo más específico. */
const KIND_WORDS: Array<[LbResourceKind, RegExp]> = [
  ['CUESTIONARIO', /\b(cuestionario|quiz|autocalificable|examen|prueba (corta|objetiva|diagnostica)|seleccion (multiple|unica)|preguntas? de (seleccion|opcion))/],
  ['PODCAST', /\b(podcast|audio|episodio)\b/],
  ['VIDEO', /\b(videos?|videoclase|capsula|screencast|tutorial en video)\b/],
  ['INFOGRAFIA', /\b(infografia|poster|linea de tiempo|mapa (conceptual|mental))\b/],
  ['JUEGO', /\b(juego|gamific|crucigrama|sopa de letras|trivia)/],
  ['OVA', /\b(ova|objeto virtual|unidad interactiva|leccion interactiva)\b/],
  ['INTERACTIVE', /\b(presentacion interactiva|interactiv[oa]|simulador|simulacion)\b/],
  ['LECTURA', /\b(lectura|articulo|capitulo|documento de estudio|guia de estudio|cartilla|texto base)\b/],
]

function kindOf(line: string, fallback: LbResourceKind | null): LbResourceKind | null {
  const text = plain(line)
  for (const [kind, words] of KIND_WORDS) if (words.test(text)) return kind
  return fallback
}

/** La primera frase de la línea: lo que la nombra, sin su descripción. */
export function suggestionTitle(line: string): string {
  const text = line.replace(/\s+/g, ' ').trim()
  const end = /[.?!][»”"')\]]*(?=\s|$)/.exec(text)
  let title = end ? text.slice(0, end.index + end[0].length) : text
  // Un título no acaba en punto, pero sí en la interrogación que es suya.
  title = title.replace(/\.$/, '').trim()
  if (title.length > 110) title = `${title.slice(0, 107).replace(/\s+\S*$/, '')}…`
  return title
}

export const sameTitle = (a: string, b: string) => plain(a).replace(/[^a-z0-9]+/g, ' ').trim() === plain(b).replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Las sugerencias de una carpeta: primero las de su propia planeación y después
 * las de las carpetas madre. Una actividad siempre da algo que crear (por
 * defecto, una tarea); un recurso solo si dice qué pieza es.
 */
export function suggestFromPlanning(plans: Array<{ folderName: string; data: LbPlanning }>): LbSuggestion[] {
  const out: LbSuggestion[] = []
  for (const plan of plans) {
    for (const field of ['activities', 'tools'] as const) {
      for (const line of plan.data[field] || []) {
        if (!line || !line.trim()) continue
        const kind = kindOf(line, field === 'activities' ? 'TAREA' : null)
        if (!kind) continue
        const title = suggestionTitle(line)
        if (!title || out.some((row) => sameTitle(row.title, title))) continue
        out.push({ kind, title, from: line.trim(), field, folderName: plan.folderName })
      }
    }
  }
  return out.slice(0, 24)
}
