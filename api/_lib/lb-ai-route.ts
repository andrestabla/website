/**
 * Learning Builder · quién atiende cada petición de IA.
 *
 * La regla es una y vive aquí: si el workspace declaró su clave, se usa la
 * suya y se carga a su cuenta; si no, la atiende Claude desde la Mac (la cola
 * de lb-ai-queue.ts). Nunca se gasta en silencio la cuenta de la plataforma:
 * con la Mac apagada se dice, y quien pide decide si espera o pone su clave.
 */
import { generateJsonWithAI } from './ai.js'
import { localWorkerOnline } from './lb-ai-queue.js'
import { resolveCredential } from './lb-integrations.js'

export type OwnAi = { apiKey: string; model?: string; orgId?: string }
export type AiRoute = { via: 'claude' } | { via: 'own'; key: OwnAi }

/** Nadie puede atender ahora: no es un fallo del servidor, es algo que se explica. */
export class AiOfflineError extends Error {
  readonly status = 409
  constructor() {
    super('Claude no está en línea en este momento: la Mac que atiende las peticiones de IA está apagada o sin conexión. Vuelve a intentarlo cuando esté encendida, o configura una clave propia en Integraciones.')
  }
}

export async function aiRoute(workspace: { integrations?: unknown } | null | undefined): Promise<AiRoute> {
  const own = await resolveCredential(workspace ?? {}, 'openai')
  if (own?.values.apiKey) return { via: 'own', key: { apiKey: own.values.apiKey, model: own.values.model, orgId: own.values.orgId } }
  if (await localWorkerOnline()) return { via: 'claude' }
  throw new AiOfflineError()
}

/** Una respuesta JSON con la clave del propio workspace. */
export function ownJson(key: OwnAi, prompt: string, maxTokens: number, temperature = 0.3) {
  return generateJsonWithAI({ prompt, temperature, maxTokens, ownOpenAI: key })
}
