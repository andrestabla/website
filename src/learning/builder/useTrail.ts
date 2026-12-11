/**
 * Learning Builder — deshacer y rehacer lo editado en el recurso.
 *
 * Guarda los estados por los que pasa el contenido en la sesión de edición.
 * Una racha de cambios seguidos (escribir una frase) cuenta como un solo paso.
 * Volver atrás o adelante es un cambio más: quien usa el rastro lo aplica y lo
 * guarda como cualquier otro.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

/** Los cambios más seguidos que esto son una misma racha y se deshacen de una vez. */
const PAUSE_MS = 700
const MAX_STEPS = 100

export type TrailDir = 'undo' | 'redo'

export function useTrail<T>(apply: (next: T) => void, enabled: boolean) {
  const trail = useRef<{ past: T[]; future: T[]; now: T | null; json: string; at: number }>({ past: [], future: [], now: null, json: '', at: 0 })
  const [steps, setSteps] = useState({ undo: 0, redo: 0 })

  /** El contenido llega de fuera (se carga, se restaura, se descarta): el rastro empieza de nuevo. */
  const reset = useCallback((next: T | null) => {
    trail.current = { past: [], future: [], now: next, json: next ? JSON.stringify(next) : '', at: 0 }
    setSteps({ undo: 0, redo: 0 })
  }, [])

  /** Un cambio hecho al editar. */
  const record = useCallback(
    (next: T) => {
      const t = trail.current
      const json = JSON.stringify(next)
      // Salir de un texto sin haberlo tocado no es un cambio: ni se guarda ni borra lo que se puede rehacer.
      if (t.now && json === t.json) return
      const now = Date.now()
      if (t.now && now - t.at > PAUSE_MS) {
        t.past.push(t.now)
        if (t.past.length > MAX_STEPS) t.past.shift()
      }
      t.future = []
      t.now = next; t.json = json; t.at = now
      setSteps({ undo: t.past.length, redo: 0 })
      apply(next)
    },
    [apply]
  )

  const go = useCallback(
    (dir: TrailDir) => {
      const t = trail.current
      const next = (dir === 'undo' ? t.past : t.future).pop()
      if (!next || !t.now) return
      ;(dir === 'undo' ? t.future : t.past).push(t.now)
      t.now = next; t.json = JSON.stringify(next); t.at = 0
      setSteps({ undo: t.past.length, redo: t.future.length })
      apply(next)
    },
    [apply]
  )

  // Ctrl/Cmd+Z y su contrario, en la página y dentro del recurso (que avisa por un evento).
  // Mientras se escribe en una casilla, el atajo sigue siendo el del propio texto.
  useEffect(() => {
    if (!enabled) return
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      event.preventDefault()
      go(key === 'y' || event.shiftKey ? 'redo' : 'undo')
    }
    const onFrame = (event: Event) => go((event as CustomEvent).detail === 'redo' ? 'redo' : 'undo')
    window.addEventListener('keydown', onKey)
    window.addEventListener('lb-history', onFrame)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('lb-history', onFrame) }
  }, [enabled, go])

  return { steps, record, go, reset }
}
