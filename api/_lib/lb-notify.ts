/**
 * Learning Builder · avisos por correo.
 *
 * El flujo de un recurso pasa de mano en mano: quien escribe pide revisión,
 * alguien comenta, quien escribe responde. Sin aviso, cada uno tenía que
 * entrar a mirar si había algo para él. Aquí se avisa de dos cosas y nada más:
 *
 *   · que una etapa se puso en revisión → a quien la aprueba y a quien audita;
 *   · que alguien comentó → a quien escribe esa etapa; y si es una respuesta,
 *     a quien abrió el hilo y a quienes ya participaban en él, incluido el
 *     revisor externo, que recibe el enlace por el que entró.
 *
 * Tres reglas que evitan que el aviso estorbe:
 *
 *   · nunca se avisa a quien hizo la acción;
 *   · una ráfaga cuenta una vez: si la misma persona ya comentó este recurso
 *     en el último cuarto de hora, no se manda otro correo;
 *   · un aviso jamás tumba ni frena la acción: si el correo falla o tarda, la
 *     petición responde igual. Por eso todo va envuelto y con plazo.
 *
 * A un revisor externo solo se le escribe a la dirección que él mismo dejó al
 * identificarse, y solo cuando el equipo le responde.
 */
import { sendEmail } from './email.js'
import { generateStyledEmail } from './email-templates.js'
import { lbComments, lbMembers, usersByIds } from './lb-store.js'
import { LB_ROLE_LABEL, LB_STAGE_WRITERS, normalizeRole, type LbFlowStage, type LbRole } from '../../src/learning/lib/roles.js'
import { LB_STAGE_ROW, LB_STAGE_SPECS, stageOfAnchor, type LbStageKey } from '../../src/learning/lib/stages.js'
import { prisma } from './prisma.js'
import { mutedFor } from './lb-notify-prefs.js'
import type { LbNotifyKind } from '../../src/learning/lib/notify.js'

type VercelRequest = any

const BURST_MS = 15 * 60 * 1000
const MAX_RECIPIENTS = 15
const DEADLINE_MS = 7000

const esc = (value: unknown) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const excerpt = (value: unknown, max = 320) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** El origen público del sitio, para que los enlaces del correo abran donde se trabaja. */
export function originOf(req: VercelRequest): string {
  const configured = process.env.PUBLIC_SITE_ORIGIN || ''
  if (configured) return configured.replace(/\/$/, '')
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'www.algoritmot.com')
  const proto = String(req.headers?.['x-forwarded-proto'] || 'https')
  return `${proto}://${host}`
}

type Member = { userId: string; role: LbRole; email: string; name: string }

async function membersOf(workspaceId: string): Promise<Member[]> {
  const rows: any[] = await lbMembers().findMany({ where: { workspaceId } })
  const users = await usersByIds(rows.map((row) => row.userId))
  const out: Member[] = []
  for (const row of rows) {
    const role = normalizeRole(row.role)
    const user = users.get(row.userId)
    const email = String(user?.email || '').trim().toLowerCase()
    if (!role || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) continue
    out.push({ userId: row.userId, role, email, name: user?.displayName || user?.username || '' })
  }
  return out
}

/** Quita a quienes apagaron este aviso en sus preferencias. */
async function wanting(members: Member[], kind: LbNotifyKind): Promise<Member[]> {
  if (!members.length) return members
  const muted = await mutedFor(members.map((member) => member.userId), kind)
  return muted.size ? members.filter((member) => !muted.has(member.userId)) : members
}

const HOW_TO_MUTE = ' Puedes apagar este aviso en Learning Builder: campana de novedades → «Avisos por correo».'

function builderUrl(origin: string, workspace: { code: string }, resource: { code: string }): string {
  return `${origin}/ecosistema/learning/${encodeURIComponent(workspace.code)}/${encodeURIComponent(resource.code)}`
}

function letter(options: { title: string; lead: string; quote?: string; who?: string; url: string; cta: string; foot: string }): string {
  return generateStyledEmail({
    title: options.title,
    preheader: options.lead,
    contentHtml: `
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">${options.lead}</p>
      ${options.quote ? `<blockquote style="margin:0 0 20px;padding:12px 16px;border-left:3px solid #6366f1;background:#f8fafc;font-size:14px;line-height:1.6;color:#475569;">
        ${options.who ? `<div style="font-weight:700;color:#0f172a;margin-bottom:4px;">${esc(options.who)}</div>` : ''}${esc(options.quote)}</blockquote>` : ''}
      <p style="margin:0 0 20px;"><a href="${esc(options.url)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 20px;border-radius:8px;">${esc(options.cta)}</a></p>
      <p style="margin:0;font-size:12px;line-height:1.5;color:#94a3b8;">${options.foot}</p>`,
  })
}

/** Manda los correos sin dejar que un fallo o una espera lleguen a quien llamó. */
async function deliver(messages: Array<{ to: string; subject: string; html: string }>): Promise<void> {
  const unique = [...new Map(messages.map((message) => [message.to, message])).values()].slice(0, MAX_RECIPIENTS)
  if (!unique.length) return
  // Para probar sin escribirle a nadie: se dice a quién se avisaría y con qué asunto.
  if (process.env.LB_NOTIFY_DRY) {
    for (const message of unique) console.info(`[lb-notify · simulado] ${message.to.replace(/^(.).*(@.*)$/, '$1…$2')} · ${message.subject}`)
    return
  }
  try {
    await Promise.race([
      Promise.allSettled(unique.map((message) => sendEmail(message))),
      new Promise((resolve) => setTimeout(resolve, DEADLINE_MS)),
    ])
  } catch (error) {
    console.error('[lb-notify] no se pudo avisar', error)
  }
}

/** Una etapa pasó a «en revisión»: se avisa a quien la aprueba y a quien audita. */
export async function notifyReviewRequested(options: {
  origin: string
  resource: { id: string; code: string; title: string; workspaceId: string }
  workspace: { code: string; name: string }
  stage: LbStageKey
  actor: { userId: string; name: string }
}): Promise<void> {
  try {
    const { origin, resource, workspace, stage, actor } = options
    const label = LB_STAGE_SPECS[stage].label
    const recipients = await wanting((await membersOf(resource.workspaceId))
      .filter((member) => member.userId !== actor.userId && (member.role === 'MANAGER' || member.role === 'AUDITOR')), 'review')
    const url = builderUrl(origin, workspace, resource)
    await deliver(recipients.map((member) => ({
      to: member.email,
      subject: `Para revisar: ${label} de «${resource.title}»`,
      html: letter({
        title: 'Hay una etapa lista para revisar',
        lead: `<b>${esc(actor.name)}</b> puso en revisión la etapa <b>${esc(label)}</b> del recurso <b>«${esc(resource.title)}»</b>, en ${esc(workspace.name)}.${
          member.role === 'MANAGER' ? ' Como gestor, puedes comentarla y aprobarla para que el flujo siga.' : ' Puedes leerla y comentarla.'}`,
        url,
        cta: 'Abrir el recurso',
        foot: `Recibes este aviso porque eres ${esc(LB_ROLE_LABEL[member.role].toLowerCase())} en el workspace ${esc(workspace.name)} de Learning Builder.${HOW_TO_MUTE}`,
      }),
    })))
  } catch (error) {
    console.error('[lb-notify] revisión', error)
  }
}

/** Alguien comentó o respondió. `comment` es la fila recién creada. */
export async function notifyComment(options: {
  origin: string
  resource: { id: string; code: string; title: string; workspaceId: string; reviewEnabled?: boolean; reviewToken?: string | null }
  workspace: { code: string; name: string }
  comment: { id: string; anchor: string; parentId: string | null; body: string; authorId: string | null; guestEmail: string | null }
  /** Quién escribe: un miembro (userId) o un revisor externo (solo nombre). */
  actor: { userId?: string; name: string; org?: string }
}): Promise<void> {
  try {
    const { origin, resource, workspace, comment, actor } = options
    const docStage = stageOfAnchor(comment.anchor)
    const stage: LbStageKey = docStage === 'TEXTO' ? 'texto' : docStage === 'GUION' ? 'guion' : 'producido'
    const label = LB_STAGE_SPECS[stage].label
    const sameAuthor = comment.authorId ? { authorId: comment.authorId } : { authorId: null, guestEmail: comment.guestEmail }

    // Una ráfaga cuenta una vez: en un hilo, por hilo; fuera de él, por recurso.
    const earlier = await lbComments().count({
      where: {
        resourceId: resource.id,
        id: { not: comment.id },
        ...sameAuthor,
        ...(comment.parentId ? { parentId: comment.parentId } : { parentId: null }),
        createdAt: { gt: new Date(Date.now() - BURST_MS) },
      },
    })
    if (earlier > 0) return

    const members = await wanting(await membersOf(resource.workspaceId), comment.parentId ? 'reply' : 'comment')
    const writers = members.filter((member) => LB_STAGE_WRITERS[stage as LbFlowStage].includes(member.role))
    const url = builderUrl(origin, workspace, resource)
    const who = actor.org ? `${actor.name} · ${actor.org}` : actor.name
    const messages: Array<{ to: string; subject: string; html: string }> = []
    const toMember = (member: Member, lead: string, subject: string) => {
      if (member.userId === actor.userId) return
      messages.push({
        to: member.email,
        subject,
        html: letter({
          title: comment.parentId ? 'Respondieron en un hilo' : 'Hay un comentario nuevo',
          lead,
          quote: excerpt(comment.body),
          who,
          url,
          cta: 'Ver el comentario',
          foot: `Recibes este aviso porque eres ${esc(LB_ROLE_LABEL[member.role].toLowerCase())} en el workspace ${esc(workspace.name)} de Learning Builder. Los comentarios seguidos de una misma persona se avisan una sola vez.${HOW_TO_MUTE}`,
        }),
      })
    }

    if (!comment.parentId) {
      for (const member of writers) {
        toMember(
          member,
          `<b>${esc(actor.name)}</b> comentó la etapa <b>${esc(label)}</b> del recurso <b>«${esc(resource.title)}»</b>.`,
          `Comentario en ${label} de «${resource.title}»`
        )
      }
      await deliver(messages)
      return
    }

    // Una respuesta: a quien abrió el hilo y a quienes ya hablaban en él.
    const thread: any[] = await lbComments().findMany({
      where: { OR: [{ id: comment.parentId }, { parentId: comment.parentId }] },
      select: { id: true, authorId: true, guestEmail: true, guestName: true, parentId: true },
    })
    const root = thread.find((row) => row.id === comment.parentId)
    const insiders = new Set<string>(thread.map((row) => row.authorId).filter(Boolean))
    const lead = `<b>${esc(actor.name)}</b> respondió en un hilo de la etapa <b>${esc(label)}</b> del recurso <b>«${esc(resource.title)}»</b>.`
    const subject = `Respuesta en ${label} de «${resource.title}»`
    const targets = members.filter((member) => insiders.has(member.userId))
    // Si en el hilo solo había revisores externos, la respuesta le interesa a quien escribe la etapa.
    for (const member of targets.length ? targets : writers) toMember(member, lead, subject)

    // El revisor externo que abrió el hilo se entera cuando le responde el equipo,
    // por el mismo enlace por el que entró, si sigue abierto.
    if (root && !root.authorId && root.guestEmail && actor.userId) {
      let token: string | null = null
      if (docStage) {
        const row = await (prisma as any).lbStage
          .findUnique({ where: { resourceId_stage: { resourceId: resource.id, stage: LB_STAGE_ROW[stage] } } })
          .catch(() => null)
        token = row?.published ? row.reviewToken : null
      } else {
        token = resource.reviewEnabled ? resource.reviewToken || null : null
      }
      if (token) {
        messages.push({
          to: String(root.guestEmail).toLowerCase(),
          subject: `Respondieron tu comentario sobre «${resource.title}»`,
          html: letter({
            title: 'Respondieron tu comentario',
            lead: `El equipo de <b>${esc(workspace.name)}</b> respondió un comentario que dejaste al revisar <b>«${esc(resource.title)}»</b>.`,
            quote: excerpt(comment.body),
            who: actor.name,
            url: `${origin}/revision/${encodeURIComponent(token)}`,
            cta: 'Ver la respuesta',
            foot: 'Recibes este correo porque dejaste esta dirección al identificarte en la revisión de este recurso. Solo se te escribe cuando el equipo responde a tus comentarios.',
          }),
        })
      }
    }
    await deliver(messages)
  } catch (error) {
    console.error('[lb-notify] comentario', error)
  }
}

/** Quiénes del equipo aparecen mencionados («@Nombre Apellido») en un texto. */
function mentionedIn(body: string, members: Member[]): Member[] {
  const text = body.toLowerCase()
  return members.filter((member) => member.name.trim().length >= 3 && text.includes(`@${member.name.trim().toLowerCase()}`))
}

/** Alguien mencionó a compañeros en un comentario: se les avisa aunque no escriban esa etapa. */
export async function notifyMentions(options: {
  origin: string
  resource: { id: string; code: string; title: string; workspaceId: string }
  workspace: { code: string; name: string }
  body: string
  actor: { userId?: string; name: string }
}): Promise<void> {
  try {
    const { origin, resource, workspace, body, actor } = options
    if (!body.includes('@')) return
    const url = builderUrl(origin, workspace, resource)
    const targets = await wanting(mentionedIn(body, await membersOf(resource.workspaceId)).filter((member) => member.userId !== actor.userId), 'mention')
    await deliver(targets.map((member) => ({
      to: member.email,
      subject: `${actor.name} te mencionó en «${resource.title}»`,
      html: letter({
        title: 'Te mencionaron en un comentario',
        lead: `<b>${esc(actor.name)}</b> te mencionó en un comentario del recurso <b>«${esc(resource.title)}»</b>, en ${esc(workspace.name)}.`,
        quote: excerpt(body),
        who: actor.name,
        url,
        cta: 'Ver el comentario',
        foot: `Recibes este aviso porque te mencionaron por tu nombre en el workspace ${esc(workspace.name)} de Learning Builder.${HOW_TO_MUTE}`,
      }),
    })))
  } catch (error) {
    console.error('[lb-notify] mención', error)
  }
}

/** Un hilo quedó asignado a alguien: es suyo hasta que lo dé por atendido. */
export async function notifyAssigned(options: {
  origin: string
  resource: { id: string; code: string; title: string; workspaceId: string }
  workspace: { code: string; name: string }
  assigneeId: string
  body: string
  actor: { userId?: string; name: string }
}): Promise<void> {
  try {
    const { origin, resource, workspace, assigneeId, body, actor } = options
    if (assigneeId === actor.userId) return
    const member = (await membersOf(resource.workspaceId)).find((row) => row.userId === assigneeId)
    if (!member || !(await wanting([member], 'assigned')).length) return
    await deliver([{
      to: member.email,
      subject: `Te asignaron un comentario en «${resource.title}»`,
      html: letter({
        title: 'Te asignaron un comentario',
        lead: `<b>${esc(actor.name)}</b> te asignó un comentario del recurso <b>«${esc(resource.title)}»</b>. Queda a tu nombre hasta que lo des por atendido.`,
        quote: excerpt(body),
        url: builderUrl(origin, workspace, resource),
        cta: 'Abrir el recurso',
        foot: `Recibes este aviso porque eres ${esc(LB_ROLE_LABEL[member.role].toLowerCase())} en el workspace ${esc(workspace.name)} de Learning Builder.${HOW_TO_MUTE}`,
      }),
    }])
  } catch (error) {
    console.error('[lb-notify] asignación', error)
  }
}

/** Quien revisaba dio por terminada su revisión: se avisa a quien escribe la etapa y al gestor. */
export async function notifyVerdict(options: {
  origin: string
  resource: { id: string; code: string; title: string; workspaceId: string }
  workspace: { code: string; name: string }
  stage: LbStageKey
  version: number | null
  verdict: 'APPROVED' | 'CHANGES'
  note: string
  actor: { userId?: string; name: string; org?: string }
}): Promise<void> {
  try {
    const { origin, resource, workspace, stage, version, verdict, note, actor } = options
    const label = LB_STAGE_SPECS[stage].label
    const what = verdict === 'APPROVED' ? 'la aprobó' : 'pidió ajustes'
    const who = actor.org ? `${actor.name} · ${actor.org}` : actor.name
    const recipients = await wanting((await membersOf(resource.workspaceId))
      .filter((member) => member.userId !== actor.userId && (member.role === 'MANAGER' || LB_STAGE_WRITERS[stage as LbFlowStage].includes(member.role))), 'verdict')
    const url = builderUrl(origin, workspace, resource)
    await deliver(recipients.map((member) => ({
      to: member.email,
      subject: `${verdict === 'APPROVED' ? 'Aprobado' : 'Con ajustes'}: ${label} de «${resource.title}»`,
      html: letter({
        title: verdict === 'APPROVED' ? 'Terminaron la revisión: aprobado' : 'Terminaron la revisión: con ajustes',
        lead: `<b>${esc(who)}</b> terminó de revisar la etapa <b>${esc(label)}</b>${version ? ` (V${version})` : ''} del recurso <b>«${esc(resource.title)}»</b> y ${what}.`,
        quote: note ? excerpt(note) : undefined,
        who: note ? actor.name : undefined,
        url,
        cta: 'Abrir el recurso',
        foot: `Recibes este aviso porque eres ${esc(LB_ROLE_LABEL[member.role].toLowerCase())} en el workspace ${esc(workspace.name)} de Learning Builder.${HOW_TO_MUTE}`,
      }),
    })))
  } catch (error) {
    console.error('[lb-notify] veredicto', error)
  }
}
