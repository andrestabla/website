/**
 * Learning Builder — gobierno del workspace.
 *
 * Seis cuerpos en un solo panel, porque son las seis cosas que definen a un
 * cliente: su línea gráfica, su modelo instruccional, cómo entrega, quién está
 * en su equipo, de qué fuentes puede beber la IA y con qué cuentas de API
 * trabaja —las suyas o las de la plataforma—.
 *
 * Todo miembro puede mirar; solo el gestor guarda. Los controles se
 * deshabilitan cuando no corresponde, y la API vuelve a comprobarlo.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Plus, Save, Trash2, X, Upload, Search, Users, Palette, GraduationCap, Package, Database, Plug } from 'lucide-react'
import { LB_FONTS, LB_FONT_GROUP_LABEL, fontOf, fontStack, fontsHref, type LbFontGroup } from './lib/fonts'
import { useDialogs } from '../cotizador/ui/dialogs'
import { LB_BLOCK_SPECS, LB_BLOCK_TYPES, type LbBlockType } from './lib/blocks'
import { adjustedColors } from './lib/contrast'
import type { LbDirectives } from './lib/directives'
import { LB_ROLE_ORDER, LB_ROLE_HINT, LB_ROLE_LABEL, LB_ROLE_STYLE, can, type LbRole } from './lib/roles'
import { learningApi, type DataSourceRow, type MemberRow, type TeamCandidate, type WorkspaceRow } from './lib/api'
import { IntegrationsPanel } from './IntegrationsPanel'

type Tab = 'grafica' | 'instruccional' | 'entrega' | 'equipo' | 'datos' | 'apis'

const GROUP_LABEL: Record<string, string> = {
  texto: 'Texto',
  medios: 'Medios',
  interaccion: 'Interacción',
  evaluacion: 'Evaluación',
  estructura: 'Estructura',
}

const COMPLETION_LABEL: Record<LbDirectives['exports']['completion'], string> = {
  'visit-all': 'Al recorrer todas las pantallas',
  'checks-passed': 'Al acertar todas las comprobaciones',
  immediate: 'Al abrir el recurso',
}

const DENSITY_LABEL: Record<LbDirectives['graphic']['density'], string> = {
  compact: 'Compacta',
  regular: 'Regular',
  airy: 'Amplia',
}

const PROVIDERS: Array<[string, string]> = [
  ['GENERIC', 'Genérica (API o CSV)'],
  ['DATOS_GOV_CO', 'datos.gov.co'],
  ['DANE', 'DANE'],
  ['WORLD_BANK', 'Banco Mundial'],
  ['UNESCO', 'UNESCO'],
  ['OECD', 'OCDE'],
  ['CEPAL', 'CEPAL'],
  ['CROSSREF', 'Crossref'],
  ['OPENALEX', 'OpenAlex'],
  ['SEMANTIC_SCHOLAR', 'Semantic Scholar'],
]

const inputCls = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-lb-base disabled:bg-slate-50 disabled:text-slate-500'

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block text-lb-sm">
      <span className="mb-1 block font-semibold text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-lb-xs leading-snug text-slate-500">{hint}</span>}
    </label>
  )
}

function Toggle({
  checked, onChange, label, disabled,
}: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-2 text-lb-sm ${disabled ? 'text-slate-500' : 'cursor-pointer text-slate-600'}`}>
      <input
        type="checkbox" checked={checked} disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-lb-accent-600"
      />
      {label}
    </label>
  )
}

/** Elegir una tipografía del catálogo, con una muestra de cómo se ve. */
function FontField({ label, value, sample, heading, disabled, onChange }: {
  label: string; value: string; sample: string; heading?: boolean; disabled?: boolean; onChange: (stack: string) => void
}) {
  const chosen = fontOf(value)
  // La muestra necesita la tipografía cargada también aquí, no solo en el recurso.
  useEffect(() => {
    const href = fontsHref([value])
    if (!href || document.querySelector(`link[data-lb-font="${href}"]`)) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'; link.href = href; link.setAttribute('data-lb-font', href)
    document.head.appendChild(link)
  }, [value])
  return (
    <Field label={label}>
      <select
        value={chosen ? chosen.name : '__custom'} disabled={disabled} className={inputCls}
        onChange={(e) => { const font = LB_FONTS.find((row) => row.name === e.target.value); if (font) onChange(fontStack(font)) }}
      >
        {!chosen && <option value="__custom">Personalizada: {value.split(',')[0].trim() || 'sin definir'}</option>}
        {(Object.keys(LB_FONT_GROUP_LABEL) as LbFontGroup[]).map((group) => (
          <optgroup key={group} label={LB_FONT_GROUP_LABEL[group]}>
            {LB_FONTS.filter((font) => font.group === group).map((font) => <option key={font.name} value={font.name}>{font.name}</option>)}
          </optgroup>
        ))}
      </select>
      <span
        className={`mt-1.5 block truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-800 ${heading ? 'text-xl font-bold' : 'text-sm'}`}
        style={{ fontFamily: value }}
      >
        {sample}
      </span>
    </Field>
  )
}

export function WorkspacePanel({
  workspace,
  onClose,
  onChanged,
  onRemoved,
}: {
  workspace: WorkspaceRow
  onClose: () => void
  onChanged: () => void
  /** El workspace se eliminó: ya no hay nada que enseñar de él. */
  onRemoved?: () => void
}) {
  const { confirm, prompt, alert, dialogs } = useDialogs()
  const role = workspace.role
  const editable = can(role, 'workspace.directives')

  const [tab, setTab] = useState<Tab>(editable ? 'grafica' : 'equipo')
  const [draft, setDraft] = useState<WorkspaceRow>(() => structuredClone(workspace))
  const [members, setMembers] = useState<MemberRow[]>([])
  const [dataSources, setDataSources] = useState<DataSourceRow[]>([])
  const [busy, setBusy] = useState('')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  /** Eliminar el workspace: se dice lo que se pierde, se confirma y se borra por tandas. */
  const [removing, setRemoving] = useState('')
  const removeWorkspace = async () => {
    setError('')
    try {
      const { resources } = await learningApi.workspaces.removeCheck(workspace.id)
      let typed = ''
      if (resources > 0) {
        const answer = await prompt(
          `Se eliminan definitivamente sus ${resources} recurso(s), contando los de la papelera, con sus versiones, comentarios, insumos y archivos; y también sus carpetas, planeaciones y equipo. Los enlaces públicos dejan de funcionar. No se puede deshacer.\n\nPara confirmar, escribe el nombre del workspace: ${workspace.name}`,
          '',
          { title: `Eliminar el workspace «${workspace.name}»`, placeholder: workspace.name, okLabel: 'Eliminar definitivamente' }
        )
        if (answer === null) return
        typed = answer.trim()
        if (typed.toLowerCase() !== workspace.name.trim().toLowerCase()) {
          await alert('El nombre no coincide. No se eliminó nada.', { title: 'Workspace sin eliminar' })
          return
        }
      } else {
        const ok = await confirm('No tiene recursos. Se eliminan sus carpetas, planeaciones y equipo. No se puede deshacer.', {
          title: `¿Eliminar el workspace «${workspace.name}»?`, okLabel: 'Eliminar', danger: true,
        })
        if (!ok) return
      }
      setRemoving(resources > 0 ? `Eliminando… quedan ${resources} recurso(s)` : 'Eliminando…')
      let orphans = 0
      // Un tope de vueltas, por si algo impidiera avanzar.
      for (let turn = 0; turn < 400; turn++) {
        const step = await learningApi.workspaces.remove(workspace.id, typed)
        orphans += step.orphans || 0
        if (step.done) {
          if (orphans) await alert(`El workspace se eliminó, pero ${orphans} archivo(s) no se pudieron borrar del almacenamiento.`, { title: 'Workspace eliminado' })
          onRemoved?.()
          return
        }
        setRemoving(`Eliminando… quedan ${step.remaining ?? '?'} recurso(s)`)
      }
      setError('La eliminación no terminó. Vuelve a intentarlo: lo ya borrado no se repite.')
    } catch (e: any) {
      setError(e.message)
    } finally { setRemoving('') }
  }

  const [invite, setInvite] = useState({ identifier: '', role: 'AUTHOR' as LbRole })
  const [newSource, setNewSource] = useState({ name: '', provider: 'GENERIC', endpoint: '', notes: '' })

  useEffect(() => { setDraft(structuredClone(workspace)); setSaved(false) }, [workspace])

  const loadTeam = useCallback(async () => {
    try {
      const payload = await learningApi.workspaces.team(workspace.id)
      setMembers(payload.members || [])
    } catch (e: any) { setError(e.message) }
  }, [workspace.id])

  // Buscador del equipo: quienes ya tienen abierto el módulo y aún no están aquí.
  const [candidates, setCandidates] = useState<TeamCandidate[] | null>(null)
  const [picked, setPicked] = useState<TeamCandidate | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (tab !== 'equipo' || candidates !== null || !can(role, 'workspace.team')) return
    let alive = true
    learningApi.workspaces.teamCandidates(workspace.id)
      .then((payload) => { if (alive) setCandidates(payload.candidates || []) })
      .catch(() => { if (alive) setCandidates([]) })
    return () => { alive = false }
  }, [tab, candidates, role, workspace.id])
  const matches = useMemo(() => {
    // Sin tildes ni mayúsculas, y cada palabra escrita debe aparecer en algún dato de la persona.
    const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const words = fold(invite.identifier).split(/\s+/).filter(Boolean)
    return (candidates || [])
      .filter((candidate) => {
        const hay = fold(`${candidate.displayName} ${candidate.username} ${candidate.email || ''}`)
        return words.every((word) => hay.includes(word))
      })
      .slice(0, 30)
  }, [candidates, invite.identifier])
  const choose = (candidate: TeamCandidate) => {
    setPicked(candidate); setPickerOpen(false)
    setInvite((current) => ({ ...current, identifier: candidate.displayName }))
  }

  const logoInput = useRef<HTMLInputElement>(null)
  const uploadLogo = async (file: File) => {
    setError('')
    if (file.size > 2 * 1024 * 1024) { setError('El logo pesa más de 2 MB. Súbelo más liviano.'); return }
    setBusy('logo')
    try {
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'))
        reader.readAsDataURL(file)
      })
      const { url } = await learningApi.workspaces.logoUpload(workspace.id, { fileBase64, mimeType: file.type })
      patchGraphic({ logoUrl: url })
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const loadData = useCallback(async () => {
    try {
      const payload = await learningApi.workspaces.dataSources(workspace.id)
      setDataSources(payload.dataSources || [])
    } catch (e: any) { setError(e.message) }
  }, [workspace.id])

  useEffect(() => { void loadTeam() }, [loadTeam])
  useEffect(() => { if (tab === 'datos') void loadData() }, [tab, loadData])

  const directives = draft.directives
  const patch = (patchValue: Partial<LbDirectives>) => {
    setDraft((prev) => ({ ...prev, directives: { ...prev.directives, ...patchValue } }))
    setSaved(false)
  }
  const patchGraphic = (value: Partial<LbDirectives['graphic']>) => patch({ graphic: { ...directives.graphic, ...value } })
  const patchInstructional = (value: Partial<LbDirectives['instructional']>) =>
    patch({ instructional: { ...directives.instructional, ...value } })
  const patchRules = (value: Partial<LbDirectives['instructional']['rules']>) =>
    patchInstructional({ rules: { ...directives.instructional.rules, ...value } })
  const patchAi = (value: Partial<LbDirectives['instructional']['ai']>) =>
    patchInstructional({ ai: { ...directives.instructional.ai, ...value } })
  const patchExports = (value: Partial<LbDirectives['exports']>) => patch({ exports: { ...directives.exports, ...value } })

  /** Cerrar con cambios sin guardar los perdería sin avisar: se pregunta antes. */
  const requestClose = async () => {
    const changed = !saved && JSON.stringify(draft) !== JSON.stringify(workspace)
    if (changed) {
      const ok = await confirm('Hay cambios sin guardar en este workspace.\n\nSi cierras ahora, se pierden.', { title: 'Cambios sin guardar', okLabel: 'Cerrar sin guardar', danger: true })
      if (!ok) return
    }
    onClose()
  }
  const closeRef = useRef(requestClose)
  closeRef.current = requestClose
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') void closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const save = async () => {
    setBusy('save'); setError('')
    try {
      await learningApi.workspaces.update(workspace.id, {
        name: draft.name,
        kind: draft.kind,
        notes: draft.notes || '',
        active: draft.active,
        directives: draft.directives,
      })
      setSaved(true)
      onChanged()
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const addMember = async () => {
    if (!invite.identifier.trim()) return
    setBusy('invite'); setError('')
    try {
      await learningApi.workspaces.memberAdd(workspace.id, invite.identifier.trim(), invite.role, picked?.userId)
      setInvite({ identifier: '', role: 'AUTHOR' })
      setPicked(null); setCandidates(null)
      await loadTeam()
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const changeRole = async (member: MemberRow, next: LbRole) => {
    if (next === member.role) return
    // Un rol cambia lo que la persona ve y puede tocar: se dice antes de aplicarlo.
    const ok = await confirm(
      `¿Cambiar a ${member.displayName} de ${LB_ROLE_LABEL[member.role]} a ${LB_ROLE_LABEL[next]}?\n\n${LB_ROLE_LABEL[next]}: ${LB_ROLE_HINT[next]}`,
      { title: 'Cambiar de rol', okLabel: 'Cambiar' }
    )
    if (!ok) return
    setError('')
    try {
      await learningApi.workspaces.memberRole(workspace.id, member.id, next)
      await loadTeam()
      onChanged()
    } catch (e: any) { setError(e.message) }
  }

  const removeMember = async (member: MemberRow) => {
    const ok = await confirm(`¿Quitar a ${member.displayName} del equipo de ${workspace.name}?`)
    if (!ok) return
    try {
      await learningApi.workspaces.memberRemove(workspace.id, member.id)
      await loadTeam()
      onChanged()
    } catch (e: any) { setError(e.message) }
  }

  const saveSource = async () => {
    if (!newSource.name.trim()) return
    setBusy('data'); setError('')
    try {
      await learningApi.workspaces.dataSave(workspace.id, {
        name: newSource.name.trim(),
        provider: newSource.provider,
        notes: newSource.notes.trim(),
        config: { endpoint: newSource.endpoint.trim(), format: 'json' },
      })
      setNewSource({ name: '', provider: 'GENERIC', endpoint: '', notes: '' })
      await loadData()
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const removeSource = async (source: DataSourceRow) => {
    const ok = await confirm(`¿Quitar la fuente «${source.name}»?`)
    if (!ok) return
    try {
      await learningApi.workspaces.dataRemove(workspace.id, source.id)
      await loadData()
    } catch (e: any) { setError(e.message) }
  }

  const byGroup = useMemo(() => {
    const groups: Record<string, LbBlockType[]> = {}
    for (const type of LB_BLOCK_TYPES) {
      const group = LB_BLOCK_SPECS[type].group
      ;(groups[group] ||= []).push(type)
    }
    return groups
  }, [])

  const TABS: Array<[Tab, string, any, boolean]> = [
    ['grafica', 'Gráfica', Palette, true],
    ['instruccional', 'Instruccional', GraduationCap, true],
    ['entrega', 'Entrega', Package, true],
    ['equipo', 'Equipo', Users, true],
    ['datos', 'Fuentes', Database, can(role, 'data.manage')],
    ['apis', 'Integraciones', Plug, can(role, 'workspace.integrations')],
  ]

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={() => void requestClose()}>
      {dialogs}
      <div role="dialog" aria-modal="true" aria-label={`Ajustes de ${workspace.name}`} className="flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 px-5">
          <div className="min-w-0">
            <div className="truncate text-sm font-black tracking-tight">{workspace.name}</div>
            <div className="text-lb-2xs text-slate-500">Directivas, equipo, fuentes e integraciones</div>
          </div>
          <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-lb-2xs font-semibold ${LB_ROLE_STYLE[role]}`}>
            {LB_ROLE_LABEL[role]}
          </span>
          <div className="flex-1" />
          <button onClick={() => void requestClose()} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Cerrar">
            <X size={16} />
          </button>
        </header>

        {error && <div className="border-b border-rose-200 bg-rose-50 px-5 py-2 text-lb-sm text-rose-700">{error}</div>}
        {!editable && (
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-2 text-lb-sm text-slate-500">
            {LB_ROLE_HINT[role]}
          </div>
        )}

        <div className="flex shrink-0 gap-1 border-b border-slate-200 px-4 py-2">
          {TABS.filter(([, , , visible]) => visible).map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-lb-sm font-semibold transition ${
                tab === key ? 'bg-lb-accent-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              <Icon size={14} /> <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {tab === 'grafica' && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Nombre del workspace">
                  <input value={draft.name} disabled={!can(role, 'workspace.manage')}
                    onChange={(e) => { setDraft({ ...draft, name: e.target.value }); setSaved(false) }} className={inputCls} />
                </Field>
                <Field label="Tipo">
                  <select value={draft.kind} disabled={!can(role, 'workspace.manage')}
                    onChange={(e) => { setDraft({ ...draft, kind: e.target.value }); setSaved(false) }} className={inputCls}>
                    <option value="EDUCATIVA">Institución educativa</option>
                    <option value="EMPRESARIAL">Empresa</option>
                    <option value="INTERNA">Uso interno</option>
                  </select>
                </Field>
                <div className="flex items-end pb-2">
                  <Toggle
                    checked={draft.active} disabled={!can(role, 'workspace.manage')}
                    onChange={(value) => { setDraft({ ...draft, active: value }); setSaved(false) }}
                    label="Activo (admite recursos nuevos)"
                  />
                </div>
              </div>

              <p className="text-lb-sm text-slate-500">
                Estos valores pintan <b>todo</b> lo que se publique en el workspace: la vista previa, el enlace público,
                la descarga HTML y el paquete SCORM salen del mismo motor.
              </p>

              <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                {([
                  ['accent', 'Acento'],
                  ['accentDark', 'Acento oscuro'],
                  ['surface', 'Superficie'],
                  ['text', 'Texto'],
                  ['muted', 'Texto suave'],
                  ['highlight', 'Resalte'],
                ] as const).map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      type="color" value={directives.graphic[key]} disabled={!editable}
                      onChange={(e) => patchGraphic({ [key]: e.target.value } as any)}
                      className="h-9 w-full cursor-pointer rounded-lg border border-slate-300 disabled:cursor-not-allowed"
                    />
                  </Field>
                ))}
              </div>
              {adjustedColors(directives.graphic).length > 0 && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-lb-sm text-slate-600">
                  Para que todo se lea, donde hay texto se usa un tono con más contraste de: <b>{adjustedColors(directives.graphic).join(', ')}</b>. Tus colores no cambian.
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <FontField label="Tipografía de títulos" sample={draft.name || 'Título del recurso'} heading
                  value={directives.graphic.headingFont} disabled={!editable} onChange={(value) => patchGraphic({ headingFont: value })} />
                <FontField label="Tipografía de texto" sample="El aprendizaje avanza paso a paso: lee, practica y comprueba."
                  value={directives.graphic.bodyFont} disabled={!editable} onChange={(value) => patchGraphic({ bodyFont: value })} />
                <div className="block text-lb-sm">
                  <span className="mb-1 block font-semibold text-slate-600">Logo</span>
                  <div className="flex gap-2">
                    {directives.graphic.logoUrl && (
                      <span className="grid h-[38px] w-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-[conic-gradient(#f1f5f9_25%,#fff_0_50%,#f1f5f9_0_75%,#fff_0)] bg-[length:12px_12px]">
                        <img src={directives.graphic.logoUrl} alt="Logo del workspace" className="max-h-full max-w-full object-contain" />
                      </span>
                    )}
                    <input value={directives.graphic.logoUrl || ''} disabled={!editable} placeholder="Pega un enlace https://… o carga un archivo"
                      aria-label="Enlace del logo" onChange={(e) => patchGraphic({ logoUrl: e.target.value })} className={`${inputCls} min-w-0 flex-1`} />
                    {editable && (
                      <>
                        <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden"
                          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void uploadLogo(file) }} />
                        <button type="button" onClick={() => logoInput.current?.click()} disabled={busy === 'logo'}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-lb-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                          {busy === 'logo' ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Cargar
                        </button>
                        {directives.graphic.logoUrl && (
                          <button type="button" onClick={() => patchGraphic({ logoUrl: '' })} title="Quitar el logo" aria-label="Quitar el logo"
                            className="grid w-9 shrink-0 place-items-center rounded-lg border border-slate-300 bg-white text-slate-500 hover:bg-slate-50 hover:text-rose-600">
                            <X size={14} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  <span className="mt-1 block text-lb-xs leading-snug text-slate-500">
                    PNG, JPG, WebP o SVG, hasta 2 MB. Aparece en el índice de todo recurso publicado; se aplica al guardar las directivas.
                  </span>
                </div>
                <Field label="Pie de página">
                  <input value={directives.graphic.footerText || ''} disabled={!editable}
                    onChange={(e) => patchGraphic({ footerText: e.target.value })} className={inputCls} />
                </Field>
                <Field label={`Esquinas: ${directives.graphic.corners} px`}>
                  <input type="range" min={0} max={24} value={directives.graphic.corners} disabled={!editable}
                    onChange={(e) => patchGraphic({ corners: Number(e.target.value) })} className="w-full accent-lb-accent-600" />
                </Field>
                <Field label="Densidad" hint="Ajusta el tamaño de texto y el aire entre bloques.">
                  <select value={directives.graphic.density} disabled={!editable}
                    onChange={(e) => patchGraphic({ density: e.target.value as LbDirectives['graphic']['density'] })} className={inputCls}>
                    {Object.entries(DENSITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </Field>
              </div>
              {can(role, 'workspace.manage') && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-lb-sm font-bold text-rose-900">Eliminar el workspace</p>
                      <p className="text-lb-xs text-rose-800/80">
                        Borra para siempre el workspace con sus recursos, carpetas, planeaciones y equipo. Si solo quieres que deje de admitir recursos, desactívalo arriba.
                      </p>
                    </div>
                    <button
                      type="button" onClick={() => void removeWorkspace()} disabled={!!removing}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-lb-sm font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      {removing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                      {removing || 'Eliminar workspace'}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'instruccional' && (
            <>
              <section>
                <h4 className="mb-2 text-lb-2xs font-black uppercase tracking-[0.16em] text-slate-500">Bloques habilitados</h4>
                <p className="mb-3 text-lb-sm text-slate-500">
                  El editor solo ofrece estos y la revisión rechaza los demás. Desactivar uno que ya se usó marca error en
                  los recursos que lo tengan, hasta que se reemplace.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {Object.entries(byGroup).map(([group, types]) => (
                    <div key={group}>
                      <div className="mb-1.5 text-lb-2xs font-bold uppercase tracking-wide text-slate-500">{GROUP_LABEL[group]}</div>
                      <div className="space-y-1">
                        {types.map((type) => (
                          <Toggle
                            key={type}
                            checked={directives.instructional.blocks.includes(type)}
                            disabled={!editable}
                            label={LB_BLOCK_SPECS[type].label}
                            onChange={(value) =>
                              patchInstructional({
                                blocks: value
                                  ? LB_BLOCK_TYPES.filter((candidate) => candidate === type || directives.instructional.blocks.includes(candidate))
                                  : directives.instructional.blocks.filter((candidate) => candidate !== type),
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="border-t border-slate-200 pt-5">
                <h4 className="mb-3 text-lb-2xs font-black uppercase tracking-[0.16em] text-slate-500">Estructura obligatoria</h4>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Cómo se llama cada pantalla" hint="Lección, Tema, Momento…">
                    <input value={directives.instructional.lessonLabel} disabled={!editable}
                      onChange={(e) => patchInstructional({ lessonLabel: e.target.value })} className={inputCls} />
                  </Field>
                  <Field label="Mínimo">
                    <input type="number" min={1} max={40} value={directives.instructional.minLessons} disabled={!editable}
                      onChange={(e) => patchInstructional({ minLessons: Number(e.target.value) })} className={inputCls} />
                  </Field>
                  <Field label="Máximo">
                    <input type="number" min={1} max={40} value={directives.instructional.maxLessons} disabled={!editable}
                      onChange={(e) => patchInstructional({ maxLessons: Number(e.target.value) })} className={inputCls} />
                  </Field>
                </div>
                <div className="mt-3 space-y-2">
                  {directives.instructional.sections.map((section, index) => (
                    <div key={index} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[140px_1fr_auto]">
                      <input
                        value={section.key} disabled={!editable} placeholder="clave"
                        onChange={(e) => {
                          const sections = [...directives.instructional.sections]
                          sections[index] = { ...section, key: e.target.value }
                          patchInstructional({ sections })
                        }}
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-lb-sm disabled:bg-slate-50"
                      />
                      <div className="space-y-2">
                        <input
                          value={section.title} disabled={!editable} placeholder="Título de la sección"
                          onChange={(e) => {
                            const sections = [...directives.instructional.sections]
                            sections[index] = { ...section, title: e.target.value }
                            patchInstructional({ sections })
                          }}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-lb-base disabled:bg-slate-50"
                        />
                        <input
                          value={section.hint || ''} disabled={!editable}
                          placeholder="Qué debe contener (guía para quien escribe y para la IA)"
                          onChange={(e) => {
                            const sections = [...directives.instructional.sections]
                            sections[index] = { ...section, hint: e.target.value }
                            patchInstructional({ sections })
                          }}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-lb-sm disabled:bg-slate-50"
                        />
                      </div>
                      <div className="flex flex-col items-end justify-between gap-2">
                        <Toggle
                          checked={section.required} disabled={!editable} label="Obligatoria"
                          onChange={(value) => {
                            const sections = [...directives.instructional.sections]
                            sections[index] = { ...section, required: value }
                            patchInstructional({ sections })
                          }}
                        />
                        {editable && (
                          <button
                            onClick={() => patchInstructional({ sections: directives.instructional.sections.filter((_, i) => i !== index) })}
                            className="grid h-7 w-7 place-items-center rounded-lg text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                            aria-label="Quitar sección"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {editable && (
                    <button
                      onClick={() =>
                        patchInstructional({
                          sections: [
                            ...directives.instructional.sections,
                            { key: `seccion-${directives.instructional.sections.length + 1}`, title: 'Nueva sección', hint: '', required: true },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-lb-sm font-semibold text-slate-500 hover:bg-slate-50"
                    >
                      <Plus size={14} /> Añadir sección
                    </button>
                  )}
                </div>
              </section>

              <section className="border-t border-slate-200 pt-5">
                <h4 className="mb-3 text-lb-2xs font-black uppercase tracking-[0.16em] text-slate-500">Reglas de revisión</h4>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Comprobaciones por pantalla">
                    <input type="number" min={0} max={10} value={directives.instructional.rules.minChecksPerLesson} disabled={!editable}
                      onChange={(e) => patchRules({ minChecksPerLesson: Number(e.target.value) })} className={inputCls} />
                  </Field>
                  <Field label="Comprobaciones en total">
                    <input type="number" min={0} max={40} value={directives.instructional.rules.minChecksTotal} disabled={!editable}
                      onChange={(e) => patchRules({ minChecksTotal: Number(e.target.value) })} className={inputCls} />
                  </Field>
                  <Field label="Máx. caracteres por párrafo">
                    <input type="number" min={200} max={8000} step={100} value={directives.instructional.rules.maxParagraphChars} disabled={!editable}
                      onChange={(e) => patchRules({ maxParagraphChars: Number(e.target.value) })} className={inputCls} />
                  </Field>
                </div>
                <div className="mt-3 space-y-1.5">
                  <Toggle checked={directives.instructional.rules.requireImageAlt} disabled={!editable}
                    label="Toda imagen debe tener texto alternativo" onChange={(value) => patchRules({ requireImageAlt: value })} />
                  <Toggle checked={directives.instructional.rules.requireCoverSummary} disabled={!editable}
                    label="La portada debe tener presentación" onChange={(value) => patchRules({ requireCoverSummary: value })} />
                  <Toggle checked={directives.instructional.rules.requireOutcomes} disabled={!editable}
                    label="La portada debe declarar resultados de aprendizaje" onChange={(value) => patchRules({ requireOutcomes: value })} />
                </div>
              </section>

              <section className="border-t border-slate-200 pt-5">
                <h4 className="mb-3 text-lb-2xs font-black uppercase tracking-[0.16em] text-slate-500">Voz de la IA</h4>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Tono">
                    <input value={directives.instructional.ai.tone} disabled={!editable}
                      onChange={(e) => patchAi({ tone: e.target.value })} className={inputCls} />
                  </Field>
                  <Field label="Nivel de lectura">
                    <input value={directives.instructional.ai.readingLevel} disabled={!editable}
                      onChange={(e) => patchAi({ readingLevel: e.target.value })} className={inputCls} />
                  </Field>
                  <Field label="Bloques por pantalla">
                    <input type="number" min={3} max={20} value={directives.instructional.ai.blocksPerLesson} disabled={!editable}
                      onChange={(e) => patchAi({ blocksPerLesson: Number(e.target.value) })} className={inputCls} />
                  </Field>
                  <Field label="Norma de citación">
                    <input value={directives.instructional.ai.citationStyle} disabled={!editable}
                      onChange={(e) => patchAi({ citationStyle: e.target.value })} className={inputCls} />
                  </Field>
                </div>
                <div className="mt-3">
                  <Field label="Manual de estilo del cliente" hint="Terminología propia, prohibiciones, criterios de redacción.">
                    <textarea
                      value={directives.instructional.ai.instructions} disabled={!editable} rows={5}
                      onChange={(e) => patchAi({ instructions: e.target.value })}
                      className={`${inputCls} font-mono text-lb-sm`}
                    />
                  </Field>
                </div>
              </section>
            </>
          )}

          {tab === 'entrega' && (
            <>
              <div className="space-y-1.5">
                <Toggle checked={directives.exports.scorm} disabled={!editable}
                  label="Paquete SCORM 1.2 para el campus" onChange={(value) => patchExports({ scorm: value })} />
                <Toggle checked={directives.exports.html} disabled={!editable}
                  label="Descarga HTML autocontenida" onChange={(value) => patchExports({ html: value })} />
                <Toggle checked={directives.exports.publicLink} disabled={!editable}
                  label="Enlace público (abierto o con código)" onChange={(value) => patchExports({ publicLink: value })} />
                <Toggle checked={directives.exports.embed} disabled={!editable}
                  label="Permitir incrustar en otra página" onChange={(value) => patchExports({ embed: value })} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Prefijo del identificador SCORM" hint="Va al imsmanifest; suele seguir la convención del campus.">
                  <input value={directives.exports.scormPrefix} disabled={!editable}
                    onChange={(e) => patchExports({ scormPrefix: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Cuándo se reporta «completado»">
                  <select
                    value={directives.exports.completion} disabled={!editable}
                    onChange={(e) => patchExports({ completion: e.target.value as LbDirectives['exports']['completion'] })}
                    className={inputCls}
                  >
                    {Object.entries(COMPLETION_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Notas internas del workspace">
                <textarea
                  value={draft.notes || ''} disabled={!editable} rows={3}
                  onChange={(e) => { setDraft({ ...draft, notes: e.target.value }); setSaved(false) }}
                  className={inputCls} placeholder="Contacto, acuerdos, particularidades del campus…"
                />
              </Field>
            </>
          )}

          {tab === 'equipo' && (
            <>
              <p className="text-lb-sm text-slate-500">
                El rol decide qué puede hacer cada persona <b>en este workspace</b>. Para entrar al módulo necesita
                además el permiso «Learning Builder», y para agregarla aquí tiene que existir como usuario:
                ambas cosas se hacen en{' '}
                <a href="/admin/users" target="_blank" rel="noreferrer" className="font-semibold text-lb-accent-600 hover:underline">
                  el panel de Usuarios
                </a>.
              </p>

              <div className="space-y-2">
                {members.map((member) => (
                  <div key={member.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-lb-base font-semibold">{member.displayName}</div>
                      <div className="truncate text-lb-xs text-slate-500">{member.email || member.username}</div>
                      <div className="mt-0.5 text-lb-2xs leading-snug text-slate-500">{LB_ROLE_HINT[member.role]}</div>
                    </div>
                    {can(role, 'workspace.team') ? (
                      <select
                        value={member.role}
                        onChange={(e) => changeRole(member, e.target.value as LbRole)}
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-lb-sm"
                        aria-label={`Rol de ${member.displayName}`}
                      >
                        {LB_ROLE_ORDER.map((value) => <option key={value} value={value}>{LB_ROLE_LABEL[value]}</option>)}
                      </select>
                    ) : (
                      <span className={`rounded-full border px-2.5 py-0.5 text-lb-2xs font-semibold ${LB_ROLE_STYLE[member.role]}`}>
                        {LB_ROLE_LABEL[member.role]}
                      </span>
                    )}
                    {can(role, 'workspace.team') && (
                      <button
                        onClick={() => removeMember(member)}
                        className="grid h-8 w-8 place-items-center rounded-lg text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                        aria-label={`Quitar a ${member.displayName}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
                {members.length === 0 && (
                  <div className="rounded-xl border border-dashed border-slate-300 p-4 text-lb-sm text-slate-500">
                    Este workspace todavía no tiene equipo.
                  </div>
                )}
              </div>

              {can(role, 'workspace.team') && (
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="mb-2 text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500">Agregar al equipo</div>
                  <div className="flex flex-wrap gap-2">
                    <div className="relative min-w-[200px] flex-1">
                      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        value={invite.identifier}
                        role="combobox" aria-expanded={pickerOpen} aria-controls="lb-team-candidates" aria-autocomplete="list"
                        onChange={(e) => { setInvite({ ...invite, identifier: e.target.value }); setPicked(null); setPickerOpen(true); setActive(0) }}
                        onFocus={() => setPickerOpen(true)}
                        onBlur={() => window.setTimeout(() => setPickerOpen(false), 150)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowDown') { e.preventDefault(); setPickerOpen(true); setActive((n) => Math.min(n + 1, matches.length - 1)) }
                          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((n) => Math.max(n - 1, 0)) }
                          else if (e.key === 'Escape') setPickerOpen(false)
                          else if (e.key === 'Enter') {
                            e.preventDefault()
                            if (pickerOpen && !picked && matches[active]) choose(matches[active])
                            else void addMember()
                          }
                        }}
                        placeholder="Busca por nombre, usuario o correo"
                        className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-lb-base"
                      />
                      {pickerOpen && !picked && (
                        <ul id="lb-team-candidates" role="listbox"
                          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                          {candidates === null && <li className="px-3 py-2 text-lb-sm text-slate-500">Buscando usuarios…</li>}
                          {candidates !== null && matches.length === 0 && (
                            <li className="px-3 py-2 text-lb-sm leading-snug text-slate-500">
                              {candidates.length === 0
                                ? 'Todos los usuarios con acceso a Learning Builder ya están en este equipo.'
                                : 'Nadie con acceso a Learning Builder coincide. Si la persona no aparece, dale el permiso en el panel de Usuarios.'}
                            </li>
                          )}
                          {matches.map((candidate, index) => (
                            <li key={candidate.userId} role="option" aria-selected={index === active}>
                              <button type="button" onMouseDown={(e) => { e.preventDefault(); choose(candidate) }} onMouseEnter={() => setActive(index)}
                                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left ${index === active ? 'bg-lb-accent-50' : ''}`}>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-lb-sm font-semibold text-slate-800">{candidate.displayName}</span>
                                  <span className="block truncate text-lb-xs text-slate-500">{candidate.email || candidate.username}</span>
                                </span>
                                {candidate.admin && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-lb-2xs font-bold text-slate-600">Administrador</span>}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <select
                      value={invite.role}
                      onChange={(e) => setInvite({ ...invite, role: e.target.value as LbRole })}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-lb-sm"
                      aria-label="Rol"
                    >
                      {LB_ROLE_ORDER.map((value) => <option key={value} value={value}>{LB_ROLE_LABEL[value]}</option>)}
                    </select>
                    <button
                      onClick={addMember}
                      disabled={busy === 'invite' || !invite.identifier.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-3.5 py-2 text-lb-sm font-bold text-white disabled:opacity-50"
                    >
                      {busy === 'invite' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Agregar
                    </button>
                  </div>
                  <p className="mt-2 text-lb-xs leading-snug text-slate-500">{LB_ROLE_HINT[invite.role]}</p>
                </div>
              )}
            </>
          )}

          {tab === 'apis' && can(role, 'workspace.integrations') && (
            <IntegrationsPanel workspaceId={workspace.id} />
          )}

          {tab === 'datos' && (
            <>
              <p className="text-lb-sm text-slate-500">
                Fuentes que la IA puede citar al escribir contenidos de este workspace. Se le nombran en cada petición,
                junto con la norma de citación; las cifras concretas siguen saliendo de los insumos que subas.
              </p>

              <div className="space-y-2">
                {dataSources.map((source) => (
                  <div key={source.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-lb-base font-semibold">{source.name}</div>
                      <div className="truncate text-lb-xs text-slate-500">
                        {PROVIDERS.find(([value]) => value === source.provider)?.[1] || source.provider}
                        {source.config?.endpoint ? ` · ${source.config.endpoint}` : ''}
                      </div>
                    </div>
                    <button
                      onClick={() => removeSource(source)}
                      className="grid h-8 w-8 place-items-center rounded-lg text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={`Quitar ${source.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
                {dataSources.length === 0 && (
                  <div className="rounded-xl border border-dashed border-slate-300 p-4 text-lb-sm text-slate-500">
                    Todavía no hay fuentes registradas.
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-3">
                <div className="mb-2 text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500">Registrar una fuente</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    value={newSource.name} onChange={(e) => setNewSource({ ...newSource, name: e.target.value })}
                    placeholder="Nombre visible" className="rounded-lg border border-slate-300 px-3 py-2 text-lb-base"
                  />
                  <select
                    value={newSource.provider} onChange={(e) => setNewSource({ ...newSource, provider: e.target.value })}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-lb-sm" aria-label="Proveedor"
                  >
                    {PROVIDERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <input
                    value={newSource.endpoint} onChange={(e) => setNewSource({ ...newSource, endpoint: e.target.value })}
                    placeholder="Endpoint o URL del conjunto (opcional)"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-lb-base sm:col-span-2"
                  />
                  <input
                    value={newSource.notes} onChange={(e) => setNewSource({ ...newSource, notes: e.target.value })}
                    placeholder="Para qué sirve y qué se puede tomar de ella"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-lb-base sm:col-span-2"
                  />
                </div>
                <button
                  onClick={saveSource}
                  disabled={busy === 'data' || !newSource.name.trim()}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-3.5 py-2 text-lb-sm font-bold text-white disabled:opacity-50"
                >
                  {busy === 'data' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Registrar
                </button>
              </div>
            </>
          )}
        </div>

        {editable && tab !== 'equipo' && tab !== 'datos' && (
          <footer className="flex shrink-0 items-center gap-2 border-t border-slate-200 px-5 py-3">
            <button
              onClick={save}
              disabled={busy === 'save'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-4 py-2 text-lb-sm font-bold text-white disabled:opacity-50"
            >
              {busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : saved ? <Check size={14} /> : <Save size={14} />}
              {saved ? 'Guardado' : 'Guardar directivas'}
            </button>
            <span className="text-lb-xs text-slate-500">Aplica a todos los recursos del workspace.</span>
          </footer>
        )}
      </div>
    </div>
  )
}
