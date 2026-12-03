/**
 * Learning Builder · en qué va un recurso y a quién le toca.
 *
 * El flujo de un recurso son sus cuatro etapas (stages.ts) y quién escribe en
 * cada una (roles.ts). De cruzar las dos sale lo que más importa al entrar:
 * qué espera a quien mira. Lo usan la tarjeta de la biblioteca, el tablero
 * del flujo y la bandeja personal, y también el API que arma la bandeja, así
 * que vive aquí, una sola vez, y no puede depender de React.
 */
import { can, canApproveStage, canEditStage, type LbRole } from './roles.js'
import { LB_STAGE_KEYS, currentFlowStage, type LbStageKey, type LbStageStatus } from './stages.js'

/**
 * Lo que le corresponde a quien mira:
 *   write    la etapa está en curso y la escribe su rol
 *   approve  la etapa está en revisión y su rol la aprueba
 *   review   la etapa está en revisión y su rol la lee y la comenta
 *   waiting  la escribió su rol y espera la aprobación de otro
 */
export type LbTurn = 'write' | 'approve' | 'review' | 'waiting'

export const LB_TURN_LABEL: Record<LbTurn, string> = {
  write: 'Te toca',
  approve: 'Por aprobar',
  review: 'Para revisar',
  waiting: 'Esperando aprobación',
}

/** Los turnos que piden hacer algo; «esperando» es solo estar al tanto. */
export function isActionable(turn: LbTurn | null): boolean {
  return turn === 'write' || turn === 'approve' || turn === 'review'
}

export type LbFlowState = {
  /** false en los recursos de antes del flujo: no tienen etapas con estado. */
  inFlow: boolean
  /** Todas sus etapas están aprobadas. */
  done: boolean
  stage: LbStageKey
  status: LbStageStatus
  turn: LbTurn | null
}

export function flowState(
  role: LbRole | null | undefined,
  progress: Partial<Record<LbStageKey, LbStageStatus>> | null | undefined
): LbFlowState {
  const stages = progress || {}
  const inFlow = Object.keys(stages).length > 0
  // La Escritura es opcional: un recurso que empezó en el guion no la debe.
  const done = inFlow && LB_STAGE_KEYS.every((key) => stages[key] === 'APROBADA' || (key === 'texto' && !stages.texto))
  const stage = inFlow ? currentFlowStage(stages, true) : 'guion'
  const status: LbStageStatus = stages[stage] || 'EN_CURSO'
  let turn: LbTurn | null = null
  if (role && inFlow && !done) {
    if (status === 'EN_REVISION') {
      turn = canApproveStage(role) ? 'approve' : canEditStage(role, stage) ? 'waiting' : can(role, 'comment.create') ? 'review' : null
    } else if (canEditStage(role, stage)) {
      turn = 'write'
    }
  }
  return { inFlow, done, stage, status, turn }
}
