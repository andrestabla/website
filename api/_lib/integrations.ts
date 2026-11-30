type IntegrationStatus = 'configured' | 'unconfigured' | 'error' | 'testing'

type GeminiConfig = {
  apiKey: string
  model: string
  maxTokens: number
  temperature: number
}

type OpenAIConfig = {
  apiKey: string
  orgId: string
  model: string
  maxTokens: number
}

type AnthropicConfig = {
  apiKey: string
  model: string
  /** Profundidad de razonamiento de Claude: low · medium · high · xhigh · max. */
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
}

type SMTPConfig = {
  provider: string
  host: string
  port: string
  user: string
  password: string
  fromName: string
  fromEmail: string
  encryption: 'tls' | 'ssl' | 'none'
}

type R2Config = {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucketName: string
  publicUrl: string
  region: string
}

type TavilyConfig = {
  apiKey: string
  searchDepth: 'basic' | 'advanced'
  maxResults: number
}

export type IntegrationsState = {
  gemini: { enabled: boolean; status: IntegrationStatus; config: GeminiConfig }
  openai: { enabled: boolean; status: IntegrationStatus; config: OpenAIConfig }
  anthropic: { enabled: boolean; status: IntegrationStatus; config: AnthropicConfig }
  smtp: { enabled: boolean; status: IntegrationStatus; config: SMTPConfig }
  r2: { enabled: boolean; status: IntegrationStatus; config: R2Config }
  tavily: { enabled: boolean; status: IntegrationStatus; config: TavilyConfig }
  google_calendar: { enabled: boolean; status: IntegrationStatus; config: { clientId: string; clientSecret: string; refreshToken: string; calendarId: string; mandatoryGuests?: string } }
}

export const INTEGRATIONS_SNAPSHOT_ID = 'integrations'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

export const defaultIntegrations: IntegrationsState = {
  gemini: {
    enabled: false,
    status: 'unconfigured',
    config: { apiKey: '', model: 'gemini-2.0-flash', maxTokens: 8192, temperature: 0.2 },
  },
  openai: {
    enabled: false,
    status: 'unconfigured',
    config: { apiKey: '', orgId: '', model: 'gpt-4o', maxTokens: 4096 },
  },
  anthropic: {
    enabled: false,
    status: 'unconfigured',
    config: { apiKey: '', model: 'claude-opus-5-5', effort: 'medium' },
  },
  smtp: {
    enabled: false,
    status: 'unconfigured',
    config: { provider: 'aws-ses', host: '', port: '587', user: '', password: '', fromName: '', fromEmail: '', encryption: 'tls' },
  },
  r2: {
    enabled: false,
    status: 'unconfigured',
    config: { accountId: '', accessKeyId: '', secretAccessKey: '', bucketName: '', publicUrl: '', region: 'auto' },
  },
  tavily: {
    enabled: false,
    status: 'unconfigured',
    config: { apiKey: '', searchDepth: 'advanced', maxResults: 5 },
  },
  google_calendar: {
    enabled: false,
    status: 'unconfigured',
    config: { clientId: '', clientSecret: '', refreshToken: '', calendarId: '', mandatoryGuests: '' },
  },
}

export function isConfigured(state: IntegrationsState, key: keyof IntegrationsState): boolean {
  const cfg = state[key].config as Record<string, string>
  const required: Record<keyof IntegrationsState, string[]> = {
    gemini: ['apiKey'],
    openai: ['apiKey'],
    anthropic: ['apiKey'],
    smtp: ['host', 'user', 'password', 'fromEmail'],
    r2: ['accountId', 'accessKeyId', 'secretAccessKey', 'bucketName'],
    tavily: ['apiKey'],
    google_calendar: ['clientId', 'clientSecret', 'refreshToken'],
  }
  return required[key].every((f) => String(cfg[f] || '').trim() !== '')
}

export function sanitizeIntegrations(input: unknown): IntegrationsState {
  const base = clone(defaultIntegrations)
  if (!input || typeof input !== 'object') return base
  const raw = input as any
  const merged = {
    ...base,
    ...raw,
    gemini: { ...base.gemini, ...(raw.gemini || {}), config: { ...base.gemini.config, ...(raw.gemini?.config || {}) } },
    openai: { ...base.openai, ...(raw.openai || {}), config: { ...base.openai.config, ...(raw.openai?.config || {}) } },
    anthropic: { ...base.anthropic, ...(raw.anthropic || {}), config: { ...base.anthropic.config, ...(raw.anthropic?.config || {}) } },
    smtp: { ...base.smtp, ...(raw.smtp || {}), config: { ...base.smtp.config, ...(raw.smtp?.config || {}) } },
    r2: { ...base.r2, ...(raw.r2 || {}), config: { ...base.r2.config, ...(raw.r2?.config || {}) } },
    tavily: { ...base.tavily, ...(raw.tavily || {}), config: { ...base.tavily.config, ...(raw.tavily?.config || {}) } },
    google_calendar: { ...base.google_calendar, ...(raw.google_calendar || {}), config: { ...base.google_calendar.config, ...(raw.google_calendar?.config || {}) } },
  } as IntegrationsState

  for (const key of ['gemini', 'openai', 'anthropic', 'smtp', 'r2', 'tavily', 'google_calendar'] as const) {
    merged[key].status = isConfigured(merged, key) ? 'configured' : 'unconfigured'
    if (!isConfigured(merged, key)) merged[key].enabled = false
  }
  return merged
}

/** Un secreto enmascarado (p. ej. "sk-•••abc") jamás sirve como credencial. */
function scrubMaskedSecrets(state: IntegrationsState): IntegrationsState {
  const next = state
  const scrub = (value: string) => (value.includes('\u2022') ? '' : value)
  next.gemini.config.apiKey = scrub(next.gemini.config.apiKey)
  next.openai.config.apiKey = scrub(next.openai.config.apiKey)
  next.anthropic.config.apiKey = scrub(next.anthropic.config.apiKey)
  next.tavily.config.apiKey = scrub(next.tavily.config.apiKey)
  next.smtp.config.password = scrub(next.smtp.config.password)
  next.r2.config.secretAccessKey = scrub(next.r2.config.secretAccessKey)
  next.r2.config.accessKeyId = scrub(next.r2.config.accessKeyId)
  return next
}

export function applyServerEnv(state: IntegrationsState): IntegrationsState {
  const next = scrubMaskedSecrets(sanitizeIntegrations(state))

  const geminiApiKey = process.env.GEMINI_API_KEY || ''
  const geminiModel = process.env.GEMINI_MODEL || process.env.VITE_GEMINI_MODEL || ''
  if (geminiApiKey) {
    next.gemini.config.apiKey = geminiApiKey
    if (geminiModel) next.gemini.config.model = geminiModel
    next.gemini.enabled = true
    next.gemini.status = 'configured'
  }

  const openaiApiKey = process.env.OPENAI_API_KEY || ''
  const openaiModel = process.env.OPENAI_MODEL || ''
  if (openaiApiKey) {
    next.openai.config.apiKey = openaiApiKey
    if (openaiModel) next.openai.config.model = openaiModel
    next.openai.enabled = true
    next.openai.status = 'configured'
  }

  const anthropicApiKey = process.env.ANTHROPIC_API_KEY || ''
  const anthropicModel = process.env.ANTHROPIC_MODEL || ''
  if (anthropicApiKey) {
    next.anthropic.config.apiKey = anthropicApiKey
    if (anthropicModel) next.anthropic.config.model = anthropicModel
    next.anthropic.enabled = true
    next.anthropic.status = 'configured'
  }

  const tavilyApiKey = process.env.TAVILY_API_KEY || ''
  if (tavilyApiKey) {
    next.tavily.config.apiKey = tavilyApiKey
    next.tavily.enabled = true
    next.tavily.status = 'configured'
  }

  const smtpHost = process.env.SMTP_HOST || ''
  const smtpPort = process.env.SMTP_PORT || ''
  const smtpUser = process.env.SMTP_USER || ''
  const smtpPassword = process.env.SMTP_PASSWORD || ''
  const smtpFromEmail = process.env.SMTP_FROM_EMAIL || ''
  const smtpFromName = process.env.SMTP_FROM_NAME || ''
  const smtpEncryption = process.env.SMTP_ENCRYPTION || ''
  if (smtpHost || smtpUser || smtpPassword || smtpFromEmail) {
    if (smtpHost) next.smtp.config.host = smtpHost
    if (smtpPort) next.smtp.config.port = smtpPort
    if (smtpUser) next.smtp.config.user = smtpUser
    if (smtpPassword) next.smtp.config.password = smtpPassword
    if (smtpFromEmail) next.smtp.config.fromEmail = smtpFromEmail
    if (smtpFromName) next.smtp.config.fromName = smtpFromName
    if (smtpEncryption === 'tls' || smtpEncryption === 'ssl' || smtpEncryption === 'none') {
      next.smtp.config.encryption = smtpEncryption
    }
    if (isConfigured(next, 'smtp')) {
      next.smtp.enabled = true
      next.smtp.status = 'configured'
    }
  }

  const googleClientId = process.env.GOOGLE_CLIENT_ID || ''
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET || ''
  const googleRefreshToken = process.env.GOOGLE_REFRESH_TOKEN || ''
  const googleCalendarId = process.env.GOOGLE_CALENDAR_ID || ''
  if (googleClientId || googleClientSecret || googleRefreshToken) {
    if (googleClientId) next.google_calendar.config.clientId = googleClientId
    if (googleClientSecret) next.google_calendar.config.clientSecret = googleClientSecret
    if (googleRefreshToken) next.google_calendar.config.refreshToken = googleRefreshToken
    if (googleCalendarId) next.google_calendar.config.calendarId = googleCalendarId
    const googleMandatoryGuests = process.env.GOOGLE_MANDATORY_GUESTS || ''
    if (googleMandatoryGuests) next.google_calendar.config.mandatoryGuests = googleMandatoryGuests
    if (isConfigured(next, 'google_calendar')) {
      next.google_calendar.enabled = true
      next.google_calendar.status = 'configured'
    }
  }

  return next
}

export function maskSecrets(state: IntegrationsState): IntegrationsState {
  const next = clone(state)
  const mask = (value: string) => {
    if (!value) return ''
    if (value.length <= 6) return '••••••'
    return `${value.slice(0, 3)}••••••${value.slice(-3)}`
  }
  next.gemini.config.apiKey = mask(next.gemini.config.apiKey)
  next.openai.config.apiKey = mask(next.openai.config.apiKey)
  next.anthropic.config.apiKey = mask(next.anthropic.config.apiKey)
  next.tavily.config.apiKey = mask(next.tavily.config.apiKey)
  next.smtp.config.password = next.smtp.config.password ? '••••••••' : ''
  next.r2.config.secretAccessKey = next.r2.config.secretAccessKey ? '••••••••' : ''
  if (next.r2.config.accessKeyId) next.r2.config.accessKeyId = mask(next.r2.config.accessKeyId)
  return next
}
