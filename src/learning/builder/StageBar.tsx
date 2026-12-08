/**
 * Learning Builder — la barra de las etapas de producción.
 *
 * El proceso del recurso, de izquierda a derecha. Cada etapa dice en qué va y
 * cuántos hilos tiene abiertos; al pulsarla se abre lo suyo. Las etapas se unen
 * con una línea para que se lean como un camino y no como cuatro botones: el
 * tramo ya aprobado va en verde, y la etapa en la que está detenido el recurso
 * queda señalada aunque se esté mirando otra.
 *
 * A la derecha, la respuesta a «¿en qué va esto y a quién le toca?»: la etapa
 * vigente, su estado, desde cuándo, y el turno de quien mira.
 */
import { useEffect, useRef } from 'react'
import { ArrowRight, Check, CheckCircle2 } from 'lucide-react'
import { timeAgo } from '../lib/api'
import { LB_TURN_LABEL, isActionable, type LbTurn } from '../lib/flow'
import { LB_STAGE_SPECS, LB_STAGE_STATUS_LABEL, type LbStageKey, type LbStageStatus } from '../lib/stages'
import { Count } from '../ui'

export type StageStatus = {
  text: string
  tone: 'done' | 'live' | 'idle'
  open: number
  /** El estado de la etapa en el flujo, si ya tiene uno. */
  flow?: LbStageStatus
  /** Desde cuándo está en ese estado, y quién la dejó así. */
  at?: string | null
  by?: string | null
}

/** En qué va el recurso entero; sin él, la barra se pinta como antes del flujo. */
export type StageRoute = {
  stage: LbStageKey
  done: boolean
  turn: LbTurn | null
}

export function StageBar({ stages, current, statusOf, onOpen, route }: {
  stages: LbStageKey[]
  current: LbStageKey
  statusOf: (key: LbStageKey) => StageStatus
  onOpen: (key: LbStageKey) => void
  route?: StageRoute | null
}) {
  const navRef = useRef<HTMLElement>(null)
  // En el teléfono no caben las cuatro: la que está abierta se trae a la vista.
  useEffect(() => {
    const nav = navRef.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return
    nav.scrollTo({ left: active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' })
  }, [current])

  const rows = stages.map((key) => ({ key, spec: LB_STAGE_SPECS[key], status: statusOf(key) }))
  const approved = rows.filter((row) => row.status.flow === 'APROBADA').length
  const here = route && !route.done ? rows.find((row) => row.key === route.stage) : undefined

  return (
    <nav ref={navRef} aria-label="Etapas de producción" className="lb-no-scrollbar relative flex shrink-0 items-center gap-4 overflow-x-auto border-b border-slate-200 bg-white px-3 sm:px-5">
      <ol className="flex min-w-0 flex-1 items-stretch py-2 sm:min-w-max">
        {rows.map(({ key, spec, status }, index) => {
          const active = key === current
          const isHere = here?.key === key
          const done = status.flow === 'APROBADA'
          const review = status.flow === 'EN_REVISION'
          const previousDone = index > 0 && rows[index - 1].status.flow === 'APROBADA'
          const when = status.flow && status.at
            ? `${LB_STAGE_STATUS_LABEL[status.flow]} ${timeAgo(status.at)}${status.by ? ` por ${status.by}` : ''}`
            : ''
          return (
            <li key={key} className={`flex items-center sm:min-w-[150px] sm:flex-1 ${active ? 'min-w-0 flex-1' : 'shrink-0'}`}>
              {index > 0 && <span aria-hidden className={`mx-0.5 h-0.5 w-2.5 shrink-0 rounded-full sm:mx-1 sm:w-6 ${previousDone ? 'bg-emerald-400' : 'bg-slate-200'}`} />}
              <button
                type="button"
                onClick={() => onOpen(key)}
                aria-current={active ? 'step' : undefined}
                title={[spec.hint, when].filter(Boolean).join('\n')}
                aria-label={`Etapa ${spec.n}, ${spec.label}: ${status.text}${isHere ? ', el recurso va aquí' : ''}${status.open ? `, ${status.open} hilo(s) abierto(s)` : ''}`}
                className={`relative flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition ${
                  active ? 'bg-lb-accent-50 ring-1 ring-lb-accent-200' : 'hover:bg-slate-50'
                }`}
              >
                <span
                  className={`relative grid h-7 w-7 shrink-0 place-items-center rounded-full text-lb-xs font-black transition ${
                    done ? 'bg-emerald-500 text-white'
                      : review ? 'bg-amber-400 text-amber-950'
                      : isHere ? 'bg-lb-accent-600 text-white shadow-sm'
                      : active ? 'bg-lb-accent-600 text-white shadow-sm'
                      : status.tone === 'live' ? 'bg-emerald-100 text-emerald-700'
                      : status.tone === 'done' ? 'bg-slate-200 text-slate-700'
                      : 'border border-dashed border-slate-300 text-slate-500'
                  }`}
                >
                  {done || (!active && !status.flow && status.tone === 'live') ? <Check size={14} strokeWidth={3} /> : spec.n}
                  {isHere && <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-lb-accent-500 ring-2 ring-white" />}
                </span>
                <span className={`min-w-0 flex-1 sm:block ${active ? '' : 'hidden'}`}>
                  <span className={`block truncate text-lb-sm font-bold ${active ? 'text-lb-accent-900' : 'text-slate-700'}`}>{spec.label}</span>
                  <span className={`block truncate text-lb-2xs ${done || status.tone === 'live' ? 'font-semibold text-emerald-700' : review ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>
                    {status.text}
                  </span>
                </span>
                {status.open > 0 && (
                  <span title="Hilos de comentarios abiertos"><Count value={status.open} /></span>
                )}
              </button>
            </li>
          )
        })}
      </ol>

      {route && (
        <div className="hidden shrink-0 items-center gap-2.5 border-l border-slate-200 py-2 pl-4 lg:flex" aria-live="polite">
          {route.done ? (
            <span className="inline-flex items-center gap-1.5 text-lb-sm font-bold text-emerald-700">
              <CheckCircle2 size={15} /> Flujo completo
            </span>
          ) : here && (
            <>
              <div className="min-w-0 text-right leading-tight">
                <div className="text-lb-2xs font-bold uppercase tracking-wide text-slate-500">{approved} de {rows.length} aprobadas</div>
                <div className="max-w-[230px] truncate text-lb-xs text-slate-700" title={here.status.by ? `Por ${here.status.by}` : undefined}>
                  Va en <span className="font-bold">{here.spec.label}</span>
                  {here.status.flow === 'EN_REVISION' ? ' · en revisión' : ''}
                  {here.status.at ? ` · ${timeAgo(here.status.at)}` : ''}
                </div>
              </div>
              {route.turn && (
                <span className={`rounded-full px-2 py-0.5 text-lb-2xs font-bold ${isActionable(route.turn) ? 'bg-lb-accent-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                  {LB_TURN_LABEL[route.turn]}
                </span>
              )}
              {here.key !== current && (
                <button
                  type="button"
                  onClick={() => onOpen(here.key)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-lb-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Ir <ArrowRight size={12} />
                </button>
              )}
            </>
          )}
        </div>
      )}
    </nav>
  )
}
