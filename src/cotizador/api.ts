/** Cliente de la API del Cotizador (sesión por cookie del sitio). */

export type QuoteTemplateRow = { id: string; name: string; description?: string | null; template: string; currency: string; createdBy?: string | null; updatedAt: string }
export type QuoteVersionRow = { id: string; reason: string; label?: string | null; title: string; createdByName?: string | null; createdAt: string }

/** Fecha límite de una propuesta: publicación (o última edición) más los días de validez. */
export function expiresAt(publishedAt: string | null | undefined, updatedAt: string | undefined, validDays: number): Date {
  const base = new Date(publishedAt || updatedAt || Date.now())
  return new Date(base.getTime() + (Number(validDays) || 45) * 86_400_000)
}

export type QuoteListItem = {
  id: string
  publicId: string
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'
  template?: string
  /** Línea de negocio: EDUCATIVA | EMPRESARIAL (puede faltar en cotizaciones viejas). */
  line?: string | null
  /** Seguimiento comercial: ENVIADA | EN_ESTUDIO | APROBADA | DESCARTADA; null = por enviar. */
  stage?: string | null
  stageAt?: string | null
  clientName: string
  sector?: string | null
  title: string
  currency: string
  totalFinal: number
  weeks: number
  moduleCount: number
  views: number
  ownerName?: string | null
  publishedAt: string | null
  createdAt: string
  updatedAt: string
  /** Carpeta del listado; null = sin carpeta. */
  folderId?: string | null
}

export type QuoteFolderRow = { id: string; name: string; createdAt: string; /** Quien la creó o un administrador puede renombrarla y eliminarla. */ canEdit: boolean }

export type QuoteRecipient = {
  id: string
  token: string
  name: string
  email: string | null
  role: string | null
  sentAt: string | null
  firstSeenAt: string | null
  lastSeenAt: string | null
  openCount: number
}

export type QuoteMessageRow = {
  id: string
  role: 'user' | 'assistant'
  content: string
  meta?: { providerUsed?: string; changes?: string[]; attachments?: Array<{ id: string; name: string }> } | null
  createdAt: string
}

/** Correo que recibe cada destinatario: se revisa y edita antes de enviar. */
export type EmailTemplate = {
  subject: string
  greeting: string
  intro: string
  note: string
  stats: Array<{ label: string; value: string }>
  showStats: boolean
  button: string
  closing: string
}

/** Archivo adjunto al chat de una cotización, ya convertido a Markdown. */
export type QuoteAttachmentRow = {
  id: string
  name: string
  sourceFormat: 'md' | 'docx' | 'pdf' | 'html' | 'txt'
  charCount: number
  converted: boolean
  truncated?: boolean
  pagesCount?: number
  docTitle?: string | null
  createdAt: string
  updatedAt?: string
}

async function post(path: string, body: Record<string, unknown>) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await res.json().catch(() => null)
  if (!res.ok || payload?.ok === false) {
    throw new Error(payload?.error || `Error ${res.status}`)
  }
  return payload
}

export const quotesApi = {
  list: () => post('/api/quotes/manage', { op: 'list' }),
  get: (quoteId: string) => post('/api/quotes/manage', { op: 'get', quoteId }),
  create: (data: { clientName: string; sector?: string; template?: string; line?: string; folderId?: string; stage?: string | null; clientContact?: string; clientEmail?: string; documentUrl?: string; title?: string; total?: number; fromTemplateId?: string }) =>
    post('/api/quotes/manage', { op: 'create', ...data }),
  versions: (quoteId: string) => post('/api/quotes/manage', { op: 'versions', quoteId }),
  restore: (quoteId: string, versionId: string) => post('/api/quotes/manage', { op: 'restore', quoteId, versionId }),
  templates: {
    list: () => post('/api/quotes/manage', { op: 'list-templates' }),
    save: (quoteId: string, name: string, description?: string) => post('/api/quotes/manage', { op: 'save-template', quoteId, name, description }),
    remove: (templateId: string) => post('/api/quotes/manage', { op: 'delete-template', templateId }),
  },
  folders: {
    create: (name: string) => post('/api/quotes/manage', { op: 'create-folder', name }),
    rename: (folderId: string, name: string) => post('/api/quotes/manage', { op: 'rename-folder', folderId, name }),
    remove: (folderId: string) => post('/api/quotes/manage', { op: 'delete-folder', folderId }),
    /** Mueve cotizaciones a una carpeta; '' = sin carpeta. */
    move: (quoteIds: string[], folderId: string) => post('/api/quotes/manage', { op: 'move-to-folder', quoteIds, folderId }),
  },
  pdfUrl: (publicId: string, recipientToken?: string) => `/api/quotes/pdf?id=${encodeURIComponent(publicId)}${recipientToken ? `&d=${encodeURIComponent(recipientToken)}` : ''}`,
  update: (quoteId: string, data: Record<string, unknown>) =>
    post('/api/quotes/manage', { op: 'update', quoteId, ...data }),
  publish: (quoteId: string) => post('/api/quotes/manage', { op: 'publish', quoteId }),
  unpublish: (quoteId: string) => post('/api/quotes/manage', { op: 'unpublish', quoteId }),
  duplicate: (quoteId: string) => post('/api/quotes/manage', { op: 'duplicate', quoteId }),
  archive: (quoteId: string) => post('/api/quotes/manage', { op: 'archive', quoteId }),
  remove: (quoteId: string) => post('/api/quotes/manage', { op: 'delete', quoteId }),
  addRecipient: (quoteId: string, data: { name: string; email?: string; role?: string }) =>
    post('/api/quotes/manage', { op: 'add-recipient', quoteId, ...data }),
  removeRecipient: (quoteId: string, recipientId: string) =>
    post('/api/quotes/manage', { op: 'remove-recipient', quoteId, recipientId }),
  chat: (quoteId: string, message: string, attachmentIds: string[] = []) =>
    post('/api/quotes/chat', { quoteId, message, attachmentIds }),
  attachments: {
    list: (quoteId: string) => post('/api/quotes/attach', { op: 'list', quoteId }),
    upload: (quoteId: string, data: { fileBase64: string; fileName: string; mimeType: string }) =>
      post('/api/quotes/attach', { op: 'upload', quoteId, ...data }),
    get: (quoteId: string, id: string) => post('/api/quotes/attach', { op: 'get', quoteId, id }),
    update: (quoteId: string, id: string, data: { markdown?: string; name?: string }) =>
      post('/api/quotes/attach', { op: 'update', quoteId, id, ...data }),
    remove: (quoteId: string, id: string) => post('/api/quotes/attach', { op: 'delete', quoteId, id }),
    import: (quoteId: string, id: string, mode: 'replace' | 'append', setTitle = false) =>
      post('/api/quotes/attach', { op: 'import', quoteId, id, mode, setTitle }),
  },
  metrics: (quoteId: string) => post('/api/quotes/metrics', { quoteId }),
  send: (quoteId: string, recipientId: string, template?: EmailTemplate) =>
    post('/api/quotes/send', { op: 'send', quoteId, recipientId, template }),
  emailPreview: (quoteId: string, template?: EmailTemplate | null, recipientId?: string) =>
    post('/api/quotes/send', { op: 'preview', quoteId, recipientId, template: template ?? undefined }),
  emailSave: (quoteId: string, template: EmailTemplate) =>
    post('/api/quotes/send', { op: 'save', quoteId, template }),
  knowledge: {
    list: () => post('/api/quotes/knowledge', { op: 'list' }),
    create: (data: Record<string, unknown>) => post('/api/quotes/knowledge', { op: 'create', ...data }),
    update: (id: string, data: Record<string, unknown>) => post('/api/quotes/knowledge', { op: 'update', id, ...data }),
    remove: (id: string) => post('/api/quotes/knowledge', { op: 'delete', id }),
  },
}

export function money(amount: number, currency = 'COP') {
  const value = Math.round(Number(amount) || 0)
  const grouped = String(Math.abs(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return currency === 'USD' ? `USD ${grouped}` : `$ ${grouped}`
}

export function timeAgo(iso: string | null) {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'hace un momento'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  return `hace ${days} día${days === 1 ? '' : 's'}`
}

export function fmtDuration(ms: number) {
  if (!ms) return '—'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes} min ${seconds % 60} s`
}
