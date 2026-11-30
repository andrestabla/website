/**
 * Learning Builder — ¿está listo para entregar?
 *
 * Antes de bajar el paquete o mandar el enlace, una sola lista dice cómo va
 * cada cosa que hace falta: las tres etapas aprobadas, la revisión contra las
 * directivas sin errores, los comentarios atendidos y el recurso publicado.
 * Cada fila lleva a donde se resuelve.
 */
import { AlertTriangle, ArrowRight, CheckCircle2, CircleDashed, MinusCircle } from 'lucide-react'
import type { ReadinessRow, ReadinessTone } from '../lib/readiness'

const ICON: Record<ReadinessTone, typeof CheckCircle2> = { ok: CheckCircle2, warn: AlertTriangle, todo: CircleDashed, na: MinusCircle }
const TONE: Record<ReadinessTone, string> = { ok: 'text-emerald-600', warn: 'text-amber-500', todo: 'text-slate-400', na: 'text-slate-300' }

export function DeliveryReadiness({ rows }: { rows: ReadinessRow[] }) {
  const pending = rows.filter((row) => row.tone === 'warn' || row.tone === 'todo')
  const ready = pending.length === 0
  return (
    <section className={`rounded-2xl border p-4 ${ready ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white'}`} aria-labelledby="lista-entrega">
      <div className="flex items-center gap-2">
        {ready ? <CheckCircle2 size={18} className="text-emerald-600" /> : <CircleDashed size={18} className="text-slate-400" />}
        <h3 id="lista-entrega" className="text-lb-base font-bold">{ready ? 'Listo para entregar' : 'Antes de entregar'}</h3>
        {!ready && <span className="text-lb-xs text-slate-500">· {pending.length} pendiente{pending.length === 1 ? '' : 's'}</span>}
      </div>
      <ul className="mt-3 divide-y divide-slate-100">
        {rows.map((row) => {
          const Icon = ICON[row.tone]
          return (
            <li key={row.key} className="flex items-center gap-3 py-2 text-lb-sm">
              <Icon size={16} className={`shrink-0 ${TONE[row.tone]}`} />
              <span className="w-40 shrink-0 font-semibold text-slate-700">{row.label}</span>
              <span className={`min-w-0 flex-1 truncate ${row.tone === 'na' ? 'text-slate-400' : 'text-slate-500'}`}>{row.detail}</span>
              {row.go && (
                <button type="button" onClick={row.go} className="inline-flex shrink-0 items-center gap-1 text-lb-xs font-semibold text-lb-accent-600 hover:underline">
                  {row.goLabel || 'Ir'} <ArrowRight size={12} />
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
