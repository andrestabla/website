/**
 * Learning Builder · las notas de color de un guion.
 *
 * Un guion no es solo el texto del recurso: lleva al lado lo que producción
 * necesita para montarlo —qué imagen o gráfica va, qué interacción, cómo se ve
 * un esquema— y lo que el estudiante debe hacer. Cada una de esas voces tiene
 * su recuadro y su color, para que al leer el documento se distinga de un
 * vistazo qué es contenido y qué es indicación.
 *
 * Lo importan el editor, la lectura publicada, el Word y el prompt del
 * asistente: los tonos se declaran una sola vez, aquí.
 */
export const LB_NOTE_TONES = ['instruccion', 'produccion', 'imagen', 'esquema', 'interaccion', 'margen', 'clave'] as const
export type LbNoteTone = (typeof LB_NOTE_TONES)[number]

export const LB_NOTE_SPECS: Record<LbNoteTone, { label: string; hint: string; color: string; bg: string }> = {
  instruccion: { label: 'Instrucción para el estudiante', hint: 'Lo que el estudiante debe hacer en ese punto', color: '#1d4ed8', bg: '#eff6ff' },
  produccion: { label: 'Producción', hint: 'Indicación de montaje para quien produce; no la ve el estudiante', color: '#6d28d9', bg: '#f5f3ff' },
  imagen: { label: 'Imagen o gráfica', hint: 'Qué imagen, gráfica o ícono va, qué muestra y su texto alternativo', color: '#b45309', bg: '#fffbeb' },
  esquema: { label: 'Esquema', hint: 'Un proceso, una jerarquía o una comparación dibujados: una lista numerada es un flujo', color: '#0f766e', bg: '#f0fdfa' },
  interaccion: { label: 'Interacción', hint: 'El componente interactivo y cómo responde', color: '#4338ca', bg: '#eef2ff' },
  margen: { label: 'Nota al margen', hint: 'Un comentario al lado del texto: glosario, dato, pregunta o aviso al docente', color: '#a16207', bg: '#fefce8' },
  clave: { label: 'Idea clave', hint: 'La tesis que debe quedar', color: '#15803d', bg: '#f0fdf4' },
}

export function noteTone(value: unknown): LbNoteTone {
  return LB_NOTE_TONES.includes(value as LbNoteTone) ? (value as LbNoteTone) : 'produccion'
}

/** Los estilos de las notas, bajo el selector que envuelve al documento. */
export function notesCss(scope: string): string {
  const s = `${scope} aside[data-nota]`
  const tones = LB_NOTE_TONES.map((tone) => {
    const spec = LB_NOTE_SPECS[tone]
    return `${s}[data-nota="${tone}"]{border-left-color:${spec.color};background:${spec.bg}}`
      + `${s}[data-nota="${tone}"]::before{content:"${spec.label}";color:${spec.color}}`
  }).join('\n')
  const teal = LB_NOTE_SPECS.esquema.color
  return `
${s}{border-left:4px solid #64748b;background:#f8fafc;border-radius:8px;padding:10px 14px;margin:1em 0;font-size:.95em;font-style:normal;color:#1e293b}
${s}::before{display:block;margin-bottom:6px;font:800 10.5px/1.2 system-ui,-apple-system,sans-serif;letter-spacing:.09em;text-transform:uppercase}
${s}>*:last-child{margin-bottom:0}
${s}>*:first-child{margin-top:0}
${tones}
${s}[data-nota="margen"]{float:right;clear:right;width:36%;margin:.2em 0 .9em 1.3em;font-size:.88em}
${scope} h1,${scope} h2{clear:both}
${s}[data-nota="esquema"] ol,${s}[data-nota="esquema"] ul{list-style:none;margin:6px 0 2px;padding:0;display:flex;flex-wrap:wrap;gap:10px 30px}
${s}[data-nota="esquema"] li{position:relative;flex:1 1 150px;margin:0;padding:8px 10px;background:#fff;border:1.5px solid ${teal};border-radius:10px;text-align:center;font-weight:600;line-height:1.35}
${s}[data-nota="esquema"] li p{margin:0}
${s}[data-nota="esquema"] ol>li+li::before{content:"→";position:absolute;left:-23px;top:50%;transform:translateY(-50%);color:${teal};font-weight:800}
@media (max-width:640px){${s}[data-nota="margen"]{float:none;width:auto;margin:1em 0}}
`
}
