/**
 * Learning Builder — editor del video.
 *
 * Un plano tiene cuatro cosas y las cuatro se escriben a la vez, no en
 * pestañas: cuánto dura, qué se ve, qué se dice y qué aparece rotulado. Por
 * eso cada plano es una fila con sus cuatro campos a la vista — así se
 * detecta lo que a un guion técnico le pasa siempre, que la locución no cabe
 * en los segundos asignados.
 *
 * Esa comprobación está a la izquierda de cada plano: al lado de la duración
 * se muestra lo que tardaría en leerse la locución. Cuando no cuadra, se
 * avisa ahí mismo, que es donde se arregla.
 */
import { useContext, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle, ChevronDown, ChevronUp, Clapperboard, Copy, Image as ImageIcon, MessageSquare,
  Merge, Plus, RotateCcw, Scissors, Trash2, X,
} from 'lucide-react'
import type { LbIssue } from '../lib/blocks'
import type { LbDirectives } from '../lib/directives'
import {
  LB_SHOT_KINDS, LB_SHOT_KIND_LABEL, MAX_STILLS, briefOf, canJoin, canSplit, isBumper, joinShots, shotMark, shotStarts, spokenSeconds, splitShot, videoSeconds,
  type LbShot, type LbVideoContent,
} from '../lib/video'
import { bumperHtml, bumperText, isFilmFrame, type BumperText } from '../lib/bumper'
import { clock, newLbId } from '../lib/common'
import { CoverFields } from './CoverFields'
import { ImageGenerateButton, ImageUploadButton, ResourceIdContext } from './ImageUpload'
import { saysApproved } from '../lib/video-script'
import { ApprovedScript, MediaFileButton, type UpdateVideo } from './VideoStudio'
import { addCls, fieldCls, move, textareaCls } from './ui'

export function VideoEditor({
  content,
  directives,
  issues,
  onChange,
  update,
  commentsByAnchor,
  onOpenComments,
  focusUnit,
  about,
}: {
  /** Lo que dicen las cortinillas cuando nadie escribe otra cosa. */
  about: { title: string; course: string }
  /** La unidad que se tocó sobre el recurso: el editor se abre en ella. */
  focusUnit?: string
  content: LbVideoContent
  directives: LbDirectives
  issues: LbIssue[]
  onChange: (next: LbVideoContent) => void
  update: UpdateVideo
  commentsByAnchor?: Map<string, { total: number; open: number }>
  onOpenComments?: (anchor: string) => void
}) {
  const [tab, setTab] = useState<'planos' | 'portada'>(focusUnit === 'cover' ? 'portada' : 'planos')

  const issuesByShot = new Map<string, LbIssue[]>()
  for (const issue of issues) {
    if (!issue.blockId) continue
    issuesByShot.set(issue.blockId, [...(issuesByShot.get(issue.blockId) || []), issue])
  }

  const setShots = (shots: LbShot[]) => onChange({ ...content, shots })
  const patchShot = (id: string, patch: Partial<LbShot>) =>
    // Una imagen o un video pueden tardar en llegar: se ponen sobre lo que haya en ese momento.
    update((now) => ({ ...now, shots: now.shots.map((row) => (row.id === id ? { ...row, ...patch } : row)) }))

  const starts = shotStarts(content)
  const total = videoSeconds(content)
  const made = content.film?.made && new Set(content.film.made.shots)
  const spoken = content.shots.reduce((sum, shot) => sum + spokenSeconds(shot.narration || ''), 0)

  const addShot = (after?: number) => {
    const created: LbShot = {
      id: newLbId('p'),
      title: `Plano ${content.shots.length + 1}`,
      kind: 'broll',
      seconds: 15,
    }
    const shots = [...content.shots]
    shots.splice(after === undefined ? shots.length : after + 1, 0, created)
    setShots(shots)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5">
        {([['planos', 'Planos', Clapperboard], ['portada', 'Portada', ImageIcon]] as const).map(
          ([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-lb-sm font-semibold ${
                tab === key ? 'bg-lb-accent-600 text-white' : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              <Icon size={13} /> {label}
            </button>
          )
        )}
        <div className="ml-auto flex items-center gap-3 text-lb-xs text-slate-500">
          <span>{content.shots.length} planos</span>
          <span className="font-bold text-slate-700">{clock(Math.round(total))}</span>
          {spoken > 0 && (
            <span className={spoken > total ? 'font-bold text-amber-600' : ''}>
              locución {clock(spoken)}
            </span>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {tab === 'portada' && (
          <CoverFields
            cover={content.cover}
            directives={directives}
            onChange={(cover) => onChange({ ...content, cover })}
            withMedia
          />
        )}

        {tab === 'planos' && (
          <div className="mx-auto max-w-4xl">
            {content.shots.map((shot, index) => (
              <ShotCard
                key={shot.id}
                shot={shot}
                index={index}
                startsAt={Math.floor(starts[index])}
                filmed={made ? (made.has(shotMark(shot)) ? 'igual' : 'cambio') : undefined}
                issues={issuesByShot.get(shot.id) || []}
                directives={directives}
                about={{ title: content.cover.title || about.title, kicker: content.cover.kicker, course: about.course, foot: directives.graphic.footerText }}
                requireAlt={directives.instructional.rules.requireImageAlt}
                comments={commentsByAnchor?.get(`block:${shot.id}`)}
                onOpenComments={onOpenComments && (() => onOpenComments(`block:${shot.id}`))}
                onChange={(patch) => patchShot(shot.id, patch)}
                onMove={(delta) => setShots(move(content.shots, index, index + delta))}
                onDuplicate={() => {
                  const copy: LbShot = { ...structuredClone(shot), id: newLbId('p') }
                  const shots = [...content.shots]
                  shots.splice(index + 1, 0, copy)
                  setShots(shots)
                }}
                onRemove={() => setShots(content.shots.filter((row) => row.id !== shot.id))}
                onAddAfter={() => addShot(index)}
                onSplit={canSplit(shot) ? (at) => setShots(splitShot(content.shots, shot.id, at)) : undefined}
                onJoin={canJoin(content.shots, index) ? () => setShots(joinShots(content.shots, index)) : undefined}
              />
            ))}
            <button onClick={() => addShot()} className={`${addCls} mt-3 w-full justify-center py-2.5`}>
              <Plus size={14} /> Añadir plano
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function ShotCard({
  shot, index, startsAt, filmed, issues, directives, about, requireAlt, comments, onOpenComments,
  onChange, onMove, onDuplicate, onRemove, onAddAfter, onSplit, onJoin,
}: {
  shot: LbShot
  index: number
  startsAt: number
  /** Frente al video montado: si el plano sigue como estaba o cambió después. */
  filmed?: 'igual' | 'cambio'
  issues: LbIssue[]
  directives: LbDirectives
  about: { title: string; kicker?: string; course?: string; foot?: string }
  requireAlt: boolean
  comments?: { total: number; open: number }
  onOpenComments?: () => void
  onChange: (patch: Partial<LbShot>) => void
  onMove: (delta: number) => void
  onDuplicate: () => void
  onRemove: () => void
  onAddAfter: () => void
  /** Parte el plano donde quedó el cursor, o entre frases. */
  onSplit?: (at?: number) => void
  onJoin?: () => void
}) {
  const script = useContext(ApprovedScript)
  const caret = useRef<number | undefined>(undefined)
  // Quien borra la locución para reescribirla no pierde el campo: solo es cortinilla la que llegó sin ella.
  const [speaks, setSpeaks] = useState(() => !!shot.narration?.trim())
  const bumper = isBumper(shot) && !speaks
  const drawn = !!shot.still?.url && (/\/figura-/.test(shot.still.url) || !!shot.baked || (bumper && isFilmFrame(shot)))
  const resourceId = useContext(ResourceIdContext)
  // Con el video montado, la duración de un plano con voz es la de su voz: de ella salen los capítulos.
  const timed = !!filmed && (!!shot.narration?.trim() || !!shot.clip?.sound)
  const hasErrors = issues.some((issue) => issue.level === 'error')
  const needs = spokenSeconds(shot.narration || '')
  // Un margen del veinte por ciento: por debajo de eso el aviso sería ruido.
  const tight = !timed && needs > 0 && needs > shot.seconds * 1.2

  return (
    <article data-lb-row={`shot:${shot.id}`} className={`mb-2 scroll-mt-4 rounded-xl border bg-white ${hasErrors ? 'border-rose-300' : 'border-slate-200'}`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2">
        <span className="font-mono text-lb-sm font-bold text-slate-700">{clock(startsAt)}</span>
        <input
          type="number"
          min={1}
          max={3600}
          step="any"
          value={shot.seconds}
          disabled={timed}
          title={timed ? 'La pone la voz del video montado' : undefined}
          onChange={(event) => onChange({ seconds: Math.max(1, Number(event.target.value) || 1) })}
          className="w-16 rounded-md border border-slate-200 px-1.5 py-0.5 text-lb-sm disabled:bg-slate-100 disabled:text-slate-600"
          aria-label="Duración en segundos"
        />
        <span className="text-lb-xs text-slate-500">s</span>
        <select
          value={shot.kind}
          onChange={(event) => { setSpeaks(!!shot.narration?.trim()); onChange({ kind: event.target.value as LbShot['kind'] }) }}
          className="rounded-md border border-slate-200 px-1.5 py-0.5 text-lb-xs text-slate-600"
        >
          {LB_SHOT_KINDS.map((kind) => <option key={kind} value={kind}>{LB_SHOT_KIND_LABEL[kind]}</option>)}
        </select>

        {filmed === 'cambio' && (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-lb-2xs font-bold text-amber-800" title="El video montado todavía muestra cómo estaba antes">Cambió desde el video</span>
        )}
        {script && !saysApproved(shot, script) && (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-lb-2xs font-bold text-amber-800" title="Para cambiar lo que se dice, cámbialo en el guion y apruébalo de nuevo">Distinto del guion aprobado</span>
        )}
        {tight && (
          <span
            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-lb-2xs font-bold text-amber-700"
            title="Lo que se dice tarda más de lo que dura el plano"
          >
            <AlertTriangle size={11} /> la locución pide {needs} s
          </span>
        )}

        <div className="flex-1" />

        {!!comments?.total && (
          <button
            onClick={onOpenComments}
            className={`inline-flex items-center gap-0.5 text-lb-2xs font-bold hover:underline ${
              comments.open ? 'text-amber-600' : 'text-emerald-600'
            }`}
          >
            <MessageSquare size={11} /> {comments.total}
          </button>
        )}
        <button onClick={() => onMove(-1)} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-slate-100" aria-label="Subir"><ChevronUp size={14} /></button>
        <button onClick={() => onMove(1)} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-slate-100" aria-label="Bajar"><ChevronDown size={14} /></button>
        <button onClick={onDuplicate} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-slate-100" aria-label="Duplicar"><Copy size={14} /></button>
        <button onClick={onRemove} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-rose-50 hover:text-rose-600" aria-label="Eliminar"><Trash2 size={14} /></button>
      </header>

      <div className="grid gap-3 p-3 md:grid-cols-[200px_minmax(0,1fr)]">
        <div className="space-y-2">
          <input
            value={shot.title}
            onChange={(event) => onChange({ title: event.target.value })}
            className={`${fieldCls} font-semibold`}
            placeholder={`Plano ${index + 1}`}
          />
          {bumper && !drawn && !shot.clip ? (
            <BumperPreview text={bumperText(shot, about)} directives={directives} seconds={Math.min(8, Math.max(2, shot.seconds))} image={shot.still?.url} />
          ) : shot.still?.url ? (
            <img
              src={shot.still.url}
              alt={shot.still.alt || ''}
              className={`aspect-video w-full rounded-lg border border-slate-200 bg-white ${/\/figura-/.test(shot.still.url) || shot.baked ? 'object-contain' : 'object-cover'}`}
            />
          ) : (
            <div className="grid aspect-video w-full place-items-center rounded-lg border border-dashed border-slate-300 px-3 text-center text-lb-xs text-slate-500">
              {bumper ? 'Se usa tu video' : 'Sin imagen'}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            <ImageUploadButton label={shot.still?.url ? 'Cambiar' : bumper ? 'Foto de fondo' : 'Subir'} onUploaded={(url) => onChange({ still: { url, alt: shot.still?.alt } })} />
            <ImageGenerateButton brief={briefOf(shot)} onCreated={(url, alt) => onChange({ still: { url, alt: alt || shot.still?.alt || briefOf(shot).slice(0, 280) } })} />
            {shot.still?.url && (
              <button type="button" onClick={() => { const [first, ...rest] = shot.stills || []; onChange({ still: first, stills: rest.length ? rest : undefined }) }} className="rounded-lg px-2 py-1.5 text-lb-xs font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700">Quitar</button>
            )}
          </div>
          {shot.still?.url && (
            <input
              value={shot.still.alt || ''}
              onChange={(event) => onChange({ still: { ...shot.still!, alt: event.target.value } })}
              className={`${fieldCls} text-lb-sm`}
              placeholder={requireAlt ? 'Texto alternativo · obligatorio' : 'Texto alternativo'}
            />
          )}
          {shot.still?.url && (
            <label className="flex items-start gap-2 text-lb-xs leading-snug text-slate-700">
              <input type="checkbox" className="mt-0.5" checked={!!shot.baked} onChange={(event) => onChange({ baked: event.target.checked || undefined })} />
              La imagen ya trae el texto: no repetir el rótulo encima
            </label>
          )}
          {shot.still?.url && (
            <div className="space-y-1.5">
              {!!shot.stills?.length && (
                <ul className="grid grid-cols-3 gap-1.5">
                  {shot.stills.map((media, n) => (
                    <li key={`${media.url}-${n}`} className="relative">
                      <img src={media.url} alt={media.alt || ''} className="aspect-video w-full rounded-md border border-slate-200 object-cover" />
                      <button type="button" aria-label={`Quitar la imagen ${n + 2}`} onClick={() => { const rest = shot.stills!.filter((_, at) => at !== n); onChange({ stills: rest.length ? rest : undefined }) }} className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-slate-800 text-white"><X size={11} /></button>
                    </li>
                  ))}
                </ul>
              )}
              {(shot.stills?.length || 0) < MAX_STILLS && (
                <ImageUploadButton label="Otra imagen" onUploaded={(url) => onChange({ stills: [...(shot.stills || []), { url }] })} />
              )}
            </div>
          )}
          <div className="space-y-1.5 border-t border-slate-100 pt-2">
            {shot.clip ? (
              <>
                <video src={shot.clip.url} controls preload="metadata" className="aspect-video w-full rounded-lg bg-black" />
                <label className="flex items-start gap-2 text-lb-xs leading-snug text-slate-700">
                  <input type="checkbox" className="mt-0.5" checked={!!shot.clip.sound} onChange={(event) => onChange({ clip: { url: shot.clip!.url, ...(event.target.checked ? { sound: true } : {}) } })} />
                  Usar el sonido de este video en lugar de la locución
                </label>
                <button type="button" onClick={() => onChange({ clip: undefined })} className="text-lb-xs font-bold text-slate-600 hover:text-rose-700 hover:underline">Quitar el video del plano</button>
              </>
            ) : resourceId && (
              <MediaFileButton resourceId={resourceId} accept="video/mp4,video/webm" kind="video" label={bumper ? 'Usar mi propia cortinilla' : 'Usar un video propio'}
                onUploaded={(up) => onChange({ clip: { url: up.url, ...(shot.kind === 'talking' || shot.kind === 'interview' ? { sound: true } : {}) } })} />
            )}
          </div>
        </div>

        <div className="space-y-2">
          {issues.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-rose-50 px-3 py-2 text-lb-xs text-rose-700">
              {issues.map((issue, position) => <li key={position}>{issue.message}</li>)}
            </ul>
          )}
          {bumper && (
            <>
              <p className="text-lb-sm leading-snug text-slate-600">
                {shot.kind === 'title' ? 'Abre el video con el título, el curso y el logotipo, animados con la marca.' : 'Cierra el video con el título, el logotipo y el pie institucional, animados con la marca.'} Solo lleva música.
              </p>
              <label className="block text-lb-sm">
                <span className="mb-1 block font-semibold text-slate-600">Qué dice <span className="font-normal text-slate-500">· si lo dejas vacío, el título del recurso</span></span>
                <textarea value={shot.onScreen || ''} onChange={(event) => onChange({ onScreen: event.target.value })} rows={3} className={textareaCls} placeholder={bumperText({ ...shot, onScreen: '' }, about).lines[0]} />
                <span className="mt-1 block text-lb-xs text-slate-500">El primer renglón va grande; los demás, debajo.</span>
              </label>
              <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
                <button type="button" onClick={() => setSpeaks(true)} title="Deja de ser cortinilla: pasa a ser un plano con voz" className="text-lb-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline">Ponerle locución</button>
                <button type="button" onClick={onAddAfter} className="text-lb-xs font-semibold text-lb-accent-600 hover:underline">+ Plano debajo</button>
              </div>
            </>
          )}
          {!bumper && <>
          <label className="block text-lb-sm">
            <span className="mb-1 block font-semibold text-slate-600">Qué se ve</span>
            <textarea
              value={shot.visual || ''}
              onChange={(event) => onChange({ visual: event.target.value })}
              rows={2}
              className={textareaCls}
              placeholder="Encuadre, movimiento, qué entra en cuadro."
            />
          </label>
          <label className="block text-lb-sm">
            <span className="mb-1 block font-semibold text-slate-600">
              Qué se dice <span className="font-normal text-slate-500">· es también la transcripción</span>
            </span>
            <textarea
              value={shot.narration || ''}
              onChange={(event) => { caret.current = event.target.selectionStart; onChange({ narration: event.target.value }) }}
              onSelect={(event) => { caret.current = event.currentTarget.selectionStart }}
              rows={3}
              className={textareaCls}
              placeholder="La locución, palabra por palabra."
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <textarea
              value={shot.onScreen || ''}
              onChange={(event) => onChange({ onScreen: event.target.value })}
              rows={2}
              className={textareaCls}
              aria-label="Rótulo en pantalla"
              placeholder="Rótulo en pantalla, una idea por línea"
            />
            <input
              value={shot.notes || ''}
              onChange={(event) => onChange({ notes: event.target.value })}
              className={`${fieldCls} self-start bg-amber-50/50`}
              placeholder="Nota de producción (no se publica)"
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
            {onSplit && (
              <button type="button" onClick={() => onSplit(caret.current)} title="Parte lo que se dice donde dejaste el cursor; si no lo has puesto, entre dos frases" className="inline-flex items-center gap-1 text-lb-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"><Scissors size={12} /> Dividir en dos</button>
            )}
            {onJoin && (
              <button type="button" onClick={onJoin} title="Lo que se dice queda seguido y las imágenes pasan una tras otra" className="inline-flex items-center gap-1 text-lb-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"><Merge size={12} /> Unir con el siguiente</button>
            )}
            <button onClick={onAddAfter} className="text-lb-xs font-semibold text-lb-accent-600 hover:underline">
              + Plano debajo
            </button>
          </div>
          </>}
        </div>
      </div>
    </article>
  )
}

/** La cortinilla tal como saldrá en el video: la misma página que se monta, en pequeño. */
function BumperPreview({ text, directives, seconds, image }: { text: BumperText; directives: LbDirectives; seconds: number; image?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const seen = new ResizeObserver(() => setWidth(el.clientWidth))
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  const page = bumperHtml({ text, directives, w: 1920, h: 1080, seconds, logo: directives.graphic.logoUrl, image })
  // Mientras se escribe no arranca de nuevo con cada letra.
  const [shown, setShown] = useState(page)
  useEffect(() => { const wait = setTimeout(() => setShown(page), 500); return () => clearTimeout(wait) }, [page])
  return (
    <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
      <iframe key={turn} title="Vista previa de la cortinilla" sandbox="" tabIndex={-1} srcDoc={shown} className="pointer-events-none absolute left-0 top-0 origin-top-left border-0" style={{ width: 1920, height: 1080, transform: `scale(${width / 1920})` }} />
      <button type="button" onClick={() => setTurn((n) => n + 1)} title="Ver de nuevo" aria-label="Ver de nuevo la cortinilla" className="absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-full bg-white/90 text-slate-700 shadow-sm hover:bg-white"><RotateCcw size={13} /></button>
    </div>
  )
}
