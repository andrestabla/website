/**
 * Learning Builder — la bandeja: lo que espera a quien entra.
 *
 * Antes de elegir un workspace y buscar en sus carpetas, lo primero es saber
 * qué hay para uno: qué espera su aprobación, qué le toca escribir o
 * producir, qué puede revisar, y qué dejó en manos de otro. Reúne todos los
 * workspaces, porque el trabajo de una persona no se parte por cliente.
 *
 * Solo salen los recursos que llevan flujo de etapas. Cada fila abre el
 * recurso, que entra directamente por la etapa en la que va.
 */
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Clock, Inbox, MessageSquare } from 'lucide-react'
import { timeAgo, type InboxItem } from './lib/api'
import { kindSpec } from './lib/resources'
import { LB_STAGE_SPECS } from './lib/stages'

const GROUPS: Array<{ turn: InboxItem['turn']; title: string; hint: string; tone: string }> = [
  { turn: 'assigned', title: 'Comentarios a tu nombre', hint: 'Hilos que te asignaron y siguen sin atender.', tone: 'bg-rose-100 text-rose-800' },
  { turn: 'approve', title: 'Por aprobar', hint: 'Etapas en revisión que esperan tu visto bueno para que el flujo siga.', tone: 'bg-amber-100 text-amber-800' },
  { turn: 'write', title: 'Te toca', hint: 'Etapas en curso que escribe o produce tu rol.', tone: 'bg-lb-accent-100 text-lb-accent-800' },
  { turn: 'review', title: 'Para revisar', hint: 'Etapas en revisión que puedes leer y comentar.', tone: 'bg-sky-100 text-sky-800' },
  { turn: 'waiting', title: 'Esperando aprobación', hint: 'Lo que pusiste en revisión y está en manos de quien aprueba.', tone: 'bg-slate-100 text-slate-600' },
]

/** A partir de cuántos días sin moverse se resalta. */
const STALE_DAYS = 7

export function InboxPanel({ items, loading, manyWorkspaces }: {
  items: InboxItem[]
  loading: boolean
  /** Con un solo workspace no hace falta repetir su nombre en cada fila. */
  manyWorkspaces: boolean
}) {
  const actionable = items.filter((item) => item.turn !== 'waiting').length

  return (
    <section aria-labelledby="lb-bandeja" className="mb-10">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 id="lb-bandeja" className="text-2xl font-black tracking-tight">Tu trabajo</h1>
        {!loading && (
          <span className="text-sm text-slate-500">
            {actionable ? `${actionable} recurso${actionable === 1 ? '' : 's'} espera${actionable === 1 ? '' : 'n'} algo de ti` : 'Nada espera por ti ahora mismo'}
          </span>
        )}
      </div>

      {loading ? (
        <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" role="status" aria-label="Cargando tu trabajo" />
      ) : items.length === 0 ? (
        <div className="flex items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white/60 px-5 py-4 text-lb-sm text-slate-500">
          <CheckCircle2 size={18} className="shrink-0 text-emerald-500" />
          <span>
            No tienes etapas por escribir, revisar ni aprobar. Aquí aparecerán los recursos en cuanto entren al flujo de
            etapas y les toque a tu rol.
          </span>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {GROUPS.map((group) => {
            const rows = items.filter((item) => item.turn === group.turn)
            if (!rows.length) return null
            return (
              <div key={group.turn} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
                  <Inbox size={14} className="text-slate-500" />
                  <h2 className="text-lb-sm font-bold text-slate-800">{group.title}</h2>
                  <span className={`rounded-full px-2 py-0.5 text-lb-2xs font-bold ${group.tone}`}>{rows.length}</span>
                  <span className="hidden min-w-0 flex-1 truncate text-right text-lb-2xs text-slate-500 sm:block">{group.hint}</span>
                </div>
                <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                  {rows.map((item) => {
                    const days = Math.floor((Date.now() - new Date(item.since).getTime()) / 86_400_000)
                    const stale = days >= STALE_DAYS
                    return (
                      <li key={item.id}>
                        <Link
                          to={`/ecosistema/learning/${item.workspaceCode}/${item.code}`}
                          className="group flex items-center gap-3 px-4 py-2.5 transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-lb-sm font-semibold text-slate-800">
                              {item.clientCode && <span className="mr-1.5 font-mono text-lb-xs font-bold text-lb-accent-600">{item.clientCode}</span>}
                              {item.title}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-lb-2xs text-slate-500">
                              <span className="font-semibold">{kindSpec(item.kind).short} · {LB_STAGE_SPECS[item.stage].label}</span>
                              {manyWorkspaces && <span>{item.workspaceName}</span>}
                              <span className={`inline-flex items-center gap-1 ${stale ? 'font-bold text-rose-600' : 'text-slate-500'}`}>
                                <Clock size={10} /> {timeAgo(item.since)}
                              </span>
                              {item.openComments > 0 && (
                                <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                  <MessageSquare size={10} /> {item.openComments} sin atender
                                </span>
                              )}
                            </div>
                          </div>
                          <ArrowRight size={15} className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-lb-accent-600" />
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
