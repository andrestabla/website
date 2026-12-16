/**
 * Learning Builder — la revisión del recurso contra las directivas.
 *
 * Lo que incumple, lo que conviene mirar y lo que el workspace exige, en ese
 * orden: primero lo que impide publicar. Cada hallazgo que el asistente sabe
 * resolver lleva su botón, y arriba hay uno para todos.
 */
import { AlertTriangle, Loader2, Sparkles } from 'lucide-react'
import type { LbIssue } from '../lib/blocks'
import { plural } from '../lib/common'
import type { LbDirectives } from '../lib/directives'
import { eyebrowCls } from '../editor/ui'
import { Notice } from '../ui'

/** Cómo va la corrección con IA; las claves son las de `issueKey`. */
export type AiFixState = {
  running: boolean
  done: number
  total: number
  /** Qué se está haciendo, dicho para quien espera. */
  note: string
  active: string[]
  failed: Record<string, string>
}

export const issueKey = (issue: LbIssue) => `${issue.blockId || issue.lessonId || ''}|${issue.message}`

const fixCls = 'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-violet-300 bg-white px-2.5 py-1.5 text-lb-xs font-bold text-violet-800 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-60'

function IssueList({ issues, tone, fix, canFix, onFix }: {
  issues: LbIssue[]
  tone: 'error' | 'warning'
  fix?: AiFixState
  canFix: (issue: LbIssue) => boolean
  onFix: (issues: LbIssue[]) => void
}) {
  const box = tone === 'error' ? 'border-rose-200 bg-white text-rose-800' : 'border-amber-200 bg-amber-50 text-amber-800'
  return (
    <ul className="space-y-1.5">
      {issues.map((issue, index) => {
        const key = issueKey(issue)
        const active = !!fix?.active.includes(key)
        const failed = fix?.failed[key]
        return (
          <li key={`${key}-${index}`} className={`rounded-lg border px-3.5 py-2 text-lb-sm ${box}`}>
            <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:gap-3">
              <span className="min-w-0 flex-1 py-0.5">{issue.message}</span>
              {canFix(issue) && (
                <button type="button" onClick={() => onFix([issue])} disabled={!!fix?.running} className={fixCls} title="El asistente corrige solo este punto">
                  {active ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  {active ? 'Corrigiendo…' : failed ? 'Reintentar' : 'Corregir'}
                </button>
              )}
            </div>
            {failed && (
              <p role="alert" className="mt-1.5 flex items-start gap-1.5 text-lb-xs font-semibold text-rose-700">
                <AlertTriangle size={13} className="mt-px shrink-0" /> {failed}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function ReviewView({ errors, warnings, directives, workspaceName, servesOriginal, fix, canFix = () => false, onFix = () => {} }: {
  errors: LbIssue[]
  warnings: LbIssue[]
  directives: LbDirectives
  workspaceName: string
  /** Se entrega la pieza original: lo que le falte a la versión por bloques no frena nada. */
  servesOriginal?: boolean
  fix?: AiFixState
  /** ¿Sabe el asistente corregirlo (y puede pedírselo esta persona)? */
  canFix?: (issue: LbIssue) => boolean
  onFix?: (issues: LbIssue[]) => void
}) {
  const structure = directives.instructional
  const rules = structure.rules
  const required = structure.sections.filter((section) => section.required)
  const fixable = errors.filter(canFix)
  const fixableWarnings = warnings.filter(canFix)

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-5">
      <Notice
        tone={errors.length ? (servesOriginal ? 'warning' : 'danger') : 'success'}
        title={errors.length
          ? `${errors.length === 1 ? '1 punto' : `${errors.length} puntos`} ${servesOriginal ? 'de la versión por bloques ' : ''}${errors.length === 1 ? 'incumple' : 'incumplen'} las directivas de ${workspaceName}`
          : `El recurso cumple las directivas de ${workspaceName}`}
        variant="card"
        action={fixable.length > 0 ? (
          <button
            type="button"
            onClick={() => onFix(fixable)}
            disabled={!!fix?.running}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3.5 py-2 text-lb-sm font-bold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {fix?.running ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            {fix?.running ? 'Corrigiendo…' : fixable.length === errors.length ? 'Corregir con IA' : `Corregir ${fixable.length} con IA`}
          </button>
        ) : undefined}
      >
        {errors.length
          ? servesOriginal
            ? 'No frenan la entrega: lo que se publica y se descarga es la pieza producida, no esta versión por bloques.'
            : 'Mientras queden errores no se puede publicar ni descargar el paquete.'
          : 'Se puede publicar y descargar en cualquier formato habilitado.'}
      </Notice>

      {fix?.running && (
        <div role="status" className="rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2.5 text-lb-sm text-violet-900">
          <div className="flex items-center justify-between gap-3">
            <span className="font-semibold">{fix.note}</span>
            {fix.total > 1 && <span className="shrink-0 tabular-nums">{fix.done} de {fix.total}</span>}
          </div>
          {fix.total > 1 && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-violet-200">
              <div className="h-full rounded-full bg-violet-700 transition-all" style={{ width: `${Math.max(4, (fix.done / fix.total) * 100)}%` }} />
            </div>
          )}
          <p className="mt-1.5 text-lb-xs opacity-80">Puedes cambiar de pestaña mientras termina, sin salir de este recurso. Lo que se corrija se guarda solo y se puede deshacer.</p>
        </div>
      )}

      {errors.length > 0 && <IssueList issues={errors} tone="error" fix={fix} canFix={canFix} onFix={onFix} />}
      {warnings.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 pt-2">
            <h4 className={eyebrowCls}>Advertencias</h4>
            {fixableWarnings.length > 1 && (
              <button type="button" onClick={() => onFix(fixableWarnings)} disabled={!!fix?.running} className={fixCls}>
                <Sparkles size={13} /> Corregir {fixableWarnings.length} con IA
              </button>
            )}
          </div>
          <IssueList issues={warnings} tone="warning" fix={fix} canFix={canFix} onFix={onFix} />
        </>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h4 className={eyebrowCls}>Lo que exige este workspace</h4>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-lb-sm text-slate-600 marker:text-slate-300">
          <li>Entre {structure.minLessons} y {structure.maxLessons} {plural(structure.lessonLabel.toLowerCase(), structure.maxLessons)}.</li>
          {required.length > 0 && <li>Secciones obligatorias: {required.map((section) => section.title).join(', ')}.</li>}
          <li>Comprobaciones: {rules.minChecksPerLesson} por {structure.lessonLabel.toLowerCase()}, {rules.minChecksTotal} en total.</li>
          <li>Párrafos de hasta {rules.maxParagraphChars} caracteres.</li>
          {rules.requireImageAlt && <li>Toda imagen con texto alternativo.</li>}
          {rules.requireOutcomes && <li>Resultados de aprendizaje declarados en la portada.</li>}
        </ul>
      </div>
    </div>
  )
}
