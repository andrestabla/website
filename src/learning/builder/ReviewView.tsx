/**
 * Learning Builder — la revisión del recurso contra las directivas.
 *
 * Lo que incumple, lo que conviene mirar y lo que el workspace exige, en ese
 * orden: primero lo que impide publicar.
 */
import type { LbIssue } from '../lib/blocks'
import type { LbDirectives } from '../lib/directives'
import { eyebrowCls } from '../editor/ui'
import { Notice } from '../ui'

export function ReviewView({ errors, warnings, directives, workspaceName, servesOriginal }: {
  errors: LbIssue[]
  warnings: LbIssue[]
  directives: LbDirectives
  workspaceName: string
  /** Se entrega la pieza original: lo que le falte a la versión por bloques no frena nada. */
  servesOriginal?: boolean
}) {
  const structure = directives.instructional
  const rules = structure.rules
  const required = structure.sections.filter((section) => section.required)

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-5">
      <Notice
        tone={errors.length ? (servesOriginal ? 'warning' : 'danger') : 'success'}
        title={errors.length
          ? `${errors.length} punto(s) ${servesOriginal ? 'de la versión por bloques ' : ''}incumplen las directivas de ${workspaceName}`
          : `El recurso cumple las directivas de ${workspaceName}`}
        variant="card"
      >
        {errors.length
          ? servesOriginal
            ? 'No frenan la entrega: lo que se publica y se descarga es la pieza producida, no esta versión por bloques.'
            : 'Mientras queden errores no se puede publicar ni descargar el paquete.'
          : 'Se puede publicar y descargar en cualquier formato habilitado.'}
      </Notice>

      {errors.length > 0 && (
        <ul className="space-y-1.5">
          {errors.map((issue, index) => (
            <li key={index} className="rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-lb-sm text-rose-800">{issue.message}</li>
          ))}
        </ul>
      )}
      {warnings.length > 0 && (
        <>
          <h4 className={`${eyebrowCls} pt-2`}>Advertencias</h4>
          <ul className="space-y-1.5">
            {warnings.map((issue, index) => (
              <li key={index} className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-lb-sm text-amber-800">{issue.message}</li>
            ))}
          </ul>
        </>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h4 className={eyebrowCls}>Lo que exige este workspace</h4>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-lb-sm text-slate-600 marker:text-slate-300">
          <li>Entre {structure.minLessons} y {structure.maxLessons} {structure.lessonLabel.toLowerCase()}es.</li>
          {required.length > 0 && <li>Secciones obligatorias: {required.map((section) => section.title).join(', ')}.</li>}
          <li>Comprobaciones: {rules.minChecksPerLesson} por pantalla, {rules.minChecksTotal} en total.</li>
          <li>Párrafos de hasta {rules.maxParagraphChars} caracteres.</li>
          {rules.requireImageAlt && <li>Toda imagen con texto alternativo.</li>}
          {rules.requireOutcomes && <li>Resultados de aprendizaje declarados en la portada.</li>}
        </ul>
      </div>
    </div>
  )
}
