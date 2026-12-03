/**
 * Learning Builder — el tablero del flujo.
 *
 * Los recursos de un workspace, o de la carpeta abierta, repartidos por la
 * etapa en la que van. La biblioteca responde «dónde está guardado»; esto
 * responde «dónde está detenido»: qué espera aprobación, qué lleva días en la
 * misma etapa, qué tiene comentarios sin atender.
 *
 * Es de solo lectura a propósito. Un recurso no cambia de etapa arrastrándolo:
 * cambia cuando el gestor aprueba la etapa en la que está, que es un acto con
 * responsable. Desde aquí se abre el recurso, que entra por esa etapa.
 */
import { CheckCircle2, Clock, MessageSquare } from 'lucide-react'
import { timeAgo, type ResourceRow } from './lib/api'
import { LB_TURN_LABEL, flowState, isActionable } from './lib/flow'
import { kindSpec } from './lib/resources'
import type { LbRole } from './lib/roles'
import { LB_STAGE_KEYS, LB_STAGE_SPECS, LB_STAGE_STATUS_LABEL, type LbStageKey } from './lib/stages'

type Column = LbStageKey | 'done'

/** A partir de cuántos días en la misma etapa conviene mirarlo. */
const STALE_DAYS = 7

function daysSince(iso: string | undefined): number | null {
  if (!iso) return null
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  return Number.isFinite(days) ? days : null
}

export function FlowBoard({ resources, role, onOpen, emptyHint }: {
  resources: ResourceRow[]
  role: LbRole | null
  onOpen: (resource: ResourceRow) => void
  /** Qué decir cuando ninguno de los recursos a la vista lleva flujo. */
  emptyHint: string
}) {
  const columns = new Map<Column, Array<{ resource: ResourceRow; flow: ReturnType<typeof flowState>; since?: string }>>()
  let outside = 0
  for (const resource of resources) {
    const flow = flowState(role, resource.progress)
    if (!flow.inFlow) { outside += 1; continue }
    const column: Column = flow.done ? 'done' : flow.stage
    const since = resource.progressAt?.[flow.stage]
    columns.set(column, [...(columns.get(column) || []), { resource, flow, since }])
  }
  // En cada columna, primero lo que pide algo a quien mira; después, lo que más lleva ahí.
  for (const list of columns.values()) {
    list.sort((a, b) =>
      Number(isActionable(b.flow.turn)) - Number(isActionable(a.flow.turn)) ||
      new Date(a.since || a.resource.updatedAt).getTime() - new Date(b.since || b.resource.updatedAt).getTime()
    )
  }
  const inFlow = resources.length - outside

  if (!inFlow) {
    return (
      <div className="grid min-h-[30vh] place-items-center rounded-2xl border border-dashed border-slate-300 text-center">
        <div className="max-w-md px-6">
          <div className="text-sm font-semibold text-slate-600">Ningún recurso de aquí lleva flujo de etapas todavía</div>
          <p className="mt-1 text-lb-sm text-slate-400">{emptyHint}</p>
        </div>
      </div>
    )
  }

  const order: Column[] = [...LB_STAGE_KEYS, 'done']
  return (
    <div>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="grid min-w-[980px] grid-cols-5 gap-3">
          {order.map((column) => {
            const list = columns.get(column) || []
            const spec = column === 'done' ? null : LB_STAGE_SPECS[column]
            return (
              <section key={column} aria-label={spec ? spec.label : 'Flujo completo'} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-slate-100/60">
                <header className="flex items-center gap-2 px-3 pb-2 pt-3">
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-lb-2xs font-black ${spec ? 'bg-white text-slate-600 ring-1 ring-slate-200' : 'bg-emerald-100 text-emerald-700'}`}>
                    {spec ? spec.n : <CheckCircle2 size={13} />}
                  </span>
                  <h3 className="min-w-0 flex-1 truncate text-lb-sm font-bold text-slate-700" title={spec?.hint}>{spec ? spec.label : 'Completo'}</h3>
                  <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-lb-2xs font-bold text-slate-500 ring-1 ring-slate-200">{list.length}</span>
                </header>
                <div className="flex flex-col gap-2 px-2 pb-2">
                  {list.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 px-3 py-5 text-center text-lb-xs text-slate-400">Nada aquí</div>}
                  {list.map(({ resource, flow, since }) => {
                    const days = daysSince(since)
                    const stale = !flow.done && days !== null && days >= STALE_DAYS
                    return (
                      <button
                        key={resource.id}
                        type="button"
                        onClick={() => onOpen(resource)}
                        className={`rounded-xl border bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-lb-accent-400 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-lb-accent-500 ${
                          isActionable(flow.turn) ? 'border-lb-accent-300' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-lb-2xs font-bold uppercase tracking-wide text-slate-400">
                          <span>{kindSpec(resource.kind).short}</span>
                          {resource.clientCode && <span className="truncate font-mono normal-case text-lb-accent-600">{resource.clientCode}</span>}
                        </div>
                        <div className="mt-1 line-clamp-3 text-lb-sm font-bold leading-snug text-slate-800">{resource.title}</div>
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
                          <div className={`mt-2 inline-flex items-center gap-1 text-lb-2xs ${stale ? 'font-bold text-rose-600' : 'text-slate-400'}`}>
                            <Clock size={10} /> {since ? `En esta etapa ${timeAgo(since)}` : `Editado ${timeAgo(resource.updatedAt)}`}
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      </div>
      {outside > 0 && (
        <p className="mt-3 text-lb-xs text-slate-400">
          {outside} recurso{outside === 1 ? '' : 's'} de aquí no aparece{outside === 1 ? '' : 'n'} en el tablero: son anteriores al flujo de etapas y no tienen
          ninguna con estado. Entran al tablero en cuanto se les sube un documento o se cambia el estado de una etapa.
        </p>
      )}
    </div>
  )
}
