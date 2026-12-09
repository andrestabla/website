/**
 * Learning Builder · acceso a datos compartido por los endpoints.
 *
 * Centraliza lo que se repetía: resolver un recurso junto con las directivas
 * de su workspace (nunca se usa uno sin las otras), generar identificadores
 * públicos y códigos de acceso, y guardar instantáneas del guion.
 */
import crypto from 'node:crypto'
import { prisma } from './prisma.js'
import { contentStats, sanitizeResourceContent, type LbResourceContent } from '../../src/learning/lib/content.js'
import { sanitizeFinal, type LbFinal } from '../../src/learning/lib/final.js'
import { sanitizeDirectives, type LbDirectives } from '../../src/learning/lib/directives.js'

export const lbWorkspaces = () => (prisma as any).lbWorkspace
export const lbMembers = () => (prisma as any).lbWorkspaceMember
export const lbResources = () => (prisma as any).lbResource
export const lbVersions = () => (prisma as any).lbResourceVersion
export const lbSources = () => (prisma as any).lbResourceSource
export const lbFiles = () => (prisma as any).lbResourceFile
export const lbDataSources = () => (prisma as any).lbDataSource
export const lbComments = () => (prisma as any).lbComment
export const lbFolders = () => (prisma as any).lbFolder
export const lbPlannings = () => (prisma as any).lbPlanning
export const lbPlanningSources = () => (prisma as any).lbPlanningSource

/** Id público de la URL /ova/:publicId — no adivinable y corto de leer. */
export function newPublicId(): string {
  return crypto.randomBytes(9).toString('base64url')
}

/** Token del enlace de revisión externa: largo, porque abre también borradores. */
export function newReviewToken(): string {
  return crypto.randomBytes(18).toString('base64url')
}

/**
 * Código de acceso de un enlace protegido. Seis caracteres sin vocales ni
 * parecidos (0/O, 1/I): se dicta por teléfono sin equivocaciones.
 */
export function newShareCode(): string {
  const alphabet = 'ABCDFGHJKLMNPQRSTVWXYZ23456789'
  let code = ''
  for (const byte of crypto.randomBytes(6)) code += alphabet[byte % alphabet.length]
  return code
}

export function slugify(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'workspace'
  )
}

/** Slug libre dentro de la tabla, añadiendo sufijo si hace falta. */
export async function uniqueSlug(base: string): Promise<string> {
  const root = slugify(base)
  let candidate = root
  let attempt = 1
  while (await lbWorkspaces().findUnique({ where: { slug: candidate } })) {
    attempt += 1
    candidate = `${root}-${attempt}`
  }
  return candidate
}

export type LoadedResource = {
  resource: any
  workspace: any
  directives: LbDirectives
  content: LbResourceContent
  /** La pieza final adjunta, cuando el recurso ya se produjo. */
  final: LbFinal | null
}

/**
 * Un recurso en la papelera no existe para nadie: ni el builder, ni el enlace
 * público, ni la revisión, ni sus archivos lo encuentran. Solo la papelera lo
 * pide con includeTrashed, para restaurarlo o borrarlo del todo.
 */
/**
 * Lo que ve el público de un recurso publicado mientras tiene cambios sin
 * publicar. Editar un recurso publicado no cambia su enlace: al primer cambio
 * se aparta aquí el contenido que estaba publicado —junto a la pieza, en
 * `assets`, que es donde ya vive lo que se entrega— y el público sigue viendo
 * eso hasta que se actualiza la publicación. Sin esta copia, lo publicado es
 * el contenido tal cual.
 */
export function publishedContentOf(resource: { assets?: unknown } | null | undefined): unknown | undefined {
  const assets = resource?.assets
  if (!assets || typeof assets !== 'object' || Array.isArray(assets)) return undefined
  return (assets as Record<string, unknown>).publishedContent
}

/** `assets` con la copia de lo publicado puesta (o quitada, con undefined). */
export function withPublishedContent(assets: unknown, kept: unknown | undefined): Record<string, unknown> {
  const base = { ...((assets && typeof assets === 'object' && !Array.isArray(assets) ? assets : {}) as Record<string, unknown>) }
  delete base.publishedContent
  if (kept !== undefined) base.publishedContent = kept
  return base
}

/** El recurso tal como lo ve el público: con el contenido publicado, si se apartó uno. */
export function asPublic(loaded: LoadedResource): LoadedResource {
  if (loaded.resource?.status !== 'PUBLISHED') return loaded
  const kept = publishedContentOf(loaded.resource)
  if (kept === undefined) return loaded
  return { ...loaded, content: sanitizeResourceContent(loaded.resource.kind, kept, loaded.directives) }
}

export async function loadResource(id: string, options: { includeTrashed?: boolean } = {}): Promise<LoadedResource | null> {
  const resource = await lbResources().findUnique({ where: { id }, include: { workspace: true } })
  if (!resource) return null
  if (resource.deletedAt && !options.includeTrashed) return null
  const directives = sanitizeDirectives(resource.workspace?.directives)
  return {
    resource,
    workspace: resource.workspace,
    directives,
    content: sanitizeResourceContent(resource.kind, resource.content, directives),
    final: sanitizeFinal(resource.assets),
  }
}

export async function loadResourceByPublicId(publicId: string): Promise<LoadedResource | null> {
  const resource = await lbResources().findUnique({ where: { publicId }, include: { workspace: true } })
  if (!resource || resource.deletedAt) return null
  const directives = sanitizeDirectives(resource.workspace?.directives)
  return {
    resource,
    workspace: resource.workspace,
    directives,
    content: sanitizeResourceContent(resource.kind, resource.content, directives),
    final: sanitizeFinal(resource.assets),
  }
}

/**
 * Guarda una instantánea del guion. Se conservan las 30 más recientes por
 * recurso: suficiente para deshacer una jornada de trabajo sin que la tabla
 * crezca sin control.
 */
export async function snapshot(resourceId: string, content: unknown, reason: string, userId?: string, label?: string) {
  await lbVersions().create({
    data: { resourceId, reason, label: label || null, content: content as any, createdById: userId || null },
  })
  const extra = await lbVersions().findMany({
    where: { resourceId },
    orderBy: { createdAt: 'desc' },
    skip: 30,
    select: { id: true },
  })
  if (extra.length) {
    await lbVersions().deleteMany({ where: { id: { in: extra.map((row: any) => row.id) } } })
  }
}

/** Resumen de un recurso para la metabiblioteca. */
export function summarize(resource: any) {
  const final = sanitizeFinal(resource.assets)
  // Pantallas y piezas significan cosas distintas según el tipo: lecciones y
  // bloques en un OVA, escenas y puntos activos en una presentación.
  const stats = contentStats(resource.kind, resource.content)
  return {
    id: resource.id,
    code: resource.code,
    clientCode: resource.clientCode || null,
    publicId: resource.publicId,
    workspaceId: resource.workspaceId,
    folderId: resource.folderId || null,
    /** Versión entregada viva del paquete (V1, V2…). */
    packageVersion: resource.packageVersion || 1,
    workspaceCode: resource.workspace?.code || '',
    workspaceName: resource.workspace?.name || '',
    kind: resource.kind,
    title: resource.title,
    subtitle: resource.subtitle,
    course: resource.course,
    unit: resource.unit,
    tags: Array.isArray(resource.tags) ? resource.tags : [],
    status: resource.status,
    shareMode: resource.shareMode,
    embedEnabled: !!resource.embedEnabled,
    reviewEnabled: !!resource.reviewEnabled,
    importMode: resource.importMode,
    /** PACKAGE | MEDIA | null — qué se entrega además del guion. */
    finalKind: final?.kind || null,
    finalFiles: final?.origin.files || 0,
    views: resource.views || 0,
    lessonCount: stats.screens,
    blockCount: stats.pieces,
    checkCount: stats.checks,
    ownerId: resource.ownerId,
    publishedAt: resource.publishedAt,
    updatedAt: resource.updatedAt,
  }
}

/** Nombres a mostrar de los miembros del equipo, en una sola consulta. */
export async function usersByIds(ids: string[]): Promise<Map<string, { displayName: string; username: string; email: string | null }>> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return new Map()
  const users = await (prisma as any).adminUser.findMany({
    where: { id: { in: unique } },
    select: { id: true, displayName: true, username: true, email: true },
  })
  return new Map(users.map((user: any) => [user.id, { displayName: user.displayName, username: user.username, email: user.email }]))
}
