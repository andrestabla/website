/**
 * Learning Builder — volver a preguntar cada cierto tiempo, sin molestar.
 *
 * Lo que hacen otros (un comentario, una aprobación, un guardado) debe verse
 * sin recargar. No hay canal en vivo: se pregunta cada tanto. Solo mientras la
 * pestaña está a la vista —una pestaña olvidada no gasta nada— y, al volver a
 * ella, se pregunta enseguida, que es cuando más se nota lo que cambió.
 */
import { useEffect, useRef } from 'react'

export function usePoll(task: () => void | Promise<void>, ms: number, enabled = true) {
  const saved = useRef(task)
  saved.current = task
  useEffect(() => {
    if (!enabled) return
    let last = Date.now()
    const run = () => { last = Date.now(); void saved.current() }
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') run() }, ms)
    // Al volver a la pestaña, si ya pasó un rato, no se espera al siguiente turno.
    const onVisible = () => { if (document.visibilityState === 'visible' && Date.now() - last > Math.min(ms, 10_000)) run() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [ms, enabled])
}
