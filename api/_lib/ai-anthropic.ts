/**
 * IA · Claude (Anthropic) como proveedor del servidor.
 *
 * Va aparte de ai.ts para que el código de cada proveedor no se mezcle: ai.ts
 * decide a quién llamar y este módulo sabe hablar con Claude por el SDK
 * oficial. Dos trabajos:
 *
 *  - generateJsonWithClaude: una respuesta JSON a partir de un prompt, como los
 *    demás proveedores. Si quien llama da un JSON Schema, se pide como salida
 *    estructurada y llega validada; si no, se extrae del texto.
 *  - researchWithClaude: lo mismo, pero con búsqueda web y las fuentes que
 *    consultó. Es lo que usarán la Escritura y el Guion (fase 3).
 *
 * Se transmite siempre por streaming (las respuestas largas no chocan con el
 * tiempo de espera HTTP) y con la red de seguridad del servidor: si el modelo
 * declina una petición por política, el API la reintenta en otro modelo dentro
 * de la misma llamada.
 */
import Anthropic from '@anthropic-ai/sdk'

/** El modelo por omisión. Se puede cambiar en Integraciones o con ANTHROPIC_MODEL. */
export const CLAUDE_DEFAULT_MODEL = 'claude-opus-5-5'

export type ClaudeEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export type ClaudeConfig = {
  apiKey: string
  model?: string
  effort?: ClaudeEffort
}

/** Una fuente que Claude consultó en la web para responder. */
export type ClaudeSource = { url: string; title: string }

const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

function clientFor(config: ClaudeConfig) {
  return new Anthropic({ apiKey: config.apiKey, maxRetries: 2 })
}

function extractJson(text: string): string {
  const cleaned = String(text || '').replace(/```json|```/gi, '').trim()
  const startObj = cleaned.indexOf('{')
  const endObj = cleaned.lastIndexOf('}')
  if (startObj !== -1 && endObj > startObj) return cleaned.slice(startObj, endObj + 1)
  const startArr = cleaned.indexOf('[')
  const endArr = cleaned.lastIndexOf(']')
  if (startArr !== -1 && endArr > startArr) return cleaned.slice(startArr, endArr + 1)
  return cleaned
}

function textOf(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim()
}

/** Un rechazo de toda la cadena (el modelo y su respaldo) es un error que se puede explicar. */
function assertAnswered(message: Anthropic.Beta.BetaMessage) {
  if (message.stop_reason === 'refusal') {
    const category = message.stop_details?.category
    throw new Error(`Claude declinó responder esta petición${category ? ` (${category})` : ''}. Reformúlala o usa otro proveedor.`)
  }
  if (message.stop_reason === 'max_tokens') {
    throw new Error('La respuesta de Claude se cortó por longitud. Pide algo más acotado o sube el límite de tokens.')
  }
}

export async function generateJsonWithClaude({
  prompt,
  system,
  config,
  maxTokens = 16_000,
  schema,
}: {
  prompt: string
  system?: string
  config: ClaudeConfig
  maxTokens?: number
  /** JSON Schema de la respuesta: con él, la salida llega estructurada y validada. */
  schema?: Record<string, unknown>
}): Promise<any> {
  const stream = clientFor(config).beta.messages.stream({
    model: config.model || CLAUDE_DEFAULT_MODEL,
    max_tokens: maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
    output_config: {
      effort: config.effort || 'medium',
      ...(schema ? { format: { type: 'json_schema', schema } } : {}),
    },
    ...(system ? { system } : {}),
    messages: [{ role: 'user', content: prompt }],
  })
  const message = await stream.finalMessage()
  assertAnswered(message)
  const text = textOf(message)
  try {
    return JSON.parse(schema ? text : extractJson(text))
  } catch {
    throw new Error('Claude no devolvió un JSON válido. Reintenta.')
  }
}

/**
 * Investiga en la web y responde. Devuelve el texto (o el JSON, si se pide) y
 * las fuentes consultadas, para citarlas. Un turno largo de búsqueda puede
 * pausarse (`pause_turn`): se reenvía tal cual hasta que termine.
 */
export async function researchWithClaude({
  prompt,
  system,
  config,
  maxTokens = 32_000,
  maxSearches = 6,
  allowedDomains,
  json = false,
}: {
  prompt: string
  system?: string
  config: ClaudeConfig
  maxTokens?: number
  maxSearches?: number
  allowedDomains?: string[]
  json?: boolean
}): Promise<{ text: string; data: any; sources: ClaudeSource[] }> {
  const client = clientFor(config)
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: prompt }]
  const sources = new Map<string, ClaudeSource>()
  let last: Anthropic.Beta.BetaMessage | null = null

  for (let round = 0; round < 4; round++) {
    const stream = client.beta.messages.stream({
      model: config.model || CLAUDE_DEFAULT_MODEL,
      max_tokens: maxTokens,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort: config.effort || 'medium' },
      ...(system ? { system } : {}),
      tools: [{
        type: 'web_search_20260209',
        name: 'web_search',
        max_uses: maxSearches,
        ...(allowedDomains?.length ? { allowed_domains: allowedDomains } : {}),
      }],
      messages,
    })
    last = await stream.finalMessage()

    for (const block of last.content) {
      // Un error de la búsqueda llega como objeto, no como lista: se ignora.
      if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        for (const result of block.content) {
          if (result.type === 'web_search_result' && !sources.has(result.url)) {
            sources.set(result.url, { url: result.url, title: result.title || result.url })
          }
        }
      }
    }

    if (last.stop_reason !== 'pause_turn') break
    messages.push({ role: 'assistant', content: last.content })
  }

  if (!last) throw new Error('Claude no respondió')
  assertAnswered(last)
  const text = textOf(last)
  let data: any = null
  if (json) {
    try { data = JSON.parse(extractJson(text)) } catch { throw new Error('Claude no devolvió un JSON válido. Reintenta.') }
  }
  return { text, data, sources: [...sources.values()] }
}
