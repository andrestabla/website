/**
 * Learning Builder — los avisos por correo que cada quien puede apagar.
 * Lo comparten el servidor (que filtra los envíos) y la pantalla de preferencias.
 */
export const LB_NOTIFY_KINDS = ['review', 'comment', 'reply', 'mention', 'assigned', 'verdict'] as const
export type LbNotifyKind = (typeof LB_NOTIFY_KINDS)[number]

export const LB_NOTIFY_LABEL: Record<LbNotifyKind, { title: string; detail: string }> = {
  review: { title: 'Etapa lista para revisar', detail: 'Cuando alguien pone en revisión una etapa que te toca aprobar o auditar.' },
  comment: { title: 'Comentario nuevo', detail: 'Cuando comentan una etapa que escribes.' },
  reply: { title: 'Respuesta en un hilo', detail: 'Cuando responden en un hilo en el que participas.' },
  mention: { title: 'Mención', detail: 'Cuando te mencionan por tu nombre en un comentario.' },
  assigned: { title: 'Comentario asignado', detail: 'Cuando te asignan un comentario para que lo atiendas.' },
  verdict: { title: 'Revisión terminada', detail: 'Cuando aprueban o piden ajustes en una etapa tuya o de tu workspace.' },
}

export const isNotifyKind = (value: unknown): value is LbNotifyKind =>
  typeof value === 'string' && (LB_NOTIFY_KINDS as readonly string[]).includes(value)
