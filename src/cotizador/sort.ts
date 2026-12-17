/**
 * Cotizador — orden del listado. Cada carpeta recuerda el suyo en el navegador;
 * mientras no se elija otro, es por fecha de actualización, lo más reciente primero.
 */
import type { QuoteListItem } from './api'
import { STAGES } from './meta'

export type SortKey =
  | 'fecha' | 'fecha-asc' | 'creada' | 'creada-asc'
  | 'cliente' | 'cliente-desc' | 'inversion' | 'inversion-asc' | 'seguimiento' | 'vistas'

export const DEFAULT_SORT: SortKey = 'fecha'

/** Opciones del selector, agrupadas. */
export const SORT_GROUPS: Array<[string, Array<[SortKey, string]>]> = [
  ['Fecha', [
    ['fecha', 'Actualización: más reciente'],
    ['fecha-asc', 'Actualización: más antigua'],
    ['creada', 'Creación: más reciente'],
    ['creada-asc', 'Creación: más antigua'],
  ]],
  ['Cliente', [
    ['cliente', 'Cliente: A a Z'],
    ['cliente-desc', 'Cliente: Z a A'],
  ]],
  ['Inversión', [
    ['inversion', 'Inversión: mayor a menor'],
    ['inversion-asc', 'Inversión: menor a mayor'],
  ]],
  ['Gestión', [
    ['seguimiento', 'Seguimiento comercial'],
    ['vistas', 'Más vistas'],
  ]],
]
const VALID = new Set<string>(SORT_GROUPS.flatMap(([, options]) => options.map(([key]) => key)))

const time = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0)
const byText = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true })
const stageOrder = (stage: string | null | undefined) => STAGES.findIndex(([key]) => key === stage) // sin seguimiento = -1, primero
/** Pesos y dólares no se comparan entre sí: primero se agrupa por moneda. */
const byAmount = (dir: 1 | -1) => (a: QuoteListItem, b: QuoteListItem) =>
  byText(a.currency || 'COP', b.currency || 'COP') || dir * ((Number(a.totalFinal) || 0) - (Number(b.totalFinal) || 0))

const COMPARE: Record<SortKey, (a: QuoteListItem, b: QuoteListItem) => number> = {
  'fecha': (a, b) => time(b.updatedAt) - time(a.updatedAt),
  'fecha-asc': (a, b) => time(a.updatedAt) - time(b.updatedAt),
  'creada': (a, b) => time(b.createdAt) - time(a.createdAt),
  'creada-asc': (a, b) => time(a.createdAt) - time(b.createdAt),
  'cliente': (a, b) => byText(a.clientName, b.clientName),
  'cliente-desc': (a, b) => byText(b.clientName, a.clientName),
  'inversion': byAmount(-1),
  'inversion-asc': byAmount(1),
  'seguimiento': (a, b) => stageOrder(a.stage) - stageOrder(b.stage),
  'vistas': (a, b) => (b.views || 0) - (a.views || 0),
}

/** Copia ordenada; los empates se resuelven por fecha de actualización. */
export const sortQuotes = (quotes: QuoteListItem[], key: SortKey) =>
  [...quotes].sort((a, b) => COMPARE[key](a, b) || COMPARE[DEFAULT_SORT](a, b))

const STORE = 'cotizador:orden'
export type SortMap = Record<string, SortKey>
/** Orden elegido en cada carpeta ('' = todas). */
export function readSorts(): SortMap {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '{}')
    return Object.fromEntries(Object.entries(raw ?? {}).filter(([, v]) => VALID.has(v as string))) as SortMap
  } catch { return {} }
}
export function saveSorts(map: SortMap) {
  try { localStorage.setItem(STORE, JSON.stringify(map)) } catch { /* sin almacenamiento: vale para esta visita */ }
}
