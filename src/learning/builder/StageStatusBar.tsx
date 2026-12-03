/**
 * Learning Builder — el estado de la etapa abierta y el paso a la siguiente.
 *
 * Una franja delgada encima del contenido de la etapa: en qué va, quién la
 * escribe y qué puede hacer quien mira. Quien escribe la pasa de «en curso» a
 * «en revisión» para pedir comentarios; el gestor la aprueba y, con eso, el
 * flujo sigue en la etapa siguiente.
 */
import { ArrowRight, CheckCircle2, Copy, Eye, Link2, MessageSquare, RotateCcw, Undo2 } from 'lucide-react'
import {
  LB_ROLE_LABEL, LB_STAGE_WRITERS, canApproveStage, canEditStage, type LbRole,
} from '../lib/roles'
import {
  LB_STAGE_KEYS, LB_STAGE_SPECS, LB_STAGE_STATUS_LABEL, type LbStageKey, type LbStageProgress, type LbStageStatus,
} from '../lib/stages'
import { timeAgo } from '../lib/api'
import { Button } from '../ui'

const TONE: Record<LbStageStatus, string> = {
  EN_CURSO: 'bg-slate-100 text-slate-600',
  EN_REVISION: 'bg-amber-100 text-amber-800',
  APROBADA: 'bg-emerald-100 text-emerald-800',
}

/**
 * El enlace de revisión externa del recurso producido: el que reciben
 * clientes y pares para señalar y comentar la pieza, aunque no esté publicada.
 */
export type StageReviewLink = {
  url: string | null
  /** Quien puede abrirlo (el gestor); quien comenta lo copia una vez abierto. */
  canOpen: boolean
  busy: boolean
  copied: boolean
  onOpen: () => void
  onCopy: () => void
}

export function StageStatusBar({ stage, progress, role, busy, onSet, onOpenNext, review, approveBlocked }: {
  stage: LbStageKey
  progress: LbStageProgress | undefined
  role: LbRole
  busy: boolean
  onSet: (status: LbStageStatus) => void
  onOpenNext: (key: LbStageKey) => void
  review?: StageReviewLink
  /** Por qué todavía no se puede aprobar; sin motivo, se puede. */
  approveBlocked?: string
}) {
  const status: LbStageStatus = progress?.status ?? 'EN_CURSO'
  const writes = canEditStage(role, stage)
  const approves = canApproveStage(role)
  const next = LB_STAGE_KEYS[LB_STAGE_KEYS.indexOf(stage) + 1] as LbStageKey | undefined
  const writers = LB_STAGE_WRITERS[stage].map((value) => `el ${LB_ROLE_LABEL[value].toLowerCase()}`)
  const whoWrites = writers.length > 1 ? `${writers.slice(0, -1).join(', ')} y ${writers[writers.length - 1]}` : writers[0]

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-5">
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-lb-2xs font-bold ${TONE[status]}`}>
        {status === 'APROBADA' && <CheckCircle2 size={11} />}
        {LB_STAGE_STATUS_LABEL[status]}
      </span>
      <span className="order-last basis-full text-lb-xs text-slate-500 sm:order-none sm:min-w-0 sm:flex-1 sm:basis-auto sm:truncate">
        {progress?.statusAt && status !== 'EN_CURSO'
          ? `${LB_STAGE_STATUS_LABEL[status]} ${timeAgo(progress.statusAt)}${progress.statusByName ? ` por ${progress.statusByName}` : ''}`
          : `La escribe${writers.length > 1 ? 'n' : ''} ${whoWrites}`}
        {!writes && <span className="ml-1.5 inline-flex items-center gap-1 text-slate-500"><Eye size={11} /> Tu rol la lee y la comenta</span>}
      </span>

      <div className="ml-auto flex flex-wrap items-center gap-1.5 sm:ml-0">
        {review?.url ? (
          <Button size="xs" variant="ghost" icon={review.copied ? CheckCircle2 : Copy} onClick={review.onCopy} title="Enlace para que clientes y pares señalen y comenten la pieza">
            {review.copied ? 'Enlace copiado' : 'Enlace de revisión'}
          </Button>
        ) : review?.canOpen ? (
          <Button size="xs" variant="ghost" icon={Link2} loading={review.busy} onClick={review.onOpen} title="Crea un enlace para que clientes y pares comenten la pieza, aunque no esté publicada">
            Abrir revisión externa
          </Button>
        ) : null}
        {writes && status === 'EN_CURSO' && (
          <Button size="xs" icon={MessageSquare} loading={busy} onClick={() => onSet('EN_REVISION')} title="Marca la etapa como lista para comentarios y avisa por correo a los gestores y auditores del workspace">
            Pedir revisión
          </Button>
        )}
        {writes && status === 'EN_REVISION' && (
          <Button size="xs" variant="ghost" icon={RotateCcw} loading={busy} onClick={() => onSet('EN_CURSO')}>
            Volver a «en curso»
          </Button>
        )}
        {approves && status !== 'APROBADA' && (
          <Button size="xs" variant="success" icon={CheckCircle2} loading={busy} disabled={!!approveBlocked} title={approveBlocked} onClick={() => onSet('APROBADA')}>
            {next ? `Aprobar y pasar a ${LB_STAGE_SPECS[next].label}` : 'Aprobar la entrega'}
          </Button>
        )}
        {status === 'APROBADA' && next && (
          <Button size="xs" variant="ghost" icon={ArrowRight} onClick={() => onOpenNext(next)}>
            Ir a {LB_STAGE_SPECS[next].label}
          </Button>
        )}
        {approves && status === 'APROBADA' && (
          <Button size="xs" variant="ghost" icon={Undo2} loading={busy} onClick={() => onSet('EN_REVISION')} title="La etapa vuelve a revisión">
            Retirar aprobación
          </Button>
        )}
      </div>
    </div>
  )
}
