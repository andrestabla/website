import { GoogleGenerativeAI } from '@google/generative-ai'
import { prisma } from './prisma.js'
import { INTEGRATIONS_SNAPSHOT_ID, applyServerEnv, defaultIntegrations, sanitizeIntegrations } from './integrations.js'
import { generateJsonWithClaude, researchWithClaude, type ClaudeConfig } from './ai-anthropic.js'

/**
 * 'auto' conserva el orden de siempre (OpenAI, Gemini y Claude al final) para no
 * cambiarle el proveedor a lo que ya funciona. 'claude-first' pone a Claude
 * delante y deja a los otros de respaldo: es lo que usa el Learning Builder.
 */
export type AIProvider = 'gemini' | 'openai' | 'anthropic' | 'auto' | 'claude-first'
type ProviderName = 'openai' | 'gemini' | 'anthropic'

type AiIntegrations = ReturnType<typeof sanitizeIntegrations>

function extractJson(text: string): string {
  const cleaned = String(text || '').replace(/```json|```/gi, '').trim()
  const startObj = cleaned.indexOf('{')
  const endObj = cleaned.lastIndexOf('}')
  if (startObj !== -1 && endObj !== -1 && endObj > startObj) return cleaned.slice(startObj, endObj + 1)
  const startArr = cleaned.indexOf('[')
  const endArr = cleaned.lastIndexOf(']')
  if (startArr !== -1 && endArr !== -1 && endArr > startArr) return cleaned.slice(startArr, endArr + 1)
  return cleaned
}

async function getServerIntegrations(): Promise<AiIntegrations> {
  try {
    const snapshot = await prisma.cmsSnapshot.findUnique({ where: { id: INTEGRATIONS_SNAPSHOT_ID } })
    return applyServerEnv(sanitizeIntegrations(snapshot?.data))
  } catch (error) {
    console.error('ai integrations snapshot unavailable, falling back to server env only', error)
    return applyServerEnv(sanitizeIntegrations(defaultIntegrations))
  }
}

function getProviderOrder(provider: AIProvider, integrations: AiIntegrations): ProviderName[] {
  const ready: Record<ProviderName, boolean> = {
    openai: integrations.openai.enabled && !!integrations.openai.config.apiKey,
    gemini: integrations.gemini.enabled && !!integrations.gemini.config.apiKey,
    anthropic: integrations.anthropic.enabled && !!integrations.anthropic.config.apiKey,
  }
  if (provider === 'openai' || provider === 'gemini' || provider === 'anthropic') return ready[provider] ? [provider] : []
  const order: ProviderName[] = provider === 'claude-first' ? ['anthropic', 'openai', 'gemini'] : ['openai', 'gemini', 'anthropic']
  return order.filter((name) => ready[name])
}

function claudeConfig(integrations: AiIntegrations): ClaudeConfig {
  const config = integrations.anthropic.config
  return { apiKey: config.apiKey, model: config.model, effort: config.effort }
}

/** Los gpt-5/o-series usan max_completion_tokens y no aceptan temperature explícita. */
function openAiTokenParams(model: string, temperature: number, maxTokens: number) {
  if (/^(gpt-5|o\d)/.test(model)) {
    return { max_completion_tokens: maxTokens }
  }
  return { temperature, max_tokens: maxTokens }
}

async function generateJsonWithOpenAI({
  prompt,
  integrations,
  temperature,
  maxTokens,
  modelOverride,
  ownAccount = false,
}: {
  prompt: string
  integrations: AiIntegrations
  temperature: number
  maxTokens: number
  modelOverride?: string
  /** La clave es de un cliente: no se le añade la organización de la plataforma. */
  ownAccount?: boolean
}) {
  const apiKey = integrations.openai.config.apiKey
  const model = modelOverride || integrations.openai.config.model || process.env.OPENAI_MODEL || 'gpt-4o'
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  }
  const orgId = integrations.openai.config.orgId || (ownAccount ? '' : process.env.OPENAI_ORG_ID) || ''
  if (orgId) {
    headers['OpenAI-Organization'] = orgId
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      ...openAiTokenParams(model, temperature, maxTokens),
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'You are a strict JSON generator. Return only valid JSON with no markdown.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  })
  const json = (await response.json().catch(() => null)) as any
  if (!response.ok) {
    throw new Error(json?.error?.message || `OpenAI request failed (${response.status})`)
  }
  const content = String(json?.choices?.[0]?.message?.content || '')
  return JSON.parse(extractJson(content))
}

async function generateJsonWithGemini({
  prompt,
  integrations,
  temperature,
}: {
  prompt: string
  integrations: AiIntegrations
  temperature: number
}) {
  const apiKey = integrations.gemini.config.apiKey
  const modelName = integrations.gemini.config.model || process.env.GEMINI_MODEL || 'gemini-2.0-flash'
  const ai = new GoogleGenerativeAI(apiKey)
  const model = ai.getGenerativeModel({
    model: modelName,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature,
    },
  })
  const result = await model.generateContent(prompt)
  const response = await result.response
  return JSON.parse(extractJson(response.text()))
}

type ChatMessage = { role: 'user' | 'assistant'; content: string }

async function generateChatWithOpenAI({
  system,
  messages,
  integrations,
  temperature,
  maxTokens,
  modelOverride,
}: {
  system: string
  messages: ChatMessage[]
  integrations: AiIntegrations
  temperature: number
  maxTokens: number
  modelOverride?: string
}) {
  const apiKey = integrations.openai.config.apiKey
  const model = modelOverride || integrations.openai.config.model || process.env.OPENAI_MODEL || 'gpt-4o'
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  }
  const orgId = integrations.openai.config.orgId || process.env.OPENAI_ORG_ID || ''
  if (orgId) headers['OpenAI-Organization'] = orgId

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      ...openAiTokenParams(model, temperature, maxTokens),
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  })
  const json = (await response.json().catch(() => null)) as any
  if (!response.ok) {
    throw new Error(json?.error?.message || `OpenAI request failed (${response.status})`)
  }
  return String(json?.choices?.[0]?.message?.content || '').trim()
}

async function generateChatWithGemini({
  system,
  messages,
  integrations,
  temperature,
}: {
  system: string
  messages: ChatMessage[]
  integrations: AiIntegrations
  temperature: number
}) {
  const apiKey = integrations.gemini.config.apiKey
  const modelName = integrations.gemini.config.model || process.env.GEMINI_MODEL || 'gemini-2.0-flash'
  const ai = new GoogleGenerativeAI(apiKey)
  const model = ai.getGenerativeModel({
    model: modelName,
    systemInstruction: system,
    generationConfig: { temperature },
  })
  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }))
  const result = await model.generateContent({ contents } as any)
  const response = await result.response
  return String(response.text() || '').trim()
}

export async function generateChatWithAI({
  system,
  messages,
  provider = 'auto',
  temperature = 0.4,
  maxTokens = 700,
  model,
}: {
  system: string
  messages: ChatMessage[]
  provider?: AIProvider
  temperature?: number
  maxTokens?: number
  model?: string
}): Promise<{ providerUsed: 'openai' | 'gemini'; text: string }> {
  const integrations = await getServerIntegrations()
  // El chat libre sigue en OpenAI y Gemini; Claude entra por las respuestas JSON.
  const order = getProviderOrder(provider, integrations).filter((name): name is 'openai' | 'gemini' => name !== 'anthropic')
  if (order.length === 0) {
    throw new Error('No AI provider configured (OpenAI/Gemini)')
  }

  let lastError: unknown = null
  for (const selected of order) {
    try {
      if (selected === 'openai') {
        const text = await generateChatWithOpenAI({ system, messages, integrations, temperature, maxTokens, modelOverride: model })
        return { providerUsed: 'openai', text }
      }
      const text = await generateChatWithGemini({ system, messages, integrations, temperature })
      return { providerUsed: 'gemini', text }
    } catch (error) {
      lastError = error
    }
  }

  throw new Error(lastError instanceof Error ? lastError.message : 'AI chat failed')
}

export async function getAiAvailability() {
  const integrations = await getServerIntegrations()
  return {
    openai: integrations.openai.enabled && !!integrations.openai.config.apiKey,
    gemini: integrations.gemini.enabled && !!integrations.gemini.config.apiKey,
    anthropic: integrations.anthropic.enabled && !!integrations.anthropic.config.apiKey,
  }
}

export async function generateJsonWithAI({
  prompt,
  provider = 'auto',
  temperature = 0.3,
  maxTokens = 1200,
  model,
  schema,
  ownOpenAI,
}: {
  prompt: string
  provider?: AIProvider
  temperature?: number
  maxTokens?: number
  /** Override de modelo OpenAI para esta llamada (p. ej. el Cotizador usa gpt-5.5). */
  model?: string
  /** JSON Schema de la respuesta; Claude lo usa como salida estructurada. */
  schema?: Record<string, unknown>
  /** La cuenta de OpenAI de un cliente: se usa esa y ninguna otra, sin respaldo en las de la plataforma. */
  ownOpenAI?: { apiKey: string; model?: string; orgId?: string }
}): Promise<{ providerUsed: ProviderName; data: any }> {
  const integrations = await getServerIntegrations()
  if (ownOpenAI) {
    const own = { ...integrations, openai: { ...integrations.openai, enabled: true, config: { ...integrations.openai.config, apiKey: ownOpenAI.apiKey, orgId: ownOpenAI.orgId || '' } } }
    const data = await generateJsonWithOpenAI({ prompt, integrations: own, temperature, maxTokens, modelOverride: ownOpenAI.model || 'gpt-4o', ownAccount: true })
    return { providerUsed: 'openai', data }
  }
  const order = getProviderOrder(provider, integrations)
  if (order.length === 0) {
    throw new Error('No AI provider configured (OpenAI/Gemini/Claude)')
  }

  let lastError: unknown = null
  for (const selected of order) {
    try {
      if (selected === 'anthropic') {
        // El override de modelo es de OpenAI: Claude usa el suyo.
        const data = await generateJsonWithClaude({ prompt, config: claudeConfig(integrations), maxTokens: Math.max(maxTokens, 4000), schema })
        return { providerUsed: 'anthropic', data }
      }
      if (selected === 'openai') {
        const data = await generateJsonWithOpenAI({ prompt, integrations, temperature, maxTokens, modelOverride: model })
        return { providerUsed: 'openai', data }
      }
      const data = await generateJsonWithGemini({ prompt, integrations, temperature })
      return { providerUsed: 'gemini', data }
    } catch (error) {
      lastError = error
    }
  }

  throw new Error(lastError instanceof Error ? lastError.message : 'AI generation failed')
}

/**
 * Investigar en la web y responder con fuentes. Solo Claude lo hace aquí: sin
 * Claude configurado, se dice en vez de inventar sin buscar.
 */
export async function researchWithAI(args: Omit<Parameters<typeof researchWithClaude>[0], 'config'>) {
  const integrations = await getServerIntegrations()
  if (!(integrations.anthropic.enabled && integrations.anthropic.config.apiKey)) {
    throw new Error('La búsqueda web necesita Claude: configúralo en Integraciones o con ANTHROPIC_API_KEY')
  }
  return researchWithClaude({ ...args, config: claudeConfig(integrations) })
}
