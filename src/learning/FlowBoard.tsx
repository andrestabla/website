/**
 * Learning Builder — el tablero del flujo.
 *
 * Los recursos de un workspace, o de la carpeta abierta, repartidos por la
 * etapa en la que van. La biblioteca responde «dónde está guardado»; esto
 * responde «dónde está detenido»: qué espera aprobación, qué lleva días en la
 * misma etapa, qué tiene comentarios sin atender.
 *
 * Arriba, el flujo entero de un vistazo: cuántos hay en cada etapa, cuántos
 * esperan algo de quien mira y cuántos llevan parados más de una semana; y
 * unos filtros para quedarse solo con esos. En cada tarjeta, la ruta completa
 * del recurso —sus cuatro etapas, con el estado de cada una— y no solo la
 * columna en la que cayó.
 *
 * Es de solo lectura a propósito. Un recurso no cambia de etapa arrastrándolo:
 * cambia cuando el gestor aprueba la etapa en la que está, que es un acto con
 * responsable. Desde aquí se abre el recurso, que entra por esa etapa.
 */
import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Hand, MessageSquare } from 'lucide-react'
import { timeAgo, type ResourceRow } from './lib/api'
import { LB_TURN_LABEL, flowState, isActionable } from './lib/flow'
import { kindSpec } from './lib/resources'
import type { LbRole } from './lib/roles'
import { LB_STAGE_KEYS, LB_STAGE_SPECS, LB_STAGE_STATUS_LABEL, type LbStageKey, type LbStageStatus } from './lib/stages'

type Column = LbStageKey | 'done'
type Filter = 'all' | 'mine' | 'review' | 'stale' | 'comments'
type Card = { resource: ResourceRow; flow: ReturnType<typeof flowState>; since?: string; stale: boolean }

/** A partir de cuántos días en la misma etapa conviene mirarlo. */
const STALE_DAYS = 7
/** Cuántas tarjetas enseña una columna antes de pedir que se despliegue. */
const COLUMN_PAGE = 12

/** El color de cada columna en la barra del flujo. */
const COLUMN_TONE: Record<Column, string> = {
  texto: 'bg-sky-400',
  guion: 'bg-indigo-400',
  producido: 'bg-violet-500',
  entregado: 'bg-amber-400',
  done: 'bg-emerald-500',
}

function daysSince(iso: string | undefined): number | null {
  if (!iso) return null
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  return Number.isFinite(days) ? days : null
}

/** La ruta de un recurso: sus cuatro etapas, cada una con el color de su estado. */
function Route({ progress, current, done }: {
  progress: Partial<Record<LbStageKey, LbStageStatus>> | undefined
  current: LbStageKey
  done: boolean
}) {
  const stages = progress || {}
  const label = LB_STAGE_KEYS.map((key) => {
    const skipped = key === 'texto' && !stages.texto
    const status = skipped ? 'no aplica' : stages[key] ? LB_STAGE_STATUS_LABEL[stages[key]!].toLowerCase() : key === current ? 'en curso' : 'pendiente'
    return `${LB_STAGE_SPECS[key].label}: ${status}`
  }).join(' · ')
  return (
    <div className="mt-2.5 flex gap-1" role="img" aria-label={label} title={label}>
      {LB_STAGE_KEYS.map((key) => {
        const status = stages[key]
        const skipped = key === 'texto' && !stages.texto
        const tone = skipped ? 'bg-slate-100'
          : status === 'APROBADA' || done ? 'bg-emerald-500'
          : status === 'EN_REVISION' ? 'bg-amber-400'
          : key === current ? 'bg-lb-accent-500'
          : 'bg-slate-200'
        return <span key={key} className={`h-1.5 flex-1 rounded-full ${tone}`} />
      })}
    </div>
  )
}

export function FlowBoard({ resources, role, onOpen, emptyHint }: {
  resources: ResourceRow[]
  role: LbRole | null
  onOpen: (resource: ResourceRow) => void
  /** Qué decir cuando ninguno de los recursos a la vista lleva flujo. */
  emptyHint: string
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [expanded, setExpanded] = useState<Partial<Record<Column, boolean>>>({})

  const { cards, outside } = useMemo(() => {
    const list: Card[] = []
    let out = 0
    for (const resource of resources) {
      const flow = flowState(role, resource.progress)
      if (!flow.inFlow) { out += 1; continue }
      const since = resource.progressAt?.[flow.stage]
      const days = daysSince(since)
      list.push({ resource, flow, since, stale: !flow.done && days !== null && days >= STALE_DAYS })
    }
    return { cards: list, outside: out }
  }, [resources, role])

  const columnOf = (card: Card): Column => (card.flow.done ? 'done' : card.flow.stage)
  const matches: Record<Filter, (card: Card) => boolean> = {
    all: () => true,
    mine: (card) => isActionable(card.flow.turn),
    review: (card) => !card.flow.done && card.flow.status === 'EN_REVISION',
    stale: (card) => card.stale,
    comments: (card) => !!card.resource.openComments,
  }
  const count = (key: Filter) => cards.filter(matches[key]).length

  if (!cards.length) {
    return (
      <div className="grid min-h-[30vh] place-items-center rounded-2xl border border-dashed border-slate-300 text-center">
        <div className="max-w-md px-6">
          <div className="text-sm font-semibold text-slate-600">Ningún recurso de aquí lleva flujo de etapas todavía</div>
          <p className="mt-1 text-lb-sm text-slate-500">{emptyHint}</p>
        </div>
      </div>
    )
  }

  const order: Column[] = [...LB_STAGE_KEYS, 'done']
  const totals = new Map<Column, number>(order.map((column) => [column, cards.filter((card) => columnOf(card) === column).length]))
  const completed = totals.get('done') || 0
  const mine = count('mine')
  const stale = count('stale')
  // El filtro elegido puede quedarse sin nada al cambiar de carpeta: entonces vale «todo».
  const active: Filter = filter !== 'all' && count(filter) === 0 ? 'all' : filter
  const shown = cards.filter(matches[active])

  const columns = new Map<Column, Card[]>()
  for (const card of shown) columns.set(columnOf(card), [...(columns.get(columnOf(card)) || []), card])
  // En cada columna, primero lo que pide algo a quien mira; después, lo que más lleva ahí.
  for (const list of columns.values()) {
    list.sort((a, b) =>
      Number(isActionable(b.flow.turn)) - Number(isActionable(a.flow.turn)) ||
      new Date(a.since || a.resource.updatedAt).getTime() - new Date(b.since || b.resource.updatedAt).getTime()
    )
  }

  const filters: Array<{ key: Filter; label: string; hint: string }> = [
    { key: 'all', label: 'Todo', hint: 'Todos los recursos con flujo de etapas' },
    { key: 'mine', label: 'Me toca', hint: 'Lo que espera que escribas, revises o apruebes' },
    { key: 'review', label: 'En revisión', hint: 'Etapas que esperan el visto bueno' },
    { key: 'stale', label: 'Detenidos', hint: `Más de ${STALE_DAYS} días en la misma etapa` },
    { key: 'comments', label: 'Con comentarios', hint: 'Con hilos de comentarios sin atender' },
  ]

  return (
    <div>
      {/* El flujo entero de un vistazo */}
      <section aria-label="Resumen del flujo" className="mb-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <div className="text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500">Flujo de producción</div>
            <div className="mt-0.5 text-lb-lg font-black tracking-tight text-slate-900">
              {completed} de {cards.length} completo{completed === 1 ? '' : 's'}
              <span className="ml-2 text-lb-sm font-semibold text-slate-500">{Math.round((completed / cards.length) * 100)} %</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-lb-sm">
            <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-bold ${mine ? 'bg-lb-accent-50 text-lb-accent-800' : 'bg-slate-100 text-slate-500'}`}>
              <Hand size={13} /> {mine ? `${mine} espera${mine === 1 ? '' : 'n'} algo de ti` : 'Nada espera por ti'}
            </span>
            {stale > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1 font-bold text-rose-700">
                <AlertTriangle size={13} /> {stale} detenido{stale === 1 ? '' : 's'} más de {STALE_DAYS} días
              </span>
            )}
          </div>
        </div>

        <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          {order.map((column) => {
            const total = totals.get(column) || 0
            return total ? <span key={column} className={COLUMN_TONE[column]} style={{ width: `${(total / cards.length) * 100}%` }} /> : null
          })}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-lb-xs text-slate-600">
          {order.map((column) => (
            <li key={column} className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${COLUMN_TONE[column]}`} aria-hidden />
              {column === 'done' ? 'Completo' : LB_STAGE_SPECS[column].label}
              <span className="font-bold text-slate-900">{totals.get(column) || 0}</span>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3" role="tablist" aria-label="Filtrar el tablero">
          {filters.map((item) => {
            const total = count(item.key)
            const selected = active === item.key
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={selected}
                disabled={item.key !== 'all' && total === 0}
                onClick={() => setFilter(item.key)}
                title={item.hint}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-lb-xs font-bold transition disabled:cursor-default disabled:opacity-45 ${
                  selected ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                {item.label}
                <span className={selected ? 'text-white/70' : 'text-slate-400'}>{total}</span>
              </button>
            )
          })}
        </div>
      </section>

      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="grid min-w-[980px] grid-cols-5 items-start gap-3">
          {order.map((column) => {
            const list = columns.get(column) || []
            const spec = column === 'done' ? null : LB_STAGE_SPECS[column]
            const waiting = list.filter((card) => isActionable(card.flow.turn)).length
            const open = !!expanded[column]
            const visible = open ? list : list.slice(0, COLUMN_PAGE)
            return (
              <section key={column} aria-label={spec ? spec.label : 'Flujo completo'} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-slate-100/60">
                <header className="px-3 pb-2 pt-3">
                  <div className="flex items-center gap-2">
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-lb-2xs font-black ${spec ? 'bg-white text-slate-600 ring-1 ring-slate-200' : 'bg-emerald-100 text-emerald-700'}`}>
                      {spec ? spec.n : <CheckCircle2 size={13} />}
                    </span>
                    <h3 className="min-w-0 flex-1 truncate text-lb-sm font-bold text-slate-700" title={spec?.hint}>{spec ? spec.label : 'Completo'}</h3>
                    <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-lb-2xs font-bold text-slate-500 ring-1 ring-slate-200">{list.length}</span>
                  </div>
                  <div className={`mt-2 h-1 rounded-full ${COLUMN_TONE[column]}`} aria-hidden />
                  {waiting > 0 && (
                    <div className="mt-1.5 text-lb-2xs font-bold text-lb-accent-700">{waiting} espera{waiting === 1 ? '' : 'n'} algo de ti</div>
                  )}
                </header>
                <div className="flex flex-col gap-2 px-2 pb-2">
                  {list.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 px-3 py-5 text-center text-lb-xs text-slate-500">Nada aquí</div>}
                  {visible.map(({ resource, flow, since, stale: stuck }) => (
                    <button
                      key={resource.id}
                      type="button"
                      onClick={() => onOpen(resource)}
                      className={`rounded-xl border bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-lb-accent-400 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-lb-accent-500 ${
                        isActionable(flow.turn) ? 'border-lb-accent-300' : stuck ? 'border-rose-200' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-lb-2xs font-bold uppercase tracking-wide text-slate-500">
                        <span>{kindSpec(resource.kind).short}</span>
                        {resource.clientCode && <span className="truncate font-mono normal-case text-lb-accent-600">{resource.clientCode}</span>}
                      </div>
                      <div className="mt-1 line-clamp-3 text-lb-sm font-bold leading-snug text-slate-800">{resource.title}</div>
                      <Route progress={resource.progress} current={flow.stage} done={flow.done} />
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-lb-2xs">
                        {!flow.done && (
                          <span className={`rounded-full px-1.5 py-0.5 font-bold ${flow.status === 'EN_REVISION' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                            {LB_STAGE_STATUS_LABEL[flow.status]}
                          </span>
                        )}
                        {flow.turn && (
                          <span className={`rounded-full px-1.5 py-0.5 font-bold ${isActionable(flow.turn) ? 'bg-lb-accent-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                            {LB_TURN_LABEL[flow.turn]}
                          </span>
                        )}
                        {!!resource.openComments && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700" title="Comentarios sin atender">
                            <MessageSquare size={10} /> {resource.openComments}
                          </span>
                        )}
                      </div>
                      {!flow.done && (
                        <div className={`mt-2 inline-flex items-center gap-1 text-lb-2xs ${stuck ? 'font-bold text-rose-600' : 'text-slate-500'}`}>
                          <Clock size={10} /> {since ? `En esta etapa ${timeAgo(since)}` : `Editado ${timeAgo(resource.updatedAt)}`}
                        </div>
                      )}
                    </button>
                  ))}
                  {list.length > COLUMN_PAGE && (
                    <button
                      type="button"
                      onClick={() => setExpanded((value) => ({ ...value, [column]: !open }))}
                      className="rounded-xl border border-dashed border-slate-300 px-3 py-2 text-lb-xs font-bold text-slate-600 hover:border-slate-400 hover:bg-white"
                    >
                      {open ? 'Ver menos' : `Ver ${list.length - COLUMN_PAGE} más`}
                    </button>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      </div>
      {outside > 0 && (
        <p className="mt-3 text-lb-xs text-slate-500">
          {outside} recurso{outside === 1 ? '' : 's'} de aquí no aparece{outside === 1 ? '' : 'n'} en el tablero: son anteriores al flujo de etapas y no tienen
          ninguna con estado. Entran al tablero en cuanto se les sube un documento o se cambia el estado de una etapa.
        </p>
      )}
    </div>
  )
}
