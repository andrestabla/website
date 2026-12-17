/**
 * Learning Builder — producir, revisar y publicar el video.
 *
 * El guion por planos ya dice todo lo que el video necesita; aquí se elige la
 * voz y la música y se pide. La Mac lo arma (scripts/lb-video-produce.ts) y el
 * resultado vuelve a esta pantalla para mirarlo antes de usarlo: nada llega al
 * recurso ni al enlace público sin que quien edita lo decida.
 *
 * Lo que se dice sale del guion aprobado: su locución pasa sola a los planos, y
 * la producción definitiva exige que sigan diciendo eso.
 *
 * Cada producción recuerda cómo estaba cada plano. Cuando el guion cambia
 * después, la franja de arriba lo dice y «Actualizar» vuelve a locutar solo
 * los planos cuyo texto cambió.
 */
import { createContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CheckCircle2, Clapperboard, Download, FileText, FileVideo, ImageIcon, Loader2, Mic, Music, RefreshCw, Scissors, Send, Timer, Upload, XCircle,
} from 'lucide-react'
import { Badge, Button, Notice } from '../ui'
import { clock, newLbId } from '../lib/common'
import type { LbDirectives } from '../lib/directives'
import {
  LB_VIDEO_MUSIC, LB_VIDEO_VOICES, LONG_SHOT, MUSIC_CREDITS, briefOf, filmDrift, lacksImage, retimeShots, sanitizeProduction, splitLong, spokenSeconds, videoSeconds, voiceCredits,
  type LbVideoContent, type LbVideoProduction,
} from '../lib/video'
import { applyScript, hasScript, scriptBlock, scriptDrift, type LbScript, type LbScriptState } from '../lib/video-script'
import { learningApi, timeAgo, type VideoFile, type VideoJob, type VideoProduced, type VideoStatus } from '../lib/api'
import { ImageChooser } from './ImageChooser'
import { createImage, type ImageChoice } from './ImageUpload'
import { ProducedEditor } from './ProducedEditor'

const active = (job: VideoJob | undefined) => job?.status === 'QUEUED' || job?.status === 'RUNNING'

/** El estado de las producciones del recurso; mientras hay una en curso, se consulta cada pocos segundos. */
function useProductions(resourceId: string) {
  const [state, setState] = useState<VideoStatus | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(async () => {
    try { setState(await learningApi.video.status(resourceId)); setError('') }
    catch (e: any) { setError(e?.message || 'No se pudo consultar la producción') }
  }, [resourceId])
  const busy = active(state?.jobs[0])
  useEffect(() => {
    void reload()
    const timer = window.setInterval(() => { if (!document.hidden) void reload() }, busy ? 4_000 : 60_000)
    return () => window.clearInterval(timer)
  }, [reload, busy])
  return { state, error, reload }
}

/** El video de una producción puesto en el guion: la pieza, la duración real de cada plano y de qué versión salió. */
function withProduced(content: LbVideoContent, job: VideoJob, result: VideoProduced): LbVideoContent {
  const real = new Map(result.shots.map((shot) => [shot.id, shot.seconds]))
  return {
    ...content,
    shots: content.shots.map((shot) => (real.has(shot.id) ? { ...shot, seconds: real.get(shot.id)! } : shot)),
    film: { ...result.film, made: { job: job.id, at: job.finishedAt || job.createdAt, shots: result.marks, ...(result.trial ? { trial: true } : {}) } },
  }
}

/** Lo que cambió en el guion desde que se pidió esta producción. */
const driftOf = (content: LbVideoContent, result: VideoProduced) =>
  filmDrift({ ...content, film: { url: 'x', made: { job: '', at: '', shots: result.marks } } })

/** Cambia el guion a partir de como esté en ese momento: lo que termina minutos después no pisa lo editado mientras tanto. */
export type UpdateVideo = (change: (now: LbVideoContent) => LbVideoContent) => void

export type VideoPublishing = { may: boolean; published: boolean; pending: boolean; busy: boolean; publish: () => Promise<void>; update: () => Promise<void> }

/** El guion aprobado, para que cada plano diga si se aparta de él. */
export const ApprovedScript = createContext<LbScript | null>(null)

type Narration = {
  state: LbScriptState | null
  error: string
  /** Por qué los planos no pueden ir a producción definitiva; null si dicen lo aprobado. */
  block: string | null
  /** La versión que acaba de pasar a los planos. */
  passed: LbScript | null
  /** Pasa la locución aprobada a los planos. */
  pass: () => void
  dismiss: () => void
  reload: () => Promise<void>
}

/**
 * La locución del guion aprobado. Pasa sola a los planos una vez por versión;
 * si el recurso ya está publicado, o su video se montó por fuera, la pasa quien edita.
 */
function useNarration(resourceId: string, guion: string, content: LbVideoContent, update: UpdateVideo, published: boolean): Narration {
  const [state, setState] = useState<LbScriptState | null>(null)
  const [error, setError] = useState('')
  const [passed, setPassed] = useState<LbScript | null>(null)
  const seen = useRef(0)
  const reload = useCallback(async () => {
    try { setState((await learningApi.video.script(resourceId)).script); setError('') }
    catch (e: any) { setError(e?.message || 'No se pudo consultar el guion aprobado') }
  }, [resourceId])
  useEffect(() => { void reload() }, [reload, guion])

  const put = (script: LbScript) => { seen.current = script.version; update((now) => applyScript(now, script)); setPassed(script) }
  const held = published || !!(content.film?.url && !content.film.made)
  useEffect(() => {
    if (!hasScript(state) || held || seen.current === state.version || content.script?.version === state.version) return
    if (scriptDrift(content, state).length) put(state)
    else { seen.current = state.version; update((now) => ({ ...now, script: { version: state.version } })) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, held])

  return {
    state, error, passed, reload,
    block: state ? scriptBlock(content, state) : null,
    pass: () => { if (hasScript(state)) put(state) },
    dismiss: () => setPassed(null),
  }
}

export function VideoWorkspace({ resourceId, title, workspaceName, content, directives, onChange, update, mayProduce, publishing, guion, openGuion, writeGuion, children }: {
  resourceId: string
  title: string
  workspaceName: string
  content: LbVideoContent
  directives: LbDirectives
  onChange: (next: LbVideoContent) => void
  update: UpdateVideo
  mayProduce: boolean
  publishing: VideoPublishing
  /** Cambia cuando el guion se aprueba o recibe otra versión. */
  guion: string
  openGuion: () => void
  /** Crea el guion con lo que dicen los planos; sin él, quien edita no escribe en esa etapa. */
  writeGuion?: () => Promise<void>
  children: (focusUnit: string | undefined, nonce: number) => ReactNode
}) {
  const productions = useProductions(resourceId)
  const narration = useNarration(resourceId, guion, content, update, publishing.published)
  const latest = productions.state?.jobs[0]
  const drift = filmDrift(content)
  const ready = latest?.status === 'DONE' && latest.id !== content.film?.made?.job

  return (
    <ApprovedScript.Provider value={hasScript(narration.state) ? narration.state : null}>
    <ProducedEditor
      family="video" title={title} workspaceName={workspaceName} content={content} directives={directives} onChange={onChange}
      studio={{
        label: 'Producir y publicar',
        dot: active(latest) || ready || drift.length > 0 || (hasScript(narration.state) && !!narration.block),
        render: (goTo) => (
          <Studio
            resourceId={resourceId} content={content} directives={directives} update={update} mayProduce={mayProduce} publishing={publishing}
            productions={productions} narration={narration} openGuion={openGuion} writeGuion={writeGuion} goToShot={(id) => goTo(`shot:${id}`)}
          />
        ),
      }}
      banner={(mode, open) => {
        if (mode === 'studio') return null
        const line = (tone: string, text: ReactNode, action: string, run = open) => (
          <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-lb-xs font-semibold ${tone}`}>
            <span className="min-w-0 flex-1">{text}</span>
            <button type="button" onClick={run} className="rounded-md bg-white px-2.5 py-1 font-bold shadow-sm ring-1 ring-black/10 hover:bg-slate-50">{action}</button>
          </div>
        )
        if (active(latest)) return line('border-sky-200 bg-sky-50 text-sky-900', `Produciendo el video: ${latest!.progress?.step || 'en la cola'}${latest!.progress ? ` · ${Math.round(latest!.progress.share * 100)} %` : ''}`, 'Ver')
        if (ready) return line('border-emerald-200 bg-emerald-50 text-emerald-900', 'Hay un video nuevo, listo para revisar.', 'Revisarlo')
        if (narration.passed && !narration.block) return line('border-emerald-200 bg-emerald-50 text-emerald-900', passedText(narration.passed, publishing.published), 'Entendido', narration.dismiss)
        if (narration.block && hasScript(narration.state)) return line('border-amber-200 bg-amber-50 text-amber-900', narration.block, content.shots.some((shot) => shot.narration?.trim()) ? 'Volver a lo aprobado' : 'Pasar la locución', narration.pass)
        if (drift.length) return line('border-amber-200 bg-amber-50 text-amber-900', `El video montado ya no coincide con el guion: ${drift.slice(0, 2).join('; ')}${drift.length > 2 ? ` y ${drift.length - 2} más` : ''}.`, 'Actualizar el video')
        if (!content.film?.url) return line('border-slate-200 bg-white text-slate-600', narration.block || 'Este recurso todavía es solo el guion. Cuando esté listo, el video se produce aquí mismo.', narration.block ? 'Ir al guion' : 'Producir el video', narration.block ? openGuion : open)
        return null
      }}
    >
      {children}
    </ProducedEditor>
    </ApprovedScript.Provider>
  )
}

const passedText = (script: LbScript, published: boolean) => {
  const n = script.scenes.filter((scene) => scene.narration).length
  return `La locución del guion aprobado (V${script.version}) quedó en los planos, palabra por palabra: ${n === 1 ? 'una escena' : `${n} escenas`}.${published ? ' El enlace público sigue igual hasta que actualices la publicación.' : ''}`
}

const card = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5'
const heading = 'text-lb-base font-black tracking-tight text-slate-900'

function Studio({ resourceId, content, directives, update, mayProduce, publishing, productions, narration, openGuion, writeGuion, goToShot }: {
  resourceId: string
  content: LbVideoContent
  directives: LbDirectives
  update: UpdateVideo
  mayProduce: boolean
  publishing: VideoPublishing
  productions: ReturnType<typeof useProductions>
  narration: Narration
  openGuion: () => void
  writeGuion?: () => Promise<void>
  goToShot: (id: string) => void
}) {
  const { state, reload } = productions
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [applied, setApplied] = useState(false)
  const [older, setOlder] = useState<string | null>(null)

  const jobs = state?.jobs || []
  const latest = jobs[0]
  const inUse = content.film?.made?.job
  const finished = jobs.filter((job) => job.status === 'DONE' && job.result)
  const candidate = finished.find((job) => job.id === older) || (latest?.status === 'DONE' && latest.id !== inUse && latest.result ? latest : undefined)
  const drift = filmDrift(content)
  const trial = sanitizeProduction(content.production).voice === 'prueba'
  const held = !trial && (!narration.state || !!narration.block)

  const act = async (key: string, run: () => Promise<unknown>) => {
    setBusy(key); setError('')
    try { await run() } catch (e: any) { setError(e?.message || 'No se pudo completar') } finally { setBusy('') }
  }
  const produce = () => act('produce', async () => { setApplied(false); setOlder(null); await learningApi.video.produce(resourceId, content).catch((e) => { void narration.reload(); throw e }); await reload() })
  const use = (job: VideoJob) => { update((now) => withProduced(now, job, job.result!)); setApplied(true); setOlder(null) }

  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        {(error || productions.error) && <Notice tone="danger" onClose={error ? () => setError('') : undefined}>{error || productions.error}</Notice>}

        {active(latest) && <Running job={latest} stopping={busy === 'cancel'} onCancel={() => void act('cancel', async () => { await learningApi.video.cancel(resourceId); await reload() })} />}
        {latest?.status === 'ERROR' && !candidate && <Notice tone="danger" title="La última producción no terminó">{latest.error}</Notice>}

        <Spoken narration={narration} content={content} published={publishing.published} openGuion={openGuion} writeGuion={writeGuion} />

        {candidate && (
          <Review
            key={candidate.id} job={candidate} result={candidate.result!} content={content} drift={driftOf(content, candidate.result!)}
            goToShot={goToShot} onUse={() => use(candidate)}
          />
        )}

        {content.film?.url && (
          <InUse content={content} drift={drift} applied={applied} publishing={publishing} onUpdate={mayProduce && !active(latest) && !held ? () => void produce() : undefined} updating={busy === 'produce'} />
        )}

        {mayProduce && (
          <Setup
            resourceId={resourceId} content={content} directives={directives} update={update} status={state} producing={active(latest) || busy === 'produce'}
            onProduce={() => void produce()} held={held} goToShot={goToShot}
          />
        )}

        {finished.length > 1 && (
          <details className={card}>
            <summary className="cursor-pointer text-lb-sm font-bold text-slate-700">Producciones anteriores ({finished.length})</summary>
            <ul className="mt-3 divide-y divide-slate-100">
              {finished.map((job) => (
                <li key={job.id} className="flex flex-wrap items-center gap-2 py-2 text-lb-sm">
                  <span className="min-w-0 flex-1 text-slate-700">{timeAgo(job.finishedAt)} · {clock(job.result!.seconds)} · {voiceName(job.production?.voice)}</span>
                  {job.id === inUse ? <Badge tone="success">En el recurso</Badge> : <Button size="xs" onClick={() => setOlder(job.id)}>Ver</Button>}
                </li>
              ))}
            </ul>
          </details>
        )}

        <OwnFilm resourceId={resourceId} content={content} update={update} />
      </div>
    </div>
  )
}

/** De dónde sale lo que se dice en el video y si los planos lo respetan. */
function Spoken({ narration, content, published, openGuion, writeGuion }: { narration: Narration; content: LbVideoContent; published: boolean; openGuion: () => void; writeGuion?: () => Promise<void> }) {
  const [writing, setWriting] = useState(false)
  const [failure, setFailure] = useState('')
  const { state, block, passed, error } = narration
  if (!state) return error ? <Notice tone="danger" title="No se pudo comprobar la locución">{error} <button type="button" className="font-bold underline" onClick={() => void narration.reload()}>Reintentar</button></Notice> : null
  const read = hasScript(state) ? state : null
  const said = content.shots.some((shot) => shot.narration?.trim())
  const newer = read?.newer ? `Hay una versión más nueva del guion (V${read.newer}) sin aprobar: se usa la V${read.version} hasta que la apruebes.` : ''
  const cast = read && read.voices.length > 1 ? `En el guion hablan ${read.voices.join(', ')}. El video se locuta con una sola voz; en las notas de cada plano queda quién habla.` : ''
  const go = <Button size="xs" icon={FileText} onClick={openGuion}>Abrir el guion</Button>
  if ('gap' in state && state.gap === 'sin-guion' && said && writeGuion) return (
    <Notice tone="warning" title="Falta aprobar el guion de este video">
      Los planos ya tienen su locución, pero no hay un guion aprobado que la respalde. Créalo con lo que dicen los planos, revísalo y apruébalo; después podrás producir con voz definitiva.
      <span className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="xs" variant="primary" icon={FileText} loading={writing} onClick={() => { setWriting(true); setFailure(''); writeGuion().catch((e) => setFailure(e?.message || 'No se pudo crear el guion')).finally(() => setWriting(false)) }}>Crear el guion desde los planos</Button>
        {go}
      </span>
      {failure && <span role="alert" className="mt-2 block font-semibold text-rose-700">{failure}</span>}
    </Notice>
  )
  if (block) return (
    <Notice tone="warning" title={read ? 'Los planos no dicen lo que se aprobó' : 'La locución sale del guion aprobado'}>
      {block} {read ? 'Para cambiar lo que se dice, cámbialo en el guion y apruébalo de nuevo.' : 'Mientras tanto puedes producir una prueba con la voz de prueba.'}
      <span className="mt-2 flex flex-wrap gap-2">
        {read && <Button size="xs" variant="primary" onClick={narration.pass}>{said ? 'Volver a lo aprobado' : 'Pasar la locución a los planos'}</Button>}
        {go}
      </span>
    </Notice>
  )
  return (
    <Notice tone={newer ? 'warning' : 'success'} title={read ? `Los planos dicen el guion aprobado (V${read.version}), palabra por palabra` : 'Lo que dicen los planos está en el guion aprobado'}>
      {[passed ? passedText(passed, published) : '', newer, cast].filter(Boolean).join(' ')}
      {newer && <span className="mt-2 block">{go}</span>}
    </Notice>
  )
}

const voiceName = (key?: string) => LB_VIDEO_VOICES.find((row) => row.key === key)?.name || 'sin dato de voz'

function Running({ job, stopping, onCancel }: { job: VideoJob; stopping: boolean; onCancel: () => void }) {
  const share = Math.round((job.progress?.share || 0) * 100)
  return (
    <section className={card} aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <Loader2 size={18} className="animate-spin text-lb-accent-600" />
        <div className="min-w-0 flex-1">
          <h3 className={heading}>{job.progress?.step || 'En la cola de la Mac'}</h3>
          <p className="text-lb-xs text-slate-600">Puedes cerrar esta página: la producción sigue y el video te espera aquí.</p>
        </div>
        <Button loading={stopping} onClick={onCancel}>Cancelar</Button>
      </div>
      <div role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} aria-label="Avance de la producción" className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-lb-accent-600 transition-all" style={{ width: `${Math.max(2, share)}%` }} />
      </div>
    </section>
  )
}

/** El video recién hecho: se mira, se lee lo que encontró la revisión y se decide. */
function Review({ job, result, content, drift, goToShot, onUse }: {
  job: VideoJob; result: VideoProduced; content: LbVideoContent; drift: string[]; goToShot: (id: string) => void; onUse: () => void
}) {
  const player = useRef<HTMLVideoElement>(null)
  const startOf = (id: string) => { let at = 0; for (const shot of result.shots) { if (shot.id === id) return at; at += shot.seconds } return 0 }
  const serious = result.findings.filter((row) => row.level === 'importante').length
  return (
    <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={`${heading} flex-1`}>Revisa el video antes de usarlo</h3>
        {result.trial && <Badge tone="warning">De prueba</Badge>}
        <span className="text-lb-xs text-slate-600">{clock(result.seconds)} · {(result.bytes / 1024 / 1024).toFixed(0)} MB · {result.credits ? `${result.credits} créditos` : 'sin gasto de créditos'} · {timeAgo(job.finishedAt)}</span>
      </div>
      <video ref={player} src={result.film.url} poster={result.film.poster} controls playsInline className="aspect-video w-full rounded-xl bg-black">
        {result.film.captions && <track kind="captions" srcLang="es" label="Español" default src={`data:text/vtt;charset=utf-8,${encodeURIComponent(result.film.captions)}`} />}
      </video>

      {result.summary && <p className="text-lb-sm text-slate-700">{result.summary}</p>}
      {result.findings.length > 0 && (
        <div>
          <h4 className="mb-2 text-lb-sm font-bold text-slate-900">{serious ? `Conviene corregir ${serious === 1 ? 'un punto' : `${serious} puntos`} antes de publicar` : 'Detalles que podrías mejorar'}</h4>
          <ul className="space-y-2">
            {result.findings.map((row, index) => {
              const shot = content.shots.find((item) => item.id === row.shot)
              return (
                <li key={index} className={`rounded-xl border px-3 py-2.5 text-lb-sm ${row.level === 'importante' ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                  <p><strong>{shot?.title || 'Un plano que ya no está'}:</strong> {row.detail}</p>
                  {shot && (
                    <p className="mt-1.5 flex gap-4 text-lb-xs font-bold">
                      <button type="button" className="underline underline-offset-2" onClick={() => { if (player.current) { player.current.currentTime = startOf(shot.id) + 0.8; void player.current.play().catch(() => undefined); player.current.scrollIntoView({ block: 'center', behavior: 'smooth' }) } }}>Verlo en el video</button>
                      <button type="button" className="underline underline-offset-2" onClick={() => goToShot(shot.id)}>Editar el plano</button>
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <details open={result.checks.some((check) => !check.ok)}>
        <summary className="cursor-pointer text-lb-sm font-bold text-slate-700">
          Comprobaciones técnicas: {result.checks.filter((check) => check.ok).length} de {result.checks.length} en orden
        </summary>
        <ul className="mt-2 space-y-1.5 text-lb-sm text-slate-700">
          {result.checks.map((check) => (
            <li key={check.name} className="flex gap-2">
              {check.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-rose-600" />}
              <span><strong>{check.name}.</strong> {check.detail}</span>
            </li>
          ))}
        </ul>
      </details>
      {drift.length > 0 && <Notice tone="warning">El guion cambió desde que se pidió este video: {drift.slice(0, 4).join('; ')}. Puedes usarlo y actualizarlo después, o volver a producirlo.</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" size="md" icon={CheckCircle2} onClick={onUse}>Usar este video</Button>
        <span className="text-lb-xs text-slate-600">{result.trial ? 'Queda en el borrador para ver el ritmo; con la voz de prueba no se puede publicar.' : 'Queda en el recurso con sus capítulos. Publicarlo es el paso siguiente.'}</span>
      </div>
    </section>
  )
}

/** El video que lleva el recurso ahora, y si el enlace público ya lo muestra. */
function InUse({ content, drift, applied, publishing, onUpdate, updating }: {
  content: LbVideoContent; drift: string[]; applied: boolean; publishing: VideoPublishing; onUpdate?: () => void; updating: boolean
}) {
  const film = content.film!
  const trial = !!film.made?.trial
  const link = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-lb-xs font-bold text-slate-700 hover:bg-slate-50'
  return (
    <section className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={`${heading} flex-1`}>El video del recurso</h3>
        {trial ? <Badge tone="warning">Voz de prueba</Badge>
          : publishing.published && !publishing.pending ? <Badge tone="success">Publicado</Badge>
            : <Badge tone="warning">{publishing.published ? 'Cambios sin publicar' : 'Sin publicar'}</Badge>}
      </div>
      {applied && <Notice tone="success">El video quedó en el recurso y los capítulos tomaron la duración real de cada plano.</Notice>}
      {drift.length > 0 && (
        <Notice tone="warning" title="El video ya no coincide con el guion">
          {drift.slice(0, 5).join('; ')}{drift.length > 5 ? ` y ${drift.length - 5} más` : ''}. Solo se vuelven a locutar los planos cuyo texto cambió.
          {onUpdate && <span className="mt-2 block"><Button size="xs" variant="primary" icon={RefreshCw} loading={updating} onClick={onUpdate}>Actualizar el video</Button></span>}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <a className={link} href={film.url} target="_blank" rel="noreferrer"><Download size={13} /> MP4</a>
        {film.verticalUrl && <a className={link} href={film.verticalUrl} target="_blank" rel="noreferrer"><Download size={13} /> Vertical</a>}
        {film.captionsUrl && <a className={link} href={film.captionsUrl} target="_blank" rel="noreferrer"><Download size={13} /> Subtítulos</a>}
        <span className="flex-1" />
        {trial ? <span className="text-lb-xs text-slate-600">Prodúcelo con una voz definitiva para poder publicarlo.</span>
          : !publishing.may ? publishing.pending && <span className="text-lb-xs text-slate-600">Quien gestiona el workspace lo publica.</span>
          : publishing.published
            ? publishing.pending && <Button variant="primary" icon={Send} loading={publishing.busy} onClick={() => void publishing.update()}>Actualizar la publicación</Button>
            : <Button variant="primary" icon={Send} loading={publishing.busy} onClick={() => void publishing.publish()}>Publicar</Button>}
      </div>
    </section>
  )
}

function Option({ on, onPick, name, detail }: { on: boolean; onPick: () => void; name: string; detail?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className={`rounded-xl border-2 px-3 py-2 text-left ${on ? 'border-lb-accent-600 bg-lb-accent-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
      <span className="block text-lb-sm font-bold text-slate-900">{name}</span>
      {detail && <span className="block text-lb-xs leading-snug text-slate-600">{detail}</span>}
    </button>
  )
}

function Setup({ resourceId, content, directives, update, status, producing, held, onProduce, goToShot }: {
  resourceId: string; content: LbVideoContent; directives: LbDirectives; update: UpdateVideo; status: VideoStatus | null
  producing: boolean; held: boolean; onProduce: () => void; goToShot: (id: string) => void
}) {
  const setup = sanitizeProduction(content.production)
  const set = (patch: Partial<LbVideoProduction>) => update((now) => ({ ...now, production: { ...sanitizeProduction(now.production), ...patch } }))
  const [choosing, setChoosing] = useState(false)
  const [making, setMaking] = useState('')
  const [failure, setFailure] = useState('')
  const musicInput = useRef<HTMLInputElement>(null)

  const bare = content.shots.filter(lacksImage)
  const describable = bare.filter((shot) => briefOf(shot).length >= 8)
  const off = content.shots.filter((shot) => {
    const says = spokenSeconds(shot.narration || '')
    return says > 0 && !shot.clip?.sound && Math.abs(shot.seconds - says - 1) > Math.max(3, says * 0.35)
  })
  const long = content.shots.filter((shot) => !shot.clip?.sound && spokenSeconds(shot.narration || '') > LONG_SHOT)
  const labelled = content.shots.filter((shot) => shot.still?.url && shot.onScreen)
  const hasTitle = content.shots[0]?.kind === 'title'
  const hasEnd = content.shots[content.shots.length - 1]?.kind === 'outro'

  const trial = setup.voice === 'prueba'
  const texts = [...new Set(content.shots.filter((shot) => !shot.clip?.sound && shot.narration?.trim()).map((shot) => shot.narration!.trim()))]
  const fresh = trial ? [] : texts.filter((text) => !status?.voiced.includes(`${setup.voice}|${text}`))
  const bed = !trial && !['propia', 'ninguna'].includes(setup.music) && !status?.beds.includes(setup.music)
  const credits = fresh.reduce((sum, text) => sum + voiceCredits(text), 0) + (bed ? MUSIC_CREDITS : 0)

  const putImages = async (choices: Record<string, ImageChoice>) => {
    setChoosing(false); setFailure('')
    const failed: string[] = []
    let n = 0
    for (const shot of describable) {
      setMaking(`Poniendo imágenes · ${++n} de ${describable.length}`)
      try {
        const made = await createImage(resourceId, briefOf(shot), choices[shot.id])
        update((now) => ({ ...now, shots: now.shots.map((row) => (row.id === shot.id ? { ...row, still: { url: made.url, alt: made.alt || briefOf(shot).slice(0, 280) } } : row)) }))
      } catch (e: any) { failed.push(`«${shot.title}»: ${e?.message || 'no se pudo'}`) }
    }
    setMaking('')
    if (failed.length) setFailure(failed.join(' · '))
  }

  const addEnds = () => {
    const shots = [...content.shots]
    if (!hasTitle) shots.unshift({ id: newLbId('p'), title: 'Cabecera', kind: 'title', seconds: 4, onScreen: content.cover.title || 'Título del video' })
    if (!hasEnd) shots.push({ id: newLbId('p'), title: 'Cierre', kind: 'outro', seconds: 4, onScreen: directives.graphic.footerText || content.cover.title || 'Gracias' })
    update((now) => ({ ...now, shots }))
  }

  const uploadMusic = async (file: File | undefined) => {
    if (!file) return
    setMaking('Subiendo la música…'); setFailure('')
    try {
      const up = await learningApi.video.file(resourceId, file)
      if (up.kind !== 'audio') throw new Error('La música debe ser un audio MP3, M4A o WAV.')
      set({ music: 'propia', musicUrl: up.url })
    } catch (e: any) { setFailure(e?.message || 'No se pudo subir la música') }
    finally { setMaking(''); if (musicInput.current) musicInput.current.value = '' }
  }

  const todo: ReactNode[] = []
  if (bare.length) todo.push(
    <Todo key="img" icon={ImageIcon} text={`${bare.length === 1 ? `A «${bare[0].title}» le falta imagen` : `A ${bare.length} planos les falta imagen`}. Sin ella, el plano muestra su rótulo sobre el color de la marca.`}
      action={describable.length
        ? <Button size="xs" loading={making.startsWith('Poniendo')} disabled={!!making} onClick={() => setChoosing(true)}>Ponerlas</Button>
        : <Button size="xs" onClick={() => goToShot(bare[0].id)}>Describir qué se ve</Button>} />)
  if (off.length) todo.push(
    <Todo key="time" icon={Timer} text={`${off.length === 1 ? 'Un plano tiene' : `${off.length} planos tienen`} una duración que no corresponde a lo que se dice. Al producir manda la voz; ajustarlas ahora te deja ver el tiempo real del guion.`}
      action={<Button size="xs" onClick={() => update((now) => ({ ...now, shots: retimeShots(now.shots) }))}>Ajustar tiempos</Button>} />)
  if (!hasTitle || !hasEnd) todo.push(
    <Todo key="ends" icon={Clapperboard} text={`Falta ${!hasTitle && !hasEnd ? 'la cabecera y el cierre' : !hasTitle ? 'la cabecera' : 'el cierre'} con la marca.`} action={<Button size="xs" onClick={addEnds}>Agregar</Button>} />)
  if (long.length) todo.push(
    <Todo key="long" icon={Scissors} text={`${long.length === 1 ? `«${long[0].title}» dura` : `${long.length} planos duran`} más de ${LONG_SHOT} s: es mucho para una sola imagen. Se dividen entre frases, sin cambiar lo que se dice; las partes nuevas piden su imagen.`}
      action={<><Button size="xs" onClick={() => goToShot(long[0].id)}>Ver</Button><Button size="xs" onClick={() => update((now) => ({ ...now, shots: splitLong(now.shots) }))}>{long.length === 1 ? 'Dividirlo' : 'Dividirlos'}</Button></>} />)

  return (
    <section className={`${card} space-y-5`}>
      <div>
        <h3 className={heading}>{content.film?.url ? 'Producir de nuevo' : 'Producir el video'}</h3>
        <p className="mt-1 text-lb-sm text-slate-600">Se locuta cada plano, se montan las imágenes y los rótulos con la marca, se agregan la música y los subtítulos, y Claude revisa el resultado contra el guion.</p>
      </div>

      {todo.length > 0 && <ul className="space-y-2">{todo}</ul>}
      {making && <p role="status" className="flex items-center gap-2 text-lb-sm font-semibold text-slate-700"><Loader2 size={15} className="animate-spin" /> {making}</p>}
      {failure && <Notice tone="danger" onClose={() => setFailure('')}>{failure}</Notice>}

      <div>
        <h4 className="mb-2 flex items-center gap-1.5 text-lb-sm font-bold text-slate-900"><Mic size={14} /> Voz</h4>
        <div role="radiogroup" aria-label="Voz" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {LB_VIDEO_VOICES.map((voice) => <Option key={voice.key} on={setup.voice === voice.key} onPick={() => set({ voice: voice.key })} name={voice.name} detail={voice.detail} />)}
        </div>
      </div>

      <div>
        <h4 className="mb-2 flex items-center gap-1.5 text-lb-sm font-bold text-slate-900"><Music size={14} /> Música de fondo</h4>
        <input ref={musicInput} type="file" accept="audio/*" className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => void uploadMusic(event.target.files?.[0])} />
        <div role="radiogroup" aria-label="Música de fondo" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {LB_VIDEO_MUSIC.map((music) => (
            <Option key={music.key} on={setup.music === music.key} name={music.name}
              detail={music.key === 'propia' ? (setup.musicUrl ? 'La que subiste. Tócala de nuevo para cambiarla' : 'Sube un MP3, M4A o WAV') : music.key === 'ninguna' ? 'Solo la voz' : status?.beds.includes(music.key) ? 'Ya creada, sin costo' : `Se crea una vez: ${MUSIC_CREDITS} créditos`}
              onPick={() => { if (music.key === 'propia' && (!setup.musicUrl || setup.music === 'propia')) musicInput.current?.click(); else set({ music: music.key }) }} />
          ))}
        </div>
      </div>

      <div className="space-y-2 text-lb-sm text-slate-800">
        {labelled.length > 0 && (
          <label className="flex items-start gap-2.5">
            <input type="checkbox" className="mt-1" checked={labelled.every((shot) => shot.baked)}
              onChange={(event) => { const baked = event.target.checked || undefined; update((now) => ({ ...now, shots: now.shots.map((shot) => (shot.still?.url ? { ...shot, baked } : shot)) })) }} />
            <span><strong>Las imágenes ya traen su texto.</strong> Se muestran tal como son, sin repetir el rótulo encima. También se marca plano por plano.</span>
          </label>
        )}
        <label className="flex items-start gap-2.5"><input type="checkbox" className="mt-1" checked={!!setup.burn} onChange={(event) => set({ burn: event.target.checked || undefined })} /><span><strong>Subtítulos dibujados en la imagen.</strong> Sin marcarlo, van en una pista que cada quien activa o apaga.</span></label>
        <label className="flex items-start gap-2.5"><input type="checkbox" className="mt-1" checked={!!setup.vertical} onChange={(event) => set({ vertical: event.target.checked || undefined })} /><span><strong>Hacer también una versión vertical</strong> para redes y teléfono, con los subtítulos a la vista.</span></label>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 pt-4">
        <div className="min-w-0 flex-1 text-lb-sm text-slate-700">
          <p><strong className="text-slate-900">{credits ? `Hasta ${credits.toLocaleString('es-CO')} créditos de Magnific` : 'Sin gasto de créditos'}</strong> · cerca de {clock(Math.round(videoSeconds({ ...content, shots: retimeShots(content.shots) })))} de video</p>
          <p className="text-lb-xs text-slate-600">
            {trial ? 'La voz de prueba no cuesta y no se publica.'
              : !texts.length ? 'Ningún plano tiene locución: el video irá con música y rótulos.'
                : fresh.length < texts.length ? `Se locutan ${fresh.length} de ${texts.length} textos; los demás ya están grabados.` : 'Lo que se graba queda guardado: al corregir, solo se paga lo que cambia.'}
          </p>
          {held && <p className="mt-1 text-lb-xs font-semibold text-amber-800">La producción definitiva espera la locución del guion aprobado. Lee el aviso de arriba.</p>}
          {status && !status.online && <p className="mt-1 text-lb-xs font-semibold text-amber-800">La Mac que produce los videos no está en línea. Enciéndela para poder empezar.</p>}
        </div>
        <Button variant="primary" size="md" icon={FileVideo} loading={producing} disabled={!!making || !content.shots.length || !status?.online || held} onClick={onProduce}>
          {producing ? 'Produciendo…' : trial ? 'Producir una prueba' : 'Producir el video'}
        </Button>
      </div>

      {choosing && <ImageChooser resourceId={resourceId} items={describable.map((shot) => ({ key: shot.id, brief: briefOf(shot), where: shot.title }))} onClose={() => setChoosing(false)} onDecide={(choices) => void putImages(choices)} />}
    </section>
  )
}

function Todo({ icon: Icon, text, action }: { icon: typeof ImageIcon; text: string; action: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-lb-sm text-amber-950">
      <Icon size={16} className="shrink-0" /><span className="min-w-[12rem] flex-1">{text}</span>{action}
    </li>
  )
}

/** Sube un archivo del video y avisa cuánto lleva. */
export function MediaFileButton({ resourceId, accept, label, kind, onUploaded }: {
  resourceId: string; accept: string; label: string; kind: VideoFile['kind']; onUploaded: (file: VideoFile) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [share, setShare] = useState<number | null>(null)
  const [error, setError] = useState('')
  const pick = async (file: File | undefined) => {
    if (!file) return
    setShare(0); setError('')
    try {
      const up = await learningApi.video.file(resourceId, file, setShare)
      if (up.kind !== kind) throw new Error(kind === 'video' ? 'Ese archivo no es un video MP4 o WebM.' : 'Ese archivo no es una pista de subtítulos VTT.')
      onUploaded(up)
    } catch (e: any) { setError(e?.message || 'No se pudo subir el archivo') }
    finally { setShare(null); if (input.current) input.current.value = '' }
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => void pick(event.target.files?.[0])} />
      <Button size="xs" icon={Upload} loading={share !== null} onClick={() => input.current?.click()}>{share !== null ? `Subiendo ${Math.round(share * 100)} %` : label}</Button>
      {error && <span role="alert" className="text-lb-xs font-semibold text-rose-700">{error}</span>}
    </span>
  )
}

/** Para quien montó el video por fuera: se sube y los planos le sirven de capítulos. */
function OwnFilm({ resourceId, content, update }: { resourceId: string; content: LbVideoContent; update: UpdateVideo }) {
  const film = content.film
  return (
    <details className={card}>
      <summary className="cursor-pointer text-lb-sm font-bold text-slate-700">Ya tengo el video hecho</summary>
      <div className="mt-3 space-y-3 text-lb-sm text-slate-700">
        <p>Súbelo en MP4 o WebM, de hasta 60 MB. Los planos del guion serán sus capítulos, así que la duración de cada uno debe ser la del video.</p>
        <div className="flex flex-wrap gap-2">
          <MediaFileButton resourceId={resourceId} accept="video/mp4,video/webm" kind="video" label={film?.url ? 'Cambiar el video' : 'Subir el video'} onUploaded={(up) => update((now) => ({ ...now, film: { url: up.url } }))} />
          {film?.url && <MediaFileButton resourceId={resourceId} accept=".vtt,text/vtt" kind="text" label="Subir los subtítulos (VTT)" onUploaded={(up) => update((now) => (now.film ? { ...now, film: { ...now.film, captionsUrl: up.url, captions: up.captions } } : now))} />}
          {film?.url && <Button size="xs" onClick={() => update((now) => ({ ...now, film: undefined }))}>Quitar el video del recurso</Button>}
        </div>
      </div>
    </details>
  )
}
