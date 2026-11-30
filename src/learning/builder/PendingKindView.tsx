/**
 * Learning Builder — la ficha de un tipo de recurso cuyo editor no existe.
 *
 * En vez de abrirle un editor que no le corresponde, se dice qué falta y se
 * muestra lo que sí se sabe del recurso.
 */
import { LB_STATUS_LABEL, type LbResourceKindSpec } from '../lib/resources'
import { timeAgo, type ResourceDetail } from '../lib/api'
import { eyebrowCls } from '../editor/ui'
import { Notice } from '../ui'

export function PendingKindView({ resource, spec, workspaceName }: {
  resource: ResourceDetail
  spec: LbResourceKindSpec
  workspaceName: string
}) {
  const rows: Array<[string, string]> = [
    ['Tipo', spec.label],
    ['Workspace', workspaceName],
    ['Curso', resource.course || '—'],
    ['Unidad', resource.unit || '—'],
    ['Estado', LB_STATUS_LABEL[resource.status]],
    ['Editado', timeAgo(resource.updatedAt)],
  ]
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-5">
      {spec.draftable ? (
        <Notice tone="info" title={`«${spec.label}» todavía no tiene editor propio`} variant="card">
          {spec.pending} Su flujo empieza en la Escritura y el Guion; cuando la pieza esté hecha, adjúntala aquí mismo para
          verla, revisarla y entregarla.
        </Notice>
      ) : (
        <Notice tone="warning" title={`El editor de «${spec.label}» todavía no existe`} variant="card">
          {spec.pending} Mientras tanto el recurso está inventariado en la metabiblioteca con su ficha, y se puede comentar y
          planificar.
        </Notice>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h4 className={eyebrowCls}>Ficha del recurso</h4>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-lb-sm sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex gap-2">
              <dt className="shrink-0 font-semibold text-slate-500">{label}:</dt>
              <dd className="min-w-0 text-slate-700">{value}</dd>
            </div>
          ))}
        </dl>
        {resource.subtitle && <p className="mt-3 text-lb-sm leading-relaxed text-slate-600">{resource.subtitle}</p>}
        {resource.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1">
            {resource.tags.map((tag) => (
              <span key={tag} className="rounded bg-slate-50 px-1.5 py-0.5 text-lb-2xs text-slate-500">{tag}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
