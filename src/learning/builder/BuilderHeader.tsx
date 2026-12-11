/**
 * Learning Builder — la cabecera del builder de un recurso.
 *
 * Dice qué recurso es y dónde está, en qué estado va, y reúne las acciones que
 * lo afectan entero: compartir, ver, publicar y el menú del resto. Las de cada
 * etapa viven en su etapa, no aquí.
 */
import { NewsBell } from '../NewsBell'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, Archive, ArrowLeft, CheckCircle2, Copy, CopyPlus, ExternalLink, EyeOff, Globe, Lock,
  MoreVertical, Package, PanelLeft, PanelRight, Redo2, Trash2, Undo2,
} from 'lucide-react'
import { LB_ROLE_LABEL, LB_ROLE_STYLE, can, canEditStage, type LbRole } from '../lib/roles'
import { LB_STATUS_LABEL, LB_STATUS_STYLE, type LbResourceKindSpec } from '../lib/resources'
import { learningApi, timeAgo, type ResourceDetail } from '../lib/api'
import { Button, IconButton } from '../ui'
import { badgeCls, buttonCls } from '../ui-classes'

/** La tecla de los atajos, como la llama cada sistema. */
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+'

export type BuilderLayout = 'both' | 'chat' | 'panel'

export function BuilderHeader({
  resource, spec, workspaceCode, workspaceName, role, kindReady,
  saving, history, blockingCount, servesOriginal, layout, onToggleColumn,
  publicUrl, copied, onCopy, publishing, onTogglePublish,
  onOpenOriginal, onOpenReview, onOpenDelivery, onDuplicate, onArchive, onRemove,
}: {
  resource: ResourceDetail
  spec: LbResourceKindSpec
  workspaceCode: string
  workspaceName: string
  role: LbRole
  kindReady: boolean
  saving: 'idle' | 'saving' | 'saved'
  /** Deshacer y rehacer lo editado en el recurso producido; sin él, no se enseñan. */
  history?: { undo: number; redo: number; go: (dir: 'undo' | 'redo') => void }
  blockingCount: number
  servesOriginal: boolean
  layout: BuilderLayout
  onToggleColumn: (column: 'chat' | 'panel') => void
  publicUrl: string
  copied: string
  onCopy: (value: string, key: string) => void
  publishing: boolean
  onTogglePublish: () => void
  onOpenOriginal: () => void
  onOpenReview: () => void
  onOpenDelivery: () => void
  onDuplicate: () => void
  onArchive: () => void
  onRemove: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const editable = can(role, 'resource.edit')
  const published = resource.status === 'PUBLISHED'
  const close = (action: () => void) => () => { setMenuOpen(false); action() }
  const menuItem = 'flex w-full items-center gap-2 px-3.5 py-2 text-left text-lb-sm text-slate-700 hover:bg-slate-50'

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 sm:gap-3 sm:px-5">
      {/* Vuelve a la carpeta donde está el recurso, no a la raíz de la biblioteca. */}
      <Link
        to={`/ecosistema/learning/${workspaceCode}${resource.folderId ? `?carpeta=${encodeURIComponent(resource.folderId)}` : ''}`}
        className="inline-flex shrink-0 items-center gap-1.5 text-lb-sm font-semibold text-slate-500 transition hover:text-lb-accent-600"
        aria-label="Volver a la carpeta del recurso"
      >
        <ArrowLeft size={16} /> <span className="hidden sm:inline">Biblioteca</span>
      </Link>
      <div className="h-5 w-px shrink-0 bg-slate-200" />

      <div className="min-w-0 flex-1 sm:flex-none">
        <div className="flex min-w-0 items-center gap-2">
          {resource.clientCode && (
            <span className="shrink-0 rounded border border-lb-accent-200 bg-lb-accent-50 px-1.5 py-0.5 font-mono text-lb-2xs font-bold tracking-wide text-lb-accent-700">
              {resource.clientCode}
            </span>
          )}
          <span className="truncate text-lb-sm font-black tracking-tight" title={resource.title}>{resource.title}</span>
        </div>
        {/* El código de la plataforma sigue aquí, detrás: es el identificador
            del recurso, pero no lo que el cliente busca. */}
        <div className="truncate text-lb-2xs text-slate-500">
          <span className="font-mono">{resource.code}</span> · {workspaceName} · {spec.short}
          {resource.course ? ` · ${resource.course}` : ''}
        </div>
      </div>

      <span className={`${badgeCls(null, 'ml-1 hidden sm:inline-flex')} ${LB_STATUS_STYLE[resource.status]}`}>
        {LB_STATUS_LABEL[resource.status]}
      </span>
      <span className={`${badgeCls(null, 'hidden lg:inline-flex')} ${LB_ROLE_STYLE[role]}`}>{LB_ROLE_LABEL[role]}</span>
      {/*
        Saber qué se está entregando —el original o el guion— cambia lo que
        significa todo lo demás de esta pantalla, así que va en la cabecera.
      */}
      {servesOriginal && (
        <button
          onClick={onOpenOriginal}
          title="Lo que se publica es el archivo tal como salió de producción"
          className={badgeCls('success', 'hidden lg:inline-flex hover:bg-emerald-100')}
        >
          <Package size={11} /> Entrega el original
        </button>
      )}
      {/* Lo que falta por corregir es del recurso producido: se le anuncia a quien puede corregirlo. */}
      {canEditStage(role, 'producido') && blockingCount > 0 && (
        <button onClick={onOpenReview} className={badgeCls('danger', 'hidden md:inline-flex hover:bg-rose-100')}>
          <AlertTriangle size={11} /> {blockingCount} por corregir
        </button>
      )}
      {editable && (
        <span className="hidden shrink-0 items-center gap-1 text-lb-xs text-slate-500 md:inline-flex" aria-live="polite">
          {saving === 'saving' ? (
            <><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" /> Guardando…</>
          ) : saving === 'saved' ? (
            <><CheckCircle2 size={12} className="text-emerald-500" /> Guardado</>
          ) : (
            `Editado ${timeAgo(resource.updatedAt)}`
          )}
        </span>
      )}

      {history && (
        <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 p-0.5">
          {([['undo', 'Deshacer', Undo2, 'Z'], ['redo', 'Rehacer', Redo2, '⇧Z']] as const).map(([dir, label, Icon, keys]) => (
            <button
              key={dir}
              type="button"
              disabled={!history[dir]}
              onClick={() => history.go(dir)}
              title={`${label} (${MOD}${keys})`}
              aria-label={label}
              className="grid h-7 w-7 place-items-center rounded-md text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent"
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      )}

      <div className="hidden flex-1 sm:block" />

      {role && role !== 'GUEST' && <NewsBell />}

      {/* Las columnas son el asistente y el recurso producido: solo las tiene quien produce. */}
      {canEditStage(role, 'producido') && (
        <div className="mr-1 hidden items-center gap-0.5 rounded-lg border border-slate-200 p-0.5 lg:flex" title="Mostrar u ocultar columnas">
          <button
            onClick={() => onToggleColumn('chat')}
            className={`grid h-7 w-7 place-items-center rounded-md transition ${layout !== 'panel' ? 'bg-slate-100 text-slate-700' : 'text-slate-300 hover:text-slate-600'}`}
            aria-label="Asistente"
            aria-pressed={layout !== 'panel'}
          >
            <PanelLeft size={15} />
          </button>
          <button
            onClick={() => onToggleColumn('panel')}
            className={`grid h-7 w-7 place-items-center rounded-md transition ${layout !== 'chat' ? 'bg-slate-100 text-slate-700' : 'text-slate-300 hover:text-slate-600'}`}
            aria-label="Recurso"
            aria-pressed={layout !== 'chat'}
          >
            <PanelRight size={15} />
          </button>
        </div>
      )}

      {resource.shareMode !== 'OFF' && (
        <>
          <Button
            onClick={() => onCopy(publicUrl, 'link')}
            icon={copied === 'link' ? CheckCircle2 : resource.shareMode === 'CODE' ? Lock : Copy}
            className="hidden sm:inline-flex"
          >
            {copied === 'link' ? 'Copiado' : 'Enlace'}
          </Button>
          <a href={learningApi.publicUrl(resource.publicId)} target="_blank" rel="noreferrer" className={buttonCls('secondary', 'sm')}>
            <ExternalLink size={14} aria-hidden /> <span className="hidden sm:inline">Ver</span><span className="sr-only sm:hidden">Ver el recurso publicado</span>
          </a>
        </>
      )}
      {can(role, 'resource.publish') && kindReady && (
        <Button
          onClick={onTogglePublish}
          loading={publishing}
          variant={published ? 'secondary' : 'primary'}
          icon={published ? EyeOff : Globe}
          collapse
        >
          {published ? 'Despublicar' : 'Publicar'}
        </Button>
      )}
      {editable && (
        <div className="relative" onKeyDown={(event) => { if (event.key === 'Escape') setMenuOpen(false) }}>
          <IconButton icon={MoreVertical} label="Más acciones" onClick={() => setMenuOpen((value) => !value)} aria-expanded={menuOpen} className="rounded-lg" />
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
              <div role="menu" className="absolute right-0 top-10 z-20 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                <button role="menuitem" onClick={close(onOpenDelivery)} className={menuItem}>
                  <Package size={14} className="text-slate-500" /> Entrega y compartir
                </button>
                {can(role, 'resource.create') && (
                  <button role="menuitem" onClick={close(onDuplicate)} className={menuItem}>
                    <CopyPlus size={14} className="text-slate-500" /> Duplicar recurso
                  </button>
                )}
                {can(role, 'resource.publish') && (
                  <button role="menuitem" onClick={close(onArchive)} className={menuItem}>
                    <Archive size={14} className="text-slate-500" /> {resource.status === 'ARCHIVED' ? 'Reactivar (borrador)' : 'Archivar'}
                  </button>
                )}
                {can(role, 'resource.delete') && (
                  <>
                    <div className="my-1 border-t border-slate-100" />
                    <button role="menuitem" onClick={close(onRemove)} className={`${menuItem} text-rose-600 hover:bg-rose-50`}>
                      <Trash2 size={14} /> Mover a la papelera…
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </header>
  )
}
