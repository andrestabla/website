/**
 * Learning Builder — crear o editar una carpeta: su nombre y lo que representa.
 *
 * El tipo se elige con tarjetas y no con una lista, porque cada uno trae una
 * consecuencia (un curso puede tener planeación; un programa no va dentro de un
 * curso). Los que no caben donde está la carpeta se ven, apagados, con el
 * motivo: así nadie se pregunta por qué no aparece «Programa».
 */
import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import {
  LB_FOLDER_MAX_DEPTH, LB_FOLDER_SPECS, LB_FOLDER_TYPES, folderDepth, folderSpec, placementError, retypeError,
  suggestedChildType, type LbFolderType,
} from './lib/folders'
import type { FolderRow } from './lib/api'
import { fieldCls, labelCls } from './editor/ui'
import { Button, IconButton } from './ui'
import { FolderTypeIcon } from './PlanningPanel'

export function FolderDialog({ folders, parentId, folder, onSubmit, onClose }: {
  folders: FolderRow[]
  /** Dónde se crea; en edición, se ignora y se usa la madre de la carpeta. */
  parentId: string | null
  /** La carpeta que se edita, o nada para crear una. */
  folder?: FolderRow | null
  onSubmit: (name: string, type: LbFolderType) => Promise<void>
  onClose: () => void
}) {
  const byId = useMemo(() => new Map(folders.map((row) => [row.id, row])), [folders])
  const where = folder ? folder.parentId : parentId
  const [name, setName] = useState(folder?.name ?? '')
  const [type, setType] = useState<LbFolderType>(folder ? folderSpec(folder.type).type : suggestedChildType(byId, parentId))
  const [busy, setBusy] = useState(false)

  const reasonFor = (candidate: LbFolderType) =>
    folder ? retypeError(folders, folder.id, candidate) : placementError(folders, parentId, candidate)
  const depthFull = !folder && (where ? folderDepth(byId, where) : 0) >= LB_FOLDER_MAX_DEPTH
  const blocked = reasonFor(type)
  const parentName = where ? byId.get(where)?.name : null

  const submit = async () => {
    if (!name.trim() || blocked) return
    setBusy(true)
    try { await onSubmit(name.trim(), type) } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-dialog-title"
        className="w-full max-w-lg rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); void submit() }}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id="folder-dialog-title" className="text-lb-lg font-bold">{folder ? 'Editar carpeta' : 'Nueva carpeta'}</h2>
            <p className="mt-0.5 truncate text-lb-xs text-slate-500">{parentName ? `Dentro de «${parentName}»` : 'En la raíz de la biblioteca'}</p>
          </div>
          <IconButton icon={X} label="Cerrar" onClick={onClose} />
        </div>

        <div className="space-y-4 px-5 py-4">
          {depthFull ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-lb-sm text-amber-900">
              Esta carpeta ya está en el nivel {LB_FOLDER_MAX_DEPTH}, el último que admite la biblioteca. Crea la nueva un nivel más arriba.
            </p>
          ) : (
            <>
              <div>
                <span className={labelCls}>Qué representa</span>
                <div className="grid grid-cols-2 gap-2">
                  {LB_FOLDER_TYPES.map((candidate) => {
                    const spec = LB_FOLDER_SPECS[candidate]
                    const reason = reasonFor(candidate)
                    const active = type === candidate
                    return (
                      <button
                        key={candidate}
                        type="button"
                        onClick={() => !reason && setType(candidate)}
                        disabled={!!reason}
                        aria-pressed={active}
                        title={reason || spec.hint}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                          active ? 'border-lb-accent-500 bg-lb-accent-50 ring-1 ring-lb-accent-500' : 'border-slate-200 hover:border-lb-accent-300'
                        } disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-slate-200`}
                      >
                        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${spec.tone}`}><FolderTypeIcon type={candidate} size={15} /></span>
                        <span className="min-w-0">
                          <span className="block text-lb-sm font-bold">{spec.label}</span>
                          <span className="block text-lb-2xs leading-snug text-slate-500">{reason || spec.hint}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="block">
                <span className={labelCls}>Nombre</span>
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={type === 'FACULTAD' ? 'Facultad de Ciencias Empresariales' : type === 'PROGRAMA' ? 'Administración de Empresas' : type === 'CURSO' ? 'Pensamiento matemático' : 'Corte 1'}
                  className={fieldCls}
                />
              </label>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          {!depthFull && (
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || !!blocked}>
              {folder ? 'Guardar' : 'Crear carpeta'}
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}
