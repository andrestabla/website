/**
 * Learning Builder — la raíz del módulo.
 *
 * Muestra todos los workspaces a los que llega tu permiso, con su rol y su
 * línea gráfica, y de ahí se entra a la metabiblioteca de uno. Un mismo usuario
 * puede ser gestor en un cliente y auditor en otro: la tarjeta lo dice antes de
 * entrar, porque de eso depende lo que podrá hacer dentro.
 */
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, GraduationCap, Inbox, Library, Loader2, Palette, PenLine, Plus, ShieldCheck, UserRound, Users, type LucideIcon } from 'lucide-react'
import { BRAND_MARK } from '../lib/seo'
import { LB_ROLE_HINT, LB_ROLE_LABEL, LB_ROLE_STYLE, type LbRole } from './lib/roles'
import { learningApi, timeAgo, type InboxItem, type WorkspaceRow } from './lib/api'
import { InboxPanel } from './InboxPanel'
import { NewsBell } from './NewsBell'
import { CardsSkeleton, Notice } from './ui'

const KIND_LABEL: Record<string, string> = {
  EDUCATIVA: 'Institución educativa',
  EMPRESARIAL: 'Empresa',
  INTERNA: 'Uso interno',
}

/** Un ícono por rol: lo que hace esa persona en el workspace, de un vistazo. */
const ROLE_ICON: Record<LbRole, LucideIcon> = {
  MANAGER: ShieldCheck,
  AUTHOR: PenLine,
  INSTRUCTIONAL: GraduationCap,
  GRAPHIC: Palette,
  AUDITOR: Eye,
  GUEST: UserRound,
}

/**
 * El rol en la tarjeta: un ícono que no le quita sitio al nombre del
 * workspace. Al pasar el ratón, al enfocarlo o al pulsarlo dice cuál es y qué
 * permite; pulsarlo no abre el workspace.
 */
function RoleBadge({ role }: { role: LbRole }) {
  const [open, setOpen] = useState(false)
  const Icon = ROLE_ICON[role]
  return (
    <span className="group/role relative shrink-0" onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={`Tu rol: ${LB_ROLE_LABEL[role]}. ${LB_ROLE_HINT[role]}`}
        aria-expanded={open}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen((value) => !value) }}
        onBlur={() => setOpen(false)}
        className={`grid h-8 w-8 place-items-center rounded-full border transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lb-accent-500 ${LB_ROLE_STYLE[role]}`}
      >
        <Icon size={15} />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none absolute right-0 top-full z-20 mt-2 w-56 rounded-xl bg-slate-900 px-3 py-2 text-left shadow-lg transition group-hover/role:visible group-hover/role:opacity-100 group-focus-within/role:visible group-focus-within/role:opacity-100 ${open ? 'visible opacity-100' : 'invisible opacity-0'}`}
      >
        <span className="block text-lb-2xs font-bold uppercase tracking-wide text-slate-400">Tu rol</span>
        <span className="block text-lb-sm font-bold text-white">{LB_ROLE_LABEL[role]}</span>
        <span className="mt-0.5 block text-lb-xs leading-snug text-slate-300">{LB_ROLE_HINT[role]}</span>
      </span>
    </span>
  )
}

export function WorkspacesGrid() {
  const navigate = useNavigate()
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([])
  const [canCreate, setCanCreate] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  /** La bandeja llega aparte: si tarda o falla, los workspaces ya están a la vista. */
  const [inbox, setInbox] = useState<InboxItem[] | null>(null)

  const load = useCallback(async () => {
    try {
      const payload = await learningApi.workspaces.list()
      setWorkspaces(payload.workspaces || [])
      setCanCreate(!!payload.canCreate)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    let alive = true
    learningApi.resources.inbox().then((payload) => { if (alive) setInbox(payload.items || []) }).catch(() => { if (alive) setInbox([]) })
    return () => { alive = false }
  }, [])

  const create = async () => {
    if (!name.trim()) return
    setBusy(true); setError('')
    try {
      const payload = await learningApi.workspaces.create({ name: name.trim() })
      navigate(`/ecosistema/learning/${payload.workspace.code}`)
    } catch (e: any) { setError(e.message); setBusy(false) }
  }

  if (loading) {
    return <CardsSkeleton label="Cargando workspaces" />
  }

  // Quien solo es invitado en todo no tiene trabajo que mostrar.
  const hasWork = workspaces.some((workspace) => workspace.role !== 'GUEST')
  /** Recursos de cada workspace que esperan algo de quien mira (no lo que solo aguarda a otro). */
  const pendingBy = new Map<string, number>()
  for (const item of inbox || []) {
    if (item.turn !== 'waiting') pendingBy.set(item.workspaceCode, (pendingBy.get(item.workspaceCode) || 0) + 1)
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
        <Link to="/ecosistema" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-lb-accent-600">
          <ArrowLeft size={16} /> <span className="hidden sm:inline">Ecosistema</span>
        </Link>
        <div className="h-5 w-px bg-slate-200" />
        <img src={BRAND_MARK} alt="Algoritmo T" className="h-8 w-8 shrink-0" />
        <div className="leading-tight">
          <div className="text-sm font-black tracking-tight">Learning Builder</div>
          <div className="text-lb-2xs text-slate-500">Tu trabajo y tus workspaces</div>
        </div>
        <div className="flex-1" />
        {hasWork && <NewsBell />}
      </header>

      {error && <Notice tone="danger" variant="band" onClose={() => setError('')}>{error}</Notice>}

      {/*
        Dos columnas: a la izquierda, adónde se entra; a la derecha, lo que
        espera a quien entra, que acompaña al desplazarse. En pantallas
        estrechas la bandeja va primero, porque es lo que se viene a mirar.
      */}
      <main className={`mx-auto grid gap-8 px-4 py-8 sm:px-6 sm:py-10 ${hasWork ? 'max-w-7xl lg:grid-cols-[minmax(0,1fr)_23.5rem] xl:grid-cols-[minmax(0,1fr)_26rem]' : 'max-w-6xl'}`}>
        {hasWork && (
          <aside className="lg:order-2 lg:sticky lg:top-6 lg:self-start">
            <InboxPanel items={inbox || []} loading={inbox === null} manyWorkspaces={workspaces.length > 1} />
          </aside>
        )}
        <div className="min-w-0">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <h1 className="text-2xl font-black tracking-tight">Workspaces</h1>
            <p className="mt-1 max-w-xl text-sm text-slate-500">
              Cada workspace es un cliente, con su equipo, su línea gráfica y su modelo instruccional.
            </p>
          </div>
          {workspaces.length > 0 && (
            <div className="text-lb-xs text-slate-500">
              <b className="text-slate-800">{workspaces.length}</b> workspace{workspaces.length === 1 ? '' : 's'} ·{' '}
              <b className="text-slate-800">{workspaces.reduce((total, workspace) => total + workspace.resourceCount, 0)}</b> recursos
            </div>
          )}
        </div>

        {workspaces.length === 0 && !canCreate ? (
          <div className="grid min-h-[40vh] place-items-center rounded-2xl border border-dashed border-slate-300 text-center">
            <div className="max-w-md px-6">
              <div className="text-sm font-semibold text-slate-600">
                Todavía no perteneces a ningún workspace
              </div>
              <p className="mt-1 text-lb-sm text-slate-500">
                Pide a un gestor que te agregue al equipo de su workspace.
              </p>
            </div>
          </div>
        ) : (
          <div className={`grid gap-4 sm:grid-cols-2 ${hasWork ? 'xl:grid-cols-2 2xl:grid-cols-3' : 'lg:grid-cols-3'}`}>
            {workspaces.map((workspace) => {
              const brand = workspace.directives.graphic
              return (
                <Link
                  key={workspace.id}
                  to={`/ecosistema/learning/${workspace.code}`}
                  className={`group relative flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lb-accent-500 ${
                    workspace.active ? '' : 'opacity-70'
                  }`}
                >
                  {/* Franja con el acento real del cliente: se reconoce de un vistazo. */}
                  <div className="absolute inset-x-0 top-0 h-1.5 rounded-t-2xl" style={{ backgroundColor: brand.accent }} aria-hidden />
                  <div className="flex items-center gap-3">
                    <div
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white"
                      style={{ background: `linear-gradient(135deg, ${brand.accent}, ${brand.accentDark})` }}
                    >
                      {brand.logoUrl ? (
                        <img src={brand.logoUrl} alt="" className="h-7 w-7 object-contain" />
                      ) : (
                        <Library size={20} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-lb-lg font-bold leading-tight tracking-tight" title={workspace.name}>{workspace.name}</h3>
                      <div className="mt-0.5 font-mono text-lb-2xs text-slate-500">{workspace.code}</div>
                    </div>
                    <RoleBadge role={workspace.role} />
                  </div>
                  {/* Cuántos de sus recursos esperan algo de quien mira: lo que decide por dónde empezar. */}
                  {pendingBy.get(workspace.code) ? (
                    <div className="mt-3 inline-flex items-center gap-1.5 self-start rounded-lg bg-amber-50 px-2.5 py-1 text-lb-xs font-semibold text-amber-800">
                      <Inbox size={13} /> {pendingBy.get(workspace.code)} {pendingBy.get(workspace.code) === 1 ? 'espera' : 'esperan'} algo de ti
                    </div>
                  ) : null}

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-lb-2xs text-slate-500">
                      {KIND_LABEL[workspace.kind] || workspace.kind}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-lb-2xs text-slate-500">
                      {workspace.resourceCount} recurso{workspace.resourceCount === 1 ? '' : 's'}
                    </span>
                    {!workspace.active && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-lb-2xs text-amber-700">
                        Inactivo
                      </span>
                    )}
                  </div>

                  <div className="mt-auto flex items-center justify-between pt-3.5">
                    <span className="text-lb-xs text-slate-500">Actualizado {timeAgo(workspace.updatedAt)}</span>
                    <span className="inline-flex items-center gap-1 text-sm font-bold" style={{ color: brand.accent }}>
                      Abrir <ArrowRight size={15} className="transition group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              )
            })}

            {canCreate && (
              <div className="flex flex-col justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 p-5">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500"><Plus size={20} /></div>
                  <h3 className="text-lb-lg font-bold tracking-tight text-slate-700">Nuevo workspace</h3>
                </div>
                <p className="mt-2.5 text-lb-sm leading-snug text-slate-500">
                  Quedarás como su gestor y podrás fijar sus directivas y su equipo.
                </p>
                <div className="mt-4 flex gap-2">
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void create() }}
                    placeholder="Nombre del cliente"
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-lb-base"
                  />
                  <button
                    onClick={create}
                    disabled={busy || !name.trim()}
                    className="shrink-0 rounded-lg bg-lb-accent-600 px-3 py-2 text-lb-sm font-bold text-white disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={14} className="animate-spin" /> : 'Crear'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {workspaces.length > 0 && (
          <p className="mt-8 inline-flex items-center gap-1.5 text-lb-xs text-slate-500">
            <Users size={13} /> Tu rol lo fija el gestor de cada workspace, y puede ser distinto en cada uno.
          </p>
        )}
        </div>
      </main>
    </div>
  )
}
