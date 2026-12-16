/**
 * Learning Builder — los componentes de la interfaz.
 *
 * Botones, insignias, avisos, pestañas, estados vacíos y esqueletos de carga.
 * Antes cada pantalla escribía los suyos a mano y el botón principal estaba
 * copiado dos docenas de veces, cada copia con su padding. Aquí se escriben una
 * vez sobre los tokens de index.css (escala `text-lb-*`, acento `lb-accent-*`).
 *
 * Los que también hacen falta como clase —un <Link> o un <a> con aspecto de
 * botón— exponen su función de clases (`buttonCls`, `badgeCls`, en ui-classes.ts).
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle, type LucideIcon } from 'lucide-react'
import { badgeCls, buttonCls, type ButtonSize, type ButtonVariant, type Tone } from './ui-classes'

// ── Botón ────────────────────────────────────────────────────────────────────

const ICON_SIZE: Record<ButtonSize, number> = { xs: 13, sm: 14, md: 15 }

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: LucideIcon
  loading?: boolean
  /** El texto se oculta en pantallas angostas y queda solo el icono. */
  collapse?: boolean
}

export function Button({
  variant = 'secondary', size = 'sm', icon: Icon, loading, collapse, className = '', children, disabled, type = 'button', ...rest
}: ButtonProps) {
  const iconSize = ICON_SIZE[size]
  return (
    // Cuando el texto se oculta en pantallas angostas, el botón conserva su nombre para quien no ve el icono.
    <button type={type} disabled={disabled || loading} aria-label={collapse && typeof children === 'string' ? children : undefined} className={buttonCls(variant, size, className)} {...rest}>
      {loading ? <Loader2 size={iconSize} className="animate-spin" /> : Icon ? <Icon size={iconSize} /> : null}
      {children != null && <span className={collapse ? 'hidden sm:inline' : undefined}>{children}</span>}
    </button>
  )
}

/** Botón redondo de solo icono: siempre con su nombre accesible. */
export function IconButton({
  icon: Icon, label, tone = 'neutral', size = 'sm', className = '', ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; tone?: 'neutral' | 'danger'; size?: 'xs' | 'sm' }) {
  const box = size === 'xs' ? 'h-7 w-7' : 'h-8 w-8'
  const hover = tone === 'danger' ? 'hover:bg-rose-50 hover:text-rose-600' : 'hover:bg-slate-100 hover:text-lb-accent-600'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid shrink-0 place-items-center rounded-full text-slate-500 transition disabled:opacity-40 ${box} ${hover} ${className}`}
      {...rest}
    >
      <Icon size={size === 'xs' ? 14 : 15} />
    </button>
  )
}

// ── Insignia ─────────────────────────────────────────────────────────────────

export function Badge({ tone = 'neutral', icon: Icon, className = '', children, title }: {
  tone?: Tone; icon?: LucideIcon; className?: string; children: ReactNode; title?: string
}) {
  return (
    <span className={badgeCls(tone, className)} title={title}>
      {Icon && <Icon size={11} />}
      {children}
    </span>
  )
}

/** El número pequeño que acompaña a una pestaña o a una etapa. */
export function Count({ value, tone = 'warning', onAccent }: { value: number; tone?: 'warning' | 'danger'; onAccent?: boolean }) {
  if (!value) return null
  const cls = onAccent ? 'bg-white/25 text-white' : tone === 'danger' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
  return <span className={`min-w-[1.25rem] rounded-full px-1.5 text-center text-lb-2xs font-bold leading-[1.15rem] ${cls}`}>{value}</span>
}

// ── Aviso ────────────────────────────────────────────────────────────────────

const NOTICE_TONE: Record<Tone, { box: string; icon: string; Icon: LucideIcon }> = {
  neutral: { box: 'border-slate-200 bg-slate-50 text-slate-700', icon: 'text-slate-500', Icon: Info },
  accent: { box: 'border-lb-accent-100 bg-lb-accent-50/60 text-lb-accent-900', icon: 'text-lb-accent-500', Icon: Info },
  info: { box: 'border-sky-200 bg-sky-50 text-sky-900', icon: 'text-sky-500', Icon: Info },
  success: { box: 'border-emerald-200 bg-emerald-50 text-emerald-900', icon: 'text-emerald-600', Icon: CheckCircle2 },
  warning: { box: 'border-amber-200 bg-amber-50 text-amber-900', icon: 'text-amber-500', Icon: AlertTriangle },
  danger: { box: 'border-rose-200 bg-rose-50 text-rose-800', icon: 'text-rose-500', Icon: XCircle },
}

/**
 * Un aviso. `band` lo pega de borde a borde bajo una barra (el error de la
 * pantalla); `inline` es una caja compacta dentro del contenido, y `card` la
 * cabecera de una vista (la revisión, la ficha).
 */
export function Notice({
  tone = 'neutral', title, children, icon, action, onClose, variant = 'inline', className = '',
}: {
  tone?: Tone
  title?: ReactNode
  children?: ReactNode
  icon?: LucideIcon | null
  action?: ReactNode
  onClose?: () => void
  variant?: 'inline' | 'band' | 'card'
  className?: string
}) {
  const spec = NOTICE_TONE[tone]
  const Icon = icon === null ? null : icon || spec.Icon
  const shape = { band: 'border-b px-4 py-2 sm:px-6', inline: 'rounded-xl border px-3.5 py-2.5', card: 'rounded-2xl border p-4' }[variant]
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`flex items-start gap-2.5 text-lb-sm ${spec.box} ${shape} ${className}`}>
      {Icon && <Icon size={15} className={`mt-0.5 shrink-0 ${spec.icon}`} />}
      <div className="min-w-0 flex-1 leading-snug">
        {title && <div className="font-bold">{title}</div>}
        {children && <div className={title ? 'mt-0.5 opacity-85' : ''}>{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Cerrar aviso" className="-mr-1 grid h-6 w-6 shrink-0 place-items-center rounded-md opacity-60 transition hover:bg-black/5 hover:opacity-100">
          <X size={14} />
        </button>
      )}
    </div>
  )
}

// ── Pestañas ─────────────────────────────────────────────────────────────────

export type TabItem<K extends string> = {
  key: K
  label: string
  icon?: LucideIcon
  count?: number
  countTone?: 'warning' | 'danger'
}

/** Pestañas de subrayado: la segunda navegación de una pantalla. */
export function Tabs<K extends string>({ items, value, onChange, className = '' }: {
  items: TabItem<K>[]; value: K; onChange: (key: K) => void; className?: string
}) {
  return (
    <div role="tablist" className={`lb-no-scrollbar flex min-w-0 items-end gap-1 overflow-x-auto ${className}`}>
      {items.map(({ key, label, icon: Icon, count, countTone }) => {
        const active = key === value
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(key)}
            className={`-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-lb-sm font-semibold transition ${
              active ? 'border-lb-accent-600 text-lb-accent-700' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
            }`}
          >
            {Icon && <Icon size={14} />}
            {label}
            {count ? <Count value={count} tone={countTone} /> : null}
          </button>
        )
      })}
    </div>
  )
}

/** Conmutador de dos o tres opciones que ocupan el mismo sitio. */
export function Segmented<K extends string>({ items, value, onChange, className = '' }: {
  items: TabItem<K>[]; value: K; onChange: (key: K) => void; className?: string
}) {
  return (
    <div role="tablist" className={`inline-flex gap-0.5 rounded-lg bg-slate-100 p-0.5 ${className}`}>
      {items.map(({ key, label, icon: Icon }) => {
        const active = key === value
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(key)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 sm:whitespace-nowrap py-1.5 text-lb-sm font-semibold transition ${
              active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            {Icon && <Icon size={14} />} {label}
          </button>
        )
      })}
    </div>
  )
}

// ── Estado vacío ─────────────────────────────────────────────────────────────

export function EmptyState({ icon: Icon, title, children, action, className = '' }: {
  icon?: LucideIcon; title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string
}) {
  return (
    <div className={`grid place-items-center rounded-2xl border border-dashed border-slate-300 bg-white/50 px-6 py-12 text-center ${className}`}>
      <div className="max-w-md">
        {Icon && (
          <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <Icon size={20} />
          </div>
        )}
        <div className="text-lb-base font-bold text-slate-700">{title}</div>
        {children && <div className="mt-1 text-lb-sm leading-relaxed text-slate-500">{children}</div>}
        {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
      </div>
    </div>
  )
}

// ── Esqueletos de carga ──────────────────────────────────────────────────────

/** Un hueco gris con brillo: lo que va a ocupar el contenido mientras llega. */
export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`animate-lb-shimmer rounded-md bg-[linear-gradient(90deg,var(--color-slate-100)_0%,var(--color-slate-200)_50%,var(--color-slate-100)_100%)] bg-[length:200%_100%] ${className}`}
    />
  )
}

/** La barra superior mientras carga: misma altura, así nada salta al llegar. */
function SkeletonHeader({ right = 2 }: { right?: number }) {
  return (
    <div className="flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
      <Skeleton className="h-4 w-20" />
      <div className="h-5 w-px bg-slate-200" />
      <Skeleton className="h-8 w-8 rounded-full" />
      <div className="space-y-1.5">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="h-2.5 w-24" />
      </div>
      <div className="flex-1" />
      {Array.from({ length: right }, (_, index) => <Skeleton key={index} className="h-8 w-24 rounded-lg" />)}
    </div>
  )
}

/** Carga de una página con tarjetas: los workspaces y la biblioteca. */
export function CardsSkeleton({ label, cards = 6, toolbar }: { label: string; cards?: number; toolbar?: boolean }) {
  return (
    <div className="min-h-screen bg-slate-50" role="status" aria-label={label}>
      <SkeletonHeader />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {toolbar ? (
          <div className="mb-6 flex gap-2">
            <Skeleton className="h-10 flex-1 rounded-lg" />
            <Skeleton className="h-10 w-40 rounded-lg" />
            <Skeleton className="h-10 w-40 rounded-lg" />
          </div>
        ) : (
          <div className="mb-8 space-y-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-3.5 w-96 max-w-full" />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: cards }, (_, index) => (
            <div key={index} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between">
                <Skeleton className="h-11 w-11 rounded-xl" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
              <Skeleton className="mt-4 h-4 w-3/4" />
              <Skeleton className="mt-2 h-3 w-1/2" />
              <Skeleton className="mt-5 h-3 w-full" />
              <Skeleton className="mt-1.5 h-3 w-5/6" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">{label}</span>
    </div>
  )
}

/** Carga del builder de un recurso: cabecera, etapas, índice y lienzo. */
export function BuilderSkeleton() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50" role="status" aria-label="Cargando el recurso">
      <SkeletonHeader right={3} />
      <div className="flex gap-2 border-b border-slate-200 bg-white px-3 py-2">
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-11 flex-1 rounded-xl" />)}
      </div>
      <div className="grid flex-1 grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
        <div className="hidden space-y-2 border-r border-slate-200 bg-slate-50 p-3 md:block">
          {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-8 w-full rounded-lg" />)}
        </div>
        <div className="space-y-4 p-6">
          <Skeleton className="h-6 w-72 max-w-full" />
          <Skeleton className="h-32 w-full max-w-3xl rounded-xl" />
          <Skeleton className="h-24 w-full max-w-3xl rounded-xl" />
          <Skeleton className="h-24 w-full max-w-3xl rounded-xl" />
        </div>
      </div>
      <span className="sr-only">Cargando el recurso</span>
    </div>
  )
}
