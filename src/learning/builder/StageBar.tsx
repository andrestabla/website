/**
 * Learning Builder — la barra de las etapas de producción.
 *
 * El proceso del recurso, de izquierda a derecha. Cada etapa dice en qué va y
 * cuántos hilos tiene abiertos; al pulsarla se abre lo suyo. Las etapas se unen
 * con una línea para que se lean como un camino y no como cuatro botones.
 */
import { useEffect, useRef } from 'react'
import { Check } from 'lucide-react'
import { LB_STAGE_SPECS, type LbStageKey } from '../lib/stages'
import { Count } from '../ui'

export type StageStatus = { text: string; tone: 'done' | 'live' | 'idle'; open: number }

export function StageBar({ stages, current, statusOf, onOpen }: {
  stages: LbStageKey[]
  current: LbStageKey
  statusOf: (key: LbStageKey) => StageStatus
  onOpen: (key: LbStageKey) => void
}) {
  const navRef = useRef<HTMLElement>(null)
  // En el teléfono no caben las cuatro: la que está abierta se trae a la vista.
  useEffect(() => {
    const nav = navRef.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return
    nav.scrollTo({ left: active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' })
  }, [current])

  return (
    <nav ref={navRef} aria-label="Etapas de producción" className="lb-no-scrollbar relative shrink-0 overflow-x-auto border-b border-slate-200 bg-white px-3 sm:px-5">
      <ol className="flex items-stretch py-2 sm:min-w-max">
        {stages.map((key, index) => {
          const spec = LB_STAGE_SPECS[key]
          const status = statusOf(key)
          const active = key === current
          return (
            <li key={key} className={`flex items-center sm:min-w-[150px] sm:flex-1 ${active ? 'min-w-0 flex-1' : 'shrink-0'}`}>
              {index > 0 && <span aria-hidden className="mx-0.5 h-px w-2.5 shrink-0 bg-slate-200 sm:mx-1 sm:w-6" />}
              <button
                type="button"
                onClick={() => onOpen(key)}
                aria-current={active ? 'step' : undefined}
                title={spec.hint}
                aria-label={`Etapa ${spec.n}, ${spec.label}: ${status.text}${status.open ? `, ${status.open} hilo(s) abierto(s)` : ''}`}
                className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition ${
                  active ? 'bg-lb-accent-50 ring-1 ring-lb-accent-200' : 'hover:bg-slate-50'
                }`}
              >
                <span
                  className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-lb-xs font-black transition ${
                    active ? 'bg-lb-accent-600 text-white shadow-sm'
                      : status.tone === 'live' ? 'bg-emerald-100 text-emerald-700'
                      : status.tone === 'done' ? 'bg-slate-200 text-slate-700'
                      : 'border border-dashed border-slate-300 text-slate-500'
                  }`}
                >
                  {!active && status.tone === 'live' ? <Check size={14} strokeWidth={3} /> : spec.n}
                </span>
                <span className={`min-w-0 flex-1 sm:block ${active ? '' : 'hidden'}`}>
                  <span className={`block truncate text-lb-sm font-bold ${active ? 'text-lb-accent-900' : 'text-slate-700'}`}>{spec.label}</span>
                  <span className={`block truncate text-lb-2xs ${status.tone === 'live' ? 'font-semibold text-emerald-700' : 'text-slate-500'}`}>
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
    </nav>
  )
}
