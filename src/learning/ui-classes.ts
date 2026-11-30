/**
 * Learning Builder — las clases de botón e insignia.
 *
 * Aparte de ui.tsx porque también las usan un <Link> o un <a> con aspecto de
 * botón, y un módulo de componentes no debe exportar funciones sueltas (rompe
 * la recarga en caliente).
 */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark' | 'success'
export type ButtonSize = 'xs' | 'sm' | 'md'

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-lb-accent-600 text-white shadow-sm hover:bg-lb-accent-500 font-bold',
  secondary: 'border border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:bg-slate-50 font-semibold',
  ghost: 'text-slate-500 hover:bg-slate-100 hover:text-slate-700 font-semibold',
  danger: 'border border-rose-200 bg-white text-rose-600 hover:border-rose-300 hover:bg-rose-50 font-semibold',
  dark: 'bg-slate-800 text-white hover:bg-slate-700 font-bold',
  success: 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-500 font-bold',
}

const BUTTON_SIZE: Record<ButtonSize, string> = {
  xs: 'h-7 gap-1 rounded-md px-2.5 text-lb-xs',
  sm: 'h-8 gap-1.5 rounded-lg px-3 text-lb-sm',
  md: 'h-9 gap-1.5 rounded-lg px-4 text-lb-sm',
}

/**
 * Si `extra` esconde el elemento (`hidden sm:inline-flex`), no se le pone
 * `inline-flex` de base: las dos clases fijan `display` y sin tailwind-merge
 * ganaría la que Tailwind escriba después, no la que se quiso.
 */
function display(extra: string): string {
  return /(^|\s)hidden(\s|$)/.test(extra) ? '' : 'inline-flex'
}

export function buttonCls(variant: ButtonVariant = 'secondary', size: ButtonSize = 'sm', extra = ''): string {
  return `${display(extra)} shrink-0 items-center justify-center whitespace-nowrap transition disabled:pointer-events-none disabled:opacity-50 ${BUTTON_VARIANT[variant]} ${BUTTON_SIZE[size]} ${extra}`
}

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info'

const BADGE_TONE: Record<Tone, string> = {
  neutral: 'border-slate-200 bg-slate-50 text-slate-600',
  accent: 'border-lb-accent-200 bg-lb-accent-50 text-lb-accent-700',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  warning: 'border-amber-200 bg-amber-50 text-amber-700',
  danger: 'border-rose-200 bg-rose-50 text-rose-700',
  info: 'border-sky-200 bg-sky-50 text-sky-700',
}

/** Con `null` no pone color: para las insignias que traen el suyo (estado, rol). */
export function badgeCls(tone: Tone | null = 'neutral', extra = ''): string {
  return `${display(extra)} shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-lb-2xs font-semibold ${tone ? BADGE_TONE[tone] : ''} ${extra}`
}
