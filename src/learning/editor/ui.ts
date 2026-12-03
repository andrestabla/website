/**
 * Learning Builder — las clases que comparten los editores.
 *
 * Cada formato tiene su editor, pero los campos deben verse y comportarse
 * igual en todos: misma altura, mismo foco, mismo gris. Estaban copiadas en
 * cada archivo y se iban separando; aquí se escriben una vez. Los componentes
 * (botones, avisos, insignias) viven en ../ui.tsx.
 */

/*
 * El foco del campo es el del builder, no el anillo azul marino que el sitio
 * pone a todo control: las utilidades ganan a la capa base, así que basta con
 * declararlo aquí.
 */
export const fieldCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-lb-base text-slate-800 placeholder:text-slate-500 transition focus:border-lb-accent-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-lb-accent-500/15 focus-visible:ring-offset-0 disabled:bg-slate-50 disabled:text-slate-400'

export const textareaCls = `${fieldCls} leading-relaxed`

/** Rótulo de un campo. */
export const labelCls = 'mb-1 block text-lb-sm font-semibold text-slate-600'

/** Rótulo de sección dentro de un panel. */
export const eyebrowCls = 'text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500'

/** Botón discreto de añadir, con su borde punteado. */
export const addCls =
  'inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-lb-sm font-semibold text-slate-500 transition hover:border-lb-accent-300 hover:bg-lb-accent-50/50 hover:text-lb-accent-700'

/** Elemento de una lista lateral: pantalla, escena, módulo, página. */
export function sideItemCls(active: boolean): string {
  return `flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-2 text-left text-lb-sm transition ${
    active ? 'bg-lb-accent-600 font-semibold text-white shadow-sm' : 'text-slate-600 hover:bg-white'
  }`
}

/** Mueve un elemento de sitio dentro de una lista, sin mutarla. */
export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list
  const copy = [...list]
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}
