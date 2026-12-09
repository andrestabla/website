/** Envía un evento de uso de un usuario interno a /api/admin/navigation-log (sin sesión no se guarda). */
export function sendUsageEvent(input: { action: string; path: string; fromPath?: string; module?: string }) {
  void fetch('/api/admin/navigation-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify(input),
  }).catch(() => {})
}
