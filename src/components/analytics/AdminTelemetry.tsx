import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { BI_HOST_MODE } from '../../bi/lib/base'
import { sendUsageEvent } from '../../lib/usageEvents'

/**
 * Registro de uso de los usuarios internos (cuentas de AlgoritmoT) en el panel
 * y en todas las plataformas del Ecosistema: /admin, /ecosistema (hub,
 * Cotizador, Learning Builder, Licencias), /control y BI.
 *
 * - NAVIGATE en cada cambio de ruta.
 * - HEARTBEAT cada 2 minutos mientras la pestaña está visible: es lo que deja
 *   estimar el tiempo activo en cada plataforma.
 *
 * Solo cuenta con sesión iniciada: sin sesión, el API responde 204 y no guarda
 * nada. Las páginas públicas (cotizaciones de clientes, tableros compartidos,
 * revisiones externas, activación de cuenta) no se registran.
 */

const HEARTBEAT_MS = 2 * 60 * 1000
const TRACKED_PREFIXES = ['/admin', '/ecosistema', '/control', '/bi']
const EXCLUDED = ['/admin/login', '/admin/setup', '/ecosistema/activar', '/bi/setup']

/** Ruta normalizada que se registra, o null si la página no se registra. */
function trackedPath(pathname: string): string | null {
  let path = pathname.replace(/\/+$/, '') || '/'
  if (BI_HOST_MODE) {
    // En bi.algoritmot.com el BI vive en la raíz; las rutas públicas compartidas no cuentan.
    if (/^\/(board|c|revision)(\/|$)/.test(path)) return null
    if (!path.startsWith('/ecosistema') && !path.startsWith('/control')) {
      path = path === '/' ? '/bi' : `/bi${path}`
    }
  }
  if (EXCLUDED.some((p) => path === p || path.startsWith(`${p}/`))) return null
  return TRACKED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`)) ? path : null
}

export function AdminTelemetry() {
  const { pathname, search } = useLocation()
  const previousPathRef = useRef<string>('')
  const currentPathRef = useRef<string | null>(null)

  useEffect(() => {
    const tracked = trackedPath(pathname)
    currentPathRef.current = tracked
    if (!tracked) return

    // En el panel se conserva la consulta (filtros, pestañas), como antes.
    const path = tracked.startsWith('/admin') ? `${tracked}${search || ''}` : tracked
    if (path === previousPathRef.current) return
    const fromPath = previousPathRef.current || undefined
    previousPathRef.current = path
    sendUsageEvent({ action: 'NAVIGATE', path, fromPath })
  }, [pathname, search])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const path = currentPathRef.current
      if (!path || document.visibilityState !== 'visible') return
      sendUsageEvent({ action: 'HEARTBEAT', path })
    }, HEARTBEAT_MS)
    return () => window.clearInterval(timer)
  }, [])

  return null
}
