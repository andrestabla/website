/**
 * Learning Builder — «tienes cambios sin guardar».
 *
 * Lo que se edita se guarda solo a los pocos segundos, pero quien sale justo
 * después de escribir no debe perder esa última parte ni quedarse con la duda.
 * Al cambiar de pestaña, de etapa o de página con algo pendiente, se pregunta:
 * guardar y seguir (lo normal), salir sin guardar, o quedarse.
 */
import { useEffect, useRef } from 'react'
import { Save } from 'lucide-react'
import { Button } from '../ui'

export function UnsavedDialog({ saving, error, onSave, onDiscard, onStay }: {
  saving: boolean
  /** Por qué no se pudo guardar, si se intentó y falló. */
  error: string
  onSave: () => void
  onDiscard: () => void
  onStay: () => void
}) {
  const primary = useRef<HTMLDivElement>(null)
  useEffect(() => {
    primary.current?.querySelector<HTMLButtonElement>('button[data-principal]')?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !saving) onStay() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onStay, saving])

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onStay() }}>
      <div ref={primary} role="alertdialog" aria-modal="true" aria-labelledby="lb-sin-guardar" aria-describedby="lb-sin-guardar-detalle" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <h2 id="lb-sin-guardar" className="text-lb-lg font-black tracking-tight text-slate-900">Tienes cambios sin guardar</h2>
        <p id="lb-sin-guardar-detalle" className="mt-2 text-lb-sm leading-relaxed text-slate-600">
          Lo último que editaste todavía no se ha guardado. Guárdalo antes de continuar para no perderlo.
        </p>
        {error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-lb-sm font-semibold text-rose-700">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="md" disabled={saving} onClick={onStay}>Seguir editando</Button>
          <Button variant="secondary" size="md" disabled={saving} onClick={onDiscard}>Salir sin guardar</Button>
          <Button variant="primary" size="md" icon={Save} loading={saving} onClick={onSave} data-principal>Guardar y continuar</Button>
        </div>
      </div>
    </div>
  )
}
