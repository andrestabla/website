/**
 * Learning Builder — la planeación pedagógica de un programa o un curso.
 *
 * Se abre como un panel lateral sobre la biblioteca, porque se consulta
 * mientras se recorre lo que hay en la carpeta. Arriba el asistente (archivos
 * base e indicación), luego lo que propone la IA campo por campo, después la
 * planeación de las carpetas madre como referencia y, al final, los campos.
 *
 * La IA nunca guarda: propone, se revisa cada campo y se aplica lo elegido.
 * Guardar es un gesto explícito, porque una planeación es un contrato y no un
 * borrador que se escribe solo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  BookOpen, Check, ChevronDown, FileText, Folder, GraduationCap, Landmark, Paperclip, Plus, Sparkles, Trash2, X,
} from 'lucide-react'
import { useDialogs } from '../cotizador/ui/dialogs'
import { folderSpec } from './lib/folders'
import {
  LB_PLANNING_FIELDS, LB_PLANNING_MAX_SOURCES, emptyPlanning, fieldFilled, planningProgress, sameField,
  type LbPlanning, type LbPlanningField, type LbPlanningFieldSpec, type LbPlanningSource,
} from './lib/planning'
import { aiJobKey, forgetAiJob, learningApi, readAsDataUrl, timeAgo, type FolderRow, type InheritedPlanning } from './lib/api'
import { eyebrowCls, fieldCls, labelCls, textareaCls } from './editor/ui'
import { Button, IconButton, Notice, Skeleton } from './ui'

const SOURCE_ACCEPT = '.docx,.pdf,.md,.markdown,.txt,.html,.htm'
const SOURCE_MAX_BYTES = 3.5 * 1024 * 1024

const FOLDER_ICONS: Record<string, typeof Folder> = { Landmark, GraduationCap, BookOpen, Folder }

export function FolderTypeIcon({ type, size = 16 }: { type?: string | null; size?: number }) {
  const Icon = FOLDER_ICONS[folderSpec(type).icon] || Folder
  return <Icon size={size} />
}

// ── Campos ───────────────────────────────────────────────────────────────────

function ListField({ value, onChange, item, readOnly }: { value: string[]; onChange: (next: string[]) => void; item: string; readOnly?: boolean }) {
  const refs = useRef<Array<HTMLTextAreaElement | null>>([])
  // La fila a la que hay que llevar el cursor tras añadir o quitar una: se
  // enfoca en el render siguiente, cuando ya existe.
  const pendingFocus = useRef<number | null>(null)
  useEffect(() => {
    if (pendingFocus.current === null) return
    refs.current[pendingFocus.current]?.focus()
    pendingFocus.current = null
  })
  const setFocusIndex = (index: number) => { pendingFocus.current = index }

  if (readOnly) {
    return value.length
      ? <ol className="list-decimal space-y-1 pl-5 text-lb-sm text-slate-700 marker:text-slate-400">{value.map((row, index) => <li key={index}>{row}</li>)}</ol>
      : <p className="text-lb-sm text-slate-500">Sin definir.</p>
  }
  const set = (index: number, next: string) => onChange(value.map((row, at) => (at === index ? next : row)))
  return (
    <div className="space-y-1.5">
      {value.map((row, index) => (
        <div key={index} className="group flex items-start gap-1.5">
          <span className="mt-2 w-5 shrink-0 text-right text-lb-2xs font-bold text-slate-500">{index + 1}</span>
          <textarea
            ref={(node) => { refs.current[index] = node }}
            value={row}
            rows={1}
            onChange={(e) => set(index, e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); onChange([...value.slice(0, index + 1), '', ...value.slice(index + 1)]); setFocusIndex(index + 1) }
              if (e.key === 'Backspace' && !row && value.length > 0) { e.preventDefault(); onChange(value.filter((_, at) => at !== index)); setFocusIndex(Math.max(0, index - 1)) }
            }}
            className={`${textareaCls} field-sizing-content min-h-[38px] resize-none py-1.5`}
          />
          <IconButton icon={Trash2} label={`Quitar ${item}`} tone="danger" size="xs" className="mt-1 opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => onChange(value.filter((_, at) => at !== index))} />
        </div>
      ))}
      <button
        type="button"
        onClick={() => { onChange([...value, '']); setFocusIndex(value.length) }}
        className="ml-6 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-lb-xs font-semibold text-slate-500 transition hover:bg-lb-accent-50 hover:text-lb-accent-700"
      >
        <Plus size={13} /> Añadir {item}
      </button>
    </div>
  )
}

function FieldValue({ spec, value }: { spec: LbPlanningFieldSpec; value: LbPlanning[LbPlanningField] }) {
  if (Array.isArray(value)) {
    return value.length
      ? <ul className="list-disc space-y-0.5 pl-4 text-lb-sm marker:text-slate-300">{value.map((row, index) => <li key={index}>{row}</li>)}</ul>
      : <span className="text-lb-sm text-slate-500">Vacío</span>
  }
  if (value === null || value === '') return <span className="text-lb-sm text-slate-500">Vacío</span>
  return <p className={`text-lb-sm ${spec.kind === 'text' ? 'whitespace-pre-line' : ''}`}>{String(value)}</p>
}

function PlanningField({ spec, value, onChange, readOnly, highlight }: {
  spec: LbPlanningFieldSpec
  value: LbPlanning[LbPlanningField]
  onChange: (next: LbPlanning[LbPlanningField]) => void
  readOnly: boolean
  highlight?: boolean
}) {
  const id = `planning-${spec.key}`
  let control: ReactNode
  if (spec.kind === 'list') {
    control = <ListField value={value as string[]} onChange={onChange} item={spec.item || 'elemento'} readOnly={readOnly} />
  } else if (readOnly) {
    control = <FieldValue spec={spec} value={value} />
  } else if (spec.kind === 'text') {
    control = <textarea id={id} rows={5} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={textareaCls} />
  } else if (spec.kind === 'number') {
    control = (
      <input
        id={id}
        type="number"
        min={0}
        max={60}
        step={0.5}
        value={value === null ? '' : String(value)}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className={`${fieldCls} max-w-[8rem]`}
      />
    )
  } else {
    control = <input id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={fieldCls} />
  }
  return (
    <div className={`rounded-xl p-3 transition ${highlight ? 'bg-emerald-50 ring-1 ring-emerald-200' : ''}`}>
      <label htmlFor={spec.kind === 'list' ? undefined : id} className={labelCls}>{spec.label}</label>
      {!readOnly && <p className="-mt-0.5 mb-2 text-lb-xs text-slate-500">{spec.hint}</p>}
      {control}
    </div>
  )
}

// ── Panel ────────────────────────────────────────────────────────────────────

export function PlanningPanel({ folder, workspaceName, canEdit, onClose, onSaved }: {
  folder: FolderRow
  workspaceName: string
  canEdit: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const spec = folderSpec(folder.type)
  const { confirm, alert, dialogs } = useDialogs()
  const fileRef = useRef<HTMLInputElement>(null)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState<LbPlanning>(emptyPlanning)
  const [saved, setSaved] = useState<LbPlanning>(emptyPlanning)
  const [sources, setSources] = useState<LbPlanningSource[]>([])
  const [inherited, setInherited] = useState<InheritedPlanning[]>([])
  const [meta, setMeta] = useState<{ updatedAt: string | null; updatedByName: string | null }>({ updatedAt: null, updatedByName: null })
  const [busy, setBusy] = useState<'' | 'save' | 'upload' | 'ai'>('')
  const [instruction, setInstruction] = useState('')
  /** Si el trabajo lo atiende la Mac: en su cola o ya escribiéndose. */
  const [aiWait, setAiWait] = useState<'' | 'QUEUED' | 'RUNNING'>('')
  const [proposal, setProposal] = useState<{ data: LbPlanning; changed: LbPlanningField[]; notes: string } | null>(null)
  const [picked, setPicked] = useState<Set<LbPlanningField>>(new Set())
  const [justApplied, setJustApplied] = useState<Set<LbPlanningField>>(new Set())
  const [openInherited, setOpenInherited] = useState<string | null>(null)

  const take = useCallback((payload: Awaited<ReturnType<typeof learningApi.planning.get>>, keepDraft = false) => {
    setSources(payload.planning.sources)
    setInherited(payload.inherited)
    setMeta({ updatedAt: payload.planning.updatedAt, updatedByName: payload.planning.updatedByName })
    setSaved(payload.planning.data)
    if (!keepDraft) setData(payload.planning.data)
  }, [])

  useEffect(() => {
    let alive = true
    learningApi.planning.get(folder.id)
      .then((payload) => { if (alive) take(payload) })
      .catch((e) => { if (alive) setError(e.message) })
      .finally(() => { if (alive) setLoading(false) })
    // Una propuesta que quedó en curso (la página se recargó a mitad) se retoma.
    const pending = canEdit ? learningApi.planning.resume(folder.id, (status) => { if (alive) setAiWait(status) }) : null
    if (pending) {
      setBusy('ai')
      pending
        .then((payload) => {
          if (!alive) return
          if (payload.changed.length) {
            setProposal({ data: payload.proposal, changed: payload.changed, notes: payload.notes })
            setPicked(new Set(payload.changed))
          } else forgetAiJob(aiJobKey.planning(folder.id))
        })
        .catch((e) => { if (alive) setError(e.message) })
        .finally(() => { if (alive) { setBusy(''); setAiWait('') } })
    }
    return () => { alive = false }
  }, [folder.id, take, canEdit])

  const dirty = useMemo(() => LB_PLANNING_FIELDS.some((field) => !sameField(data, saved, field.key)), [data, saved])
  const progress = planningProgress(data)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') void close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const close = async () => {
    if (dirty && !(await confirm('Hay cambios sin guardar en la planeación. ¿Cerrar y descartarlos?', { title: 'Cambios sin guardar', okLabel: 'Descartar', danger: true }))) return
    onClose()
  }

  const set = (key: LbPlanningField, value: LbPlanning[LbPlanningField]) => setData((prev) => ({ ...prev, [key]: value }))

  const save = async () => {
    // Guardar una planeación cambia el punto de partida de los recursos de la
    // carpeta: se confirma antes, diciendo qué campos cambian, y se avisa después.
    const changed = LB_PLANNING_FIELDS.filter((field) => !sameField(data, saved, field.key)).map((field) => field.label)
    if (!changed.length) return
    const what = changed.length === 1 ? `Se guardará el cambio en «${changed[0]}».` : `Se guardarán los cambios en ${changed.length} campos:\n${changed.map((label) => `· ${label}`).join('\n')}`
    const ok = await confirm(`${what}\n\nLos recursos de «${folder.name}» usan esta planeación como punto de partida.`, { title: 'Confirmar cambios', okLabel: 'Guardar cambios' })
    if (!ok) return
    setBusy('save'); setError('')
    let done = false
    try {
      take(await learningApi.planning.save(folder.id, data))
      setJustApplied(new Set())
      onSaved()
      done = true
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
    if (done) await alert(changed.length === 1 ? `El cambio en «${changed[0]}» quedó guardado.` : `Los cambios en ${changed.length} campos quedaron guardados.`, { title: 'Planeación guardada' })
  }

  const upload = async (file: File) => {
    if (file.size > SOURCE_MAX_BYTES) { setError(`«${file.name}» supera 3,5 MB`); return }
    setBusy('upload'); setError('')
    try {
      const fileBase64 = await readAsDataUrl(file)
      take(await learningApi.planning.upload(folder.id, { fileBase64, fileName: file.name, mimeType: file.type }), true)
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const removeSource = async (source: LbPlanningSource) => {
    if (!(await confirm(`¿Quitar «${source.name}» de los archivos base?`, { title: 'Quitar archivo', okLabel: 'Quitar', danger: true }))) return
    setError('')
    try { take(await learningApi.planning.removeSource(folder.id, source.id), true) } catch (e: any) { setError(e.message) }
  }

  const ask = async () => {
    setBusy('ai'); setError(''); setProposal(null); setAiWait('')
    try {
      const payload = await learningApi.planning.propose(folder.id, data, instruction.trim(), setAiWait)
      if (!payload.changed.length) {
        setError(payload.notes || 'El asistente no encontró nada que cambiar. Sube un archivo base o precisa la indicación.')
        return
      }
      setProposal({ data: payload.proposal, changed: payload.changed, notes: payload.notes })
      setPicked(new Set(payload.changed))
    } catch (e: any) { setError(e.message) } finally { setBusy(''); setAiWait('') }
  }

  const applyProposal = () => {
    if (!proposal) return
    const next = { ...data }
    for (const key of picked) (next as any)[key] = proposal.data[key]
    setData(next)
    setJustApplied(new Set(picked))
    setProposal(null)
    setInstruction('')
    forgetAiJob(aiJobKey.planning(folder.id))
  }

  const discardProposal = () => {
    setProposal(null)
    forgetAiJob(aiJobKey.planning(folder.id))
  }

  const togglePick = (key: LbPlanningField) =>
    setPicked((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="planning-title">
      {dialogs}
      <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[2px]" onClick={() => void close()} />
      <div className="relative flex h-full w-full max-w-3xl flex-col bg-slate-50 shadow-2xl">
        {/* Cabecera */}
        <header className="shrink-0 border-b border-slate-200 bg-white px-5 py-4">
          <div className="flex items-start gap-3">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border ${spec.tone}`}><FolderTypeIcon type={folder.type} size={18} /></span>
            <div className="min-w-0 flex-1">
              <div className={eyebrowCls}>Planeación pedagógica · {spec.label}</div>
              <h2 id="planning-title" className="mt-0.5 text-lb-lg font-black leading-snug tracking-tight">{folder.name}</h2>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-1.5 w-32 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                  <div className="h-full rounded-full bg-lb-accent-500 transition-all" style={{ width: `${(progress.filled / progress.total) * 100}%` }} />
                </div>
                <span className="text-lb-xs text-slate-500">{progress.filled} de {progress.total} campos</span>
              </div>
            </div>
            <IconButton icon={X} label="Cerrar" onClick={() => void close()} />
          </div>
        </header>

        {error && <Notice tone="danger" variant="band" onClose={() => setError('')}>{error}</Notice>}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-28 w-full rounded-2xl" />
              {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-16 w-full rounded-xl" />)}
            </div>
          ) : (
            <div className="space-y-4 p-5">
              {!canEdit && (
                <Notice tone="neutral">
                  Consulta de lectura. La planeación la escriben el gestor, el autor y el diseñador instruccional.
                </Notice>
              )}

              {/* Asistente: archivos base e indicación */}
              {canEdit && (
                <section className="rounded-2xl border border-lb-accent-100 bg-gradient-to-b from-lb-accent-50/70 to-white p-4">
                  <div className="flex items-center gap-2 text-lb-sm font-bold text-lb-accent-800"><Sparkles size={15} /> Asistente de planeación</div>
                  <p className="mt-1 text-lb-xs leading-relaxed text-slate-600">
                    Sube el microcurrículo, el syllabus o cualquier documento base: el asistente completa los campos con lo que
                    diga y respeta lo que ya escribiste. Sin archivo, guíalo con una indicación.
                    {inherited.length > 0 && ' También tiene en cuenta la planeación de las carpetas de arriba.'}
                  </p>

                  <div className="mt-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-lb-xs font-semibold text-slate-600">Archivos base · {sources.length} de {LB_PLANNING_MAX_SOURCES}</span>
                    </div>
                    {sources.length > 0 && (
                      <ul className="mb-2 space-y-1.5">
                        {sources.map((source) => (
                          <li key={source.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white py-1 pl-2.5 pr-1 text-lb-sm">
                            <FileText size={13} className="shrink-0 text-slate-500" />
                            <span className="min-w-0 flex-1 truncate" title={source.name}>{source.name}</span>
                            <span className="shrink-0 text-lb-2xs text-slate-500">{Math.round(source.chars / 1000)}k{source.truncated ? ' · recortado' : ''}</span>
                            <IconButton icon={Trash2} label="Quitar archivo" tone="danger" size="xs" onClick={() => void removeSource(source)} />
                          </li>
                        ))}
                      </ul>
                    )}
                    <input
                      ref={fileRef}
                      type="file"
                      accept={SOURCE_ACCEPT}
                      className="hidden"
                      onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file); e.target.value = '' }}
                    />
                    {sources.length < LB_PLANNING_MAX_SOURCES && (
                      <Button
                        icon={Paperclip}
                        loading={busy === 'upload'}
                        onClick={() => fileRef.current?.click()}
                        variant="ghost"
                        className="w-full border border-dashed border-slate-300 bg-white/60 hover:border-lb-accent-400 hover:text-lb-accent-600"
                      >
                        Subir DOCX, PDF o texto
                      </Button>
                    )}
                  </div>

                  <textarea
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void ask() }}
                    rows={2}
                    aria-label="Indicación para el asistente"
                    placeholder="Opcional: «enfoca la metodología en aprendizaje basado en proyectos», «redacta 4 resultados de aprendizaje»…"
                    className={`${textareaCls} mt-3 resize-none bg-white`}
                  />
                  <div className="mt-2 flex items-center gap-2">
                    <Button
                      variant="primary"
                      icon={Sparkles}
                      loading={busy === 'ai'}
                      disabled={busy !== '' && busy !== 'ai'}
                      onClick={() => void ask()}
                    >
                      {sources.length ? 'Completar con los archivos' : 'Pedir propuesta'}
                    </Button>
                    {busy === 'ai' && (
                      <span className="text-lb-xs text-slate-500" aria-live="polite">
                        {aiWait === 'QUEUED' ? 'En la cola del asistente…'
                          : aiWait === 'RUNNING' ? 'El asistente está redactando; puede tardar unos minutos…'
                          : 'Leyendo y redactando, puede tardar un minuto…'}
                      </span>
                    )}
                  </div>
                </section>
              )}

              {/* Lo que propone la IA, campo por campo */}
              {proposal && (
                <section className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2 text-lb-sm font-bold text-emerald-800"><Check size={15} /> Propuesta del asistente</div>
                  {proposal.notes && <p className="mt-1 text-lb-xs leading-relaxed text-slate-600">{proposal.notes}</p>}
                  <p className="mt-1 text-lb-xs text-slate-500">Marca los campos que quieres tomar. Nada se guarda hasta que pulses «Guardar».</p>
                  <ul className="mt-3 space-y-2">
                    {proposal.changed.map((key) => {
                      const fieldSpec = LB_PLANNING_FIELDS.find((field) => field.key === key)!
                      const on = picked.has(key)
                      return (
                        <li key={key} className={`rounded-xl border p-3 transition ${on ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-200'}`}>
                          <label className="flex cursor-pointer items-center gap-2 text-lb-sm font-bold text-slate-700">
                            <input type="checkbox" checked={on} onChange={() => togglePick(key)} className="h-4 w-4 accent-emerald-600" />
                            {fieldSpec.label}
                            {!fieldFilled(data, key) && <span className="text-lb-2xs font-semibold text-emerald-700">· estaba vacío</span>}
                          </label>
                          <div className={`mt-2 grid gap-3 ${fieldFilled(data, key) ? 'sm:grid-cols-2' : ''}`}>
                            {fieldFilled(data, key) && (
                              <div className="min-w-0 text-slate-500">
                                <div className="mb-1 text-lb-2xs font-bold uppercase tracking-wider text-slate-500">Ahora</div>
                                <FieldValue spec={fieldSpec} value={data[key]} />
                              </div>
                            )}
                            <div className="min-w-0 text-slate-800">
                              <div className="mb-1 text-lb-2xs font-bold uppercase tracking-wider text-emerald-700">Propuesta</div>
                              <FieldValue spec={fieldSpec} value={proposal.data[key]} />
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                  <div className="mt-3 flex gap-2">
                    <Button variant="success" icon={Check} disabled={!picked.size} onClick={applyProposal}>
                      Tomar {picked.size} campo{picked.size === 1 ? '' : 's'}
                    </Button>
                    <Button variant="ghost" onClick={discardProposal}>Descartar</Button>
                  </div>
                </section>
              )}

              {/* Lo que ya dicen las carpetas de arriba */}
              {inherited.map((row) => {
                const open = openInherited === row.folderId
                const rowSpec = folderSpec(row.type)
                return (
                  <section key={row.folderId} className="rounded-2xl border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => setOpenInherited(open ? null : row.folderId)}
                      aria-expanded={open}
                      className="flex w-full items-center gap-2.5 px-4 py-3 text-left"
                    >
                      <span className={`grid h-7 w-7 place-items-center rounded-lg border ${rowSpec.tone}`}><FolderTypeIcon type={row.type} size={14} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-lb-2xs font-bold uppercase tracking-wider text-slate-500">Planeación del {rowSpec.label.toLowerCase()}</span>
                        <span className="block truncate text-lb-sm font-bold text-slate-700">{row.name}</span>
                      </span>
                      <ChevronDown size={16} className={`text-slate-500 transition ${open ? 'rotate-180' : ''}`} />
                    </button>
                    {open && (
                      <dl className="space-y-3 border-t border-slate-100 px-4 py-3">
                        {LB_PLANNING_FIELDS.filter((field) => fieldFilled(row.data, field.key)).map((field) => (
                          <div key={field.key}>
                            <dt className="text-lb-xs font-semibold text-slate-500">{field.label}</dt>
                            <dd className="mt-0.5 text-slate-700"><FieldValue spec={field} value={row.data[field.key]} /></dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </section>
                )
              })}

              {/* Los campos */}
              <section className="rounded-2xl border border-slate-200 bg-white p-2">
                {LB_PLANNING_FIELDS.map((field) => (
                  <PlanningField
                    key={field.key}
                    spec={field}
                    value={data[field.key]}
                    onChange={(value) => set(field.key, value)}
                    readOnly={!canEdit}
                    highlight={justApplied.has(field.key)}
                  />
                ))}
              </section>
            </div>
          )}
        </div>

        {/* Pie: estado y guardar */}
        {canEdit && !loading && (
          <footer className="flex shrink-0 items-center gap-3 border-t border-slate-200 bg-white px-5 py-3">
            <span className="min-w-0 flex-1 truncate text-lb-xs text-slate-500" aria-live="polite">
              {dirty ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Cambios sin guardar</span>
              ) : meta.updatedAt ? (
                `Guardada ${timeAgo(meta.updatedAt)}${meta.updatedByName ? ` por ${meta.updatedByName}` : ''}`
              ) : (
                `Todavía sin planeación en ${workspaceName}`
              )}
            </span>
            <Button variant="ghost" onClick={() => void close()}>Cerrar</Button>
            <Button variant="primary" icon={Check} loading={busy === 'save'} disabled={!dirty} onClick={() => void save()}>Guardar</Button>
          </footer>
        )}
      </div>
    </div>
  )
}
