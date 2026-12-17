/**
 * Learning Builder — la entrega del recurso.
 *
 * Todo lo que sale del builder hacia alguien que no lo edita, en el orden en
 * que se decide: si está listo, qué se descarga (la pieza y los documentos del
 * proceso), cómo se comparte, quién la revisa desde fuera y el registro de lo
 * que ya se entregó.
 */
import { useState, type ReactNode } from 'react'
import {
  CheckCircle2, Code2, Copy, Download, ExternalLink, FileText, FileVideo, Globe, History, Lock, MessageSquarePlus,
  Loader2, Package, RefreshCw,
} from 'lucide-react'
import type { LbDirectives } from '../lib/directives'
import type { LbFinal } from '../lib/final'
import { familyOf } from '../lib/content'
import { can, type LbRole } from '../lib/roles'
import { LB_SHARE_HINT, LB_SHARE_LABEL, LB_SHARE_MODES, type LbShareMode } from '../lib/resources'
import { learningApi, timeAgo, type ResourceDetail, type VersionRow } from '../lib/api'
import type { LbDocStage } from '../lib/stages'
import { useDeliveries } from '../lib/deliveries'
import { DeliveriesList } from '../editor/Deliveries'
import { eyebrowCls } from '../editor/ui'
import { DeliveryReadiness } from './DeliveryReadiness'
import type { ReadinessRow } from '../lib/readiness'
import { Button } from '../ui'
import { buttonCls } from '../ui-classes'

const VERSION_REASON: Record<string, string> = {
  manual: 'Guardado automático',
  publish: 'Antes de publicar',
  ai: 'Antes de aplicar la IA',
  restore: 'Antes de restaurar',
  import: 'Al importar',
}

function Card({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2 text-lb-base font-bold">
        <span className="text-slate-500">{icon}</span> {title}
        {action && <><div className="flex-1" />{action}</>}
      </div>
      {children}
    </section>
  )
}

/** Un enlace de solo lectura con su botón de copiar. */
function CopyField({ value, copied, onCopy, small, children }: {
  value: string; copied: boolean; onCopy: () => void; small?: boolean; children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className={`min-w-0 flex-1 truncate rounded-lg bg-slate-100 px-3 py-2 ${small ? 'text-lb-xs' : 'text-lb-sm'}`}>{value}</code>
      <Button onClick={onCopy} icon={copied ? CheckCircle2 : Copy}>
        {copied ? 'Copiado' : 'Copiar'}
      </Button>
      {children}
    </div>
  )
}

export function DeliveryView({
  resource, role, directives, final, workspaceName, blocked, publicUrl, reviewUrl, shareCode,
  busy, copied, onCopy, onShare, onReview, versions, onRestore, onBeforeDownload, readiness, stageDocs,
}: {
  /** La lista de lo que hace falta antes de entregar. */
  readiness: ReadinessRow[]
  /** La versión vigente de la Escritura y el Guion, para bajarlas con la pieza. */
  stageDocs: Array<{ stage: LbDocStage; label: string; version: number; format: string }>
  resource: ResourceDetail
  role: LbRole
  directives: LbDirectives
  final: LbFinal | null
  workspaceName: string
  blocked: boolean
  publicUrl: string
  reviewUrl: string
  shareCode: string | null
  busy: string
  copied: string
  onCopy: (value: string, key: string) => void
  onShare: (mode: LbShareMode, options?: { embedEnabled?: boolean; rotateCode?: boolean }) => void
  onReview: (enabled: boolean, rotate?: boolean) => void
  versions: VersionRow[]
  /** Sin ella, el historial se ve pero no se restaura: lo hace quien edita el recurso producido. */
  onRestore?: (versionId: string) => void
  onBeforeDownload: (href: string) => Promise<boolean>
}) {
  const published = resource.status === 'PUBLISHED'
  // Con una pieza producida adjunta, lo que se descarga es ese paquete, no un HTML armado aquí.
  const mirror = familyOf(resource.kind) === 'mirror' || (final?.kind === 'PACKAGE' && !!final.deliver)
  const exportCard = (props: Omit<Parameters<typeof ExportCard>[0], 'blocked' | 'onBeforeDownload'>) => (
    <ExportCard {...props} blocked={blocked} onBeforeDownload={onBeforeDownload} />
  )
  const { deliveries } = useDeliveries(resource.id)
  // Compartir lo decide el gestor; quien produce la pieza lo ve tal como quedó.
  const mayShare = can(role, 'resource.share')
  const seeShare = mayShare || can(role, 'share.view')
  const heading = (text: string) => <h3 className={`${eyebrowCls} px-1 pt-3`}>{text}</h3>

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-5">
      <DeliveryReadiness rows={readiness} />

      {can(role, 'resource.export') && heading('Descargar')}
      {can(role, 'resource.export') && (
        <div className="grid gap-3 sm:grid-cols-3">
          {/* Cuando la pieza es un archivo reproducible no hay sitio que
              empaquetar: lo que se baja es el archivo y su pista. Las versiones
              anteriores se bajan desde su fila, en la pieza final. */}
          {final?.kind === 'MEDIA' ? (
            <>
              {exportCard({
                enabled: true,
                href: learningApi.exportUrl(resource.id, 'media'),
                icon: <FileVideo size={18} />,
                title: final.media?.contentType.startsWith('audio/') ? 'Audio entregado' : 'Video entregado',
                hint: 'El archivo tal cual se entregó, en su versión vigente.',
              })}
              {exportCard({
                enabled: !!final.media?.captionsUrl,
                disabledReason: 'Esta versión no tiene pista de subtítulos',
                href: learningApi.exportUrl(resource.id, 'captions'),
                icon: <Download size={18} />,
                title: 'Subtítulos WebVTT',
                hint: 'La pista que acompaña al archivo.',
              })}
            </>
          ) : (
            <>
              {exportCard({
                enabled: directives.exports.scorm,
                disabledReason: 'Las directivas no habilitan SCORM',
                href: learningApi.exportUrl(resource.id, 'scorm'),
                icon: <Package size={18} />,
                title: 'Paquete SCORM 1.2',
                hint: 'ZIP listo para subir al campus, con seguimiento de avance.',
              })}
              {exportCard({
                enabled: directives.exports.html,
                disabledReason: 'Las directivas no habilitan la descarga HTML',
                href: learningApi.exportUrl(resource.id, 'html'),
                icon: <Download size={18} />,
                title: mirror ? 'Sitio en ZIP' : 'HTML autocontenido',
                hint: mirror ? 'El paquete original con sus archivos y las ediciones aplicadas.' : 'Un solo archivo navegable, sin LMS.',
              })}
            </>
          )}
          {resource.kind === 'LECTURA' && !final && !mirror && exportCard({
            enabled: true,
            href: `/api/learning/pdf?id=${encodeURIComponent(resource.id)}`,
            icon: <FileText size={18} />,
            title: 'PDF para imprimir',
            hint: 'Con portada, índice, numeración y contraportada. Tarda unos segundos.',
          })}
          {exportCard({
            enabled: true,
            href: learningApi.exportUrl(resource.id, 'json'),
            icon: <FileText size={18} />,
            title: 'Contenido por bloques (JSON)',
            hint: 'Para archivo o para el pipeline de producción.',
          })}
        </div>
      )}
      {/* Los documentos del proceso viajan con la pieza: quien la recibe ve de dónde salió. */}
      {can(role, 'resource.export') && stageDocs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <span className="mr-1 text-lb-sm font-semibold text-slate-600">Documentos del proceso</span>
          {stageDocs.map((doc) => (
            <a key={doc.stage} href={learningApi.stages.downloadUrl(resource.id, doc.stage)} className={buttonCls('secondary', 'xs')}>
              <FileText size={13} /> {doc.label} · V{doc.version} ({doc.format === 'pptx' ? 'PowerPoint' : 'Word'})
            </a>
          ))}
        </div>
      )}

      {seeShare && heading('Compartir')}
      {seeShare && !mayShare && (
        <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-lb-sm text-slate-600">
          <Lock size={14} className="shrink-0 text-slate-500" />
          Así lo dejó configurado el gestor del workspace. Puedes abrir y copiar los enlaces; para cambiarlos, pídeselo a él.
        </p>
      )}

      {seeShare && (mayShare || resource.reviewEnabled) && resource.status !== 'ARCHIVED' && (
        <Card
          icon={<MessageSquarePlus size={15} />}
          title="Revisión externa"
          action={
            <label className="inline-flex cursor-pointer items-center gap-2 text-lb-sm font-semibold text-slate-600">
              <input
                type="checkbox"
                checked={!!resource.reviewEnabled}
                disabled={busy === 'review' || !mayShare}
                onChange={(e) => onReview(e.target.checked)}
                className="h-4 w-4 accent-lb-accent-600"
              />
              {resource.reviewEnabled ? 'Abierta' : 'Cerrada'}
            </label>
          }
        >
          <p className="mt-1.5 text-lb-sm leading-snug text-slate-500">
            Un enlace aparte para clientes y pares: se identifican con nombre y correo, y comentan sobre la foto, el texto
            o el botón exacto que señalan. Funciona aunque el recurso no esté publicado; sus comentarios llegan a la
            pestaña de comentarios.
          </p>
          {resource.reviewEnabled && reviewUrl && (
            <div className="mt-3">
              <CopyField value={reviewUrl} copied={copied === 'review'} onCopy={() => onCopy(reviewUrl, 'review')}>
                <a href={reviewUrl} target="_blank" rel="noreferrer" className={buttonCls('secondary', 'sm')}>
                  <ExternalLink size={14} /> Abrir
                </a>
                {mayShare && (
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={RefreshCw}
                    onClick={() => onReview(true, true)}
                    disabled={busy === 'review'}
                    title="El enlace anterior deja de funcionar"
                  >
                    Generar otro
                  </Button>
                )}
              </CopyField>
            </div>
          )}
        </Card>
      )}

      {seeShare && (
        <Card icon={<Globe size={15} />} title="Cómo se comparte">
          {!directives.exports.publicLink ? (
            <p className="mt-1.5 text-lb-sm text-slate-500">Las directivas de {workspaceName} no habilitan el enlace público.</p>
          ) : !published ? (
            <p className="mt-1.5 text-lb-sm text-slate-500">{mayShare ? 'Publica el recurso para poder compartirlo.' : 'El recurso todavía no está publicado, así que no tiene enlace.'}</p>
          ) : (
            <>
              <div role="radiogroup" aria-label="Modo de compartir" className="mt-3 grid gap-2 sm:grid-cols-3">
                {LB_SHARE_MODES.map((mode) => {
                  const active = resource.shareMode === mode
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => mayShare && onShare(mode)}
                      disabled={busy === 'share' || (!mayShare && !active)}
                      aria-readonly={!mayShare || undefined}
                      className={`rounded-xl border p-3 text-left transition ${
                        active ? 'border-lb-accent-500 bg-lb-accent-50 ring-1 ring-lb-accent-500' : mayShare ? 'border-slate-200 hover:border-lb-accent-300' : 'border-slate-200 opacity-50'
                      } ${mayShare ? '' : 'cursor-default'}`}
                    >
                      <div className="text-lb-sm font-bold">{LB_SHARE_LABEL[mode]}</div>
                      <div className="mt-0.5 text-lb-xs leading-snug text-slate-500">{LB_SHARE_HINT[mode]}</div>
                    </button>
                  )
                })}
              </div>

              {resource.shareMode !== 'OFF' && (
                <div className="mt-3 space-y-2">
                  <CopyField value={publicUrl} copied={copied === 'link2'} onCopy={() => onCopy(publicUrl, 'link2')} />

                  {resource.shareMode === 'CODE' && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                      <Lock size={14} className="text-amber-700" />
                      <span className="text-lb-sm text-amber-900">Código de acceso:</span>
                      <code className="rounded bg-white px-2 py-1 text-lb-lg font-bold tracking-[0.2em] text-amber-900">{shareCode || '—'}</code>
                      <button onClick={() => onCopy(shareCode || '', 'code')} className="text-amber-700 hover:text-amber-900" aria-label="Copiar código">
                        {copied === 'code' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
                      </button>
                      {mayShare && (
                        <button
                          onClick={() => onShare('CODE', { rotateCode: true })}
                          disabled={busy === 'share'}
                          className="inline-flex items-center gap-1 text-lb-xs font-semibold text-amber-800 hover:underline"
                        >
                          <RefreshCw size={12} /> Generar otro
                        </button>
                      )}
                    </div>
                  )}

                  {directives.exports.embed && (
                    <div className="rounded-lg border border-slate-200 p-3">
                      <label className="flex items-center gap-2 text-lb-sm text-slate-600">
                        <input
                          type="checkbox"
                          checked={resource.embedEnabled}
                          disabled={!mayShare}
                          onChange={(e) => onShare(resource.shareMode, { embedEnabled: e.target.checked })}
                          className="h-4 w-4 accent-lb-accent-600"
                        />
                        Permitir incrustarlo en otra página
                      </label>
                      {resource.embedEnabled && (
                        <div className="mt-2 flex items-center gap-2">
                          <code className="min-w-0 flex-1 truncate rounded-lg bg-slate-100 px-3 py-2 text-lb-xs">
                            {learningApi.embedSnippet(resource.publicId, resource.title)}
                          </code>
                          <Button
                            onClick={() => onCopy(learningApi.embedSnippet(resource.publicId, resource.title), 'embed')}
                            icon={copied === 'embed' ? CheckCircle2 : Code2}
                          >
                            {copied === 'embed' ? 'Copiado' : 'Copiar'}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  <p className="text-lb-xs text-slate-500">Lleva {resource.views} lectura(s).</p>
                </div>
              )}
            </>
          )}
        </Card>
      )}

      {heading('Registro')}
      <Card icon={<Package size={15} />} title="Versiones entregadas">
        {deliveries.length ? (
          <DeliveriesList resourceId={resource.id} deliveries={deliveries} piece={final?.kind === 'MEDIA' ? 'media' : 'package'} />
        ) : (
          <p className="mt-1.5 text-lb-sm text-slate-500">
            Todavía no hay versiones entregadas: se registran cada vez que se sube la pieza producida (V1, V2…), con quién la subió,
            qué cambiaba y sus comentarios.
          </p>
        )}
      </Card>

      <Card icon={<History size={15} />} title="Historial del contenido">
        {versions.length === 0 ? (
          <p className="mt-1.5 text-lb-sm text-slate-500">Todavía no hay instantáneas guardadas.</p>
        ) : (
          <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {versions.map((version) => (
              <li key={version.id} className="flex items-center gap-3 py-2 text-lb-sm">
                <span className="flex-1 truncate text-slate-600">{version.label || VERSION_REASON[version.reason] || version.reason}</span>
                <span className="shrink-0 text-lb-xs text-slate-500">{timeAgo(version.createdAt)}</span>
                {onRestore && <Button size="xs" onClick={() => onRestore(version.id)}>Restaurar</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function ExportCard({ enabled, disabledReason, blocked, href, icon, title, hint, onBeforeDownload }: {
  enabled: boolean
  disabledReason?: string
  blocked: boolean
  href: string
  icon: ReactNode
  title: string
  hint: string
  onBeforeDownload: (href: string) => Promise<boolean>
}) {
  const [preparing, setPreparing] = useState(false)
  const unavailable = !enabled || blocked
  const reason = !enabled ? disabledReason : blocked ? 'Corrige los errores de revisión primero' : undefined

  return (
    <a
      href={unavailable ? undefined : href}
      aria-disabled={unavailable || undefined}
      onClick={(event) => {
        event.preventDefault()
        if (unavailable || preparing) return
        // Se espera a que lo pendiente quede guardado: pedir el archivo a la vez
        // que se guarda lo entregaba sin lo último que se escribió.
        setPreparing(true)
        void onBeforeDownload(href)
          .then((ready) => { if (ready) window.location.assign(href) })
          .finally(() => setPreparing(false))
      }}
      aria-busy={preparing || undefined}
      title={reason}
      className={`block rounded-2xl border p-4 transition ${
        unavailable ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60' : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-lb-accent-400 hover:shadow-md'
      }`}
    >
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-lb-accent-50 text-lb-accent-600">{preparing ? <Loader2 size={18} className="animate-spin" /> : icon}</div>
      <div className="mt-2.5 text-lb-base font-bold tracking-tight">{title}</div>
      <p className="mt-1 text-lb-sm leading-snug text-slate-500">{preparing ? 'Preparando la descarga con tus últimos cambios…' : reason || hint}</p>
    </a>
  )
}
