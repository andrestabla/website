/**
 * Learning Builder · el agente que escribe la Escritura y el Guion.
 *
 * Arma el prompt con todo lo que el recurso ya sabe de sí mismo —la planeación
 * del curso y del programa, los insumos del experto, lo que ya está escrito y,
 * para el Guion, la Escritura de la que parte— y dice qué forma debe tener el
 * documento según el tipo de recurso: un video se guioniza por escenas («lo
 * que se dice / lo que se ve»), un OVA por pantallas, un cuestionario con sus
 * claves y retroalimentaciones.
 *
 * La respuesta es HTML con una lista corta de etiquetas. No se publica tal
 * cual: el editor lo carga en TipTap (que descarta lo que no conoce) y lo que
 * se guarda es su JSON, que renderDocHtml vuelve a escribir.
 */
import { planningPrompt, type LbPlanningContext } from './lb-planning.js'
import type { LbDirectives } from '../../src/learning/lib/directives.js'
import { kindSpec } from '../../src/learning/lib/resources.js'
import { LB_NOTE_SPECS, LB_NOTE_TONES } from '../../src/learning/lib/doc-notes.js'

export type LbWritingStage = 'TEXTO' | 'GUION'

/** Cómo se organiza el guion de cada tipo de recurso. */
/**
 * El guion por pantallas, como lo recibe producción: cada pantalla es la
 * especificación completa de lo que verá el estudiante, con su mecanismo, sus
 * textos ocultos y sus claves. De aquí salen el PowerPoint del guion
 * (lb-doc-pptx.ts) y el OVA producido, pantalla por pantalla.
 */
const SCREENS_CANON = `Guion por pantallas. Cada pantalla es la especificación completa de lo que verá el estudiante: quien produce no debe redactar nada, adivinar una clave ni decidir a dónde lleva un botón.

FORMA DE CADA PANTALLA
- Un <h2> con «ID · Tipo · Título visible», por ejemplo «P04 · Pestañas · Los cuatro cruces de la matriz FODA». Los ID son P01, P02… en orden; la ayuda es «AYU» y la contraportada «FIN».
- Debajo, una tabla de dos columnas (<tr><th>Campo</th><th>Contenido</th></tr>) solo con las filas que la pantalla necesita, con estos nombres exactos:
  · Sección: «Inicio», «Tema N · Nombre del tema» o «Cierre». Las pantallas de un tema repiten su sección.
  · Instrucción: qué hace el estudiante en esta pantalla («Selecciona cada pestaña para…»). Obligatoria en toda pantalla interactiva.
  · Texto en pantalla: el texto literal y completo que se lee sin tocar nada, en párrafos <p> o viñetas <ul>.
  · Elementos: para pestañas, acordeón, tarjetas, pasos, infografía, puntos, relacionar y menú, una lista <ol> con un <li> por elemento: «Rótulo — contenido completo que se despliega al seleccionarlo». En relacionar: «Concepto — su pareja». En el menú: «Rótulo — ID de destino».
  · Recuadro: «Rótulo: texto», con uno de estos rótulos: «Escena del caso», «Notas del caso», «¿Sabías que…?», «Dato interesante», «Ten en cuenta», «Llévalo a tu aula».
  · Pregunta: el enunciado (en Pregunta y Caso).
  · Opciones: <ol> con una opción por <li>, todas terminadas en punto; la correcta termina con «(correcta)» y cada incorrecta con « — Descarte: por qué es incorrecta en su totalidad».
  · Retroalimentación: dos párrafos, «Acierto: …» y «Error: …» (el de error orienta sin revelar la clave).
  · Imagen sugerida: «IMGnn · foto | ilustración | esquema · qué muestra exactamente y por qué ayuda a comprender. Texto alternativo: …», o «Sin imagen: razón» (una tabla, una pregunta o un texto denso suelen ir sin foto).
  · Fuente de la tabla: «Fuente: elaboración propia a partir de …» en las comparaciones y esquemas.
  · Decisión pedagógica: concepto → acción del estudiante → mecanismo → por qué ese mecanismo.
  · Interacción y estados: disparador, respuesta del sistema, qué se marca «Consultado» y qué cuenta para el avance.
  · Accesibilidad: requisitos concretos (teclado, foco, alternativa al arrastre, transcripción).
  · Fuente: de qué parte de la Escritura o del insumo sale el contenido.
- En una pantalla «Comparación», después de la tabla de campos va la tabla que se verá en pantalla, con su fila de encabezado en <th>.

TIPOS DE PANTALLA (usa estos nombres en el <h2>)
Portada · Menú · Cómo navegar · Expositiva · Comparación · Pestañas · Acordeón · Tarjetas · Pasos · Infografía · Infografía con puntos · Pregunta · Relacionar · Caso · Actividad · Video · Pódcast · Cierre · Referencias · Contraportada.
Elige el mecanismo por la relación del contenido: comparar → Comparación o Tarjetas; proceso o secuencia → Pasos (o Infografía si el orden es fijo y los textos breves); categorías independientes → Pestañas o Acordeón; partes de un todo → Infografía con puntos (máximo cinco puntos); decidir → Caso; explicación breve → Expositiva. No pongas interacciones para decorar.

RECORRIDO OBLIGATORIO
P01 Portada (título, curso y unidad, imagen) → P02 Menú «Tu recorrido por la unidad» (un elemento por sección, con su ID de destino) → AYU Cómo navegar → presentación o caso que abre la unidad (con los resultados de aprendizaje) → por cada tema, una pantalla de apertura y sus pantallas, con al menos una Pregunta de comprobación por tema → Cierre (síntesis) → Referencias (APA 7, orden alfabético, solo obras citadas) → FIN Contraportada.

REGLAS DE COMPOSICIÓN
- Una sola interacción por pantalla. La pantalla se piensa en dos mitades: texto e instrucción a la izquierda, interactivo o imagen a la derecha.
- Cada pantalla cabe en una pantalla 16:9 sin desplazamiento: unas 110 palabras visibles como máximo. Si el contenido es más largo, divídelo en pantallas sucesivas (P10, P11…) que conserven el hilo, en lugar de resumirlo.
- Todo el contenido de la Escritura llega a alguna pantalla, visible o en los elementos que se despliegan; no se omite ni se parafrasea para acortar.
- Tarjetas: máximo cinco por pantalla; si algún reverso supera 260 caracteres, todas abren en ventana. Acordeón: uno abierto a la vez.
- Opciones de respuesta plausibles, de la misma extensión y estructura, sin «todas/ninguna de las anteriores» y sin opciones parcialmente correctas.
- Las notas técnicas (decisión, interacción, accesibilidad, fuente) nunca aparecen como texto para el estudiante.`

/**
 * El guion de un OVA de lecciones (tipo Rise): una hoja vertical, en Word. El
 * documento **es** el texto del recurso; lo que no verá el estudiante va en
 * líneas de producción aparte. Es la forma de los guiones ya construidos.
 */
const RISE_CANON = `Guion narrativo de OVA para Articulate Rise: un documento vertical que se lee de arriba abajo, como una hoja de Word. NO es un guion por pantallas: no hay IDs P01, ni tablas «Campo | Contenido», ni menú, ni contraportada.

PRINCIPIO
El documento es el texto del recurso: lo que aquí se lee es lo que el estudiante leerá en pantalla, completo y en su orden. Las indicaciones para producción van aparte, en su recuadro: <aside data-nota="produccion"><p>…</p></aside> (tipo de bloque de Rise, tratamiento de imagen, advertencias de montaje). Nada de lo que va en un recuadro de producción, de imagen o de interacción se monta como texto para el estudiante.

ESTRUCTURA
- <h2>Lección 0 – Introducción</h2>: frase de portada (una sola oración de impacto, en <p><strong>…</strong></p>), texto de portada en dos o tres párrafos, <h3>Qué encontrarás en este recurso</h3>, <h3>Propósito</h3>, <h3>Objetivos</h3> (los resultados de aprendizaje, en lista) y <h3>Ruta del recurso</h3> (una línea por lección con lo que se hace en ella).
- Después, una lección por <h2>: «Lección N – Título de la lección». Cada lección agrupa dos temas afines de la Escritura (uno solo si es extenso); los tramos internos llevan <h3>. Entre cinco y nueve lecciones.
- La última lección de contenido integra el recorrido (la ruta, el producto o la síntesis aplicada). No hay lección de cierre aparte ni cuestionario final.
- <h2>Referencias</h2>: APA 7, orden alfabético, solo obras citadas en el texto.
- <h2>Anexos</h2>: «Anexo A · Pasajes por validar» (lo que precisa visto bueno del experto), «Anexo B · Cobertura» (tabla tema de la Escritura → lección) y «Anexo C · Piezas sugeridas» (video, infografía o pódcast, cada una con su guion breve).

DENTRO DE CADA LECCIÓN
- Abre con una frase de impacto (statement) en <p><strong>…</strong></p>, precedida de su recuadro de producción.
- Prosa completa en <p>, en segunda persona del singular, con verbos de acción cognitiva (identifica, compara, distingue, clasifica, justifica). Todo el contenido de la Escritura llega al documento; no se resume ni se omite.
- Notas del recurso en <blockquote>, con uno de estos rótulos en negrita al inicio: «Idea clave», «Importante», «Pregunta orientadora», «Para recordar», «Aplicación al caso». Pocas y con función; la «Idea clave» se reserva para las tesis de mayor peso.
- Interacciones nativas de Rise (proceso, acordeón, pestañas, tarjetas, clasificación, línea de tiempo, escenario): un <h3> con su título visible, su recuadro <aside data-nota="interaccion"> que dice cuál es y cómo responde, una frase de instrucción y una lista <ol> con un <li> por elemento: «Rótulo — contenido completo que se despliega». Se eligen por la relación del contenido, no para decorar.
- El contenido tabular va en <table> con su fila de encabezado en <th>, nunca como imagen.
- Una sola comprobación por lección, al final, bajo <h3>Comprobación</h3>. Varía la forma de una lección a otra (selección única, selección múltiple, relacionar, ordenar, clasificar). Enunciado en <p>, opciones en <ol>; cada correcta termina con « ✔»; después, la retroalimentación en cursiva, una línea por opción: <p><em>Si elegiste a: …</em></p>. Opciones plausibles, de la misma extensión, sin «todas/ninguna de las anteriores».
- Una pieza complementaria (video, infografía, pódcast) se anuncia donde va con <aside data-nota="produccion"><p>PIEZA SUGERIDA · tipo · qué muestra</p></aside> y su guion queda en el Anexo C.
- Las imágenes y las gráficas se piden en <aside data-nota="imagen"><p>qué muestra y por qué ayuda. Texto alternativo: …</p></aside>; no toda lección necesita una.`

const GUION_SHAPE: Record<string, string> = {
  OVA: SCREENS_CANON,
  LECTURA: `Guion de lectura interactiva por apartados: <h2> por apartado, el texto completo en párrafos, y al final de cada apartado una «Comprobación» con una pregunta de selección única (cuatro opciones de igual extensión, la correcta marcada con «(correcta)» y su retroalimentación).`,
  VIDEO: `Guion técnico de video por escenas: una tabla con las columnas <th>Escena</th><th>Lo que se dice</th><th>Lo que se ve</th><th>Tiempo</th>. «Lo que se dice» es la locución completa; «Lo que se ve» describe plano, texto en pantalla y gráficos. Al final, la duración total estimada.`,
  PODCAST: `Guion de pódcast a varias voces: una tabla con <th>Voz</th><th>Texto</th><th>Nota (música, efecto, pausa)</th>, con apertura, desarrollo y cierre. Indica la duración estimada.`,
  INTERACTIVE: `${SCREENS_CANON}

En una presentación interactiva la mayoría de las pantallas son «Infografía con puntos»: la Imagen sugerida describe el fondo de la escena y los Elementos son sus puntos activos («Rótulo — lo que muestra al pulsarlo», máximo cinco por escena).`,
  INFOGRAFIA: `Guion de infografía: título, subtítulo, los bloques de información en el orden de lectura (una tabla con <th>Bloque</th><th>Texto</th><th>Dato o ícono</th>), la jerarquía visual y la fuente de cada dato.`,
  JUEGO: `Guion de juego: propósito de aprendizaje, mecánica, niveles o retos (tabla <th>Reto</th><th>Qué hace quien juega</th><th>Retroalimentación</th>), puntaje y condición de victoria.`,
  ROUTE: `Ruta de aprendizaje por módulos: <h2> por módulo con sus resultados, temas y una tabla de actividades (<th>Actividad</th><th>Tipo</th><th>Peso</th><th>Duración</th>).`,
  CUESTIONARIO: `Cuestionario: para cada pregunta un <h3> «Pregunta N», el enunciado (un caso breve cuando sirva para analizar), cuatro opciones a), b), c) y d) de igual extensión y sin opciones parcialmente correctas, la clave («Respuesta correcta: …») y la retroalimentación de cada opción.`,
  TAREA: `Tarea: propósito, consigna, pasos numerados, entregable (formato, extensión), criterios de evaluación y una rúbrica en tabla (<th>Criterio</th><th>Excelente</th><th>Aceptable</th><th>Insuficiente</th>).`,
  IMPORT: `Guion del recurso por partes, con su texto completo y las notas de producción de cada parte.`,
}

/** Dónde rinde cada recuadro según lo que se guioniza. */
const VISUAL_BY_KIND: Record<string, string> = {
  OVA: 'Cada lección lleva al menos: el recuadro de producción de su frase de impacto, una imagen o gráfica cuando un dato o un caso lo pida, un esquema por cada proceso, jerarquía o comparación que hoy esté contado en prosa, el recuadro de interacción delante de cada interactivo, una instrucción para el estudiante antes de cada actividad y una idea clave al cerrar.',
  LECTURA: 'Cada apartado abre con una instrucción para el estudiante (qué buscar al leer) y cierra con una idea clave. Los procesos, las jerarquías y las comparaciones se dibujan en un esquema además de explicarse. Los datos y los casos piden su imagen o gráfica (di el tipo: barras, líneas, mapa, foto del caso). Las notas al margen llevan glosario, datos curiosos y preguntas de reflexión. La maquetación (destacados, infografía, saltos de página) va en recuadros de producción.',
  VIDEO: 'Además de la tabla de escenas: recuadros de producción para música, ritmo y transiciones; de imagen o gráfica para cada gráfico animado, rótulo o material de apoyo; un esquema del arco del video al inicio; y notas al margen para quien locuta (énfasis, pausas, intención).',
  PODCAST: 'Además de la tabla de voces: recuadros de producción para cortinas, efectos y silencios; un esquema de la estructura del episodio al inicio; y notas al margen con la intención de cada voz.',
  INFOGRAFIA: 'El esquema es el centro: dibuja la estructura de lectura de la infografía. Cada ícono, gráfica o ilustración tiene su recuadro de imagen; la paleta, la jerarquía y el formato van en producción.',
  JUEGO: 'Un esquema con el flujo de niveles o retos; un recuadro de interacción por mecánica; instrucciones para el estudiante tal como las leerá; y producción para sonidos, puntaje y estados.',
  CUESTIONARIO: 'Instrucciones para el estudiante al inicio y antes de cada bloque de preguntas; una idea clave con el criterio que evalúa cada pregunta; notas al margen para el docente (dificultad, error frecuente); imagen o gráfica cuando la pregunta se apoya en un dato.',
  TAREA: 'Instrucciones para el estudiante paso a paso; un esquema del proceso de entrega; idea clave con lo que se evalúa; notas al margen para el docente; producción para los archivos o plantillas que se adjuntan.',
  ROUTE: 'Un esquema de la ruta completa al inicio y otro por módulo; instrucciones para el estudiante en cada actividad; notas al margen para el docente.',
}

/** El lenguaje visual de un guion que se entrega como documento. */
function visualLanguage(kind: string): string {
  const tones = LB_NOTE_TONES.map((tone) => `  · <aside data-nota="${tone}">…</aside> — ${LB_NOTE_SPECS[tone].label}: ${LB_NOTE_SPECS[tone].hint}.`).join('\n')
  return `LENGUAJE VISUAL DEL GUION (obligatorio)
El guion debe leerse de un vistazo: quien lo abre distingue por el color qué es texto del recurso y qué es indicación. Usa recuadros de color, cada uno con párrafos o listas dentro:
${tones}
- Un esquema se escribe como lista dentro de su recuadro: <ol> cuando hay orden (se dibuja como flujo con flechas, de dos a seis pasos de pocas palabras) y <ul> cuando son partes de un todo. Debajo de la lista, un párrafo que diga qué debe entender quien lo mira.
- Una gráfica se pide en un recuadro de imagen con: tipo de gráfica, variables de cada eje, datos o fuente de los datos, y qué conclusión debe verse. Si los datos están en el contenido, ponlos además en una <table>.
- Resalta con <mark> los términos que el recurso define y las cifras que no pueden cambiar.
- Los recuadros son breves (una a tres frases) y van junto a lo que comentan, no agrupados al final. No conviertas en recuadro el contenido que el estudiante debe leer: ese va en el cuerpo.
${VISUAL_BY_KIND[kind] || VISUAL_BY_KIND.LECTURA}`
}

/** Qué contiene la Escritura según el tipo: contenido para aprender o base de la actividad. */
function escrituraShape(kind: string): string {
  if (kind === 'CUESTIONARIO') return 'El contenido base del cuestionario: lo que se evalúa, los conceptos y casos de los que saldrán las preguntas, con sus fuentes.'
  if (kind === 'TAREA') return 'El contenido base de la tarea: el propósito, los conceptos que pone en juego y el caso o problema que la sostiene, con sus fuentes.'
  return 'El contenido temático completo del recurso: introducción, desarrollo por temas (<h2> por tema, <h3> por subtema), ejemplos situados en el contexto del curso, una síntesis y las referencias. Prosa completa, no listas de frases sueltas.'
}

export function writingPrompt(options: {
  stage: LbWritingStage
  mode: 'draft' | 'revise'
  workspaceName: string
  directives: LbDirectives
  resource: { kind: string; title: string; course?: string | null; unit?: string | null }
  planning: LbPlanningContext[]
  sources: Array<{ name: string; text: string }>
  /** Diseño del OVA: 'slides' (por pantallas) o lecciones tipo Rise. */
  layout?: string
  current: string
  escritura?: string
  instruction: string
  web: boolean
}): string {
  const { stage, mode, directives, resource } = options
  const spec = kindSpec(resource.kind)
  const ai = directives.instructional.ai
  const budget = 50_000
  const perSource = options.sources.length ? Math.max(4000, Math.floor(budget / options.sources.length)) : 0
  const corpus = options.sources.map((source) => `### INSUMO: ${source.name}\n${source.text.slice(0, perSource)}`).join('\n\n')
  // Un OVA de lecciones (tipo Rise) se guioniza en hoja vertical; solo el de
  // pantallas va por pantallas.
  const rise = resource.kind === 'OVA' && options.layout !== 'slides'
  // El guion por pantallas se entrega en PowerPoint y ya tiene su forma; los demás son documentos ilustrados.
  const illustrated = stage === 'GUION' && !(resource.kind === 'INTERACTIVE' || (resource.kind === 'OVA' && options.layout === 'slides'))
  const shape = stage === 'GUION' ? (rise ? RISE_CANON : GUION_SHAPE[resource.kind] || GUION_SHAPE.OVA) : escrituraShape(resource.kind)

  return `Eres ${stage === 'GUION' ? 'diseñador instruccional y guionista' : 'autor disciplinar'} de ${options.workspaceName}. Escribes ${stage === 'GUION' ? 'el GUION (la adecuación instruccional, narrativa y didáctica)' : 'la ESCRITURA (el contenido)'} de un recurso de tipo «${spec.label}» titulado «${resource.title}», del curso «${resource.course || '—'}», unidad «${resource.unit || '—'}».
${planningPrompt(options.planning)}

${stage === 'GUION' && options.escritura ? `ESCRITURA APROBADA DE LA QUE PARTE ESTE GUION (respeta su contenido; adécualo, no lo reemplaces):\n${options.escritura}\n` : ''}
${corpus ? `INSUMOS DEL EXPERTO DISCIPLINAR (fuente principal de contenido):\n${corpus}\n` : ''}
${options.current ? `LO QUE YA ESTÁ ESCRITO:\n${options.current}\n` : ''}
${options.instruction ? `INDICACIÓN DE QUIEN ESCRIBE:\n${options.instruction}\n` : ''}
${mode === 'revise' ? 'TAREA: devuelve el documento completo ya modificado según la indicación, conservando intacto lo que la indicación no toca: su texto, y también su forma (cada <aside data-nota>, tabla, enlace, imagen, resaltado y nivel de título sigue como está).' : 'TAREA: escribe el documento completo.'}

FORMA DEL DOCUMENTO:
${shape}
${illustrated ? `\n${visualLanguage(resource.kind)}\n` : ''}
ESTILO DEL WORKSPACE:
Tono: ${ai.tone}
Nivel de lectura: ${ai.readingLevel}
Norma de citación: ${ai.citationStyle}
${ai.instructions ? `Manual de estilo:\n${ai.instructions}` : ''}

REGLAS:
- Español formal de Colombia, claro y sin lenguaje comercial. Tratamiento coherente en todo el documento.
- ${options.web
    ? 'Puedes buscar en la web para actualizar datos, normas y ejemplos. Prefiere fuentes académicas, oficiales o de organismos reconocidos. Cada dato tomado de la web se cita en el texto y entra en «sources».'
    : 'No tienes búsqueda web: usa solo los insumos, la planeación y lo ya escrito. No inventes cifras, normas ni referencias.'}
- No inventes referencias bibliográficas: cita solo fuentes reales que estén en los insumos, en la planeación o que hayas consultado.
${mode === 'revise' ? `- Lo ya escrito está en HTML. Conserva todas sus etiquetas y atributos, aunque no estén en la lista siguiente; la lista vale para lo que añadas.\n` : ''}- El HTML solo puede usar: h2, h3, p, strong, em, ${illustrated ? 'mark, ' : ''}ul, ol, li, blockquote, table, tr, th, td, a (con href https)${illustrated ? ' y aside con su atributo data-nota' : ''}. Nada de estilos, clases, scripts ni imágenes.

Devuelve SOLO un objeto JSON, sin Markdown alrededor, con esta forma exacta:
{ "html": "<h2>…</h2><p>…</p>", "notes": "una o dos frases: qué hiciste y qué falta decidir", "sources": [ { "title": "", "url": "https://…" } ] }`
}

/**
 * Lo que devolvió la IA, ya normalizado. Sin búsqueda web, una fuente solo se
 * acepta si su dirección aparece en lo que se le dio (insumos, planeación, lo
 * escrito): así no se cuela una referencia inventada con apariencia de real.
 */
export function finishWriting(data: any, webSources: Array<{ title: string; url: string }> = [], knownText?: string) {
  const html = typeof data?.html === 'string' ? data.html.slice(0, 400_000) : ''
  const listed: Array<{ title: string; url: string }> = Array.isArray(data?.sources) ? data.sources : []
  const seen = new Set<string>()
  const sources = [...listed, ...webSources]
    .map((row) => ({ title: String(row?.title || row?.url || '').slice(0, 300), url: String(row?.url || '').slice(0, 1000) }))
    .filter((row) => /^https?:\/\//i.test(row.url) && !seen.has(row.url) && seen.add(row.url))
    .filter((row) => knownText === undefined || knownText.includes(row.url))
    .slice(0, 30)
  return { html, notes: typeof data?.notes === 'string' ? data.notes.slice(0, 600) : '', sources }
}
