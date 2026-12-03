/**
 * Learning Builder — avisos por correo: cada quien elige cuáles recibe.
 *
 * Todos vienen encendidos. Apagar uno se guarda en el momento, sin botón de
 * guardar: no hay nada que se pueda perder al cerrar. Las novedades de la
 * campana no cambian; esto solo decide qué llega al correo.
 */
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { learningApi } from './lib/api'
import { LB_NOTIFY_KINDS, LB_NOTIFY_LABEL, type LbNotifyKind } from './lib/notify'
import { Button, Notice } from './ui'

export function NotifyPrefsDialog({ onClose }: { onClose: () => void }) {
  const [off, setOff] = useState<LbNotifyKind[] | null>(null)
  const [ready, setReady] = useState(true)
  const [busy, setBusy] = useState<LbNotifyKind | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    learningApi.resources.notifyGet()
      .then((payload) => { if (alive) { setOff(payload.off || []); setReady(payload.ready !== false) } })
      .catch((cause) => { if (alive) { setOff([]); setError(cause?.message || 'No se pudieron leer tus preferencias.') } })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    box.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const toggle = async (kind: LbNotifyKind) => {
    if (!off || busy) return
    const before = off
    const next = off.includes(kind) ? off.filter((item) => item !== kind) : [...off, kind]
    setOff(next); setBusy(kind); setError(''); setSaved(false)
    try {
      const payload = await learningApi.resources.notifySave(next)
      setOff(payload.off || next)
      setSaved(true)
    } catch (cause: any) {
      setOff(before)
      setError(cause?.message || 'No se pudo guardar el cambio.')
    } finally { setBusy(null) }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="lb-avisos-correo" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl focus:outline-none">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="lb-avisos-correo" className="text-lb-lg font-black tracking-tight text-slate-900">Avisos por correo</h2>
            <p className="mt-1 text-lb-sm leading-relaxed text-slate-600">
              Elige qué te llega al correo. La campana de novedades te lo sigue mostrando todo aquí dentro.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lb-accent-500">
            <X size={16} />
          </button>
        </div>

        {!ready && (
          <Notice tone="warning" className="mt-4" title="Todavía no se pueden guardar">
            Falta activar las preferencias en la base de datos. Mientras tanto recibes todos los avisos.
          </Notice>
        )}
        {error && <Notice tone="danger" className="mt-4">{error}</Notice>}

        {off === null ? (
          <div className="mt-4 h-64 animate-pulse rounded-xl bg-slate-50" role="status" aria-label="Cargando preferencias" />
        ) : (
          <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {LB_NOTIFY_KINDS.map((kind) => {
              const on = !off.includes(kind)
              const spec = LB_NOTIFY_LABEL[kind]
              return (
                <li key={kind} className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div id={`lb-aviso-${kind}`} className="text-lb-sm font-bold text-slate-800">{spec.title}</div>
                    <div id={`lb-aviso-${kind}-detalle`} className="text-lb-xs leading-snug text-slate-500">{spec.detail}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-labelledby={`lb-aviso-${kind}`}
                    aria-describedby={`lb-aviso-${kind}-detalle`}
                    disabled={!ready || busy !== null}
                    onClick={() => void toggle(kind)}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lb-accent-500 focus-visible:ring-offset-2 disabled:opacity-50 ${on ? 'bg-lb-accent-600' : 'bg-slate-300'}`}
                  >
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[1.375rem]' : 'left-0.5'}`} />
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        <div className="mt-4 flex items-center justify-between gap-3">
          <span role="status" className="text-lb-xs text-slate-500">{busy ? 'Guardando…' : saved ? 'Cambio guardado.' : ''}</span>
          <Button variant="secondary" size="md" onClick={onClose}>Cerrar</Button>
        </div>
      </div>
    </div>
  )
}
