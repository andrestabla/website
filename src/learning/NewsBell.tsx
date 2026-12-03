/**
 * Learning Builder — las novedades: lo que hicieron otros y te atañe.
 *
 * El correo avisa fuera; la campana avisa dentro. Reúne, de todos los
 * workspaces, lo que pasó en los últimos días y le toca a quien entra: le
 * respondieron, lo mencionaron, le asignaron un hilo, aprobaron su etapa,
 * subieron una versión que le toca revisar. Lo propio no sale: ya se sabe.
 *
 * Qué se ha visto se recuerda en este navegador, no en el servidor: abrir la
 * campana marca todo como visto aquí.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, Mail } from 'lucide-react'
import { learningApi, timeAgo, type NewsEvent } from './lib/api'
import { LB_STAGE_SPECS } from './lib/stages'
import { usePoll } from './lib/usePoll'
import { EVENT_ICON, actorOf } from './builder/ActivityView'
import { NotifyPrefsDialog } from './NotifyPrefsDialog'

const SEEN_KEY = 'lb:novedades-vistas'
const readSeen = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0 } catch { return 0 } }

export function NewsBell() {
  const [events, setEvents] = useState<NewsEvent[]>([])
  const [seen, setSeen] = useState(readSeen)
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [prefs, setPrefs] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const payload = await learningApi.resources.news()
      setEvents(payload.events || [])
    } catch {
      // Las novedades son accesorias: si fallan, la pantalla sigue.
    } finally { setLoaded(true) }
  }, [])
  useEffect(() => { void load() }, [load])
  usePoll(load, 120_000)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const unread = events.filter((event) => new Date(event.at).getTime() > seen).length
  /** Lo que era nuevo al abrir sigue resaltado mientras la lista está abierta. */
  const [mark, setMark] = useState(0)

  const toggle = () => {
    if (!open) {
      setMark(seen)
      const now = Date.now()
      setSeen(now)
      try { localStorage.setItem(SEEN_KEY, String(now)) } catch { /* sin persistencia */ }
    }
    setOpen((value) => !value)
  }

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? `Novedades: ${unread} sin ver` : 'Novedades'}
        title="Novedades"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lb-accent-500"
      >
        <Bell size={17} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-none text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Novedades"
          className="absolute right-0 top-11 z-40 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-baseline gap-2 border-b border-slate-100 px-4 py-2.5">
            <h2 className="text-lb-sm font-bold text-slate-800">Novedades</h2>
            <span className="text-lb-2xs text-slate-500">Lo que hicieron otros en los últimos 14 días</span>
          </div>
          {!loaded ? (
            <div className="h-24 animate-pulse bg-slate-50" role="status" aria-label="Cargando novedades" />
          ) : events.length === 0 ? (
            <p className="px-4 py-6 text-center text-lb-sm text-slate-500">
              Nada nuevo. Aquí verás cuando te respondan, te mencionen, aprueben tu etapa o suban algo que te toca revisar.
            </p>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
              {events.map((event) => {
                const Icon = EVENT_ICON[event.kind]
                const fresh = new Date(event.at).getTime() > mark
                return (
                  <li key={`${event.resourceId}:${event.id}`}>
                    <Link
                      to={`/ecosistema/learning/${event.workspaceCode}/${event.resourceCode}`}
                      onClick={() => setOpen(false)}
                      className={`flex gap-3 px-4 py-2.5 transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none ${fresh ? 'bg-lb-accent-50/60' : ''}`}
                    >
                      <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${fresh ? 'bg-lb-accent-100 text-lb-accent-700' : 'bg-slate-100 text-slate-500'}`}>
                        {Icon && <Icon size={12} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-lb-xs text-slate-700">
                          <span className="font-bold text-slate-900">{actorOf(event)}</span> {event.text}
                        </span>
                        {event.quote && <span className="mt-0.5 block truncate text-lb-2xs text-slate-500">«{event.quote}»</span>}
                        <span className="mt-0.5 block truncate text-lb-2xs text-slate-500">
                          {event.resourceTitle}
                          {event.stage ? ` · ${LB_STAGE_SPECS[event.stage].label}` : ''} · {timeAgo(event.at)}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="border-t border-slate-100 px-2 py-1.5">
            <button
              type="button"
              onClick={() => { setOpen(false); setPrefs(true) }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-lb-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lb-accent-500"
            >
              <Mail size={13} /> Avisos por correo
            </button>
          </div>
        </div>
      )}
      {prefs && <NotifyPrefsDialog onClose={() => setPrefs(false)} />}
    </div>
  )
}
