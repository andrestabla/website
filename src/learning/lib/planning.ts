/**
 * Learning Builder · la planeación pedagógica de un programa o un curso.
 *
 * Es opcional. Cuando existe, es el contrato del que parten los recursos y
 * las actividades de esa carpeta: la IA la recibe como contexto al proponer
 * cualquier pieza de adentro, y el equipo la tiene a mano al escribir.
 *
 * La pueden escribir el gestor, el autor y el diseñador instruccional, a mano,
 * desde un archivo base que suban (un microcurrículo, un syllabus) o con el
 * asistente de IA, que completa o reorganiza los campos sin pisar lo que ya
 * está bien.
 *
 * Lo importa la UI y también el API, así que no puede depender de React.
 */

export type LbPlanning = {
  /** Objetivos o resultados de aprendizaje. */
  outcomes: string[]
  methodology: string
  /** Texto libre: «16 semanas», «48 horas de trabajo». */
  duration: string
  /** Créditos académicos, si aplica. */
  credits: number | null
  /** Área temática o disciplinar. */
  area: string
  /** Actividades de aprendizaje. */
  activities: string[]
  /** Recursos o herramientas sugeridas. */
  tools: string[]
  /** Referentes bibliográficos, en APA 7. */
  references: string[]
}

export type LbPlanningField = keyof LbPlanning

export type LbPlanningFieldSpec = {
  key: LbPlanningField
  label: string
  hint: string
  kind: 'list' | 'text' | 'line' | 'number'
  /** Cómo se llama cada elemento de una lista, para el botón de añadir. */
  item?: string
}

export const LB_PLANNING_FIELDS: LbPlanningFieldSpec[] = [
  { key: 'area', label: 'Área temática o disciplinar', hint: 'El campo de conocimiento en que se inscribe.', kind: 'line' },
  { key: 'duration', label: 'Duración', hint: 'Por ejemplo: 16 semanas, 48 horas de trabajo.', kind: 'line' },
  { key: 'credits', label: 'Créditos', hint: 'Si aplica.', kind: 'number' },
  { key: 'outcomes', label: 'Objetivos o resultados de aprendizaje', hint: 'Lo que la persona será capaz de hacer al terminar. Uno por fila.', kind: 'list', item: 'resultado' },
  { key: 'methodology', label: 'Metodología', hint: 'Cómo se aprende: enfoque, momentos, modalidad, acompañamiento.', kind: 'text' },
  { key: 'activities', label: 'Actividades de aprendizaje', hint: 'Lo que hace quien aprende: talleres, casos, cuestionarios, proyectos.', kind: 'list', item: 'actividad' },
  { key: 'tools', label: 'Recursos o herramientas sugeridas', hint: 'OVA, lecturas, videos, simuladores, software.', kind: 'list', item: 'recurso' },
  { key: 'references', label: 'Referentes bibliográficos', hint: 'En APA 7, una referencia por fila.', kind: 'list', item: 'referencia' },
]

export const LB_PLANNING_FIELD_KEYS = LB_PLANNING_FIELDS.map((field) => field.key)

export function emptyPlanning(): LbPlanning {
  return { outcomes: [], methodology: '', duration: '', credits: null, area: '', activities: [], tools: [], references: [] }
}

const LIMITS = { line: 200, text: 6000, item: 1200, items: 40 }

function line(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function paragraph(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : ''
}

function list(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split('\n') : []
  return raw
    .map((item) => line(typeof item === 'object' && item ? (item as any).text ?? (item as any).title : item, LIMITS.item))
    .map((item) => item.replace(/^[-•*·]\s*|^\d+[.)]\s*/, ''))
    .filter(Boolean)
    .slice(0, LIMITS.items)
}

function credits(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(',', '.')) : NaN
  return Number.isFinite(number) && number >= 0 && number <= 60 ? Math.round(number * 10) / 10 : null
}

/** Normaliza lo que llegue —de la UI, de la base o de la IA— a la forma de siempre. */
export function sanitizePlanning(value: unknown): LbPlanning {
  const input = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  return {
    outcomes: list(input.outcomes),
    methodology: paragraph(input.methodology, LIMITS.text),
    duration: line(input.duration, LIMITS.line),
    credits: credits(input.credits),
    area: line(input.area, LIMITS.line),
    activities: list(input.activities),
    tools: list(input.tools),
    references: list(input.references),
  }
}

/** ¿Tiene algo escrito este campo? */
export function fieldFilled(planning: LbPlanning, key: LbPlanningField): boolean {
  const value = planning[key]
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'number') return true
  return !!value
}

/** Cuántos de los campos están escritos, para decir «5 de 8». */
export function planningProgress(planning: LbPlanning): { filled: number; total: number } {
  return { filled: LB_PLANNING_FIELD_KEYS.filter((key) => fieldFilled(planning, key)).length, total: LB_PLANNING_FIELD_KEYS.length }
}

export function isPlanningEmpty(planning: LbPlanning): boolean {
  return planningProgress(planning).filled === 0
}

/** ¿Dice lo mismo este campo en las dos planeaciones? */
export function sameField(a: LbPlanning, b: LbPlanning, key: LbPlanningField): boolean {
  return JSON.stringify(a[key]) === JSON.stringify(b[key])
}

/** La planeación como texto para dársela a la IA. Los campos vacíos no se nombran. */
export function planningAsText(planning: LbPlanning): string {
  return LB_PLANNING_FIELDS.filter((field) => fieldFilled(planning, field.key))
    .map((field) => {
      const value = planning[field.key]
      if (Array.isArray(value)) return `${field.label}:\n${value.map((item) => `- ${item}`).join('\n')}`
      return `${field.label}: ${value}`
    })
    .join('\n')
}

// ── El archivo base ──────────────────────────────────────────────────────────

/** Un documento subido para completar la planeación o para orientar a la IA. */
export type LbPlanningSource = {
  id: string
  name: string
  format: string
  chars: number
  truncated: boolean
  createdAt: string
}

export const LB_PLANNING_MAX_SOURCES = 4

/** Lo que el API devuelve de una planeación. */
export type LbPlanningPayload = {
  folderId: string
  data: LbPlanning
  sources: LbPlanningSource[]
  updatedAt: string | null
  updatedByName: string | null
}
