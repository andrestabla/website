import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { Users, Clock, Activity, Trophy, RefreshCw, ExternalLink, Info, ArrowLeft, LogIn, Download, Loader2 } from 'lucide-react'

/**
 * Analítica de uso de los usuarios de AlgoritmoT en cada plataforma del
 * Ecosistema (BI, Project Control, Cotizador, Learning Builder, ProfeTabla,
 * Mis Proyectos, Licencias, módulos del panel…). Datos: /api/admin/ecosystem-usage.
 */

type ActionCount = { label: string; count: number }

export type PlatformRow = {
  key: string
  label: string
  external: boolean
  path: string | null
  permittedUsers: number
  activeUsers: number
  entries: number
  pageViews: number
  minutes: number
  lastAt: string | null
  actions: ActionCount[]
}

export type UserPlatform = {
  permitted: boolean
  entries: number
  pageViews: number
  minutes: number
  days: number
  lastAt: string | null
  actions: ActionCount[]
}

export type UserRow = {
  id: string
  username: string
  displayName: string
  email: string | null
  role: string
  active: boolean
  lastLoginAt: string | null
  lastSeenAt: string | null
  sessions: number
  minutes: number
  platforms: Record<string, UserPlatform>
}

export type UsageData = {
  range: { days: number; since: string; until: string }
  trackingSince: string | null
  totals: { users: number; activeUsers: number; sessions: number; minutes: number }
  platforms: PlatformRow[]
  users: UserRow[]
  daily: Array<Record<string, number | string>>
  recent: Array<{ at: string; platform: string; path: string; action: string }>
}

const ROLE_LABELS: Record<string, string> = {
  SUPERADMIN: 'Superadmin',
  ADMIN: 'Admin',
  EDITOR: 'Editor',
  ANALYST: 'Analista',
}

const PERIODS = [
  { value: '7', label: 'Últimos 7 días' },
  { value: '30', label: 'Últimos 30 días' },
  { value: '90', label: 'Últimos 90 días' },
]

function formatMinutes(minutes: number) {
  if (!minutes) return '0 min'
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return 'Sin registro'
  return new Date(value).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })
}

function formatRelative(value: string | null | undefined) {
  if (!value) return 'Nunca'
  const diff = Date.now() - new Date(value).getTime()
  const minutes = Math.round(diff / 60000)
  if (minutes < 2) return 'Ahora'
  if (minutes < 60) return `Hace ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Hace ${hours} h`
  const days = Math.round(hours / 24)
  if (days < 30) return `Hace ${days} d`
  return new Date(value).toLocaleDateString('es-CO', { dateStyle: 'medium' })
}

function formatDay(value: string) {
  const [, m, d] = value.split('-')
  return `${Number(d)}/${Number(m)}`
}

const ACTION_LABELS: Record<string, string> = {
  NAVIGATE: 'Entró a',
  HEARTBEAT: 'Activo en',
  OPEN_EXTERNAL: 'Abrió',
}

/** Intensidad de una celda de la matriz: un solo tono, de claro a oscuro. */
function cellTone(minutes: number, max: number) {
  if (!minutes || !max) return { background: 'transparent', color: '#334155' }
  const t = Math.min(1, Math.sqrt(minutes / max))
  const alpha = 0.1 + t * 0.75
  return { background: `rgba(29, 78, 216, ${alpha.toFixed(2)})`, color: alpha > 0.5 ? '#ffffff' : '#0f172a' }
}

function KpiCard({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: string; hint?: string }) {
  return (
    <div className="bg-white border border-slate-200 p-8">
      <div className="w-10 h-10 bg-blue-50 text-brand-primary flex items-center justify-center mb-6">
        <Icon className="w-5 h-5" />
      </div>
      <div className="text-3xl font-black text-slate-900 mb-1 leading-tight">{value}</div>
      <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</div>
      {hint && <div className="mt-2 text-xs text-slate-500">{hint}</div>}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-lg font-black text-slate-900 leading-tight">{value}</div>
      <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</div>
    </div>
  )
}

function PlatformCard({
  platform,
  userCell,
  selected,
}: {
  platform: PlatformRow
  userCell?: UserPlatform
  selected: boolean
}) {
  const entries = selected ? userCell?.entries || 0 : platform.entries
  const minutes = selected ? userCell?.minutes || 0 : platform.minutes
  const lastAt = selected ? userCell?.lastAt || null : platform.lastAt
  const actions = (selected ? userCell?.actions || [] : platform.actions).filter((a) => a.count > 0)
  const adoption = platform.permittedUsers ? Math.round((platform.activeUsers / platform.permittedUsers) * 100) : 0
  const idle = entries === 0 && minutes === 0 && actions.length === 0

  return (
    <div className={`bg-white border p-6 flex flex-col gap-5 ${idle ? 'border-dashed border-slate-200' : 'border-slate-200'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="font-black text-slate-900 flex items-center gap-1.5">
            {platform.label}
            {platform.external && <ExternalLink className="w-3.5 h-3.5 text-slate-400" />}
          </h4>
          <div className="text-xs text-slate-500 mt-0.5">
            {selected
              ? userCell?.permitted
                ? `${userCell.days} ${userCell.days === 1 ? 'día' : 'días'} con uso`
                : 'Sin acceso habilitado'
              : `${platform.activeUsers} de ${platform.permittedUsers} ${platform.permittedUsers === 1 ? 'usuario habilitado' : 'usuarios habilitados'}`}
          </div>
        </div>
        {!selected && (
          <span className="text-[10px] font-black uppercase tracking-widest text-slate-600 bg-slate-50 px-2 py-1 whitespace-nowrap">
            {adoption}% adopción
          </span>
        )}
      </div>

      {!selected && (
        <div className="h-1.5 bg-slate-100" aria-hidden>
          <div className="h-full bg-brand-primary" style={{ width: `${adoption}%` }} />
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Stat label={platform.external ? 'Aperturas' : 'Entradas'} value={String(entries)} />
        <Stat label="Tiempo" value={platform.external ? '—' : formatMinutes(minutes)} />
        <Stat label="Último uso" value={formatRelative(lastAt)} />
      </div>

      {actions.length > 0 && (
        <ul className="border-t border-slate-100 pt-4 space-y-1.5">
          {actions.map((action) => (
            <li key={action.label} className="flex items-center justify-between text-sm">
              <span className="text-slate-600 first-letter:uppercase">{action.label}</span>
              <span className="font-black text-slate-900">{action.count.toLocaleString('es-CO')}</span>
            </li>
          ))}
        </ul>
      )}

      {platform.external && (
        <p className="text-xs text-slate-400 -mt-2">
          Plataforma externa: se mide la apertura desde el Ecosistema, no el uso dentro de ella.
        </p>
      )}
    </div>
  )
}

export function EcosystemUsageTab() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [days, setDays] = useState(() => {
    const value = searchParams.get('days')
    return value === '7' || value === '90' ? value : '30'
  })
  const [userId, setUserId] = useState(() => searchParams.get('user') || '')
  const [data, setData] = useState<UsageData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ days })
      if (userId) params.set('userId', userId)
      const res = await fetch(`/api/admin/ecosystem-usage?${params}`, { cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.ok) throw new Error(body?.error || `Error ${res.status}`)
      setData(body as UsageData)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la analítica.')
    } finally {
      setLoading(false)
    }
  }, [days, userId])

  useEffect(() => {
    void load()
  }, [load])

  // Periodo y usuario quedan en la URL para poder compartir la vista.
  useEffect(() => {
    const next = new URLSearchParams(searchParams)
    if (days === '30') next.delete('days')
    else next.set('days', days)
    if (userId) next.set('user', userId)
    else next.delete('user')
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true })
  }, [days, userId, searchParams, setSearchParams])

  const selectedUser = useMemo(() => data?.users.find((u) => u.id === userId) || null, [data, userId])

  // Plataformas: con un usuario elegido, solo las que tiene habilitadas o usó.
  const platforms = useMemo(() => {
    if (!data) return []
    if (!selectedUser) return data.platforms
    return data.platforms.filter((p) => selectedUser.platforms[p.key])
  }, [data, selectedUser])

  const topPlatform = useMemo(() => {
    if (!data) return null
    const source = platforms
      .map((p) => {
        const cell = selectedUser?.platforms[p.key]
        const minutes = selectedUser ? cell?.minutes || 0 : p.minutes
        const actions = (selectedUser ? cell?.actions || [] : p.actions).reduce((sum, a) => sum + a.count, 0)
        return { label: p.label, minutes, actions, external: p.external }
      })
      .filter((p) => !p.external && p.label !== 'Inicio del Ecosistema')
    const byTime = [...source].sort((a, b) => b.minutes - a.minutes)[0]
    if (byTime && byTime.minutes > 0) return { label: byTime.label, hint: `${formatMinutes(byTime.minutes)} de uso` }
    const byActions = [...source].sort((a, b) => b.actions - a.actions)[0]
    if (byActions && byActions.actions > 0) return { label: byActions.label, hint: `${byActions.actions.toLocaleString('es-CO')} acciones registradas` }
    return null
  }, [data, platforms, selectedUser])

  const matrixPlatforms = useMemo(() => {
    if (!data) return []
    // Columnas: las plataformas con algún usuario habilitado o con uso.
    return data.platforms.filter((p) => p.permittedUsers > 0 || p.activeUsers > 0)
  }, [data])

  const matrixMax = useMemo(() => {
    let max = 0
    for (const user of data?.users || []) for (const cell of Object.values(user.platforms)) max = Math.max(max, cell.minutes)
    return max
  }, [data])

  const matrixUsers = useMemo(
    () => (data?.users || []).filter((u) => u.active || u.sessions > 0),
    [data]
  )

  const exportMatrix = async () => {
    if (!data) return
    setExporting(true)
    setExportError(null)
    try {
      const { exportEcosystemMatrix } = await import('./exportEcosystemUsage')
      await exportEcosystemMatrix({ data, users: matrixUsers, platforms: matrixPlatforms })
    } catch (err) {
      console.error('Exportar matriz del ecosistema', err)
      setExportError('No se pudo generar el archivo de Excel. Intenta de nuevo.')
    } finally {
      setExporting(false)
    }
  }

  const chartData = useMemo(() => {
    if (!data) return []
    return data.daily.map((row) => {
      const minutes = data.platforms.reduce((sum, p) => sum + Number(row[p.key] || 0), 0)
      return { date: String(row.date), label: formatDay(String(row.date)), minutes, users: Number(row.users || 0) }
    })
  }, [data])

  const trackingNote = useMemo(() => {
    if (!data) return null
    const since = data.trackingSince ? new Date(data.trackingSince) : null
    if (since && since.getTime() <= new Date(data.range.since).getTime()) return null
    return since
      ? `El registro de uso dentro del Ecosistema, BI, Project Control, Cotizador, Learning Builder y Licencias empezó el ${since.toLocaleDateString('es-CO', { dateStyle: 'long' })}. Antes de esa fecha solo se registraba la navegación del panel; por eso el tiempo y las entradas de días anteriores pueden verse incompletos.`
      : 'El registro de uso dentro del Ecosistema, BI, Project Control, Cotizador, Learning Builder y Licencias empieza a partir de esta versión: hasta ahora solo se registraba la navegación del panel. Mientras se acumulan datos, la producción (cotizaciones, tableros, recursos, conversaciones…) sí muestra la historia completa.'
  }, [data])

  return (
    <div className="space-y-8">
      {/* Filtros */}
      <div className="bg-white border border-slate-200 p-6 flex flex-wrap items-end gap-4">
        <label className="block min-w-[180px]">
          <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Periodo</span>
          <select
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="w-full border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 outline-none focus:border-brand-primary"
          >
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </label>
        <label className="block min-w-[260px] flex-1 max-w-md">
          <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Usuario</span>
          <select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="w-full border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 outline-none focus:border-brand-primary"
          >
            <option value="">Todos los usuarios</option>
            {(data?.users || []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName} ({u.username}){u.active ? '' : ' · suspendido'}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => void load()}
          disabled={loading}
          className="h-[46px] px-5 border border-slate-200 bg-white text-xs font-black uppercase tracking-widest text-slate-600 hover:border-brand-primary hover:text-brand-primary inline-flex items-center gap-2 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
        {userId && (
          <button
            onClick={() => setUserId('')}
            className="h-[46px] px-5 text-xs font-black uppercase tracking-widest text-slate-500 hover:text-brand-primary inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Ver todos
          </button>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 p-6 text-red-700 font-semibold">{error}</div>}
      {loading && !data && (
        <div className="bg-white border border-slate-200 p-6 flex items-center gap-3 text-slate-600">
          <RefreshCw className="w-4 h-4 animate-spin" />
          Calculando el uso del ecosistema…
        </div>
      )}

      {data && (
        <>
          {trackingNote && (
            <div className="bg-blue-50/60 border border-blue-100 p-5 flex gap-3 text-sm text-slate-700">
              <Info className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
              <p>{trackingNote}</p>
            </div>
          )}

          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            {selectedUser ? (
              <>
                <KpiCard
                  icon={LogIn}
                  label="Último acceso"
                  value={formatRelative(selectedUser.lastSeenAt || selectedUser.lastLoginAt)}
                  hint={`Último login: ${formatDateTime(selectedUser.lastLoginAt)}`}
                />
                <KpiCard icon={Activity} label="Sesiones" value={String(selectedUser.sessions)} />
                <KpiCard icon={Clock} label="Tiempo activo estimado" value={formatMinutes(selectedUser.minutes)} />
                <KpiCard
                  icon={Trophy}
                  label="Plataforma más usada"
                  value={topPlatform?.label || 'Sin uso'}
                  hint={topPlatform?.hint}
                />
              </>
            ) : (
              <>
                <KpiCard
                  icon={Users}
                  label="Usuarios con actividad"
                  value={`${data.totals.activeUsers} de ${data.totals.users}`}
                  hint="Sobre las cuentas activas"
                />
                <KpiCard icon={Activity} label="Sesiones" value={data.totals.sessions.toLocaleString('es-CO')} />
                <KpiCard icon={Clock} label="Tiempo activo estimado" value={formatMinutes(data.totals.minutes)} />
                <KpiCard
                  icon={Trophy}
                  label="Plataforma más usada"
                  value={topPlatform?.label || 'Sin uso'}
                  hint={topPlatform?.hint}
                />
              </>
            )}
          </div>

          {/* Plataformas */}
          <div>
            <h3 className="font-black uppercase tracking-widest text-xs text-slate-900 mb-4">
              {selectedUser ? `Uso de ${selectedUser.displayName} por plataforma` : 'Uso por plataforma'}
            </h3>
            {platforms.length === 0 ? (
              <div className="bg-white border border-slate-200 p-6 text-sm text-slate-500">
                Este usuario no tiene plataformas habilitadas ni uso en el periodo.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {platforms.map((platform) => (
                  <PlatformCard
                    key={platform.key}
                    platform={platform}
                    userCell={selectedUser?.platforms[platform.key]}
                    selected={!!selectedUser}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Tendencia diaria */}
          <div className="bg-white border border-slate-200 p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-6">
              <h3 className="font-black uppercase tracking-widest text-xs text-slate-900">
                Tiempo activo por día{selectedUser ? ` · ${selectedUser.displayName}` : ''}
              </h3>
              <span className="text-xs text-slate-500">Minutos en todas las plataformas (hora de Colombia)</span>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={16} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(29, 78, 216, 0.06)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null
                      const row = payload[0].payload as { date: string; minutes: number; users: number }
                      return (
                        <div className="bg-white border border-slate-200 shadow-sm px-3 py-2 text-xs">
                          <div className="font-black text-slate-900 mb-1">
                            {new Date(`${row.date}T12:00:00`).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' })}
                          </div>
                          <div className="text-slate-600">{formatMinutes(row.minutes)} de uso</div>
                          {!selectedUser && (
                            <div className="text-slate-600">
                              {row.users} {row.users === 1 ? 'usuario activo' : 'usuarios activos'}
                            </div>
                          )}
                        </div>
                      )
                    }}
                  />
                  <Bar dataKey="minutes" fill="#1d4ed8" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Matriz usuario × plataforma */}
          {!selectedUser && (
            <div className="bg-white border border-slate-200">
              <div className="p-6 border-b border-slate-100 flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-3xl">
                  <h3 className="font-black uppercase tracking-widest text-xs text-slate-900">Usuarios × plataformas</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Tiempo activo en cada plataforma. «·» habilitada sin uso en el periodo; «—» sin acceso. Pasa el cursor
                    por una celda para ver el detalle y haz clic en un usuario para ver su actividad.
                  </p>
                  {exportError && <p className="text-xs font-semibold text-red-600 mt-2">{exportError}</p>}
                </div>
                <button
                  onClick={() => void exportMatrix()}
                  disabled={exporting || matrixUsers.length === 0}
                  className="h-10 px-4 border border-slate-200 bg-white text-xs font-black uppercase tracking-widest text-slate-600 hover:border-brand-primary hover:text-brand-primary inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap"
                  title={`Descarga la tabla de los últimos ${data.range.days} días en .xlsx`}
                >
                  {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  Exportar a Excel
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-[0.15em] text-[10px] font-black">
                    <tr>
                      <th className="text-left px-4 py-3 sticky left-0 bg-slate-50 min-w-[200px]">Usuario</th>
                      <th className="text-left px-3 py-3 whitespace-nowrap">Último acceso</th>
                      <th className="text-right px-3 py-3">Sesiones</th>
                      <th className="text-right px-3 py-3">Total</th>
                      {matrixPlatforms.map((p) => (
                        <th key={p.key} className="px-2 py-3 text-center min-w-[84px]" title={p.label}>
                          <span className="block leading-tight normal-case tracking-normal text-[11px] font-bold text-slate-600">{p.label}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrixUsers.map((user) => (
                      <tr key={user.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                        <td className="px-4 py-3 sticky left-0 bg-white">
                          <button onClick={() => setUserId(user.id)} className="text-left group">
                            <div className="font-bold text-slate-900 group-hover:text-brand-primary">{user.displayName}</div>
                            <div className="text-xs text-slate-500">
                              {user.username} · {ROLE_LABELS[user.role] || user.role}
                              {!user.active && ' · suspendido'}
                            </div>
                          </button>
                        </td>
                        <td className="px-3 py-3 text-slate-600 whitespace-nowrap" title={formatDateTime(user.lastSeenAt || user.lastLoginAt)}>
                          {formatRelative(user.lastSeenAt || user.lastLoginAt)}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-slate-700">{user.sessions}</td>
                        <td className="px-3 py-3 text-right font-black text-slate-900 whitespace-nowrap">{formatMinutes(user.minutes)}</td>
                        {matrixPlatforms.map((p) => {
                          const cell = user.platforms[p.key]
                          if (!cell) {
                            return <td key={p.key} className="px-2 py-3 text-center text-slate-300" title={`${p.label}: sin acceso`}>—</td>
                          }
                          const actionCount = cell.actions.reduce((sum, a) => sum + a.count, 0)
                          const used = cell.minutes > 0 || cell.entries > 0 || actionCount > 0
                          const tone = cellTone(cell.minutes, matrixMax)
                          const title = [
                            `${user.displayName} · ${p.label}`,
                            p.external ? `${cell.entries} aperturas` : `${formatMinutes(cell.minutes)} · ${cell.entries} entradas · ${cell.days} días`,
                            ...cell.actions.map((a) => `${a.count} ${a.label}`),
                            cell.lastAt ? `Último uso: ${formatDateTime(cell.lastAt)}` : '',
                            cell.permitted ? '' : 'Sin permiso vigente',
                          ].filter(Boolean).join('\n')
                          return (
                            <td key={p.key} className="px-1 py-1 text-center" title={title}>
                              {used ? (
                                <div className="px-1 py-2 text-xs font-bold leading-tight" style={tone}>
                                  {p.external ? `${cell.entries}×` : cell.minutes ? formatMinutes(cell.minutes) : `${cell.entries}×`}
                                  {actionCount > 0 && (
                                    <div className="text-[10px] font-semibold opacity-80">{actionCount.toLocaleString('es-CO')} acc.</div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-300">·</span>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Actividad reciente del usuario elegido */}
          {selectedUser && (
            <div className="bg-white border border-slate-200">
              <div className="p-6 border-b border-slate-100">
                <h3 className="font-black uppercase tracking-widest text-xs text-slate-900">Actividad reciente</h3>
                <p className="text-xs text-slate-500 mt-1">Entradas y aperturas de {selectedUser.displayName} en el periodo (sin las señales de actividad).</p>
              </div>
              {(() => {
                const rows = data.recent.filter((r) => r.action !== 'HEARTBEAT').slice(0, 60)
                const labelOf = (key: string) => data.platforms.find((p) => p.key === key)?.label || key
                return rows.length === 0 ? (
                  <div className="px-6 py-8 text-sm text-slate-500">Sin navegación registrada en el periodo.</div>
                ) : (
                  <div className="max-h-[28rem] overflow-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-slate-500 uppercase tracking-[0.2em] text-[10px] font-black sticky top-0">
                        <tr>
                          <th className="text-left px-6 py-3">Fecha</th>
                          <th className="text-left px-6 py-3">Plataforma</th>
                          <th className="text-left px-6 py-3">Ruta</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, index) => (
                          <tr key={`${row.at}-${index}`} className="border-t border-slate-100">
                            <td className="px-6 py-3 text-slate-600 whitespace-nowrap">{formatDateTime(row.at)}</td>
                            <td className="px-6 py-3 font-semibold text-slate-800 whitespace-nowrap">
                              {ACTION_LABELS[row.action] || row.action} {labelOf(row.platform)}
                            </td>
                            <td className="px-6 py-3 text-slate-500 font-mono text-xs break-all">{row.path}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })()}
            </div>
          )}

          <p className="text-xs text-slate-400">
            Cómo se calcula: una sesión se corta tras 30 minutos sin señal; el tiempo activo suma los tramos entre
            señales (máximo 3 minutos por tramo, con un pulso cada 2 minutos mientras la pestaña está visible). Las
            acciones (cotizaciones, tableros, recursos, comentarios, conversaciones…) salen de lo que cada usuario
            creó o editó en el periodo.
          </p>
        </>
      )}
    </div>
  )
}
