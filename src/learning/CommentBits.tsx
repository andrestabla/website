/**
 * Learning Builder — piezas que comparten los paneles de comentarios.
 *
 * Los hilos se leen en tres sitios (el documento de una etapa, la pieza
 * producida y la página del revisor externo) y en los tres hay que poder lo
 * mismo: mencionar a alguien, dejar un hilo a nombre de una persona y ver con
 * qué veredicto cerró su revisión quien revisaba.
 */
import { useMemo, useState, type KeyboardEvent } from 'react'
import { BadgeCheck, CircleAlert, UserRound } from 'lucide-react'
import type { CommentRow } from './lib/api'
import { LB_VERDICT_LABEL, type LbVerdict } from './lib/review'
import { LB_ROLE_LABEL, type LbRole } from './lib/roles'

export type TeamMember = { userId: string; displayName: string; role: LbRole }

/** Con qué cerró su revisión quien revisaba. */
export function VerdictBadge({ verdict }: { verdict: LbVerdict }) {
  const approved = verdict === 'APPROVED'
  const Icon = approved ? BadgeCheck : CircleAlert
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-lb-2xs font-bold ${approved ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
      <Icon size={11} /> Revisión terminada · {LB_VERDICT_LABEL[verdict]}
    </span>
  )
}

/** A nombre de quién está un hilo, y el control para cambiarlo si se puede. */
export function AssigneeControl({ root, team, canAssign, busy, onAssign }: {
  root: CommentRow
  team: TeamMember[]
  canAssign: boolean
  busy: boolean
  onAssign: (assigneeId: string | null) => void
}) {
  if (!canAssign) {
    return root.assignee ? (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-lb-2xs font-bold text-rose-700">
        <UserRound size={10} /> A nombre de {root.assignee.name || 'alguien del equipo'}
      </span>
    ) : null
  }
  if (!team.length) return null
  return (
    <label className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-lb-2xs font-bold ${root.assignee ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-500'}`}>
      <UserRound size={10} aria-hidden />
      <span className="sr-only">Asignar el hilo a</span>
      <select
        value={root.assignee?.id || ''}
        disabled={busy}
        onChange={(event) => onAssign(event.target.value || null)}
        className="max-w-[150px] cursor-pointer truncate bg-transparent font-bold outline-none"
      >
        <option value="">Sin asignar</option>
        {team.map((member) => <option key={member.userId} value={member.userId}>{member.displayName}</option>)}
      </select>
    </label>
  )
}

/**
 * Campo de comentario que ayuda a mencionar: al escribir «@» ofrece al
 * equipo, y al elegir a alguien deja su nombre completo. El servidor reconoce
 * la mención por ese nombre y le avisa por correo.
 */
export function MentionField({ value, onChange, onSubmit, team, placeholder, multiline, rows = 2, disabled, className = '' }: {
  value: string
  onChange: (next: string) => void
  /** Enter en un campo de una línea; Ctrl/⌘ + Enter en uno de varias. */
  onSubmit?: () => void
  team: TeamMember[]
  placeholder?: string
  multiline?: boolean
  rows?: number
  disabled?: boolean
  className?: string
}) {
  const [closed, setClosed] = useState('')
  // Lo que se va escribiendo tras la última «@», si todavía no se cerró con un nombre.
  const query = useMemo(() => {
    const match = /(?:^|\s)@([^\s@]{0,24})$/.exec(value)
    return match ? match[1].toLowerCase() : null
  }, [value])
  const options = query === null || closed === value
    ? []
    : team.filter((member) => member.displayName.toLowerCase().includes(query)).slice(0, 6)

  const pick = (member: TeamMember) => {
    onChange(value.replace(/@([^\s@]{0,24})$/, `@${member.displayName} `))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (options.length && (event.key === 'Enter' || event.key === 'Tab')) { event.preventDefault(); pick(options[0]); return }
    if (options.length && event.key === 'Escape') { event.stopPropagation(); setClosed(value); return }
    if (event.key === 'Enter' && onSubmit && (multiline ? event.metaKey || event.ctrlKey : true)) { event.preventDefault(); onSubmit() }
  }
  const shared = {
    value,
    disabled,
    placeholder,
    onKeyDown,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    className,
    'aria-autocomplete': 'list' as const,
  }

  return (
    <div className="relative min-w-0 flex-1">
      {multiline ? <textarea rows={rows} {...shared} /> : <input {...shared} />}
      {options.length > 0 && (
        <ul role="listbox" aria-label="Mencionar a" className="absolute bottom-full left-0 z-20 mb-1 w-64 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {options.map((member, index) => (
            <li key={member.userId} role="option" aria-selected={index === 0}>
              <button
                type="button"
                onMouseDown={(event) => { event.preventDefault(); pick(member) }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-lb-sm hover:bg-slate-50 ${index === 0 ? 'bg-slate-50' : ''}`}
              >
                <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{member.displayName}</span>
                <span className="shrink-0 text-lb-2xs text-slate-500">{LB_ROLE_LABEL[member.role]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
