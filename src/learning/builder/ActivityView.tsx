/**
 * Learning Builder — el historial del recurso.
 *
 * Quién hizo qué y cuándo, en una sola línea de tiempo: versiones subidas,
 * etapas enviadas a revisión o aprobadas, comentarios, veredictos, entregas.
 * Responde a «¿en qué quedó esto?» sin tener que ir etapa por etapa.
 *
 * Se arma con el rastro que cada acción ya deja, no con una bitácora: de cada
 * etapa se conoce su último cambio de estado, y lo que se borró no aparece.
 */
import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2, FileText, History, MessageSquare, Package, RefreshCw, RotateCcw, Send, Sparkles, type LucideIcon,
} from 'lucide-react'
import { learningApi, type LbEvent } from '../lib/api'
import { LB_STAGE_SPECS } from '../lib/stages'
import { usePoll } from '../lib/usePoll'
import { Notice } from '../ui'

export const EVENT_ICON: Record<LbEvent['kind'], LucideIcon> = {
  created: FileText, published: Send, doc: FileText, status: CheckCircle2, delivery: Package,
  comment: MessageSquare, reply: MessageSquare, resolved: CheckCircle2, verdict: CheckCircle2, ai: Sparkles, restore: RotateCcw,
}

/** Quién lo hizo, tal como se nombra en una frase. */
export const actorOf = (event: LbEvent) => event.actorName || (event.external ? 'Un revisor externo' : 'Alguien del equipo')

const dayOf = (iso: string) => {
  const date = new Date(iso)
  const today = new Date()
  const yesterday = new Date(Date.now() - 86_400_000)
  if (date.toDateString() === today.toDateString()) return 'Hoy'
  if (date.toDateString() === yesterday.toDateString()) return 'Ayer'
  return date.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
}
const hourOf = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })

export function ActivityView({ resourceId }: { resourceId: string }) {
  const [events, setEvents] = useState<LbEvent[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const payload = await learningApi.resources.activity(resourceId)
      setEvents(payload.events || [])
      setError('')
    } catch (e: any) {
      // Un fallo al refrescar no borra lo que ya se veía.
      setEvents((prev) => { if (!prev) setError(e.message); return prev ?? [] })
    }
  }, [resourceId])
  useEffect(() => { void load() }, [load])
  usePoll(load, 30_000)

  if (events === null) {
    return <div className="mx-auto mt-8 h-40 max-w-3xl animate-pulse rounded-2xl border border-slate-200 bg-white" role="status" aria-label="Cargando el historial" />
  }

  const days: Array<{ day: string; rows: LbEvent[] }> = []
  for (const event of events) {
    const day = dayOf(event.at)
    const last = days[days.length - 1]
    if (last && last.day === day) last.rows.push(event)
    else days.push({ day, rows: [event] })
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex items-center gap-2">
        <History size={18} className="text-slate-500" />
        <h2 className="text-lb-lg font-black tracking-tight text-slate-900">Actividad del recurso</h2>
        <button
          type="button"
          onClick={() => void load()}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-lb-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <RefreshCw size={13} /> Actualizar
        </button>
      </div>

      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}

      {events.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-5 py-6 text-lb-sm text-slate-500">
          Todavía no hay actividad que mostrar. Aquí quedará cada versión subida, cada etapa enviada a revisión o aprobada,
          cada comentario y cada entrega.
        </p>
      ) : (
        <div className="space-y-6">
          {days.map((group) => (
            <section key={group.day} aria-label={group.day}>
              <h3 className="mb-2 text-lb-2xs font-bold uppercase tracking-wider text-slate-500">{group.day}</h3>
              <ol className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {group.rows.map((event) => {
                  const Icon = EVENT_ICON[event.kind] || FileText
                  return (
                    <li key={event.id} className="flex gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                        <Icon size={14} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-lb-sm text-slate-700">
                          <span className="font-bold text-slate-900">{actorOf(event)}</span> {event.text}
                        </p>
                        {event.quote && (
                          <p className="mt-1 border-l-2 border-slate-200 pl-2.5 text-lb-xs text-slate-500">{event.quote}</p>
                        )}
                        <p className="mt-1 text-lb-2xs text-slate-500">
                          {hourOf(event.at)}
                          {event.stage ? ` · ${LB_STAGE_SPECS[event.stage].label}` : ''}
                          {event.external ? ' · revisión externa' : ''}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
