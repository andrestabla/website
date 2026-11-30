/**
 * Learning Builder · las filas de «¿está listo para entregar?».
 *
 * Aparte del componente que las pinta (DeliveryReadiness) porque un módulo de
 * componentes no debe exportar funciones sueltas.
 */
import { LB_STAGE_SPECS, LB_STAGE_STATUS_LABEL, type LbStageKey, type LbStageStatus } from './stages'

export type ReadinessTone = 'ok' | 'warn' | 'todo' | 'na'

export type ReadinessRow = {
  key: string
  label: string
  detail: string
  tone: ReadinessTone
  /** A dónde lleva la fila para resolverlo. */
  go?: () => void
  goLabel?: string
}

/** Las filas de las etapas de documento y del producido, desde su estado en el flujo. */
export function stageRow(key: LbStageKey, status: LbStageStatus | undefined, hasWork: boolean, go: () => void): ReadinessRow {
  const spec = LB_STAGE_SPECS[key]
  if (!hasWork && spec.optional) {
    return { key, label: spec.label, detail: 'No aplica: este recurso empezó en el guion', tone: 'na' }
  }
  if (!hasWork) return { key, label: spec.label, detail: 'Todavía no hay nada', tone: 'warn', go, goLabel: 'Ir' }
  const current = status ?? 'EN_CURSO'
  return {
    key,
    label: spec.label,
    detail: current === 'APROBADA' ? 'Aprobada' : `${LB_STAGE_STATUS_LABEL[current]}: falta que el gestor la apruebe`,
    tone: current === 'APROBADA' ? 'ok' : 'todo',
    go: current === 'APROBADA' ? undefined : go,
    goLabel: 'Ir',
  }
}

