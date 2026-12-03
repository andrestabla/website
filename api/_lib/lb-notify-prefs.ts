/**
 * Learning Builder · qué avisos por correo apagó cada persona.
 *
 * Una fila por persona en «LbNotifyPref» con la lista de avisos apagados. Se
 * consulta con SQL directo y todo fallo se lee como «sin preferencias»: si la
 * tabla aún no existe o la consulta falla, se envía todo, como antes. Un aviso
 * de más es mejor que uno perdido.
 */
import { prisma } from './prisma.js'
import { isNotifyKind, type LbNotifyKind } from '../../src/learning/lib/notify.js'

const listOf = (value: unknown): LbNotifyKind[] => {
  let raw = value
  if (typeof raw === 'string') { try { raw = JSON.parse(raw) } catch { raw = [] } }
  return Array.isArray(raw) ? [...new Set(raw.filter(isNotifyKind))] : []
}

/** De estas personas, quiénes apagaron este aviso. */
export async function mutedFor(userIds: string[], kind: LbNotifyKind): Promise<Set<string>> {
  const ids = [...new Set(userIds.filter(Boolean))]
  if (!ids.length) return new Set()
  try {
    const rows: Array<{ userId: string; off: unknown }> = await (prisma as any).$queryRaw`
      SELECT "userId", "off" FROM "LbNotifyPref" WHERE "userId" = ANY(${ids}::text[])`
    return new Set(rows.filter((row) => listOf(row.off).includes(kind)).map((row) => row.userId))
  } catch {
    return new Set()
  }
}

/** Lo que apagó una persona. `ready` dice si la tabla existe y se puede guardar. */
export async function notifyPrefsOf(userId: string): Promise<{ off: LbNotifyKind[]; ready: boolean }> {
  try {
    const rows: Array<{ off: unknown }> = await (prisma as any).$queryRaw`
      SELECT "off" FROM "LbNotifyPref" WHERE "userId" = ${userId}`
    return { off: listOf(rows[0]?.off), ready: true }
  } catch {
    return { off: [], ready: false }
  }
}

export async function saveNotifyPrefs(userId: string, off: unknown): Promise<{ off: LbNotifyKind[]; ready: boolean }> {
  const clean = listOf(off)
  try {
    await (prisma as any).$executeRaw`
      INSERT INTO "LbNotifyPref" ("userId", "off", "updatedAt")
      VALUES (${userId}, ${JSON.stringify(clean)}::jsonb, CURRENT_TIMESTAMP)
      ON CONFLICT ("userId") DO UPDATE SET "off" = EXCLUDED."off", "updatedAt" = CURRENT_TIMESTAMP`
    return { off: clean, ready: true }
  } catch {
    return { off: [], ready: false }
  }
}
