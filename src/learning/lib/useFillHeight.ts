/**
 * Learning Builder · que un panel ocupe exactamente lo que queda de pantalla.
 *
 * Encima del contenido de una etapa hay barras que cambian (la cabecera, las
 * etapas, las pestañas, el estado, un aviso): restarles una altura fija a ojo
 * dejaba la página corriéndose unos píxeles y el panel con dos barras de
 * desplazamiento. Aquí se mide dónde empieza el panel y se le da el resto.
 */
import { useCallback, useLayoutEffect, useState } from 'react'

/**
 * Por debajo de `fromWidth` no se fija altura: en el teléfono las columnas se
 * apilan y lo natural es que la página se desplace entera.
 *
 * El nodo se guarda en estado, no en un ref mudo: el panel suele aparecer
 * después del primer pintado (antes hay un «cargando» o una pantalla vacía), y
 * hay que volver a medir cuando por fin existe.
 */
export function useFillHeight<T extends HTMLElement>(min = 520, fromWidth = 1024) {
  const [node, setNode] = useState<T | null>(null)
  const ref = useCallback((element: T | null) => setNode(element), [])
  const [height, setHeight] = useState<number | null>(null)
  useLayoutEffect(() => {
    if (!node) return
    const update = () => {
      if (window.innerWidth < fromWidth) { setHeight(null); return }
      const top = node.getBoundingClientRect().top + window.scrollY
      setHeight(Math.max(min, Math.floor(window.innerHeight - top)))
    }
    update()
    window.addEventListener('resize', update)
    // Las barras de arriba pueden crecer o encoger (un aviso que aparece).
    const observer = new ResizeObserver(update)
    if (node.parentElement) observer.observe(node.parentElement)
    return () => { window.removeEventListener('resize', update); observer.disconnect() }
  }, [node, min, fromWidth])
  return { ref, style: height ? { height } : undefined }
}
