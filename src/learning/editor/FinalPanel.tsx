/**
 * Learning Builder — la pieza final de un recurso ya producido.
 *
 * Un recurso vive dos veces. Primero como guion, que es lo que se escribe y lo
 * que la revisión comprueba. Después como pieza entregada: el HTML que salió
 * de producción con sus imágenes, el paquete Rise, el MP4 con sus subtítulos.
 *
 * Adjuntarla aquí cambia lo que se publica: a partir de ese momento el
 * estudiante recibe el archivo original, no una reconstrucción a partir del
 * guion. Es la única manera de prometer que se ve igual, y por eso el aviso de
 * arriba lo dice con todas las letras en vez de dejarlo implícito.
 *
 * El guion no se pierde ni se congela: sigue editándose al lado, y sirve de
 * fuente para rehacer la pieza cuando haga falta.
 */
import { CheckCircle2, FileText, FileVideo, Loader2, Package, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { learningApi, toBase64 } from '../lib/api'
import { describeFinal, pendingPages, workingPatches, type LbFinal, type LbPackage } from '../lib/final'
import { DeliveriesList } from './Deliveries'
import { useDeliveries } from '../lib/deliveries'
import type { LbDirectives } from '../lib/directives'
import { MAX_PACKAGE_MB, PackagePanel, type PieceAssist } from './PackagePanel'
import { fieldCls } from './ui'

const PDF_NOTE = {
  working: 'Actualizando el PDF que acompaña a la pieza…',
  updated: 'El PDF que acompaña a la pieza también quedó actualizado.',
  repaged: 'El PDF también quedó actualizado, pero cambió su número de páginas: revisa los números de su tabla de contenido.',
  original: 'El PDF que acompaña a la pieza trae otro contenido que esta página, así que va como se entregó. Si también hay que corregirlo, sube el paquete con el PDF nuevo.',
  failed: 'No se pudo actualizar ahora el PDF que acompaña a la pieza. Se intentará de nuevo al descargarlo.',
}

export function FinalPanel({
  resourceId,
  final,
  kindLabel,
  onChange,
  saving,
  directives,
  assist,
  published,
  confirm,
  blockErrors = 0,
}: {
  /** Lo que le falta a la versión por bloques para poder entregarse en lugar de la pieza. */
  blockErrors?: number
  /** Si el recurso está publicado: confirmar los cambios actualiza lo que ve el público. */
  published?: boolean
  /** El diálogo de confirmación del builder. */
  confirm?: (message: string, options?: { title?: string; okLabel?: string; danger?: boolean }) => Promise<boolean>
  /** Por aquí el asistente lee y retoca la página abierta de la pieza. */
  assist?: { current: PieceAssist | null }
  /** Marca y bloques del workspace, para la biblioteca de componentes. */
  directives?: LbDirectives
  resourceId: string
  final: LbFinal | null
  /** Cómo se llama este tipo de recurso, para hablar en su idioma. */
  kindLabel: string
  onChange: (next: LbFinal | null) => void | Promise<boolean>
  saving?: 'idle' | 'saving' | 'saved'
}) {
  /** Lo último que pasó con los cambios, para decirlo: confirmados o descartados. */
  const [done, setDone] = useState<'' | 'confirmed' | 'published' | 'discarded'>('')
  const [working, setWorking] = useState(false)
  /** Cómo quedó, tras confirmar, el PDF que acompaña a la pieza. */
  const [pdf, setPdf] = useState<'' | 'working' | 'updated' | 'repaged' | 'original' | 'failed'>('')
  const pdfRun = useRef(0)
  const refreshPdf = async () => {
    const run = (pdfRun.current += 1)
    setPdf('working')
    const state = await learningApi.piecePdfs(resourceId).then(
      (rows) => (!rows.length ? '' : rows.some((row) => !row.updated) ? 'original' : rows.some((row) => row.repaged) ? 'repaged' : 'updated') as typeof pdf,
      () => 'failed' as const
    )
    if (run === pdfRun.current) setPdf(state)
  }
  /** Al descartar, el marco tiene que volver a pedirse para enseñar la pieza sin ellos. */
  const [frameNonce, setFrameNonce] = useState(0)
  const pending = pendingPages(final)
  // En cuanto se vuelve a editar, el aviso de «confirmado» deja de ser verdad.
  useEffect(() => { if (pending) setDone('') }, [pending])

  const ask = async (message: string, options: { title: string; okLabel: string; danger?: boolean }) =>
    confirm ? confirm(message, options) : window.confirm(message)

  const confirmChanges = async () => {
    if (!final?.draft || working) return
    if (published) {
      const ok = await ask(
        'Este recurso está publicado.\n\nAl confirmar, la publicación se actualiza: quien tenga el enlace, el incrustado o el paquete en su plataforma verá los cambios.',
        { title: 'Confirmar cambios y actualizar la publicación', okLabel: 'Confirmar y actualizar' }
      )
      if (!ok) return
    }
    setWorking(true)
    const { draft, ...rest } = final
    const saved = await onChange({ ...rest, patches: draft })
    setWorking(false)
    if (saved !== false) { setDone(published ? 'published' : 'confirmed'); void refreshPdf() }
  }

  const discardChanges = async () => {
    if (!final?.draft || working) return
    const ok = await ask(
      'Se descartan los cambios que no has confirmado y la pieza vuelve a como está guardada. No se puede deshacer.',
      { title: 'Descartar los cambios sin confirmar', okLabel: 'Descartar', danger: true }
    )
    if (!ok) return
    setWorking(true)
    const { draft: _draft, ...rest } = final
    const saved = await onChange(rest)
    setWorking(false)
    if (saved !== false) { setPdf(''); setDone('discarded'); setFrameNonce((value) => value + 1) }
  }

  const toggleDeliver = async (deliver: boolean) => {
    if (!final) return
    if (!deliver) {
      // Dejar de entregar la pieza la cambia entera por lo que sale de los bloques.
      const ok = await ask(
        `La pieza original deja de entregarse y en su lugar sale la versión por bloques, con otro diseño y otro contenido.${published ? '\n\nEl recurso está publicado: quien tenga el enlace verá esa otra versión.' : ''}\n\nPara publicar tus cambios en la pieza no hace falta esto: basta con confirmarlos.`,
        { title: 'Dejar de entregar la pieza original', okLabel: 'Entregar los bloques', danger: true }
      )
      if (!ok) return
    } else if (published && !(await ask(
      'Este recurso está publicado.\n\nSi entregas esta pieza, el enlace público pasa a servir el archivo original.',
      { title: 'Actualizar la publicación', okLabel: 'Actualizar la publicación' }
    ))) return
    void onChange({ ...final, deliver })
  }

  // Un archivo de medios no se edita por dentro: se reproduce. Lo que se ve
  // aquí es de dónde salió, cómo suena o se ve, y su historial de versiones.
  if (final?.kind === 'MEDIA') {
    return (
      <MediaPiece
        resourceId={resourceId}
        final={final}
        kindLabel={kindLabel}
        onChange={onChange}
        onToggle={toggleDeliver}
        blockErrors={blockErrors}
      />
    )
  }

  return (
    <div className="flex h-full flex-col">
      {final && (
        <div className="space-y-2 px-4 pt-4">
          <Banner
            final={final}
            onToggle={toggleDeliver}
            blockErrors={blockErrors}
          />
          {pending > 0 && (
            <div role="status" className="flex flex-wrap items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-lb-sm text-amber-900">
              <div className="min-w-0 flex-1">
                <div className="font-bold">Hay cambios sin confirmar en {pending} página{pending === 1 ? '' : 's'}</div>
                <div className="opacity-90">
                  Están guardados como borrador y solo los ves tú.{' '}
                  {published
                    ? 'La publicación sigue como estaba hasta que los confirmes.'
                    : 'La vista previa, la revisión y la entrega siguen como estaban hasta que los confirmes.'}
                </div>
              </div>
              <button
                onClick={() => void discardChanges()}
                disabled={working}
                className="shrink-0 rounded-lg border border-amber-300 px-3 py-1.5 text-lb-sm font-semibold text-amber-900 hover:bg-white disabled:opacity-50"
              >
                Descartar
              </button>
              <button
                onClick={() => void confirmChanges()}
                disabled={working}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-lb-accent-600 px-3 py-1.5 text-lb-sm font-bold text-white hover:bg-lb-accent-700 disabled:opacity-50"
              >
                {working ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                {published ? 'Confirmar y actualizar la publicación' : 'Confirmar cambios'}
              </button>
            </div>
          )}
          {!pending && done && (
            <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-lb-sm font-semibold text-emerald-900">
              <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
              <span className="min-w-0 flex-1">
                {done === 'published' ? 'Cambios confirmados. La publicación quedó actualizada.'
                  : done === 'confirmed' ? 'Cambios confirmados. Ya se ven en la vista previa, la revisión y la entrega.'
                  : 'Cambios descartados. La pieza está como estaba guardada.'}
                {pdf && <span className={`block font-normal ${pdf === 'updated' || pdf === 'working' ? '' : 'text-amber-800'}`}>{PDF_NOTE[pdf]}</span>}
              </span>
              <button onClick={() => setDone('')} className="text-lb-xs font-semibold text-emerald-800 hover:underline">Entendido</button>
            </div>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1">
        <PackagePanel
          key={frameNonce}
          resourceId={resourceId}
          directives={directives}
          assist={assist}
          // La pieza de un video o de un pódcast es su archivo: aquí sí cabe.
          allowMedia
          // Quien edita trabaja sobre el borrador; lo confirmado no se toca
          // hasta que lo confirma (o actualiza la publicación).
          pkg={final && final.pages.length ? { ...final, patches: workingPatches(final) } : null}
          onChange={(next: LbPackage) => (final ? void onChange({ ...final, entry: next.entry, pages: next.pages, draft: next.patches }) : undefined)}
          onUploaded={(payload) => onChange((payload.final as LbFinal) ?? null)}
          onCleared={() => onChange(null)}
          saving={saving}
          emptyTitle="Adjunta la pieza tal como se entregó"
          emptyHint={
            `Mientras no la haya, el ${kindLabel.toLowerCase()} se publica desde su versión por bloques. ` +
            'Al adjuntarla, pasa a entregarse el archivo original —con sus estilos, sus imágenes y sus ' +
            'interacciones— y sus textos se corrigen encima sin tocarlo.'
          }
        />
      </div>
    </div>
  )
}

/**
 * Qué se entrega lo decide quien edita. Adjuntar la pieza no obliga a
 * publicarla: a veces se quiere tenerla guardada mientras se sigue
 * entregando lo que sale del guion, y ese interruptor tiene que estar donde
 * se ve el efecto, no escondido en la ficha.
 */
function Banner({ final, onToggle, blockErrors }: { final: LbFinal; onToggle: (deliver: boolean) => void; blockErrors: number }) {
  const on = final.deliver
  // Con los bloques a medias no hay nada que entregar en su lugar: el público vería un esqueleto.
  const locked = on && blockErrors > 0
  return (
    <div className={`flex flex-wrap items-start gap-2.5 rounded-xl border px-4 py-3 ${
      on ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'
    }`}>
      <span className={`mt-0.5 shrink-0 ${on ? 'text-emerald-600' : 'text-slate-500'}`}>
        {on ? (final.kind === 'MEDIA' ? <FileVideo size={16} /> : <Package size={16} />) : <FileText size={16} />}
      </span>
      <div className={`min-w-0 flex-1 text-lb-sm ${on ? 'text-emerald-900' : 'text-slate-600'}`}>
        <div className="font-bold">
          {on ? <><CheckCircle2 size={12} className="mr-1 inline" />Se está entregando esta pieza</> : 'Guardada, pero no se entrega'}
        </div>
        <div className="opacity-90">
          {describeFinal(final)}.{' '}
          {on
            ? 'El enlace público, el incrustado y la descarga sirven este archivo, no la versión por bloques.'
            : 'Lo que se publica sale de la versión por bloques. Enciéndelo para entregar el archivo original.'}
        </div>
      </div>
      <button
        onClick={() => onToggle(!on)}
        disabled={locked}
        title={locked ? 'La versión por bloques está sin terminar: no se puede entregar en lugar de la pieza.' : undefined}
        className={`shrink-0 disabled:cursor-not-allowed disabled:opacity-50 rounded-lg px-3 py-1.5 text-lb-sm font-bold ${
          on ? 'border border-emerald-300 text-emerald-800 hover:bg-white' : 'bg-lb-accent-600 text-white hover:bg-lb-accent-700'
        }`}
      >
        {on ? 'Dejar de entregarla' : 'Entregar esta pieza'}
      </button>
    </div>
  )
}

/**
 * La pieza de un recurso cuando es un archivo reproducible: un MP4 con su
 * pista, un MP3.
 *
 * Se reproduce, se consulta de dónde salió y **se versiona como cualquier
 * paquete**. Que un video no se pueda editar por dentro no quiere decir que no
 * se pueda corregir: se vuelve a montar fuera y se sube, y la versión anterior
 * se queda con sus comentarios apuntando a lo que se vio.
 *
 * La pista `.vtt` no abre versión: acompaña a la vigente. Primero el video y
 * después sus subtítulos es el orden natural, y abrir una versión por cada
 * archivo partiría en dos lo que es una sola entrega.
 */
function MediaPiece({
  resourceId,
  final,
  kindLabel,
  onChange,
  onToggle,
  blockErrors,
}: {
  onToggle: (deliver: boolean) => void
  blockErrors: number
  resourceId: string
  final: LbFinal
  kindLabel: string
  onChange: (next: LbFinal | null) => void
}) {
  const { deliveries, live, reload } = useDeliveries(resourceId)
  const [subiendo, setSubiendo] = useState('')
  const [error, setError] = useState('')
  const [nueva, setNueva] = useState(false)
  const [nota, setNota] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const modo = useRef<'version' | 'replace'>('replace')

  const video = final.media!.contentType.startsWith('video/')

  const subir = async (file: File) => {
    setError('')
    setSubiendo('Preparando…')
    try {
      const buffer = new Uint8Array(await file.arrayBuffer())
      const begin = await learningApi.importPkg.begin(resourceId, buffer.length)
      const size = begin.maxPartBytes
      const parts = Math.ceil(buffer.length / size)
      for (let index = 0; index < parts; index += 1) {
        setSubiendo(`Subiendo ${index + 1} de ${parts}…`)
        await learningApi.importPkg.part(
          resourceId, begin.uploadId, index,
          toBase64(buffer.subarray(index * size, (index + 1) * size))
        )
      }
      setSubiendo('Guardando…')
      // Una pista va siempre a la versión vigente, diga lo que diga el botón:
      // es lo que el servidor hace y lo que aquí se promete.
      const esPista = /\.vtt$/i.test(file.name)
      const payload = await learningApi.importPkg.ingest(
        resourceId, begin.uploadId, parts, file.name,
        { as: 'media', mode: esPista ? 'replace' : modo.current, notes: nota.trim() || undefined }
      )
      onChange((payload.final as LbFinal) ?? null)
      setNueva(false)
      setNota('')
      void reload()
    } catch (caught: any) {
      setError(caught?.message || 'No se pudo subir el archivo')
    } finally {
      setSubiendo('')
    }
  }

  const pedir = (siguiente: 'version' | 'replace') => {
    modo.current = siguiente
    input.current?.click()
  }

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <Banner final={final} onToggle={onToggle} blockErrors={blockErrors} />
      <div className="mx-auto mt-4 max-w-3xl space-y-4">
        {video ? (
          <video controls poster={final.media!.posterUrl} className="w-full rounded-xl border border-slate-200 bg-black">
            <source src={final.media!.url} type={final.media!.contentType} />
            {final.media!.captionsUrl && (
              <track kind="captions" srcLang="es" label="Español" src={final.media!.captionsUrl} default />
            )}
          </video>
        ) : (
          <audio controls src={final.media!.url} className="w-full" />
        )}

        <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-lb-sm">
          <dt className="text-slate-500">Archivo</dt>
          <dd className="truncate">{final.origin.fileName || '—'}</dd>
          <dt className="text-slate-500">Tamaño</dt>
          <dd>{final.origin.bytes ? `${(final.origin.bytes / 1024 / 1024).toFixed(1)} MB` : '—'}</dd>
          <dt className="text-slate-500">Tipo</dt>
          <dd className="font-mono text-lb-xs">{final.media!.contentType}</dd>
          <dt className="text-slate-500">Subtítulos</dt>
          <dd>{final.media!.captionsUrl ? 'sí, pista WebVTT' : 'no'}</dd>
          <dt className="text-slate-500">Adjuntada</dt>
          <dd>{final.origin.importedAt ? new Date(final.origin.importedAt).toLocaleString('es-CO') : '—'}</dd>
          <dt className="text-slate-500">Versión vigente</dt>
          <dd>V{live}</dd>
        </dl>

        <div className="rounded-xl border border-slate-200 p-4">
          <input
            ref={input}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,audio/mpeg,audio/mp4,audio/ogg,audio/wav,.vtt,text/vtt"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void subir(file)
            }}
          />
          {nueva && (
            <label className="mb-2 block text-lb-sm font-semibold text-slate-600">
              Qué cambia en la V{live + 1}
              <textarea
                value={nota}
                onChange={(event) => setNota(event.target.value)}
                rows={2}
                placeholder="Los ajustes que atiende esta versión"
                className={`mt-1 ${fieldCls}`}
              />
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => (nueva ? pedir('version') : setNueva(true))}
              disabled={!!subiendo}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-3 py-1.5 text-lb-xs font-bold text-white hover:bg-lb-accent-700 disabled:opacity-50"
            >
              {subiendo ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
              {subiendo || (nueva ? `Elegir el archivo de la V${live + 1}` : `Subir nueva versión (V${live + 1})`)}
            </button>
            {nueva && !subiendo && (
              <button onClick={() => { setNueva(false); setNota('') }} className="text-lb-xs font-semibold text-slate-500 hover:underline">
                Cancelar
              </button>
            )}
            {!nueva && (
              <button
                onClick={() => pedir('replace')}
                disabled={!!subiendo}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <Upload size={12} /> Reemplazar la V{live}
              </button>
            )}
          </div>
          <p className="mt-2 text-lb-xs leading-relaxed text-slate-500">
            El {video ? 'video' : 'audio'} y su pista `.vtt` se suben aquí, hasta {MAX_PACKAGE_MB} MB.
            Una versión nueva conserva la anterior con sus comentarios; reemplazar corrige la vigente.
            La pista se añade a la versión vigente, sin abrir otra.
          </p>
          {error && <p className="mt-2 text-lb-sm font-semibold text-rose-600">{error}</p>}
        </div>

        <DeliveriesList resourceId={resourceId} deliveries={deliveries} piece="media" />

        <p className="text-lb-sm leading-relaxed text-slate-500">
          El archivo se sirve desde el almacenamiento del workspace, y cada versión
          se puede descargar desde su fila. El guion del {kindLabel.toLowerCase()} sigue
          editándose al lado: es de donde sale el montaje.
        </p>
      </div>
    </div>
  )
}
