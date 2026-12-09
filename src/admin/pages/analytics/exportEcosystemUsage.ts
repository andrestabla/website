import type { PlatformRow, UsageData, UserRow } from './EcosystemUsageTab'

const ROLE_LABELS: Record<string, string> = {
  SUPERADMIN: 'Superadmin',
  ADMIN: 'Admin',
  EDITOR: 'Editor',
  ANALYST: 'Analista',
}

const NO_ACCESS = 'Sin acceso'

const DAY_MS = 24 * 60 * 60 * 1000
const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000 // Colombia: UTC-5, sin horario de verano
const EXCEL_EPOCH_DAYS = 25569 // 1970-01-01 en el calendario serial de Excel

type DateCell = { t: 'n'; v: number; z: string }

/**
 * Fecha como número serial de Excel en hora de Colombia. Se escribe así, y no
 * como Date, porque la conversión de SheetJS redondea y corre los minutos.
 */
function toDate(value: string | null | undefined): DateCell | '' {
  if (!value) return ''
  const serial = (new Date(value).getTime() + BOGOTA_OFFSET_MS) / DAY_MS + EXCEL_EPOCH_DAYS
  return { t: 'n', v: Math.round(serial * 1440) / 1440, z: 'yyyy-mm-dd hh:mm' }
}

function actionsText(actions: Array<{ label: string; count: number }>) {
  return actions.filter((a) => a.count > 0).map((a) => `${a.count} ${a.label}`).join('; ')
}

function actionsTotal(actions: Array<{ label: string; count: number }>) {
  return actions.reduce((sum, a) => sum + a.count, 0)
}

/**
 * Exporta la matriz usuarios × plataformas a .xlsx, con las mismas filas y
 * columnas que se ven en pantalla:
 *  - «Usuarios × plataformas»: una fila por usuario, una columna por plataforma
 *    (minutos activos; en las externas, aperturas). «Sin acceso» si no la tiene.
 *  - «Detalle»: una fila por usuario y plataforma, lista para tablas dinámicas.
 *  - «Notas»: periodo y cómo se calcula cada cifra.
 */
export async function exportEcosystemMatrix(input: {
  data: UsageData
  users: UserRow[]
  platforms: PlatformRow[]
}) {
  const XLSX = await import('xlsx')
  const { data, users, platforms } = input
  const wb = XLSX.utils.book_new()

  // ---- Hoja 1: la matriz ----------------------------------------------------
  const header = [
    'Usuario',
    'Nombre de usuario',
    'Rol',
    'Estado',
    'Último acceso',
    'Sesiones',
    'Tiempo total (min)',
    ...platforms.map((p) => `${p.label} (${p.external ? 'aperturas' : 'min'})`),
  ]
  const rows = users.map((user) => [
    user.displayName,
    user.username,
    ROLE_LABELS[user.role] || user.role,
    user.active ? 'Activo' : 'Suspendido',
    toDate(user.lastSeenAt || user.lastLoginAt),
    user.sessions,
    user.minutes,
    ...platforms.map((p) => {
      const cell = user.platforms[p.key]
      if (!cell) return NO_ACCESS
      return p.external ? cell.entries : cell.minutes
    }),
  ])
  const matrix = XLSX.utils.aoa_to_sheet([header, ...rows])
  matrix['!cols'] = [
    { wch: 26 }, { wch: 22 }, { wch: 12 }, { wch: 11 }, { wch: 17 }, { wch: 9 }, { wch: 12 },
    ...platforms.map((p) => ({ wch: Math.max(12, Math.min(26, p.label.length + 8)) })),
  ]
  matrix['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: header.length - 1 } }) }
  XLSX.utils.book_append_sheet(wb, matrix, 'Usuarios × plataformas')

  // ---- Hoja 2: detalle en formato largo ------------------------------------
  const detailHeader = [
    'Usuario',
    'Nombre de usuario',
    'Rol',
    'Plataforma',
    'Acceso habilitado',
    'Entradas',
    'Páginas vistas',
    'Tiempo activo (min)',
    'Días con uso',
    'Último uso',
    'Acciones (total)',
    'Acciones (detalle)',
  ]
  const detailRows: Array<Array<string | number | DateCell>> = []
  for (const user of users) {
    for (const p of platforms) {
      const cell = user.platforms[p.key]
      if (!cell) continue
      detailRows.push([
        user.displayName,
        user.username,
        ROLE_LABELS[user.role] || user.role,
        p.label,
        cell.permitted ? 'Sí' : 'No',
        cell.entries,
        cell.pageViews,
        cell.minutes,
        cell.days,
        toDate(cell.lastAt),
        actionsTotal(cell.actions),
        actionsText(cell.actions),
      ])
    }
  }
  const detail = XLSX.utils.aoa_to_sheet([detailHeader, ...detailRows])
  detail['!cols'] = [
    { wch: 26 }, { wch: 22 }, { wch: 12 }, { wch: 24 }, { wch: 10 }, { wch: 9 }, { wch: 9 },
    { wch: 11 }, { wch: 9 }, { wch: 17 }, { wch: 10 }, { wch: 60 },
  ]
  detail['!autofilter'] = {
    ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: detailRows.length, c: detailHeader.length - 1 } }),
  }
  XLSX.utils.book_append_sheet(wb, detail, 'Detalle')

  // ---- Hoja 3: notas ---------------------------------------------------------
  const fmt = (value: string) =>
    new Date(value).toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Bogota' })
  const notes = [
    ['Analítica de uso del ecosistema · AlgoritmoT'],
    [],
    ['Periodo', `Últimos ${data.range.days} días: del ${fmt(data.range.since)} al ${fmt(data.range.until)} (hora de Colombia)`],
    ['Exportado', fmt(new Date().toISOString())],
    [],
    ['Cómo leer las cifras'],
    ['Minutos', 'Tiempo activo estimado: suma de los tramos entre señales de uso, con un máximo de 3 minutos por tramo y un pulso cada 2 minutos mientras la pestaña está visible.'],
    ['Sesiones', 'Una sesión se corta tras 30 minutos sin señales.'],
    ['Entradas', 'Veces que el usuario llegó a la plataforma (al iniciar sesión o al cambiar desde otra plataforma).'],
    ['Aperturas', 'ProfeTabla y Mis Proyectos son externas: se cuenta cada vez que se abren desde el Ecosistema, no el uso dentro de ellas.'],
    ['Sin acceso', 'El usuario no tiene la plataforma habilitada ni la usó en el periodo.'],
    ['0', 'Tiene la plataforma habilitada pero no la usó en el periodo.'],
    ['Acciones', 'Lo que el usuario creó o editó en la plataforma dentro del periodo (cotizaciones, tableros, recursos, versiones, comentarios, conversaciones, cambios en el panel).'],
  ]
  if (data.trackingSince === null || new Date(data.trackingSince) > new Date(data.range.since)) {
    notes.push([
      'Cobertura',
      data.trackingSince
        ? `El registro de uso fuera del panel empezó el ${fmt(data.trackingSince)}; antes de esa fecha los minutos y entradas pueden estar incompletos.`
        : 'El registro de uso fuera del panel aún no tiene datos en este periodo; los minutos y entradas pueden estar incompletos.',
    ])
  }
  const notesSheet = XLSX.utils.aoa_to_sheet(notes)
  notesSheet['!cols'] = [{ wch: 14 }, { wch: 120 }]
  XLSX.utils.book_append_sheet(wb, notesSheet, 'Notas')

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
  XLSX.writeFile(wb, `uso-ecosistema-${data.range.days}d-${today}.xlsx`, { compression: true })
}
