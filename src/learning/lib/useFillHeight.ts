/**
 * Learning Builder · que un panel ocupe exactamente lo que queda de pantalla.
 *
 * Encima del contenido de una etapa hay barras que cambian (la cabecera, las
 * etapas, las pestañas, el estado, un aviso): restarles una altura fija a ojo
 * dejaba la página corriéndose unos píxeles y el panel con dos barras de
 * desplazamiento. Aquí se mide dónde empieza el panel y se le da el resto.
 */
import { useLayoutEffect, useRef, useState } from 'react'

/**
 * Por debajo de `fromWidth` no se fija altura: en el teléfono las columnas se
 * apilan y lo natural es que la página se desplace entera.
 */
export function useFillHeight<T extends HTMLElement>(min = 520, fromWidth = 1024) {
  const ref = useRef<T>(null)
  const [height, setHeight] = useState<number | null>(null)
  useLayoutEffect(() => {
    const update = () => {
      const node = ref.current
      if (!node) return
      if (window.innerWidth < fromWidth) { setHeight(null); return }
      const top = node.getBoundingClientRect().top + window.scrollY
      setHeight(Math.max(min, Math.floor(window.innerHeight - top)))
    }
    update()
    window.addEventListener('resize', update)
    // Las barras de arriba pueden crecer o encoger (un aviso que aparece).
    const observer = new ResizeObserver(update)
    if (ref.current?.parentElement) observer.observe(ref.current.parentElement)
    return () => { window.removeEventListener('resize', update); observer.disconnect() }
  }, [min, fromWidth])
  return { ref, style: height ? { height } : undefined }
}
