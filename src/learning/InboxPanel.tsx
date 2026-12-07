/**
 * Learning Builder — la bandeja: lo que espera a quien entra.
 *
 * Antes de elegir un workspace y buscar en sus carpetas, lo primero es saber
 * qué hay para uno: qué espera su aprobación, qué le toca escribir o
 * producir, qué puede revisar, y qué dejó en manos de otro. Reúne todos los
 * workspaces, porque el trabajo de una persona no se parte por cliente.
 *
 * Vive al lado de los workspaces, en una columna que acompaña al desplazarse:
 * es una lista de pendientes, y una lista de pendientes se consulta de reojo
 * mientras se hace otra cosa. Por eso es una sola lista con un filtro por
 * turno, y no una tarjeta por turno apilada encima de todo lo demás.
 *
 * Solo salen los recursos que llevan flujo de etapas. Cada fila abre el
 * recurso, que entra directamente por la etapa en la que va.
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Clock, MessageSquare, Search } from 'lucide-react'
import { timeAgo, type InboxItem } from './lib/api'
import { kindSpec } from './lib/resources'
import { LB_STAGE_SPECS } from './lib/stages'

type Turn = InboxItem['turn']

const GROUPS: Array<{ turn: Turn; title: string; hint: string; dot: string; chip: string }> = [
  { turn: 'assigned', title: 'A tu nombre', hint: 'Hilos de comentarios que te asignaron y siguen sin atender.', dot: 'bg-rose-500', chip: 'bg-rose-100 text-rose-800' },
  { turn: 'approve', title: 'Por aprobar', hint: 'Etapas en revisión que esperan tu visto bueno para que el flujo siga.', dot: 'bg-amber-500', chip: 'bg-amber-100 text-amber-800' },
  { turn: 'write', title: 'Te toca', hint: 'Etapas en curso que escribe o produce tu rol.', dot: 'bg-lb-accent-500', chip: 'bg-lb-accent-100 text-lb-accent-800' },
  { turn: 'review', title: 'Para revisar', hint: 'Etapas en revisión que puedes leer y comentar.', dot: 'bg-sky-500', chip: 'bg-sky-100 text-sky-800' },
  { turn: 'waiting', title: 'Esperando', hint: 'Lo que pusiste en revisión y está en manos de quien aprueba.', dot: 'bg-slate-400', chip: 'bg-slate-100 text-slate-600' },
]
const GROUP_OF = Object.fromEntries(GROUPS.map((group) => [group.turn, group])) as Record<Turn, (typeof GROUPS)[number]>

/** A partir de cuántos días sin moverse se resalta. */
const STALE_DAYS = 7
/** Con menos filas que esto, buscar estorba más de lo que ayuda. */
const SEARCH_FROM = 8

export function InboxPanel({ items, loading, manyWorkspaces }: {
  items: InboxItem[]
  loading: boolean
  /** Con un solo workspace no hace falta repetir su nombre en cada fila. */
  manyWorkspaces: boolean
}) {
  const [turn, setTurn] = useState<Turn | 'all'>('all')
  const [query, setQuery] = useState('')

  const actionable = items.filter((item) => item.turn !== 'waiting').length
  const present = GROUPS.filter((group) => items.some((item) => item.turn === group.turn))
  // El filtro elegido puede quedarse sin filas al recargar: entonces vale «todo».
  const active = turn !== 'all' && present.some((group) => group.turn === turn) ? turn : 'all'

  const rows = useMemo(() => {
    const wanted = query.trim().toLowerCase()
    const order = new Map(GROUPS.map((group, index) => [group.turn, index]))
    return items
      .filter((item) => active === 'all' || item.turn === active)
      .filter((item) => !wanted || `${item.title} ${item.clientCode || ''} ${item.course || ''} ${item.workspaceName}`.toLowerCase().includes(wanted))
      // Primero lo que más urge por turno; dentro de cada turno, lo que lleva más tiempo parado.
      .sort((a, b) => (order.get(a.turn)! - order.get(b.turn)!) || new Date(a.since).getTime() - new Date(b.since).getTime())
  }, [items, active, query])

  return (
    <section
      aria-labelledby="lb-bandeja"
      className="flex max-h-[70vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:max-h-[calc(100vh-7.5rem)]"
    >
      <div className="shrink-0 border-b border-slate-100 px-4 pb-3 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="lb-bandeja" className="text-lb-lg font-black tracking-tight">Tu trabajo</h2>
          {!loading && items.length > 0 && (
            <span className="shrink-0 rounded-full bg-slate-900 px-2.5 py-0.5 text-lb-2xs font-bold text-white" title="Recursos que esperan algo de ti">
              {actionable}
            </span>
          )}
        </div>
        {!loading && (
          <p className="mt-0.5 text-lb-xs text-slate-500">
            {actionable
              ? `${actionable} recurso${actionable === 1 ? '' : 's'} espera${actionable === 1 ? '' : 'n'} algo de ti`
              : 'Nada espera por ti ahora mismo'}
          </p>
        )}

        {!loading && present.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrar por turno">
            <Chip selected={active === 'all'} onClick={() => setTurn('all')} label="Todo" count={items.length} />
            {present.map((group) => (
              <Chip
                key={group.turn}
                selected={active === group.turn}
                onClick={() => setTurn(group.turn)}
                label={group.title}
                count={items.filter((item) => item.turn === group.turn).length}
                dot={group.dot}
                title={group.hint}
              />
            ))}
          </div>
        )}

        {!loading && items.length >= SEARCH_FROM && (
          <label className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 focus-within:border-lb-accent-500 focus-within:bg-white">
            <Search size={13} className="shrink-0 text-slate-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por título, código o curso"
              aria-label="Buscar en tu trabajo"
              className="min-w-0 flex-1 bg-transparent text-lb-sm outline-none placeholder:text-slate-400"
            />
          </label>
        )}
      </div>

      {loading ? (
        <div className="space-y-2 p-4" role="status" aria-label="Cargando tu trabajo">
          {[0, 1, 2, 3].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
        </div>
      ) : items.length === 0 ? (
        <div className="flex items-start gap-3 px-4 py-5 text-lb-sm leading-snug text-slate-500">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-500" />
          <span>
            No tienes etapas por escribir, revisar ni aprobar. Aquí aparecerán los recursos en cuanto entren al flujo de
            etapas y les toque a tu rol.
          </span>
        </div>
      ) : rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-lb-sm text-slate-500">Nada coincide con «{query.trim()}».</p>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
          {rows.map((item) => {
            const group = GROUP_OF[item.turn]
            const days = Math.floor((Date.now() - new Date(item.since).getTime()) / 86_400_000)
            const stale = days >= STALE_DAYS
            return (
              <li key={`${item.turn}-${item.id}`}>
                <Link
                  to={`/ecosistema/learning/${item.workspaceCode}/${item.code}`}
                  className="group flex items-start gap-3 px-4 py-2.5 transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                >
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${group.dot}`} title={group.title} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-lb-sm font-semibold leading-snug text-slate-800">
                      {item.clientCode && <span className="mr-1.5 font-mono text-lb-xs font-bold text-lb-accent-600">{item.clientCode}</span>}
                      {item.title}
                    </div>
                    {(item.course || manyWorkspaces) && (
                      <div className="mt-0.5 truncate text-lb-2xs text-slate-500">
                        {[manyWorkspaces ? item.workspaceName : '', item.course || ''].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-lb-2xs">
                      {active === 'all' && (
                        <span className={`rounded-full px-1.5 py-px font-bold ${group.chip}`}>{group.title}</span>
                      )}
                      <span className="font-semibold text-slate-600">{kindSpec(item.kind).short} · {LB_STAGE_SPECS[item.stage].label}</span>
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
                  <ArrowRight size={15} className="mt-1 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-lb-accent-600" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Chip({ selected, onClick, label, count, dot, title }: {
  selected: boolean; onClick: () => void; label: string; count: number; dot?: string; title?: string
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-lb-2xs font-bold transition ${
        selected ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
      }`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />}
      {label}
      <span className={selected ? 'text-white/70' : 'text-slate-400'}>{count}</span>
    </button>
  )
}
