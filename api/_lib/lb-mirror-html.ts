/**
 * Learning Builder · la capa editable de una pieza producida.
 *
 * El compromiso es que el archivo original no se toca. Lo que se sirve es ese
 * mismo HTML con un añadido al final de la cabecera: una etiqueta <base> para
 * que sus rutas relativas encuentren los archivos, y un script que aplica los
 * retoques guardados.
 *
 * Los retoques se aplican en el navegador, no aquí, y esa decisión es el
 * corazón del asunto. Numerar los nodos de un HTML con expresiones regulares
 * en el servidor y volver a numerarlos con el DOM en el editor daría dos
 * numeraciones distintas en cuanto el documento traiga una etiqueta mal
 * cerrada o un <tbody> implícito — y entonces un retoque caería sobre el
 * párrafo equivocado. Con una sola implementación, la del navegador, eso no
 * puede pasar: el editor y la página publicada recorren el documento igual.
 *
 * Hay tres numeraciones porque se cuentan tres cosas: los textos sueltos, las
 * imágenes y los bloques donde se puede insertar o quitar contenido. Las tres
 * salen del mismo recorrido, en orden de lectura.
 *
 * El precio es un parpadeo mientras el script se ejecuta, y por eso la página
 * arranca oculta y se revela al terminar, con un plazo de seguridad para que
 * un fallo del script nunca deje la pieza en blanco.
 */
import { blocksCss, escapeHtml, widgetsScript } from '../../src/learning/lib/render-ova.js'
import { KIT_MARK, kitHostCss } from '../../src/learning/lib/render-ova-kit.js'
import type { LbPatch } from '../../src/learning/lib/final.js'
import { applyAttrEdits, applyScriptEdits, applyStyleEdits, pageAttrs, scriptLists, scriptRules, scriptStrings, styleImages, styleVars } from './lb-script-text.js'

/**
 * JSON seguro dentro de un <script>: un texto retocado que contenga
 * «</script>» cerraría la etiqueta y el resto se pintaría como contenido.
 */
function jsonInScript(value: unknown): string {
  return JSON.stringify(value).replace(/<\//g, '<\\/')
}

/**
 * Los tres recorridos, compartidos por el editor y por la página publicada.
 * Cambiar cualquiera invalida los retoques ya guardados, así que no se tocan
 * sin migrar lo guardado.
 *
 * Un bloque es un elemento de nivel de bloque que no contiene a otro de la
 * lista: es decir, la unidad más pequeña que una persona reconocería como
 * «esto de aquí». Contar también los contenedores llenaría la página de
 * sitios donde insertar y ninguno sería el que se quiere.
 */
const WALKERS = `
var LB_BLOQUES = 'p,h1,h2,h3,h4,h5,h6,ul,ol,table,figure,blockquote,img,video,hr,pre';

function lbTextNodes(){
  var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: function(node){
      var parent = node.parentNode;
      if (!parent) return NodeFilter.FILTER_REJECT;
      var tag = parent.nodeName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE' || tag === 'TITLE') {
        return NodeFilter.FILTER_REJECT;
      }
      // Un componente de la biblioteca se edita entero, desde su formulario.
      if (parent.closest && parent.closest('[data-lb-kit]')) return NodeFilter.FILTER_REJECT;
      return node.nodeValue && node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  var found = [], node;
  while ((node = walker.nextNode())) found.push(node);
  return found;
}

// Lo que anuncia el lector de pantalla también es texto de la pieza: los
// elementos con nombre accesible propio se numeran para poder cambiarlo.
function lbArias(){
  return Array.prototype.slice.call(document.body.querySelectorAll('[aria-label]')).filter(function(el){
    return !el.closest('[data-lb-kit],[data-lb-barra],[data-lb-guion]');
  });
}

function lbImages(){
  return Array.prototype.slice.call(document.body.querySelectorAll('img')).filter(function(img){ return !img.closest('[data-lb-kit]'); });
}

// Los enlaces y los medios —video, audio, incrustado— también se numeran: su
// dirección es contenido, y se cambia como se cambia un texto.
function lbFuera(el){ return !!el.closest('[data-lb-kit],[data-lb-guion],[data-lb-barra]'); }
function lbLinks(){
  return Array.prototype.slice.call(document.body.querySelectorAll('a[href]')).filter(function(a){ return !lbFuera(a); });
}
function lbMedia(){
  return Array.prototype.slice.call(document.body.querySelectorAll('video,audio,iframe')).filter(function(m){ return !lbFuera(m); });
}
function lbPonerMedio(m, url){
  if (m.tagName === 'IFRAME') { m.setAttribute('src', url); return; }
  var fuente = m.querySelector('source');
  if (!m.hasAttribute('src') && fuente) fuente.setAttribute('src', url); else m.setAttribute('src', url);
  try { m.load(); } catch (e) {}
}

function lbBlocks(){
  var todos = Array.prototype.slice.call(document.body.querySelectorAll(LB_BLOQUES));
  return todos.filter(function(el){
    if (el.closest('[data-lb-kit]')) return false;
    if (el.querySelector(LB_BLOQUES)) return false;
    var txt = (el.textContent || '').trim();
    return txt.length > 0 || el.tagName === 'IMG' || el.tagName === 'HR' || el.tagName === 'VIDEO';
  });
}
`

/**
 * Aplica los retoques. Los que cambian la estructura van al final y de atrás
 * hacia delante, porque insertar o quitar desplaza todo lo que viene después
 * y las posiciones guardadas son las del documento original.
 */
const APPLY = `
/**
 * Los retoques se guardan por posición en el documento original. Quitar un
 * bloque o insertar una copia desplaza todo lo que viene detrás, así que cada
 * nodo se queda con su número de origen antes de tocar nada: el editor numera
 * con él, y no con el lugar en que el nodo haya quedado.
 */
function lbNumerar(){
  var t = lbTextNodes(), i = lbImages(), b = lbBlocks();
  t.forEach(function(n, k){ n.__lbN = k; });
  i.forEach(function(n, k){ n.__lbN = k; });
  b.forEach(function(n, k){ n.__lbN = k; });
  lbLinks().forEach(function(n, k){ n.__lbN = k; });
  lbMedia().forEach(function(n, k){ n.__lbN = k; });
  lbArias().forEach(function(n, k){ n.__lbN_al = k; });
  window.__lbTotales = { t: t.length, i: i.length, b: b.length };
}
function lbApply(patches){
  var textos = lbTextNodes(), imagenes = lbImages(), bloques = lbBlocks(), enlaces = lbLinks(), medios = lbMedia(), arias = lbArias();

  patches.filter(function(p){ return p.op === 'link'; }).forEach(function(p){
    var a = enlaces[p.at];
    if (!a) return;
    a.setAttribute('href', p.url);
    if (p.blank === true) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); }
    else if (p.blank === false) a.removeAttribute('target');
  });
  patches.filter(function(p){ return p.op === 'media'; }).forEach(function(p){
    if (medios[p.at]) lbPonerMedio(medios[p.at], p.url);
  });
  patches.filter(function(p){ return p.op === 'alt'; }).forEach(function(p){
    if (imagenes[p.at]) imagenes[p.at].setAttribute('alt', p.value);
  });
  patches.filter(function(p){ return p.op === 'aria'; }).forEach(function(p){
    if (arias[p.at] && typeof p.value === 'string' && p.value) arias[p.at].setAttribute('aria-label', p.value);
  });

  patches.filter(function(p){ return p.op === 'text'; }).forEach(function(p){
    var node = textos[p.at];
    if (!node) return;
    var raw = node.nodeValue || '';
    // Se conservan los espacios de alrededor: entre etiquetas en línea
    // —«Hola <b>mundo</b>»— ese espacio es lo único que separa las palabras.
    var lead = (raw.match(/^\\s*/) || [''])[0];
    var trail = (raw.match(/\\s*$/) || [''])[0];
    // Un salto de línea escrito en el editor se ve: en HTML, sin esto, sería un espacio.
    var padre = node.parentNode;
    if (/\\n/.test(p.value) && padre && padre.namespaceURI === 'http://www.w3.org/1999/xhtml' && !/^(PRE|TEXTAREA|OPTION)$/.test(padre.nodeName)) {
      var renglones = document.createElement('span');
      renglones.style.whiteSpace = 'pre-line';
      padre.insertBefore(renglones, node);
      if (lead) padre.insertBefore(document.createTextNode(lead), renglones);
      if (trail) padre.insertBefore(document.createTextNode(trail), renglones.nextSibling);
      renglones.appendChild(node);
      node.nodeValue = p.value;
      return;
    }
    node.nodeValue = lead + p.value + trail;
  });

  patches.filter(function(p){ return p.op === 'image'; }).forEach(function(p){
    var img = imagenes[p.at];
    if (!img) return;
    img.setAttribute('src', p.url);
    // Con srcset puesto, el navegador ignoraría el src nuevo.
    img.removeAttribute('srcset');
    if (p.alt !== undefined) img.setAttribute('alt', p.alt);
  });

  // Un bloque reescrito por dentro: el que lleva formato en parte de su texto.
  patches.filter(function(p){ return p.op === 'html'; }).forEach(function(p){
    var el = bloques[p.at];
    if (!el) return;
    el.innerHTML = p.html;
    el.__lbRico = 1;
  });

  // El formato de un bloque: declaraciones sueltas que se suman a su estilo.
  patches.filter(function(p){ return p.op === 'fmt'; }).forEach(function(p){
    var el = bloques[p.at];
    if (!el || !el.style) return;
    String(p.value).split(';').forEach(function(d){
      var c = d.indexOf(':');
      if (c > 0) el.style.setProperty(d.slice(0, c).trim(), d.slice(c + 1).trim());
    });
    el.__lbFmt = String(p.value);
  });

  var estructura = patches.filter(function(p){ return p.op === 'insert' || p.op === 'remove'; });
  // En el mismo sitio, primero lo que se inserta y después lo que se quita:
  // lo insertado se coloca respecto a un bloque que tiene que seguir ahí.
  estructura.sort(function(a, b){ return b.at - a.at || (a.op === 'remove' ? 1 : 0) - (b.op === 'remove' ? 1 : 0); });
  estructura.forEach(function(p){
    var el = bloques[p.at];
    if (!el || !el.parentNode) return;
    if (p.op === 'remove') { el.parentNode.removeChild(el); return; }
    var envoltorio = document.createElement('div');
    envoltorio.innerHTML = p.html;
    var nuevos = Array.prototype.slice.call(envoltorio.childNodes);
    var ancla = p.where === 'before' ? el : el.nextSibling;
    nuevos.forEach(function(n){ el.parentNode.insertBefore(n, ancla); });
  });
}
`

const REVEAL = `
function lbReveal(){ document.documentElement.classList.remove('lb-pending'); }
`

/**
 * El <base> que esta capa añade tiene un efecto que no se ve hasta que se
 * pulsa: un enlace «#algo» deja de resolverse contra la página y pasa a
 * resolverse contra la carpeta del paquete, así que el clic se va del
 * documento. En una lectura con tabla de contenido eso significa que ninguna
 * de sus entradas funciona dentro del builder, aunque funcionen en el paquete
 * entregado, que no lleva <base>.
 *
 * Aquí se les devuelve su sentido original —saltar dentro del documento— sin
 * tocar el HTML de la pieza: se atiende el clic, se busca el destino y se
 * desplaza. Si el destino no está, no se hace nada y el enlace sigue su curso,
 * porque puede apuntar a otra parte del paquete.
 */
const FRAGMENTOS = `
(function(){
  function lbDestino(hash){
    if (!hash || hash.length < 2) return null;
    var id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch (e) {}
    return document.getElementById(id) ||
      document.getElementsByName(id)[0] || null;
  }
  // Al abrir con un «#algo» en la dirección, el navegador tampoco acierta:
  // se coloca a mano una vez que el documento está entero.
  function lbAlAbrir(){
    var nodo = lbDestino(location.hash);
    if (nodo) nodo.scrollIntoView();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lbAlAbrir);
  else lbAlAbrir();
  document.addEventListener('click', function(event){
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!link || link.target === '_blank') return;
    var href = link.getAttribute('href') || '';
    if (href.charAt(0) !== '#') return;
    var nodo = lbDestino(href);
    if (!nodo) return;
    event.preventDefault();
    // Sin «behavior»: manda el scroll-behavior que la pieza tenga en su CSS,
    // que es lo que haría un salto de ancla de verdad.
    nodo.scrollIntoView({ block: 'start' });
    try { history.replaceState(null, '', location.pathname + location.search + href); } catch (e) {}
  }, true);
})();
`

/**
 * Los enlaces a otras páginas del paquete tienen que volver al visor, no al
 * almacenamiento: de otro modo la segunda página se serviría cruda, sin sus
 * retoques. Los enlaces a fuera se dejan como están.
 */
function linkRewriter(viewBase: string, packageRoot: string, baseHref: string): string {
  return `
(function(){
  var viewBase = ${jsonInScript(viewBase)};
  var pkgRoot = ${jsonInScript(packageRoot)};
  var pageBase = ${jsonInScript(baseHref)};
  document.addEventListener('click', function(event){
    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!link || link.target === '_blank') return;
    var href = link.getAttribute('href') || '';
    if (/^(#|mailto:|tel:|javascript:)/i.test(href)) return;
    var resolved;
    try { resolved = new URL(href, pageBase); } catch (e) { return; }
    // Solo se desvían las páginas del propio paquete: lo de fuera se abre igual.
    if (resolved.href.indexOf(pkgRoot) !== 0) return;
    if (!/\\.x?html?$/i.test(resolved.pathname)) return;
    event.preventDefault();
    location.href = viewBase + encodeURIComponent(resolved.href.slice(pkgRoot.length));
  }, true);
})();
`
}

/**
 * El puente del editor: convierte la pieza en algo que se puede tocar y le
 * cuenta al panel lo que se hace. Solo se inyecta dentro del builder.
 *
 * Los textos se editan en el sitio; lo demás —cambiar una imagen, añadir o
 * quitar un bloque— lo resuelve el panel, que es quien tiene el selector de
 * archivos y la paleta. Aquí solo se señala dónde.
 */
const EDITOR_BRIDGE = `
(function(){
  var textos = lbTextNodes(), imagenes = lbImages(), bloques = lbBlocks();
  // Las lecciones hechas con bloques de Rise traen sus propios mandos para
  // mover y quitar bloques: ahí no se ofrece la barra de insertar HTML.
  if (window.__lbRiseNativo) bloques = [];
  // En la portada de un Rise, el título, la imagen y el índice no cambian de
  // sitio: los pone el reproductor. Los bloques son los de la presentación.
  if (window.__lbRisePortada) bloques = bloques.filter(function(el){ return !el.closest('[data-lb-fijo]'); });
  // Lo que no trae número de origen llegó con un retoque —la copia de un
  // bloque—: no entra en la numeración y se edita por su cuenta, más abajo.
  var totales = window.__lbTotales || null;
  function lbSuyos(items){ return totales ? items.filter(function(x){ return x.__lbN !== undefined; }) : items; }
  function lbNum(x, k){ return x.__lbN !== undefined ? x.__lbN : k; }
  textos = lbSuyos(textos); imagenes = lbSuyos(imagenes); bloques = lbSuyos(bloques);
  // Los nombres accesibles llevan su número de origen: una copia no lo trae y no se ofrece.
  lbArias().forEach(function(el, k){
    if (totales && el.__lbN_al === undefined) return;
    el.setAttribute('data-lb-al', String(el.__lbN_al !== undefined ? el.__lbN_al : k));
  });

  function lbAntes(a, b){
    return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  /**
   * Dónde empieza cada división dentro de una de las numeraciones. Las dos
   * listas van en orden de lectura, así que se recorren a la vez y no hace
   * falta comparar todo contra todo.
   */
  function lbInicios(items, cabezas){
    var inicio = [], i = 0;
    for (var s = 0; s < cabezas.length; s++) {
      while (i < items.length && lbAntes(items[i], cabezas[s])) i++;
      inicio.push(i < items.length ? lbNum(items[i], i) : (totales ? 1e9 : i));
    }
    return inicio;
  }

  /**
   * Las divisiones del documento. No se inventan: se leen de sus propios
   * encabezados, tomando el nivel más alto que se repita, que es el que marca
   * las secciones de verdad y no sus subapartados. Una lectura larga trae su
   * índice escrito y esto es exactamente ese índice.
   *
   * Lo que se numera sigue siendo el documento entero. Estas divisiones solo
   * dicen por dónde va cada una, y por eso partir la lectura en el menú no
   * invalida ningún retoque ya guardado.
   */
  var cabezas = [];
  for (var nivel = 1; nivel <= 3 && !cabezas.length; nivel++) {
    var halladas = Array.prototype.slice.call(document.body.querySelectorAll('h' + nivel));
    if (halladas.length >= 3) cabezas = halladas.slice(0, 200);
  }

  var enTextos = lbInicios(textos, cabezas);
  var enImagenes = lbInicios(imagenes, cabezas);
  var enBloques = lbInicios(bloques, cabezas);
  // El rótulo se toma ahora, antes de que el paso del ratón cuelgue barras de
  // botones dentro de los encabezados.
  var secciones = cabezas.map(function(el, index){
    return {
      title: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 160) || ('Sección ' + (index + 1)),
      t: enTextos[index], i: enImagenes[index], b: enBloques[index]
    };
  });

  // El texto dibujado dentro de una figura (SVG) no admite un <span>: dejaría de
  // verse. Se envuelve en su propio <tspan> y se reescribe desde el panel, que
  // ahí no se puede teclear en el sitio. Lo que el SVG no dibuja —su título, su
  // descripción— conserva su número y no se envuelve.
  var LB_SVG = 'http://www.w3.org/2000/svg';
  function lbHueco(node){
    var p = node.parentNode;
    if (!p || p.namespaceURI !== LB_SVG) {
      var span = document.createElement('span');
      span.className = 'lb-slot';
      span.setAttribute('contenteditable', 'plaintext-only');
      return span;
    }
    if (!/^(text|tspan|textPath)$/.test(p.localName)) return null;
    var ts = document.createElementNS(LB_SVG, 'tspan');
    ts.setAttribute('class', 'lb-slot');
    return ts;
  }
  textos.forEach(function(node, index){
    var span = lbHueco(node);
    if (!span) return;
    span.setAttribute('data-lb-t', String(lbNum(node, index)));
    node.parentNode.insertBefore(span, node);
    span.appendChild(node);
    // Lo que decía al llegar: sirve para reconocer el mismo texto en el programa.
    span.__lbAntes = (node.nodeValue || '').trim();
  });

  // Una pieza por pantallas —un carrusel, una presentación— deja fuera de
  // juego todo lo que no está a la vista: marca esas pantallas como inertes
  // para que el tabulador no entre en ellas. Para quien navega es lo correcto;
  // para quien edita significa que no puede poner el cursor en ningún texto
  // que no sea de la primera pantalla. Dentro del editor nada es inerte, y se
  // vigila, porque la pieza lo vuelve a marcar cada vez que cambia de pantalla.
  function lbDespertar(){
    var dormidos = document.querySelectorAll('[inert]');
    for (var d = 0; d < dormidos.length; d++) dormidos[d].removeAttribute('inert');
  }
  lbDespertar();
  try {
    new MutationObserver(lbDespertar).observe(document.documentElement, {
      attributes: true, attributeFilter: ['inert'], subtree: true
    });
  } catch (e) {}

  // Mientras se escribe, las teclas son del texto: en esas mismas piezas las
  // flechas cambian de pantalla, y mover el cursor se llevaría la pieza.
  window.addEventListener('keydown', function(event){
    var t = event.target;
    if (t && t.closest && t.closest('[data-lb-t],[data-lb-ct],[data-lb-guion],[data-lb-barra]')) event.stopPropagation();
  }, true);

  // Deshacer y rehacer son del panel, que es quien guarda: fuera de un texto,
  // Ctrl/Cmd + Z se le pasa. Dentro, deshace lo tecleado, como siempre.
  window.addEventListener('keydown', function(event){
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    var k = String(event.key).toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    var t = event.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    // Los campos del cajón viven en su propia raíz: desde fuera solo se ve su casa.
    if (t && t.closest && t.closest('[data-lb-guion],[data-lb-barra]')) return;
    event.preventDefault();
    avisar({ type: k === 'y' || event.shiftKey ? 'redo' : 'undo' });
  }, true);

  imagenes.forEach(function(img, index){
    img.setAttribute('data-lb-i', String(lbNum(img, index)));
    img.classList.add('lb-img');
  });

  bloques.forEach(function(el, index){
    el.setAttribute('data-lb-b', String(lbNum(el, index)));
    el.classList.add('lb-block');
  });
  lbLinks().forEach(function(a){ if (a.__lbN !== undefined) a.setAttribute('data-lb-a', String(a.__lbN)); });
  lbMedia().forEach(function(m){ if (m.__lbN !== undefined) m.setAttribute('data-lb-m', String(m.__lbN)); });

  function avisar(mensaje){
    mensaje.source = 'lb-mirror';
    parent.postMessage(mensaje, '*');
  }

  // ── Las copias ──
  // Un bloque duplicado o movido vive en su propio retoque, con su HTML. Su
  // texto se edita en el sitio igual que el de cualquier otro, y lo que se
  // guarda es la copia entera, ya limpia de las marcas del editor.
  function lbLimpia(el, id){
    var c = lbLimpiaNodo(el);
    c.setAttribute('data-lb-copia', id);
    return c.outerHTML;
  }
  function lbLimpiaNodo(el){
    var c = el.cloneNode(true);
    Array.prototype.slice.call(c.querySelectorAll('script,[data-lb-barra],.lb-bar,.lb-kitbar')).forEach(function(x){ x.parentNode.removeChild(x); });
    Array.prototype.slice.call(c.querySelectorAll('span.lb-slot,tspan.lb-slot')).forEach(function(x){
      while (x.firstChild) x.parentNode.insertBefore(x.firstChild, x);
      x.parentNode.removeChild(x);
    });
    [c].concat(Array.prototype.slice.call(c.querySelectorAll('*'))).forEach(function(x){
      ['data-lb-t', 'data-lb-ct', 'data-lb-i', 'data-lb-b', 'data-lb-a', 'data-lb-m', 'data-lb-al', 'data-lb-bar', 'contenteditable'].forEach(function(a){ x.removeAttribute(a); });
      ['lb-block', 'lb-sel', 'lb-mov', 'lb-img', 'lb-changed', 'lb-slot', 'lb-aqui', 'lb-foco'].forEach(function(k){ x.classList.remove(k); });
      if (x.getAttribute('class') === '') x.removeAttribute('class');
    });
    c.normalize();
    return c;
  }
  // Los textos de una copia, o de un bloque reescrito, no tienen número de
  // origen: se editan en el sitio y lo que se guarda es su bloque entero.
  function lbEditable(el){
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), n, suyos = [];
    while ((n = w.nextNode())) if (n.nodeValue && n.nodeValue.trim()) suyos.push(n);
    suyos.forEach(function(node){
      var span = lbHueco(node);
      if (!span) return;
      span.setAttribute('data-lb-ct', '');
      node.parentNode.insertBefore(span, node); span.appendChild(node);
    });
  }
  function lbGuardar(el){
    var copia = el.getAttribute('data-lb-copia');
    if (copia) avisar({ type: 'copy-update', id: copia, html: lbLimpia(el, copia) });
    else if (el.hasAttribute('data-lb-b')) avisar({ type: 'html', at: Number(el.getAttribute('data-lb-b')), html: lbLimpiaNodo(el).innerHTML });
  }
  var copias = Array.prototype.slice.call(document.body.querySelectorAll('[data-lb-copia]'));
  copias.forEach(function(el){ el.classList.add('lb-block'); lbEditable(el); });
  bloques.forEach(function(el){ if (el.__lbRico) lbEditable(el); });
  var copiaPendiente = {};
  document.addEventListener('input', function(event){
    var span = event.target && event.target.closest ? event.target.closest('[data-lb-ct]') : null;
    var el = span ? span.closest('[data-lb-copia],[data-lb-b]') : null;
    if (!el) return;
    span.classList.add('lb-changed');
    var id = el.getAttribute('data-lb-copia') || ('b' + el.getAttribute('data-lb-b'));
    clearTimeout(copiaPendiente[id]);
    copiaPendiente[id] = setTimeout(function(){ lbGuardar(el); }, 350);
  });

  // Lo escrito en un hueco, con sus saltos de línea: el navegador puede ponerlos como <br>.
  function lbDicho(span){
    if (!span.querySelector('br')) return span.textContent || '';
    var c = span.cloneNode(true);
    Array.prototype.slice.call(c.querySelectorAll('br')).forEach(function(br){ br.parentNode.replaceChild(document.createTextNode('\\n'), br); });
    return c.textContent || '';
  }
  document.addEventListener('input', function(event){
    var span = event.target && event.target.closest ? event.target.closest('[data-lb-t]') : null;
    if (!span) return;
    span.classList.add('lb-changed');
    var dicho = lbDicho(span).trim();
    avisar({ type: 'text', at: Number(span.getAttribute('data-lb-t')), value: dicho });
    // Si ese mismo texto está también en el programa —el enunciado que la
    // retroalimentación repite—, se cambia allí a la vez: son la misma frase.
    if (span.__lbAntes && window.__lbGuionCambiar) window.__lbGuionCambiar(span.__lbAntes, dicho);
  });

  // Las propiedades —un color, un tamaño, el orden de los bloques— van en
  // controles que la propia pieza numera con data-lb-p.
  document.addEventListener('change', function(event){
    var control = event.target && event.target.closest ? event.target.closest('[data-lb-p]') : null;
    if (!control) return;
    avisar({ type: 'prop', at: Number(control.getAttribute('data-lb-p')), value: String(control.value) });
  });

  document.addEventListener('click', function(event){
    var target = event.target;
    if (!target || !target.closest) return;

    var accion = target.closest('[data-lb-do]');
    if (accion) {
      event.preventDefault(); event.stopPropagation();
      var kit = accion.closest('[data-lb-kit]');
      if (kit) {
        var hace = accion.getAttribute('data-lb-do'), kid = kit.getAttribute('data-lb-kit');
        if (hace === 'add-before' || hace === 'add-after') avisar({ type: hace, at: 0, copy: kid });
        else if (hace === 'kit-up' || hace === 'kit-down') {
          var hacia = hace === 'kit-up' ? -1 : 1, junto = lbVecino(kit, hacia);
          if (junto) avisar(lbAncla({ type: 'kit-move', id: kid, where: hacia < 0 ? 'before' : 'after' }, junto));
        }
        else avisar({ type: hace, id: kid, src: kit.getAttribute('data-lb-kit-src') || '' });
        return;
      }
      var bloque = accion.closest('[data-lb-b]');
      if (bloque) avisar({ type: accion.getAttribute('data-lb-do'), at: Number(bloque.getAttribute('data-lb-b')) });
      return;
    }

    var img = target.closest('[data-lb-i]');
    if (img) {
      event.preventDefault(); event.stopPropagation();
      avisar({
        type: 'image', at: Number(img.getAttribute('data-lb-i')),
        src: img.getAttribute('src') || '', alt: img.getAttribute('alt') || ''
      });
      return;
    }

    // Un enlace dentro de un texto editable navegaría al primer clic.
    if (target.closest('a')) event.preventDefault();
  }, true);

  // El vecino de un bloque es lo que tiene al lado y se puede mover: otro
  // bloque de la pieza, una copia o un componente de la biblioteca.
  function lbVecino(el, dir){
    if (!el) return null;
    var s = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
    while (s && (s.hasAttribute('data-lb-barra') || s.hasAttribute('data-lb-guion') || s.tagName === 'SCRIPT' || s.tagName === 'STYLE')) s = dir < 0 ? s.previousElementSibling : s.nextElementSibling;
    return s && (s.hasAttribute('data-lb-b') || s.hasAttribute('data-lb-copia') || s.hasAttribute('data-lb-kit')) ? s : null;
  }
  // El sitio se dice respecto a un bloque de origen, por su número, o respecto
  // a algo insertado —una copia o un componente—, por su nombre.
  function lbAncla(m, ancla){
    var cerca = ancla.getAttribute('data-lb-copia') || ancla.getAttribute('data-lb-kit');
    if (cerca) m.near = cerca; else m.at = Number(ancla.getAttribute('data-lb-b'));
    return m;
  }

  // Un componente de la biblioteca trae su propia barra: editarlo entero,
  // moverlo, duplicarlo, quitarlo o añadir otro encima o debajo.
  Array.prototype.forEach.call(document.querySelectorAll('[data-lb-kit]'), function(kit){
    var bar = document.createElement('span');
    bar.className = 'lb-kitbar';
    bar.innerHTML =
      '<button type="button" data-lb-do="add-before" title="Añadir un componente encima">+ encima</button>' +
      (lbVecino(kit, -1) ? '<button type="button" data-lb-do="kit-up" title="Subir este componente">subir</button>' : '') +
      (lbVecino(kit, 1) ? '<button type="button" data-lb-do="kit-down" title="Bajar este componente">bajar</button>' : '') +
      '<button type="button" data-lb-do="kit-edit" title="Editar este componente">editar</button>' +
      '<button type="button" data-lb-do="kit-dup" title="Duplicar este componente">duplicar</button>' +
      '<button type="button" data-lb-do="kit-remove" title="Quitar este componente">quitar</button>' +
      '<button type="button" data-lb-do="add-after" title="Añadir un componente debajo">+ debajo</button>';
    kit.appendChild(bar);
  });

  // ── La barra del elemento ──
  // Una sola barra flotante, como la de un editor visual: aparece sobre el
  // bloque por el que se pasa, se queda en el que se pulsa y dice qué es. Vive
  // en su propia raíz, fuera de la pieza, así que no deja botones dentro de
  // los párrafos ni depende de los estilos de nadie; por eso sirve también
  // para una imagen o un separador, donde no se puede colgar nada.
  if (bloques.length || copias.length) (function(){
    var NOMBRES = { P: 'Párrafo', UL: 'Lista', OL: 'Lista numerada', TABLE: 'Tabla', FIGURE: 'Figura', BLOCKQUOTE: 'Cita', IMG: 'Imagen', VIDEO: 'Video', HR: 'Separador', PRE: 'Código' };
    var ICONO = {
      lapiz: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 13l.6-2.8L10.9 3a1.3 1.3 0 0 1 1.8 0l.4.4a1.3 1.3 0 0 1 0 1.8L5.8 12.4 3 13Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
      mas: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
      imagen: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="6" cy="6.6" r="1.1" fill="currentColor"/><path d="m3 12 3.6-3.4 2.4 2 2-1.7 2 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
      doble: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 3.5v-.5a1 1 0 0 0-1-1H3.5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1H4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
      asa: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><g fill="currentColor"><circle cx="6" cy="4" r="1.2"/><circle cx="10" cy="4" r="1.2"/><circle cx="6" cy="8" r="1.2"/><circle cx="10" cy="8" r="1.2"/><circle cx="6" cy="12" r="1.2"/><circle cx="10" cy="12" r="1.2"/></g></svg>',
      sube: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 13V4M4 7.5 8 3.5l4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      baja: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v9M4 8.5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      quitar: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 4.5h9M6.5 4.5V3h3v1.5M5 4.5l.6 8h4.8l.6-8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    };
    var anfitrion = document.createElement('div');
    anfitrion.setAttribute('data-lb-barra', '');
    anfitrion.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483500;pointer-events:none';
    var sombra = anfitrion.attachShadow({ mode: 'open' });
    var estilo = document.createElement('style');
    estilo.textContent =
      '.caja{position:fixed;left:0;top:0;display:flex;flex-wrap:wrap;max-width:calc(100vw - 16px);box-sizing:border-box;align-items:center;gap:2px;padding:3px;border-radius:10px;background:#1e1b4b;color:#fff;' +
      'box-shadow:0 6px 20px rgba(15,23,42,.28);font:600 11.5px/1 system-ui,-apple-system,sans-serif;pointer-events:auto;white-space:nowrap}' +
      '.caja[hidden]{display:none}' +
      '.que{padding:0 8px 0 7px;color:#c7d2fe;letter-spacing:.02em;max-width:150px;overflow:hidden;text-overflow:ellipsis}' +
      '.sep{width:1px;height:16px;background:rgba(255,255,255,.22);margin:0 2px}' +
      'button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 8px;border-radius:7px;cursor:pointer;color:#fff}' +
      'button:hover{background:rgba(255,255,255,.18)}button:focus-visible{outline:2px solid #a5b4fc;outline-offset:1px}' +
      'button.rojo:hover{background:#e11d48}button.si{background:#e11d48}button.si:hover{background:#be123c}' +
      'button[aria-pressed="true"]{background:#4f46e5}button.t{width:26px;padding:0;justify-content:center;font:700 13px/1 Georgia,serif}' +
      'button.t.k{font-style:italic}button.t.s{font:700 11px/1 system-ui,sans-serif;width:30px}' +
      'label.tinta{position:relative;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:7px;cursor:pointer;font:700 13px/1 Georgia,serif}' +
      'label.tinta:hover{background:rgba(255,255,255,.18)}label.tinta i{position:absolute;left:6px;right:6px;bottom:3px;height:3px;border-radius:2px;background:#fff}' +
      'label.tinta input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer;padding:0;border:0}' +
      '.panel{position:fixed;top:0;right:0;bottom:0;width:min(320px,92vw);box-sizing:border-box;display:flex;flex-direction:column;background:#fff;color:#0f172a;border-left:1px solid #e2e8f0;' +
      'box-shadow:-8px 0 28px rgba(15,23,42,.16);font:400 13px/1.4 system-ui,-apple-system,sans-serif;pointer-events:auto;white-space:normal;text-align:left}' +
      '.panel.izq{right:auto;left:0;border-left:0;border-right:1px solid #e2e8f0;box-shadow:8px 0 28px rgba(15,23,42,.16)}' +
      '.panel header{display:flex;align-items:center;gap:4px;padding:12px 10px 8px 14px}.panel h2{all:unset;flex:1;font-weight:700;font-size:14px}' +
      '.panel button{color:#475569}.panel button:hover{background:#f1f5f9}.panel button:focus-visible{outline:2px solid #4f46e5;outline-offset:1px}' +
      '.panel .x{width:28px;height:28px;padding:0;justify-content:center;font-size:14px}' +
      '.tabs{display:flex;gap:14px;padding:0 14px;border-bottom:1px solid #e2e8f0}' +
      '.tabs button{height:32px;padding:0 2px;border-radius:0;border-bottom:2px solid transparent;font-weight:600}.tabs button:hover{background:none;color:#0f172a}' +
      '.tabs button[aria-selected="true"]{color:#4338ca;border-bottom-color:#4f46e5}' +
      '.cuerpo{flex:1;overflow:auto;padding:14px 14px 84px}' +
      '.g{margin:0 0 18px}.g>h3{all:unset;display:block;margin:0 0 7px;font-weight:700;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#64748b}' +
      '.panel .g>h3>button.plg{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;cursor:pointer;font:inherit;letter-spacing:inherit;text-transform:inherit;color:inherit;background:none;height:auto;padding:0}.panel .g>h3>button.plg::before{content:"";width:5px;height:5px;border-right:2px solid #94a3b8;border-bottom:2px solid #94a3b8;transform:rotate(45deg);margin:-3px 2px 0 1px;transition:transform .12s}' +
      '.g.plegado{margin-bottom:10px}.panel .g.plegado>h3>button.plg::before{transform:rotate(-45deg);margin-top:0}.g.plegado>*:not(h3){display:none}.panel .g>h3>button.plg:focus-visible{outline:2px solid #4f46e5;outline-offset:3px;border-radius:4px}' +
      '.f{display:block;margin:0 0 9px}.f>span{display:block;font-size:11.5px;color:#475569;margin:0 0 3px}' +
      '.panel textarea,.panel input[type=text]{all:unset;box-sizing:border-box;display:block;width:100%;padding:7px 9px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;color:#0f172a;background:#fff;white-space:pre-wrap;overflow-wrap:anywhere;cursor:text}' +
      '.panel input[type=text]{white-space:nowrap;overflow:hidden}.panel textarea{min-height:34px;resize:none;overflow:hidden}' +
      '.panel textarea:focus,.panel input[type=text]:focus{border-color:#4f46e5;box-shadow:0 0 0 3px rgba(79,70,229,.18)}' +
      '.mal{color:#be123c;font-size:11.5px;margin:-4px 0 8px}.nota{color:#64748b;font-size:12.5px;margin:0}' +
      'details.atajos{margin:14px 0 4px;border-top:1px solid #e2e8f0;padding-top:10px;font-size:12px;color:#475569}' +
      'details.atajos summary{cursor:pointer;font-weight:600;color:#64748b}' +
      'details.atajos dl{display:grid;grid-template-columns:auto 1fr;gap:5px 12px;margin:9px 0 0}details.atajos dt{font:600 11.5px/1.5 ui-monospace,Menlo,monospace;color:#0f172a;white-space:nowrap}details.atajos dd{margin:0}' +
      '.fila{display:flex;align-items:center;gap:8px;margin:0 0 9px;font-size:12.5px;color:#334155}.fila>span{flex:1}' +
      '.mini{width:60px;height:44px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0;background:#f8fafc}' +
      '.panel button.b{color:#3730a3;background:#eef2ff;height:28px;font-weight:600;font-size:12px}.panel button.b:hover{background:#e0e7ff}' +
      '.panel .g.cambiado>h3>button.plg::after{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:#4f46e5;margin-left:2px}' +
      '.panel .g>.pie{margin-top:8px}.panel button.enl{height:auto;padding:2px 0;background:none;color:#4f46e5;font-size:12px;font-weight:600;text-decoration:underline;text-underline-offset:2px}.panel button.enl:hover{background:none;color:#3730a3}' +
      '.panel button.b.larga{height:auto;min-height:28px;padding:6px 9px;white-space:normal;line-height:1.3;text-align:left}' +
      '.panel button.b.r{color:#be123c;background:#fff1f2}.panel button.b.r:hover{background:#ffe4e6}' +
      '.panel button.b[aria-pressed="true"]{background:#4f46e5;color:#fff}' +
      '.item{border:1px solid #e2e8f0;border-radius:10px;padding:9px 10px 2px;margin:0 0 8px}' +
      '.cab{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 7px;font-size:11.5px;font-weight:600;color:#475569}.cab>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cab>span+span{flex:none}' +
      '.sw{display:flex;gap:4px;flex-wrap:wrap}' +
      'button.t.u{text-decoration:underline;font:700 12px/1 system-ui,sans-serif}' +
      '.lz{display:inline-flex;align-items:center;gap:2px}.caja.lz>*:not(.lz){display:none}' +
      'input.url{all:unset;box-sizing:border-box;width:230px;max-width:52vw;height:26px;padding:0 8px;border-radius:7px;background:#fff;color:#0f172a;font:500 12px/1 system-ui,sans-serif;cursor:text}' +
      'input.url.mal{box-shadow:0 0 0 2px #fb7185}' +
      'button.asa{width:22px;padding:0;justify-content:center;cursor:grab;touch-action:none;color:#c7d2fe}button.asa:active{cursor:grabbing}' +
      'button.mas{position:absolute;left:0;top:0;width:24px;height:24px;padding:0;justify-content:center;border-radius:50%;background:#4f46e5;box-shadow:0 0 0 2px #fff,0 3px 10px rgba(15,23,42,.3)}' +
      'button.mas:hover{background:#4338ca;transform-origin:center}' +
      '.linea{position:fixed;left:0;top:0;height:4px;border-radius:2px;background:#4f46e5;box-shadow:0 0 0 2px rgba(255,255,255,.8);pointer-events:none}' +
      '.panel button.tono{width:26px;height:26px;padding:0;border-radius:50%;border:1px solid #cbd5e1}.panel button.tono[aria-pressed="true"]{box-shadow:0 0 0 2px #fff,0 0 0 4px #4f46e5}' +
      '.panel input[type=color]{width:34px;height:28px;padding:0;border:1px solid #cbd5e1;border-radius:7px;background:#fff;cursor:pointer}' +
      '.panel input[type=range]{display:block;width:100%;margin:2px 0 0;accent-color:#4f46e5;cursor:pointer}' +
      'label.ch{display:flex;align-items:center;gap:6px;font-size:12px;color:#334155;margin:0 0 9px;cursor:pointer}' +
      '[hidden]{display:none!important}';
    sombra.appendChild(estilo);
    var caja = document.createElement('div'); caja.className = 'caja'; caja.hidden = true;
    caja.setAttribute('role', 'toolbar'); caja.setAttribute('aria-label', 'Acciones del elemento');
    function boton(clase, icono, texto, titulo){
      var b = document.createElement('button'); b.type = 'button'; if (clase) b.className = clase;
      b.innerHTML = icono || ''; if (texto) b.appendChild(document.createTextNode(texto));
      b.title = titulo; b.setAttribute('aria-label', titulo);
      return b;
    }
    var que = document.createElement('span'); que.className = 'que';
    var sep1 = document.createElement('span'); sep1.className = 'sep';
    var bArriba = boton('', ICONO.mas, 'Arriba', 'Añadir un componente encima de este elemento');
    var bAbajo = boton('', ICONO.mas, 'Abajo', 'Añadir un componente debajo de este elemento');
    var bImagen = boton('', ICONO.imagen, 'Cambiar', 'Cambiar la imagen');
    // Como en un editor por bloques: un asa para arrastrarlo y un «+» en cada
    // borde para poner un componente justo ahí.
    var bAsa = boton('asa', ICONO.asa, '', 'Arrastrar para llevarlo a otro sitio');
    var masA = boton('mas', ICONO.mas, '', 'Añadir un componente encima');
    var masB = boton('mas', ICONO.mas, '', 'Añadir un componente debajo');
    var linea = document.createElement('div'); linea.className = 'linea'; linea.hidden = true; sombra.appendChild(linea);
    var conMas = false, arrastre = null;
    var bEditar = boton('', ICONO.lapiz, 'Editar', 'Editar el contenido y el estilo de este elemento');
    // El formato del texto: lo que un editor visual tiene siempre a mano.
    var sep4 = document.createElement('span'); sep4.className = 'sep';
    var bNegra = boton('t', '', 'N', 'Negrita');
    var bCursiva = boton('t k', '', 'K', 'Cursiva');
    var bAlinea = boton('', '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 4h11M4.5 8h7M2.5 12h11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>', '', 'Alinear: izquierda, centro o derecha');
    var tinta = document.createElement('label'); tinta.className = 'tinta'; tinta.title = 'Color del texto';
    tinta.appendChild(document.createTextNode('A'));
    var raya = document.createElement('i'); tinta.appendChild(raya);
    var cTinta = document.createElement('input'); cTinta.type = 'color'; cTinta.setAttribute('aria-label', 'Color del texto'); tinta.appendChild(cTinta);
    var paletaB = document.createElement('datalist'); paletaB.id = 'lb-tintas';
    (window.__lbEstilos || []).forEach(function(row){
      if (!row.color || !/^#[0-9a-fA-F]{6}$/.test(row.value)) return;
      var o = document.createElement('option'); o.value = row.value.toLowerCase(); paletaB.appendChild(o);
    });
    sombra.appendChild(paletaB); cTinta.setAttribute('list', 'lb-tintas');
    var bMenos = boton('t s', '', 'A−', 'Texto más pequeño');
    var bMas = boton('t s', '', 'A+', 'Texto más grande');
    var bLimpia = boton('', '', 'Sin formato', 'Quitar el formato que se le dio aquí');
    var bRaya = boton('t u', '', 'S', 'Subrayado');
    var bLazo = boton('', '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>', '', 'Enlace: selecciona un texto y ponle adónde lleva');
    // El destino del enlace se escribe en la misma barra.
    var fLazo = document.createElement('span'); fLazo.className = 'lz'; fLazo.hidden = true;
    var iLazo = document.createElement('input'); iLazo.type = 'text'; iLazo.className = 'url'; iLazo.placeholder = 'https://…'; iLazo.spellcheck = false; iLazo.setAttribute('aria-label', 'Adónde lleva el enlace');
    var bPon = boton('', '', 'Poner', 'Poner el enlace'), bSin = boton('', '', 'Quitar', 'Quitar el enlace'), bDeja = boton('', '', '✕', 'Dejarlo como está');
    [iLazo, bPon, bSin, bDeja].forEach(function(x){ fLazo.appendChild(x); });
    var FORMATO = [sep4, bNegra, bCursiva, bRaya, bLazo, bAlinea, tinta, bMenos, bMas, bLimpia];
    var sep3 = document.createElement('span'); sep3.className = 'sep';
    var bSube = boton('', ICONO.sube, '', 'Subir: ponerlo antes del elemento anterior');
    var bBaja = boton('', ICONO.baja, '', 'Bajar: ponerlo después del elemento siguiente');
    var bDoble = boton('', ICONO.doble, '', 'Duplicar este elemento (Ctrl/Cmd + D)');
    var sep2 = document.createElement('span'); sep2.className = 'sep';
    var bQuitar = boton('rojo', ICONO.quitar, '', 'Quitar este elemento');
    var duda = document.createElement('span'); duda.className = 'que'; duda.textContent = '¿Quitarlo?'; duda.hidden = true;
    var bSi = boton('si', '', 'Sí, quitar', 'Quitar este elemento de la pieza'); bSi.hidden = true;
    var bNo = boton('', '', 'No', 'Dejarlo como está'); bNo.hidden = true;
    [masA, masB, bAsa, que, bEditar, sep1, bArriba, bAbajo, bImagen, sep4, bNegra, bCursiva, bRaya, bLazo, bAlinea, tinta, bMenos, bMas, bLimpia, sep3, bSube, bBaja, bDoble, sep2, bQuitar, duda, bSi, bNo, fLazo].forEach(function(x){ caja.appendChild(x); });
    sombra.appendChild(caja);
    (document.body || document.documentElement).appendChild(anfitrion);

    var actual = null, fijo = null, salida = 0, pintado = 0;
    function elegido(){ return fijo || actual; }
    function dudar(si){
      var el = elegido(), copia = !!el && el.hasAttribute('data-lb-copia'), libre = esSuelto(el);
      que.hidden = si; bEditar.hidden = si;
      // Lo que no es un bloque —un botón, un enlace suelto— se edita, pero no se mueve ni se quita.
      [sep2, bQuitar, sep3, bDoble].forEach(function(x){ x.hidden = si || libre; });
      // Junto a una copia no se puede anclar un componente: se añade junto a un bloque de origen.
      // Añadir va en los «+» de los bordes; el asa mueve. Junto a una copia no
      // se puede anclar un componente: se añade junto a un bloque de origen.
      [bArriba, bAbajo].forEach(function(x){ x.hidden = true; });
      sep1.hidden = si;
      // La biblioteca de componentes no existe dentro del reproductor de Rise.
      conMas = !si && !libre && !window.__lbRisePortada;
      bAsa.hidden = si || libre;
      bImagen.hidden = si || libre || !imagenDe(el);
      bSube.hidden = si || libre || !vecino(el, -1); bBaja.hidden = si || libre || !vecino(el, 1);
      // El formato es de los bloques con texto: una imagen o un separador no lo llevan.
      var conTexto = !!el && !libre && !/^(IMG|HR|VIDEO)$/.test(el.tagName) && !!(el.textContent || '').trim();
      FORMATO.forEach(function(x){ x.hidden = si || !conTexto; });
      if (conTexto && !si) pintarFormato(el);
      [duda, bSi, bNo].forEach(function(x){ x.hidden = !si; });
    }
    // Mover es cambiar de sitio entre hermanos, y el sitio se dice respecto a un
    // bloque de origen: solo se ofrece cuando el vecino lo es.
    function vecino(el, dir){ return lbVecino(el, dir); }
    // ── Formato ──
    // Lo que se le ha dado a cada bloque se lleva aparte de su estilo propio:
    // así «Sin formato» devuelve exactamente lo que traía la pieza.
    function formatoDe(el){
      var texto = el.hasAttribute('data-lb-copia') ? (el.getAttribute('data-lb-fmt') || '') : (el.__lbFmt || ''), o = {};
      texto.split(';').forEach(function(d){ var c = d.indexOf(':'); if (c > 0) o[d.slice(0, c).trim()] = d.slice(c + 1).trim(); });
      return o;
    }
    function aHex(color){
      var m = /rgba?\\((\\d+)[ ,]+(\\d+)[ ,]+(\\d+)/.exec(color || '');
      if (!m) return '#000000';
      return '#' + [m[1], m[2], m[3]].map(function(n){ return ('0' + Number(n).toString(16)).slice(-2); }).join('');
    }
    function pintarFormato(el){
      var cs = getComputedStyle(el), f = formatoDe(el);
      bNegra.setAttribute('aria-pressed', Number(cs.fontWeight) >= 600 ? 'true' : 'false');
      bCursiva.setAttribute('aria-pressed', cs.fontStyle === 'italic' ? 'true' : 'false');
      var hex = aHex(cs.color); cTinta.value = hex; raya.style.background = hex;
      var hay = false; for (var k in f) hay = true;
      bLimpia.hidden = !hay && !el.__lbRico;
    }

    // ── Formato de una parte del texto ──
    // Con una palabra o una frase seleccionada, negrita, cursiva y color son
    // para ella y no para el bloque. El bloque pasa a guardarse entero.
    var rango = null, tintaParte = null;
    function ricoPosible(el){
      return !!el && /^(P|H[1-6]|UL|OL|BLOCKQUOTE)$/.test(el.tagName) && !el.querySelector('img,video,iframe,svg,input,button,select,textarea');
    }
    function parte(el){
      if (!rango || rango.collapsed || !ricoPosible(el)) return null;
      var c = rango.commonAncestorContainer;
      if (c.nodeType !== 1) c = c.parentNode;
      return c && el.contains(c) ? rango : null;
    }
    document.addEventListener('selectionchange', function(){
      var s = document.getSelection();
      if (s && s.rangeCount && !s.isCollapsed) rango = s.getRangeAt(0).cloneRange();
      else if (document.activeElement !== anfitrion && !tintaParte) rango = null;
      var el = elegido(); if (el && !caja.hidden && duda.hidden) rotular(el);
    });
    function envolver(el, etiqueta, estilo){
      var r = parte(el); if (!r) return null;
      var dentro = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentNode;
      var ya = !estilo && dentro && dentro.closest ? dentro.closest(etiqueta) : null;
      // Sobre algo que ya lo lleva, el botón lo quita.
      if (ya && ya !== el && el.contains(ya) && ya.contains(r.endContainer)) {
        while (ya.firstChild) ya.parentNode.insertBefore(ya.firstChild, ya);
        ya.parentNode.removeChild(ya);
        return el;
      }
      var w = document.createElement(etiqueta);
      if (estilo) w.setAttribute('style', estilo);
      try { w.appendChild(r.extractContents()); r.insertNode(w); } catch (e) { return null; }
      return w;
    }
    function asentar(el){
      el.innerHTML = lbLimpiaNodo(el).innerHTML;
      lbEditable(el);
      if (!el.hasAttribute('data-lb-copia')) el.__lbRico = 1;
      lbGuardar(el);
      rango = null; tintaParte = null;
      try { document.getSelection().removeAllRanges(); } catch (e) {}
      rotular(el); pintarFormato(el); pedir();
    }
    // ── Lo que no es un bloque ──
    // Un botón, un enlace suelto, un rótulo, un incrustado: no se mueven ni se
    // duplican, pero su contenido se cambia igual que el de cualquier bloque.
    var SUELTOS = { A: 'Enlace', BUTTON: 'Botón', IFRAME: 'Incrustado', AUDIO: 'Audio', svg: 'Figura' };
    function suelto(t){
      if (!t || !t.closest || t.closest('[data-lb-kit],[data-lb-guion]')) return null;
      var m = t.closest('iframe,audio'); if (m) return m;
      var s = t.closest('[data-lb-t],[data-lb-ct]');
      // Una figura dibujada se elige entera: sus rótulos se reescriben juntos, en el panel.
      var fig = t.closest('svg');
      if (fig && !fig.closest('a[href],button') && fig.querySelector('[data-lb-t],[data-lb-ct]')) return fig;
      if (s) return s.closest('a[href],button') || s.parentElement;
      // El clic en el margen de un botón o de un rótulo cae en él y no en su texto.
      var c = t.closest('a[href],button');
      if (c) return c;
      for (var k = 0; k < t.children.length; k++) if (t.children[k].hasAttribute('data-lb-t') || t.children[k].hasAttribute('data-lb-ct')) return t;
      return null;
    }
    function objetivo(t){ return (t && t.closest && t.closest('[data-lb-b],[data-lb-copia]')) || suelto(t); }
    function esSuelto(el){ return !!el && !el.hasAttribute('data-lb-b') && !el.hasAttribute('data-lb-copia'); }
    function nombreDe(el){
      if (esSuelto(el)) return SUELTOS[el.tagName] || 'Texto';
      return (/^H[1-6]$/.test(el.tagName) ? 'Título' : (NOMBRES[el.tagName] || 'Bloque')) + (el.hasAttribute('data-lb-copia') ? ' · copia' : '');
    }
    function rotular(el){ que.textContent = nombreDe(el) + (parte(el) ? ' · selección' : ''); }
    // Pulsar la barra no debe soltar lo seleccionado en el texto.
    caja.addEventListener('mousedown', function(ev){ if (ev.target !== cTinta && ev.target !== iLazo) ev.preventDefault(); });
    var fmtPendiente = 0;
    function formatear(el, cambios, yaVisto){
      var f = formatoDe(el), k;
      for (k in cambios) {
        if (cambios[k] === null) { delete f[k]; el.style.removeProperty(k); }
        else { f[k] = cambios[k]; el.style.setProperty(k, cambios[k]); }
      }
      var partes = []; for (k in f) partes.push(k + ':' + f[k]);
      var valor = partes.join(';');
      var copia = el.getAttribute('data-lb-copia');
      if (copia) { if (valor) el.setAttribute('data-lb-fmt', valor); else el.removeAttribute('data-lb-fmt'); }
      else el.__lbFmt = valor;
      pintarFormato(el); pedir();
      if (yaVisto === 'aun-no') return;
      clearTimeout(fmtPendiente);
      fmtPendiente = setTimeout(function(){
        if (copia) avisar({ type: 'copy-update', id: copia, html: lbLimpia(el, copia) });
        else if (valor) avisar({ type: 'fmt', at: Number(el.getAttribute('data-lb-b')), value: valor });
        else avisar({ type: 'unpatch', op: 'fmt', at: Number(el.getAttribute('data-lb-b')) });
      }, 250);
    }
    function nuevoId(){ return 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36); }
    function cabe(html){
      if (html.length <= 55000) return true;
      que.hidden = false; que.textContent = 'Demasiado grande para copiar'; pedir();
      return false;
    }
    function imagenDe(el){
      if (!el) return null;
      return el.tagName === 'IMG' ? el : el.querySelector('img');
    }
    // Una imagen de origen se cambia por su número; la de una copia o la de un
    // bloque reescrito, por el sitio que ocupa dentro de él.
    function pedirImagen(img){
      var m = { type: 'image', at: 0, src: img.getAttribute('src') || '', alt: img.getAttribute('alt') || '' };
      if (img.hasAttribute('data-lb-i')) m.at = Number(img.getAttribute('data-lb-i'));
      else {
        var b = img.closest('[data-lb-copia],[data-lb-b]');
        if (!b) return;
        m.index = (b.tagName === 'IMG' ? [b] : Array.prototype.slice.call(b.querySelectorAll('img'))).indexOf(img);
        if (b.hasAttribute('data-lb-copia')) m.copy = b.getAttribute('data-lb-copia'); else m.block = Number(b.getAttribute('data-lb-b'));
      }
      avisar(m);
    }
    function colocar(){
      pintado = 0;
      var el = elegido();
      if (!el || !el.isConnected) { caja.hidden = true; return; }
      var r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth || (!r.width && !r.height)) { caja.hidden = true; return; }
      caja.hidden = false;
      var w = caja.offsetWidth, h = caja.offsetHeight;
      // Con el panel abierto, la barra se queda en lo que el panel deja libre.
      var pw = abierto ? panel.offsetWidth : 0, aIzq = !!pw && panel.classList.contains('izq');
      var minX = 8 + (aIzq ? pw : 0), maxX = innerWidth - w - 8 - (aIzq ? 0 : pw);
      var x = Math.max(minX, Math.min(Math.max(minX, r.right - w), maxX));
      // Encima del elemento; si no cabe, debajo; y si tampoco, dentro, arriba.
      var y = r.top - h - 6;
      if (y < 6) y = r.bottom + 6 + h <= innerHeight ? r.bottom + 6 : Math.max(6, r.top + 6);
      caja.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      // Los «+» van en el centro del borde de arriba y del de abajo. Si el de
      // arriba cae bajo la barra, se va a la esquina izquierda.
      masA.hidden = masB.hidden = !conMas || !!arrastre;
      if (!masA.hidden) {
        var cx = Math.min(Math.max(r.left + r.width / 2, minX + 12), maxX + w - 12) - 12, ya = r.top - 12, yb = r.bottom - 12;
        var xa = cx;
        if (ya < y + h && ya + 24 > y && xa + 24 > x && xa < x + w) xa = Math.max(minX, r.left - 12);
        if (ya < y + h && ya + 24 > y && xa + 24 > x && xa < x + w) masA.hidden = true;
        if (yb < y + h && yb + 24 > y && cx + 24 > x && cx < x + w) masB.hidden = true;
        masA.style.transform = 'translate(' + Math.round(xa - x) + 'px,' + Math.round(ya - y) + 'px)';
        masB.style.transform = 'translate(' + Math.round(cx - x) + 'px,' + Math.round(yb - y) + 'px)';
      }
    }
    function pedir(){ if (!pintado) pintado = requestAnimationFrame(colocar); }
    function mostrar(el, forzar){
      if (!forzar && el === elegido() && !caja.hidden) return;
      actual = fijo ? actual : el;
      rotular(el);
      dudar(false);
      pedir();
    }
    function fijar(el){
      if (fijo === el) return;
      if (fijo) fijo.classList.remove('lb-sel');
      fijo = el;
      if (el) { el.classList.add('lb-sel'); actual = el; mostrar(el, true); }
      else if (!actual) caja.hidden = true;
      else mostrar(actual, true);
      if (abierto) { if (el) pintarPanel(); else cerrarPanel(); }
      recordar();
    }
    document.addEventListener('mouseover', function(event){
      var t = event.target;
      if (t === anfitrion) { clearTimeout(salida); return; }
      var el = objetivo(t);
      clearTimeout(salida);
      if (el) { if (!fijo && el !== actual) { actual = el; caja.hidden = true; mostrar(el); } else if (!fijo) pedir(); return; }
      // Hay un hueco entre el elemento y su barra: se da tiempo a cruzarlo.
      if (!fijo) salida = setTimeout(function(){ actual = null; caja.hidden = true; }, 350);
    });
    document.addEventListener('click', function(event){
      var t = event.target;
      if (t === anfitrion || !t || !t.closest) return;
      var el = objetivo(t);
      if (el) fijar(el);
      else if (!t.closest('[data-lb-guion]')) fijar(null);
      var rot = el && t.closest('tspan.lb-slot');
      if (rot) {
        if (pestana !== 'contenido') { pestana = 'contenido'; if (abierto) pintarPanel(); }
        if (!abierto) abrirPanel();
        pares.forEach(function(p){ if (p.slot === rot) { try { p.campo.focus(); p.campo.select(); } catch (e) {} } });
      }
    }, true);
    document.addEventListener('focusin', function(event){
      var el = objetivo(event.target);
      if (el) fijar(el);
    });
    // Doble clic sobre una imagen: cambiarla, sin pasar por la barra.
    document.addEventListener('dblclick', function(event){
      var img = event.target && event.target.closest ? event.target.closest('img') : null;
      if (img && !img.closest('[data-lb-kit],[data-lb-guion]')) pedirImagen(img);
    });
    window.addEventListener('keydown', function(event){
      if (event.key === 'Escape' && arrastre) { soltar(false); return; }
      if (event.key === 'Escape' && !fLazo.hidden) { enlazar(false); return; }
      // Las teclas de la barra y del panel no llegan a sus campos por el camino
      // normal —se cortan para que no muevan la pieza—: Intro se atiende aquí.
      if (event.key === 'Enter' && sombra.activeElement === iLazo) { event.preventDefault(); ponerLazo(); return; }
      if (event.key === 'Enter' && sombra.activeElement && sombra.activeElement.tagName === 'TEXTAREA') { event.preventDefault(); return; }
      // Atajos del bloque elegido. Mientras se escribe, las teclas son del texto.
      if (fijo && !esSuelto(fijo) && duda.hidden && fLazo.hidden && !event.altKey === (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
        var t = event.target, escribe = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (t.closest && !!t.closest('[data-lb-guion],[data-lb-barra]')));
        var mando = event.metaKey || event.ctrlKey;
        if (mando && !event.shiftKey && String(event.key).toLowerCase() === 'd' && !(t && t.closest && t.closest('[data-lb-guion],[data-lb-barra]'))) { event.preventDefault(); bDoble.click(); return; }
        if (!escribe && !mando && (event.key === 'Delete' || event.key === 'Backspace')) { event.preventDefault(); bQuitar.click(); return; }
        if (!escribe && event.altKey && event.key === 'ArrowUp' && !bSube.hidden) { event.preventDefault(); bSube.click(); return; }
        if (!escribe && event.altKey && event.key === 'ArrowDown' && !bBaja.hidden) { event.preventDefault(); bBaja.click(); return; }
      }
      if (event.key !== 'Escape' || !fijo) return;
      if (!duda.hidden) { dudar(false); pedir(); return; }
      fijar(null);
    }, true);
    document.addEventListener('scroll', pedir, { passive: true, capture: true });
    window.addEventListener('resize', pedir);

    function en(b, hacer){
      b.addEventListener('click', function(ev){
        ev.preventDefault(); ev.stopPropagation();
        var el = elegido(); if (!el) return;
        hacer(el, Number(el.getAttribute('data-lb-b')), el.getAttribute('data-lb-copia') || '');
      });
    }
    en(bEditar, function(el){ if (fijo !== el) fijar(el); if (abierto) cerrarPanel(); else abrirPanel(); });
    en(bArriba, function(el, at){ avisar({ type: 'add-before', at: at }); });
    en(bAbajo, function(el, at){ avisar({ type: 'add-after', at: at }); });
    en(bImagen, function(el){
      var img = imagenDe(el); if (img) pedirImagen(img);
    });
    // Quitar pide una confirmación en la misma barra: es lo único que no se ve venir.
    en(bQuitar, function(el){ if (!fijo) fijar(el); dudar(true); pedir(); bNo.focus(); });
    en(bNo, function(){ dudar(false); pedir(); });
    en(bSi, function(el, at, copia){
      caja.hidden = true;
      if (copia) avisar({ type: 'copy-update', id: copia, html: null, reload: true });
      else avisar({ type: 'remove', at: at });
    });
    en(bDoble, function(el, at, copia){
      var html = lbLimpia(el, nuevoId()); if (!cabe(html)) return;
      caja.hidden = true;
      if (copia) avisar({ type: 'copy-dup', id: copia, html: html });
      else avisar({ type: 'copy-add', at: at, where: 'after', html: html });
    });
    // Un bloque de origen que cambia de sitio pasa a ser una copia en el nuevo.
    function llevar(el, ancla, donde){
      var copia = el.getAttribute('data-lb-copia') || '', id = copia || nuevoId();
      var html = lbLimpia(el, id); if (!cabe(html)) return;
      caja.hidden = true;
      recordar(id);
      var m = copia ? { type: 'copy-update', id: copia, html: html, where: donde, reload: true }
        : { type: 'copy-add', where: donde, html: html, removeAt: Number(el.getAttribute('data-lb-b')) };
      avisar(lbAncla(m, ancla));
    }
    function mover(dir){
      return function(el){ var v = vecino(el, dir); if (v) llevar(el, v, dir < 0 ? 'before' : 'after'); };
    }
    en(masA, function(el, at, copia){ avisar(copia ? { type: 'add-before', at: 0, copy: copia } : { type: 'add-before', at: at }); });
    en(masB, function(el, at, copia){ avisar(copia ? { type: 'add-after', at: 0, copy: copia } : { type: 'add-after', at: at }); });

    // ── Arrastrar ──
    // Se coge del asa y se suelta sobre otro bloque: una raya dice si cae
    // antes o después. Escape lo deja donde estaba.
    function bloqueBajo(x, y){
      var bajo = document.elementFromPoint(x, y);
      return bajo && bajo.closest ? bajo.closest('[data-lb-b],[data-lb-copia],[data-lb-kit]') : null;
    }
    bAsa.addEventListener('pointerdown', function(ev){
      var el = elegido();
      if (!el || esSuelto(el) || ev.button) return;
      ev.preventDefault();
      if (fijo !== el) fijar(el);
      arrastre = { el: el, ancla: null, donde: 'after' };
      el.classList.add('lb-mov');
      try { bAsa.setPointerCapture(ev.pointerId); } catch (e) {}
      pedir();
    });
    bAsa.addEventListener('pointermove', function(ev){
      if (!arrastre) return;
      if (ev.clientY < 70) scrollBy(0, -14); else if (ev.clientY > innerHeight - 70) scrollBy(0, 14);
      var a = bloqueBajo(ev.clientX, ev.clientY);
      // Con el puntero fuera de la columna, vale la altura: se mira en la del propio bloque.
      if (!a) { var r0 = arrastre.el.getBoundingClientRect(); a = bloqueBajo(r0.left + r0.width / 2, ev.clientY); }
      if (!a || a === arrastre.el || arrastre.el.contains(a)) { arrastre.ancla = null; linea.hidden = true; return; }
      var r = a.getBoundingClientRect(), donde = ev.clientY < r.top + r.height / 2 ? 'before' : 'after';
      arrastre.ancla = a; arrastre.donde = donde;
      linea.hidden = false; linea.style.width = Math.round(r.width) + 'px';
      linea.style.transform = 'translate(' + Math.round(r.left) + 'px,' + Math.round((donde === 'before' ? r.top : r.bottom) - 2) + 'px)';
    });
    function soltar(hacer){
      if (!arrastre) return;
      var d = arrastre; arrastre = null;
      d.el.classList.remove('lb-mov'); linea.hidden = true;
      if (hacer && d.ancla) llevar(d.el, d.ancla, d.donde); else pedir();
    }
    bAsa.addEventListener('pointerup', function(){ soltar(true); });
    bAsa.addEventListener('pointercancel', function(){ soltar(false); });
    en(bSube, mover(-1)); en(bBaja, mover(1));
    en(bNegra, function(el){ if (parte(el)) { if (envolver(el, 'strong')) asentar(el); return; } formatear(el, { 'font-weight': Number(getComputedStyle(el).fontWeight) >= 600 ? '400' : '700' }); });
    en(bRaya, function(el){
      if (parte(el)) { if (envolver(el, 'u')) asentar(el); return; }
      formatear(el, { 'text-decoration': String(getComputedStyle(el).textDecorationLine || '').indexOf('underline') >= 0 ? 'none' : 'underline' });
    });
    // ── Enlace sobre el texto seleccionado ──
    var lazoDe = null;
    function enlazar(si){
      caja.classList.toggle('lz', si); fLazo.hidden = !si; iLazo.classList.remove('mal');
      if (!si) { lazoDe = null; var el = elegido(); if (el) rotular(el); }
      pedir();
    }
    en(bLazo, function(el){
      if (fijo !== el) fijar(el);
      var r = parte(el), dentro = r ? (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentNode) : null;
      var ya = dentro && dentro.closest ? dentro.closest('a[href]') : null;
      if (ya && !el.contains(ya)) ya = null;
      if (!r && !ya) { que.textContent = 'Selecciona antes el texto'; pedir(); return; }
      lazoDe = { el: el, ya: ya };
      iLazo.value = ya ? ya.getAttribute('href') || '' : '';
      bSin.hidden = !ya;
      enlazar(true); iLazo.focus(); iLazo.select();
    });
    function ponerLazo(){
      if (!lazoDe) return;
      var el = lazoDe.el, a = lazoDe.ya, v = iLazo.value.trim();
      if (/^www\\./i.test(v)) v = 'https://' + v;
      else if (/^[^\\s@:\\/]+@[^\\s@]+\\.[^\\s@]+$/.test(v)) v = 'mailto:' + v;
      if (!urlBuena(v)) { iLazo.classList.add('mal'); return; }
      if (!a) {
        var r = parte(el); if (!r) { enlazar(false); return; }
        a = document.createElement('a');
        try { a.appendChild(r.extractContents()); r.insertNode(a); } catch (e) { enlazar(false); return; }
      }
      a.setAttribute('href', v);
      if (/^https?:/i.test(v)) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); }
      enlazar(false); asentar(el); pintarPanel();
    }
    en(bPon, ponerLazo);
    en(bDeja, function(){ enlazar(false); });
    en(bSin, function(){
      if (!lazoDe || !lazoDe.ya) return;
      var el = lazoDe.el, a = lazoDe.ya;
      while (a.firstChild) a.parentNode.insertBefore(a.firstChild, a);
      a.parentNode.removeChild(a);
      enlazar(false); asentar(el); pintarPanel();
    });
    en(bCursiva, function(el){ if (parte(el)) { if (envolver(el, 'em')) asentar(el); return; } formatear(el, { 'font-style': getComputedStyle(el).fontStyle === 'italic' ? 'normal' : 'italic' }); });
    en(bAlinea, function(el){
      var a = getComputedStyle(el).textAlign;
      formatear(el, { 'text-align': a === 'center' ? 'right' : (a === 'right' || a === 'end') ? 'left' : 'center' });
    });
    function talla(factor){
      return function(el){
        var px = parseFloat(getComputedStyle(el).fontSize) || 16;
        formatear(el, { 'font-size': Math.max(9, Math.min(160, Math.round(px * factor * 10) / 10)) + 'px' });
      };
    }
    en(bMenos, talla(1 / 1.1)); en(bMas, talla(1.1));
    en(bLimpia, function(el){
      var f = formatoDe(el), fuera = {}, k; for (k in f) fuera[k] = null;
      // Un bloque reescrito vuelve a ser el de la pieza: se quita el retoque y se recarga.
      if (el.__lbRico && !el.hasAttribute('data-lb-copia')) {
        var at = Number(el.getAttribute('data-lb-b'));
        caja.hidden = true;
        avisar({ type: 'unpatch', op: 'fmt', at: at });
        avisar({ type: 'unpatch', op: 'html', at: at, reload: true });
        return;
      }
      formatear(el, fuera);
    });
    // El color se ve en el texto mientras se elige y se guarda al soltar.
    cTinta.addEventListener('input', function(){
      var el = elegido(); if (!el) return;
      if (tintaParte) { tintaParte.style.color = cTinta.value; return; }
      if (parte(el)) { tintaParte = envolver(el, 'span', 'color:' + cTinta.value); return; }
      formatear(el, { color: cTinta.value }, 'aun-no');
    });
    cTinta.addEventListener('change', function(){
      var el = elegido(); if (!el) return;
      if (!tintaParte && parte(el)) tintaParte = envolver(el, 'span', 'color:' + cTinta.value);
      if (tintaParte) { tintaParte.style.color = cTinta.value; asentar(el); return; }
      formatear(el, { color: cTinta.value });
    });
    tinta.addEventListener('click', function(){ var el = elegido(); if (el && !fijo) fijar(el); });
    // ── El panel «Editar» ──
    // Como la barra lateral de un editor por bloques: el contenido del
    // componente elegido, campo a campo según lo que es cada cosa —un texto, una
    // imagen, un enlace, un video—, y en otra pestaña su estilo.
    function nodo(tag, clase, texto){ var x = document.createElement(tag); if (clase) x.className = clase; if (texto) x.textContent = texto; return x; }
    function accion(clase, texto, titulo, hacer){
      var b = nodo('button', clase, texto); b.type = 'button';
      if (titulo) { b.title = titulo; b.setAttribute('aria-label', titulo); }
      b.addEventListener('click', function(ev){ ev.preventDefault(); hacer(b); });
      return b;
    }
    var pestana = 'contenido', abierto = false, pares = [];
    var panel = nodo('aside', 'panel'); panel.hidden = true; panel.setAttribute('aria-label', 'Editar el elemento');
    var cabecera = nodo('header'), titulo = nodo('h2');
    cabecera.appendChild(titulo);
    cabecera.appendChild(accion('x', '⇄', 'Pasar el panel al otro lado', function(){ panel.classList.toggle('izq'); encajar(); recordar(); }));
    cabecera.appendChild(accion('x', '✕', 'Cerrar el panel', function(){ cerrarPanel(); }));
    var tabs = nodo('div', 'tabs'); tabs.setAttribute('role', 'tablist');
    var tContenido = accion('', 'Contenido', '', function(){ pestana = 'contenido'; pintarPanel(); recordar(); });
    var tEstilo = accion('', 'Estilo', '', function(){ pestana = 'estilo'; pintarPanel(); recordar(); });
    [tContenido, tEstilo].forEach(function(t){ t.setAttribute('role', 'tab'); tabs.appendChild(t); });
    var cuerpo = nodo('div', 'cuerpo');
    panel.appendChild(cabecera); panel.appendChild(tabs); panel.appendChild(cuerpo);
    sombra.appendChild(panel);

    function cerrarPanel(){ abierto = false; panel.hidden = true; bEditar.setAttribute('aria-pressed', 'false'); pares = []; encajar(); recordar(); }
    // La pieza se aparta para que el panel no la tape, como en un editor por
    // bloques. En una ventana estrecha no cabe: ahí el panel va por encima.
    function encajar(){
      var raiz = document.documentElement, pw = abierto && innerWidth >= 900 ? panel.offsetWidth : 0, aIzq = panel.classList.contains('izq');
      raiz.style.marginLeft = pw && aIzq ? pw + 'px' : '';
      raiz.style.marginRight = pw && !aIzq ? pw + 'px' : '';
      pedir();
    }
    window.addEventListener('resize', function(){ if (abierto) encajar(); });
    function abrirPanel(){
      var el = fijo; if (!el) return;
      abierto = true; panel.hidden = false; bEditar.setAttribute('aria-pressed', 'true');
      // A la izquierda, como en Rise; si el elemento quedaría debajo, al otro lado.
      var r = el.getBoundingClientRect(), pw = panel.offsetWidth;
      panel.classList.toggle('izq', innerWidth >= 900 || !((r.left + r.right) / 2 < pw && innerWidth > pw * 1.6));
      encajar(); pintarPanel(); recordar();
    }
    var atajosAbiertos = false;
    function pintarPanel(){
      if (!abierto) return;
      var el = fijo;
      if (!el || !el.isConnected) { cerrarPanel(); return; }
      var libre = esSuelto(el);
      if (libre) pestana = 'contenido';
      titulo.textContent = nombreDe(el);
      tEstilo.hidden = libre;
      tContenido.setAttribute('aria-selected', pestana === 'contenido' ? 'true' : 'false');
      tEstilo.setAttribute('aria-selected', pestana === 'estilo' ? 'true' : 'false');
      var alto = cuerpo.scrollTop;
      cuerpo.textContent = ''; pares = [];
      if (pestana === 'contenido') pintarContenido(el, libre); else pintarEstilo(el);
      // Los atajos del bloque elegido, a mano y plegados: quien los busca los encuentra aquí.
      if (!libre) {
        var mac = /Mac|iPhone|iPad/.test(navigator.platform || ''), mando = mac ? '⌘' : 'Ctrl', alt = mac ? '⌥' : 'Alt';
        var ay = nodo('details', 'atajos'), lista = nodo('dl');
        ay.open = atajosAbiertos;
        ay.addEventListener('toggle', function(){ atajosAbiertos = ay.open; });
        ay.appendChild(nodo('summary', '', 'Atajos de teclado'));
        [[alt + ' + ↑ / ↓', 'Subir o bajar el bloque'], [mando + ' + D', 'Duplicarlo'], ['Supr', 'Quitarlo'],
         [mando + ' + Z', 'Deshacer'], [mando + ' + ' + (mac ? '⇧ + Z' : 'Y'), 'Rehacer'], ['Esc', 'Soltar el bloque']].forEach(function(x){
          lista.appendChild(nodo('dt', '', x[0])); lista.appendChild(nodo('dd', '', x[1]));
        });
        ay.appendChild(lista); cuerpo.appendChild(ay);
      }
      cuerpo.scrollTop = alto;
      requestAnimationFrame(function(){ pares.forEach(function(p){ crecer(p.campo); }); });
    }
    function crecer(ta){ ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px'; }
    // Cada grupo se pliega desde su título, y se queda como se dejó mientras dure la visita.
    var plegados = {};
    try { plegados = JSON.parse(sessionStorage.getItem('lbPlegados') || '{}') || {}; } catch (e) {}
    function grupo(nombre){
      var g = nodo('section', 'g');
      if (nombre) {
        // Un botón de verdad: Intro y la barra espaciadora lo activan sin depender de las teclas, que aquí se cortan.
        var h = nodo('h3'), bt = nodo('button', 'plg', nombre); bt.type = 'button'; h.appendChild(bt);
        var poner = function(){ g.classList.toggle('plegado', !!plegados[nombre]); bt.setAttribute('aria-expanded', plegados[nombre] ? 'false' : 'true'); };
        var alternar = function(){
          if (plegados[nombre]) delete plegados[nombre]; else plegados[nombre] = 1;
          try { sessionStorage.setItem('lbPlegados', JSON.stringify(plegados)); } catch (e) {}
          poner();
        };
        bt.addEventListener('click', alternar);
        poner(); g.appendChild(h);
      }
      cuerpo.appendChild(g); return g;
    }
    function pCampo(donde, rotulo, control){
      var f = nodo('label', 'f'); if (rotulo) f.appendChild(nodo('span', '', rotulo));
      f.appendChild(control); donde.appendChild(f); return f;
    }
    function entrada(valor, pista){
      var i = nodo('input'); i.type = 'text'; i.value = valor || ''; i.spellcheck = false;
      if (pista) i.placeholder = pista;
      return i;
    }
    // Lo que no tiene número de origen vive en una copia o en un bloque
    // reescrito: se cambia en el sitio y se guarda su bloque entero.
    function guardarDentro(x){
      var b = x.closest('[data-lb-copia],[data-lb-b]');
      if (b) lbGuardar(b);
    }
    function urlBuena(v){
      if (!v || /[\\s<>"'\\u0060]/.test(v)) return false;
      var m = /^([a-z][a-z0-9+.-]*):/i.exec(v);
      return !m || /^(https?|mailto|tel)$/i.test(m[1]);
    }
    // Lo que se copia de la barra del navegador no es lo que se incrusta.
    function incrustable(m, v){
      if (m.tagName !== 'IFRAME') return v;
      var y = /^https?:\\/\\/(?:www\\.|m\\.)?(?:youtube\\.com\\/watch\\?(?:.*&)?v=|youtu\\.be\\/)([\\w-]{6,})/i.exec(v);
      if (y) return 'https://www.youtube.com/embed/' + y[1];
      var vi = /^https?:\\/\\/(?:www\\.)?vimeo\\.com\\/(\\d+)/i.exec(v);
      if (vi) return 'https://player.vimeo.com/video/' + vi[1];
      return v;
    }
    function decir(slot){ return (slot.textContent || '').replace(/\\s+/g, ' ').trim(); }
    function rotuloDe(slot){
      var p = slot.parentElement, t = p ? p.tagName : '';
      if (slot.closest('a[href]')) return 'Texto del enlace';
      if (slot.closest('button')) return 'Texto del botón';
      if (slot.namespaceURI === 'http://www.w3.org/2000/svg') return 'Rótulo de la figura';
      if (slot.closest('figcaption,caption')) return 'Pie';
      if (slot.closest('th')) return 'Encabezado';
      if (/^(STRONG|B|EM|I|MARK|U)$/.test(t)) return 'Texto resaltado';
      return 'Texto';
    }
    function campoTexto(donde, slot, rotulo){
      var ta = nodo('textarea'); ta.rows = 1; ta.value = decir(slot);
      ta.addEventListener('input', function(){
        var crudo = slot.textContent || '', antes = '', despues = '';
        // Los espacios de alrededor separan este texto de sus vecinos: se quedan.
        if (crudo.trim()) { antes = (crudo.match(/^\\s*/) || [''])[0]; despues = (crudo.match(/\\s*$/) || [''])[0]; }
        var v = antes + ta.value.replace(/\\s*\\n\\s*/g, ' ') + despues;
        if (slot.childNodes.length === 1 && slot.firstChild.nodeType === 3) slot.firstChild.nodeValue = v; else slot.textContent = v;
        slot.dispatchEvent(new Event('input', { bubbles: true }));
        crecer(ta); pedir();
      });
      ta.addEventListener('focus', function(){ try { slot.scrollIntoView({ block: 'nearest' }); } catch (e) {} slot.classList.add('lb-foco'); });
      ta.addEventListener('blur', function(){ slot.classList.remove('lb-foco'); });
      pares.push({ slot: slot, campo: ta });
      pCampo(donde, rotulo, ta);
    }
    // Lo que se teclea en la pieza se ve también en su campo.
    document.addEventListener('input', function(event){
      if (!abierto || !pares.length) return;
      var s = event.target && event.target.closest ? event.target.closest('[data-lb-t],[data-lb-ct]') : null;
      if (!s) return;
      pares.forEach(function(p){ if (p.slot === s && sombra.activeElement !== p.campo) { p.campo.value = decir(s); crecer(p.campo); } });
    });

    function pintarContenido(el, libre){
      var algo = false;
      var slots = Array.prototype.slice.call(el.querySelectorAll('[data-lb-t],[data-lb-ct]'));

      // Una lista o una tabla es un conjunto: sus elementos se añaden y se quitan.
      var unidades = null, unidad = '';
      if (/^(UL|OL)$/.test(el.tagName)) { unidades = Array.prototype.filter.call(el.children, function(x){ return x.tagName === 'LI'; }); unidad = 'Elemento'; }
      else if (el.tagName === 'TABLE') { unidades = Array.prototype.slice.call(el.querySelectorAll('tr')); unidad = 'Fila'; }
      if (unidades && unidades.length) {
        algo = true;
        // Añadir o quitar reescribe el bloque; con imágenes de origen dentro se perdería poder cambiarlas.
        var seToca = !libre && !el.querySelector('[data-lb-i]');
        var gu = grupo(unidad === 'Fila' ? 'Filas' : 'Elementos de la lista');
        unidades.forEach(function(u, k){
          var it = nodo('div', 'item'), cab = nodo('div', 'cab');
          cab.appendChild(nodo('span', '', unidad + ' ' + (k + 1)));
          if (seToca && unidades.length > 1) {
            // Subir y bajar: solo entre iguales (una fila de encabezado no se cruza con las de datos).
            var bots = nodo('span'); bots.style.cssText = 'display:flex;align-items:center;gap:4px';
            var par = function(v){ return v && v.parentNode === u.parentNode && (!u.children[0] || !v.children[0] || v.children[0].tagName === u.children[0].tagName) ? v : null; };
            var antes = par(unidades[k - 1]), despues = par(unidades[k + 1]);
            if (antes) bots.appendChild(accion('b', '↑', unidad === 'Fila' ? 'Subir esta fila' : 'Subir este elemento', function(){
              u.parentNode.insertBefore(u, antes); asentar(el); pintarPanel();
            }));
            if (despues) bots.appendChild(accion('b', '↓', unidad === 'Fila' ? 'Bajar esta fila' : 'Bajar este elemento', function(){
              u.parentNode.insertBefore(despues, u); asentar(el); pintarPanel();
            }));
            bots.appendChild(accion('b', '+', unidad === 'Fila' ? 'Añadir una fila debajo de esta' : 'Añadir un elemento debajo de este', function(){
              // Debajo del encabezado va una fila de datos, no otro encabezado.
              var molde = u, sig = unidades[k + 1];
              if (unidad === 'Fila' && u.querySelector('th') && !u.querySelector('td') && sig && sig.querySelector('td')) molde = sig;
              var nuevo = molde.cloneNode(true), n = 0;
              Array.prototype.forEach.call(nuevo.querySelectorAll('[data-lb-t],[data-lb-ct]'), function(s){
                s.textContent = unidad === 'Fila' || n++ ? 'Texto' : 'Nuevo elemento';
              });
              if (molde === u) u.parentNode.insertBefore(nuevo, u.nextSibling); else molde.parentNode.insertBefore(nuevo, molde);
              asentar(el); pintarPanel();
            }));
            bots.appendChild(accion('b', '⧉', unidad === 'Fila' ? 'Duplicar esta fila con su contenido' : 'Duplicar este elemento con su contenido', function(){
              u.parentNode.insertBefore(u.cloneNode(true), u.nextSibling); asentar(el); pintarPanel();
            }));
            bots.appendChild(accion('b r', '✕', unidad === 'Fila' ? 'Quitar esta fila' : 'Quitar este elemento de la lista', function(){
              u.parentNode.removeChild(u); asentar(el); pintarPanel();
            }));
            cab.appendChild(bots);
          }
          it.appendChild(cab);
          slots.filter(function(s){ return u.contains(s); }).forEach(function(s){ campoTexto(it, s, ''); });
          gu.appendChild(it);
        });
        if (seToca) gu.appendChild(accion('b', unidad === 'Fila' ? '+ Añadir fila' : '+ Añadir elemento', '', function(){
          var ultimo = unidades[unidades.length - 1], nuevo = ultimo.cloneNode(true), k = 0;
          Array.prototype.forEach.call(nuevo.querySelectorAll('[data-lb-t],[data-lb-ct]'), function(s){
            s.textContent = unidad === 'Fila' || k++ ? 'Texto' : 'Nuevo elemento';
          });
          ultimo.parentNode.insertBefore(nuevo, ultimo.nextSibling);
          asentar(el); pintarPanel();
        }));
        slots = slots.filter(function(s){ return !unidades.some(function(u){ return u.contains(s); }); });

        // La primera fila, como encabezado o como una fila más.
        if (unidad === 'Fila' && seToca && unidades[0].children.length) {
          var esCabeza = !unidades[0].querySelector('td');
          var lc = nodo('label', 'ch'), cc = nodo('input'); cc.type = 'checkbox'; cc.checked = esCabeza;
          cc.addEventListener('change', function(){
            Array.prototype.slice.call(unidades[0].children).forEach(function(celda){
              var otra = document.createElement(cc.checked ? 'th' : 'td');
              Array.prototype.forEach.call(celda.attributes, function(a){ if (a.name !== 'scope') otra.setAttribute(a.name, a.value); });
              if (cc.checked) otra.setAttribute('scope', 'col');
              while (celda.firstChild) otra.appendChild(celda.firstChild);
              celda.parentNode.replaceChild(otra, celda);
            });
            asentar(el); pintarPanel();
          });
          lc.appendChild(cc); lc.appendChild(document.createTextNode('La primera fila es el encabezado')); gu.appendChild(lc);
        }

        // Una tabla también crece a lo ancho. Con celdas combinadas no se
        // sabe qué es «una columna», así que ahí no se ofrece.
        if (unidad === 'Fila' && seToca && !el.querySelector('[colspan],[rowspan]')) {
          var ancho = unidades[0].children.length, gc = grupo('Columnas');
          for (var c = 0; c < ancho; c++) (function(c){
            var it = nodo('div', 'item'), cab = nodo('div', 'cab'), cabeza = unidades[0].children[c];
            var dice = cabeza ? (cabeza.textContent || '').replace(/\\s+/g, ' ').trim() : '';
            cab.appendChild(nodo('span', '', 'Columna ' + (c + 1) + (dice ? ' · ' + (dice.length > 28 ? dice.slice(0, 27) + '…' : dice) : '')));
            if (ancho > 1) {
              var bc = nodo('span'); bc.style.cssText = 'display:flex;align-items:center;gap:4px';
              // Mover una columna es mover su celda en cada fila.
              var correr = function(a, b){
                unidades.forEach(function(f){ var x = f.children[a], y = f.children[b]; if (x && y) f.insertBefore(x, y); });
                asentar(el); pintarPanel();
              };
              if (c > 0) bc.appendChild(accion('b', '←', 'Mover esta columna a la izquierda', function(){ correr(c, c - 1); }));
              if (c < ancho - 1) bc.appendChild(accion('b', '→', 'Mover esta columna a la derecha', function(){ correr(c + 1, c); }));
              bc.appendChild(accion('b r', '✕', 'Quitar esta columna de todas las filas', function(){
                unidades.forEach(function(f){ var celda = f.children[c]; if (celda) f.removeChild(celda); });
                asentar(el); pintarPanel();
              }));
              cab.appendChild(bc);
            }
            it.appendChild(cab); gc.appendChild(it);
          })(c);
          gc.appendChild(accion('b', '+ Añadir columna', '', function(){
            unidades.forEach(function(f){
              var ultima = f.children[f.children.length - 1]; if (!ultima) return;
              var nueva = ultima.cloneNode(true), huecos = nueva.querySelectorAll('[data-lb-t],[data-lb-ct]');
              if (huecos.length) Array.prototype.forEach.call(huecos, function(s, k){ s.textContent = k ? '' : 'Texto'; });
              else nueva.textContent = 'Texto';
              f.appendChild(nueva);
            });
            asentar(el); pintarPanel();
          }));
        }
      }

      // Los rótulos de una figura dibujada van aparte, cada uno con sus líneas juntas.
      var enFigura = slots.filter(function(s){ return s.namespaceURI === 'http://www.w3.org/2000/svg'; });
      slots = slots.filter(function(s){ return enFigura.indexOf(s) < 0; });
      if (slots.length) {
        algo = true;
        var gt = grupo(slots.length > 1 ? 'Textos' : 'Texto');
        slots.forEach(function(s){ var r = rotuloDe(s); campoTexto(gt, s, slots.length > 1 || r !== 'Texto' ? r : ''); });
      }
      if (enFigura.length) {
        algo = true;
        // Un rótulo de varias líneas es una pila de textos en el mismo eje, uno bajo otro.
        var rotulos = [], previo = null;
        enFigura.forEach(function(sl){
          var tx = sl.closest('text') || sl.parentNode, junto = false;
          if (previo) {
            if (tx === previo) junto = true;
            else if (tx.parentNode === previo.parentNode && tx.getAttribute('x') !== null && tx.getAttribute('x') === previo.getAttribute('x') && tx.getAttribute('class') === previo.getAttribute('class')) {
              var paso = parseFloat(tx.getAttribute('y')) - parseFloat(previo.getAttribute('y'));
              var cuerpoLetra = parseFloat(getComputedStyle(tx).fontSize) || 16;
              // Las unidades del dibujo no son píxeles: se compara con el alto real de la línea.
              var escala = 1; try { var m = tx.getScreenCTM(); if (m) escala = Math.abs(m.d) || 1; } catch (e) {}
              junto = paso > 0 && paso * escala < cuerpoLetra * escala * 2 && paso < cuerpoLetra * 2;
            }
          }
          if (junto) rotulos[rotulos.length - 1].push(sl); else rotulos.push([sl]);
          previo = tx;
        });
        var gr = grupo(rotulos.length > 1 ? 'Rótulos de la figura' : 'Rótulo de la figura');
        rotulos.forEach(function(lineas, k){
          var donde = gr;
          if (rotulos.length > 1) {
            donde = nodo('div', 'item'); var cab = nodo('div', 'cab');
            cab.appendChild(nodo('span', '', 'Rótulo ' + (k + 1)));
            donde.appendChild(cab); gr.appendChild(donde);
          }
          lineas.forEach(function(sl, j){ campoTexto(donde, sl, lineas.length > 1 ? 'Línea ' + (j + 1) : ''); });
        });
        if (rotulos.some(function(l){ return l.length > 1; })) gr.appendChild(nodo('p', 'nota', 'Cada línea se escribe por separado: el dibujo no reparte el texto solo.'));
      }

      // Lo que anuncia el lector de pantalla: si el texto cambia, esto tiene que cambiar con él.
      var conNombre = (el.hasAttribute('data-lb-al') ? [el] : []).concat(Array.prototype.slice.call(el.querySelectorAll('[data-lb-al]'))).slice(0, 8);
      if (conNombre.length) {
        algo = true;
        var ga = grupo('Para el lector de pantalla');
        conNombre.forEach(function(x){
          var ta = nodo('textarea'); ta.rows = 1; ta.spellcheck = true; ta.value = x.getAttribute('aria-label') || '';
          ta.addEventListener('input', function(){ crecer(ta); });
          ta.addEventListener('change', function(){
            var v = ta.value.replace(/\\s+/g, ' ').trim();
            // Sin nombre, el elemento quedaría mudo: se deja el que tenía.
            if (!v) { ta.value = x.getAttribute('aria-label') || ''; crecer(ta); return; }
            x.setAttribute('aria-label', v);
            avisar({ type: 'aria', at: Number(x.getAttribute('data-lb-al')), value: v });
          });
          var esFigura = x.localName === 'svg' || x.getAttribute('role') === 'img';
          pCampo(ga, esFigura ? 'Descripción de la figura' : x.tagName === 'BUTTON' ? 'Nombre del botón' : x.tagName === 'A' ? 'Nombre del enlace' : 'Nombre', ta);
          setTimeout(function(){ crecer(ta); }, 0);
        });
        ga.appendChild(nodo('p', 'nota', 'No se ve en pantalla: es lo que oye quien usa lector de pantalla. Si cambias el texto, cámbialo también aquí.'));
      }

      var fotos = el.tagName === 'IMG' ? [el] : Array.prototype.slice.call(el.querySelectorAll('img'));
      if (fotos.length) {
        algo = true;
        var gi = grupo(fotos.length > 1 ? 'Imágenes' : 'Imagen');
        fotos.forEach(function(img){
          var it = nodo('div', 'item'), fila = nodo('div', 'fila'), mini = nodo('img', 'mini');
          mini.src = img.currentSrc || img.src; mini.alt = '';
          fila.appendChild(mini);
          var num = img.hasAttribute('data-lb-i');
          if (num || img.closest('[data-lb-copia],[data-lb-b]')) fila.appendChild(accion('b', 'Cambiar imagen', '', function(){ pedirImagen(img); }));
          it.appendChild(fila);
          if (!num) {
            var dir = entrada(img.getAttribute('src'), 'https://…'), malI = nodo('div', 'mal', 'Pega una dirección que empiece por https://'); malI.hidden = true;
            dir.addEventListener('change', function(){
              var v = dir.value.trim();
              if (!/^https:\\/\\/[^\\s<>"']+$/.test(v)) { malI.hidden = false; return; }
              malI.hidden = true; img.setAttribute('src', v); img.removeAttribute('srcset'); mini.src = v; guardarDentro(img); pedir();
            });
            pCampo(it, 'Dirección de la imagen', dir); it.appendChild(malI);
          }
          var alt = entrada(img.getAttribute('alt'), 'Qué se ve en la imagen'); alt.spellcheck = true;
          alt.addEventListener('change', function(){
            img.setAttribute('alt', alt.value);
            if (num) avisar({ type: 'alt', at: Number(img.getAttribute('data-lb-i')), value: alt.value }); else guardarDentro(img);
          });
          pCampo(it, 'Descripción para quien no la ve', alt);
          gi.appendChild(it);
        });
      }

      var lazos = [], propio = el.closest('a[href]');
      if (propio && !lbFuera(propio)) lazos.push(propio);
      Array.prototype.forEach.call(el.querySelectorAll('a[href]'), function(a){ lazos.push(a); });
      if (lazos.length) {
        algo = true;
        var gl = grupo(lazos.length > 1 ? 'Enlaces' : 'Enlace');
        lazos.forEach(function(a){
          var it = nodo('div', 'item'), dicho = (a.textContent || '').replace(/\\s+/g, ' ').trim();
          if (dicho && lazos.length > 1) { var cab = nodo('div', 'cab'); cab.appendChild(nodo('span', '', dicho.length > 44 ? dicho.slice(0, 43) + '…' : dicho)); it.appendChild(cab); }
          var u = entrada(a.getAttribute('href'), 'https://…');
          var mal = nodo('div', 'mal', 'Escribe una dirección web (https://…), un correo o un ancla (#…).'); mal.hidden = true;
          var ch = nodo('input'); ch.type = 'checkbox'; ch.checked = a.getAttribute('target') === '_blank';
          var guardarLazo = function(){
            var v = u.value.trim();
            if (/^www\\./i.test(v)) v = 'https://' + v;
            else if (/^[^\\s@:\\/]+@[^\\s@]+\\.[^\\s@]+$/.test(v)) v = 'mailto:' + v;
            if (!urlBuena(v)) { mal.hidden = false; return; }
            mal.hidden = true; u.value = v;
            a.setAttribute('href', v);
            if (ch.checked) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); } else a.removeAttribute('target');
            if (a.hasAttribute('data-lb-a')) avisar({ type: 'link', at: Number(a.getAttribute('data-lb-a')), url: v, blank: ch.checked });
            else guardarDentro(a);
          };
          u.addEventListener('change', guardarLazo); ch.addEventListener('change', guardarLazo);
          pCampo(it, 'Adónde lleva', u); it.appendChild(mal);
          var lc = nodo('label', 'ch'); lc.appendChild(ch); lc.appendChild(document.createTextNode('Abrir en otra pestaña')); it.appendChild(lc);
          gl.appendChild(it);
        });
      }

      var medios = /^(VIDEO|AUDIO|IFRAME)$/.test(el.tagName) ? [el] : Array.prototype.slice.call(el.querySelectorAll('video,audio,iframe'));
      if (medios.length) {
        algo = true;
        var gm = grupo(medios.length > 1 ? 'Videos, audios e incrustados' : medios[0].tagName === 'IFRAME' ? 'Contenido incrustado' : medios[0].tagName === 'AUDIO' ? 'Audio' : 'Video');
        medios.forEach(function(m){
          var fuente = m.querySelector('source');
          var u = entrada(m.getAttribute('src') || (fuente ? fuente.getAttribute('src') : ''), 'https://…');
          var mal = nodo('div', 'mal', 'Pega una dirección que empiece por https://'); mal.hidden = true;
          u.addEventListener('change', function(){
            var v = incrustable(m, u.value.trim());
            if (!/^https:\\/\\/[^\\s<>"']+$/.test(v)) { mal.hidden = false; return; }
            mal.hidden = true; u.value = v; lbPonerMedio(m, v);
            if (m.hasAttribute('data-lb-m')) avisar({ type: 'media', at: Number(m.getAttribute('data-lb-m')), url: v }); else guardarDentro(m);
          });
          pCampo(gm, m.tagName === 'IFRAME' ? 'Dirección de lo que se incrusta' : m.tagName === 'AUDIO' ? 'Dirección del audio' : 'Dirección del video', u); gm.appendChild(mal);
        });
      }

      if (!algo) cuerpo.appendChild(nodo('p', 'nota', libre ? 'Este elemento no tiene contenido que cambiar aquí.' : 'Este elemento no tiene contenido que cambiar. Su aspecto está en «Estilo».'));
    }

    function opciones(donde, rotulo, lista, activo, elegir){
      var f = nodo('div', 'f'); f.appendChild(nodo('span', '', rotulo));
      var sw = nodo('div', 'sw');
      lista.forEach(function(o){
        var b = accion('b', o[0], '', function(){ elegir(o[1]); pintarPanel(); });
        b.setAttribute('aria-pressed', o[1] === activo ? 'true' : 'false'); sw.appendChild(b);
      });
      f.appendChild(sw); donde.appendChild(f);
    }
    function colorDe(donde, rotulo, valor, prop, el, quitar){
      var fila = nodo('div', 'fila'), c = nodo('input'); c.type = 'color'; c.value = valor;
      c.setAttribute('list', 'lb-tintas'); c.setAttribute('aria-label', rotulo);
      // Se ve en la pieza mientras se elige y se guarda al soltar.
      var poner = function(aun){
        if (prop === 'background-color') { fondo(el, c.value, aun); return; }
        var o = {}; o[prop] = c.value; formatear(el, o, aun);
      };
      c.addEventListener('input', function(){ poner('aun-no'); });
      c.addEventListener('change', function(){ poner(); pintarPanel(); });
      fila.appendChild(c); fila.appendChild(nodo('span', '', rotulo));
      if (quitar) fila.appendChild(accion('b', quitar, '', function(){ var o = {}; o[prop] = null; formatear(el, o); pintarPanel(); }));
      donde.appendChild(fila);
    }
    function luz(hex){
      var n = parseInt(hex.slice(1), 16);
      var c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(function(v){ v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
    // Si el texto deja de leerse sobre el fondo nuevo, pasa a claro o a oscuro.
    function fondo(el, hex, aun){
      var o = { 'background-color': hex };
      var lf = luz(hex), lt = luz(aHex(getComputedStyle(el).color));
      if ((el.textContent || '').trim() && (Math.max(lf, lt) + 0.05) / (Math.min(lf, lt) + 0.05) < 4.5) o.color = lf > 0.4 ? '#0f172a' : '#ffffff';
      formatear(el, o, aun);
    }
    // Cambiar de tipo —de párrafo a lista, a título, a cita— es poner otro
    // elemento en su sitio con lo mismo dentro: queda como una copia.
    function convertir(el, tag){
      var limpio = lbLimpiaNodo(el), nuevo = document.createElement(tag);
      var deLista = /^(UL|OL)$/.test(el.tagName), aLista = tag === 'ul' || tag === 'ol';
      Array.prototype.forEach.call(limpio.attributes, function(a){ nuevo.setAttribute(a.name, a.value); });
      if (deLista === aLista) nuevo.innerHTML = limpio.innerHTML;
      else if (aLista) { var li = document.createElement('li'); li.innerHTML = limpio.innerHTML; nuevo.appendChild(li); }
      else nuevo.innerHTML = Array.prototype.filter.call(limpio.children, function(x){ return x.tagName === 'LI'; }).map(function(x){ return x.innerHTML; }).join('<br>');
      var copia = el.getAttribute('data-lb-copia') || '', id = copia || nuevoId();
      if (!copia && el.__lbFmt) nuevo.setAttribute('data-lb-fmt', el.__lbFmt);
      nuevo.setAttribute('data-lb-copia', id);
      var html = nuevo.outerHTML; if (!cabe(html)) return;
      caja.hidden = true; recordar(id);
      if (copia) avisar({ type: 'copy-update', id: copia, html: html, reload: true });
      else { var at = Number(el.getAttribute('data-lb-b')); avisar({ type: 'copy-add', at: at, where: 'after', html: html, removeAt: at }); }
    }
    function pintarEstilo(el){
      var cs = getComputedStyle(el), f = formatoDe(el);
      if (/^(P|H[1-6]|UL|OL|BLOCKQUOTE)$/.test(el.tagName) && !el.querySelector('img,video,iframe,audio,table')) {
        var ahora = el.tagName.toLowerCase(), tipos = nodo('div', 'sw'), ftp = nodo('div', 'f');
        [['Párrafo', 'p'], ['Título', 'h2'], ['Subtítulo', 'h3'], ['Viñetas', 'ul'], ['Numerada', 'ol'], ['Cita', 'blockquote']].forEach(function(o){
          var b = accion('b', o[0], '', function(){ if (o[1] !== ahora) convertir(el, o[1]); });
          b.setAttribute('aria-pressed', o[1] === ahora ? 'true' : 'false'); tipos.appendChild(b);
        });
        ftp.appendChild(tipos); grupo('Tipo de bloque').appendChild(ftp);
      }
      var conTexto = !/^(IMG|HR|VIDEO)$/.test(el.tagName) && !!(el.textContent || '').trim();
      if (conTexto) {
        var gt = grupo('Texto');
        colorDe(gt, 'Color del texto', aHex(cs.color), 'color', el, f.color ? 'Original' : '');
        var marcas = nodo('div', 'sw');
        [['Negrita', 'font-weight', Number(cs.fontWeight) >= 600, '700', '400'],
         ['Cursiva', 'font-style', cs.fontStyle === 'italic', 'italic', 'normal'],
         ['Subrayado', 'text-decoration', String(cs.textDecorationLine || cs.textDecoration || '').indexOf('underline') >= 0, 'underline', 'none']].forEach(function(m){
          var b = accion('b', m[0], '', function(){ var o = {}; o[m[1]] = m[2] ? m[4] : m[3]; formatear(el, o); pintarPanel(); });
          b.setAttribute('aria-pressed', m[2] ? 'true' : 'false'); marcas.appendChild(b);
        });
        var fm = nodo('div', 'f'); fm.appendChild(marcas); gt.appendChild(fm);
        var ft = nodo('div', 'f'); ft.appendChild(nodo('span', '', 'Tamaño · ' + (Math.round((parseFloat(cs.fontSize) || 16) * 10) / 10) + ' px'));
        var st = nodo('div', 'sw');
        st.appendChild(accion('b', 'A−', 'Texto más pequeño', function(){ talla(1 / 1.1)(el); pintarPanel(); }));
        st.appendChild(accion('b', 'A+', 'Texto más grande', function(){ talla(1.1)(el); pintarPanel(); }));
        if (f['font-size']) st.appendChild(accion('b', 'Original', '', function(){ formatear(el, { 'font-size': null }); pintarPanel(); }));
        ft.appendChild(st); gt.appendChild(ft);
        var a = cs.textAlign; a = a === 'center' ? 'center' : (a === 'right' || a === 'end') ? 'right' : a === 'justify' ? 'justify' : 'left';
        opciones(gt, 'Alineación', [['Izquierda', 'left'], ['Centro', 'center'], ['Derecha', 'right'], ['Justificado', 'justify']], a, function(v){ formatear(el, { 'text-align': v }); });
        opciones(gt, 'Interlineado', [['Original', ''], ['Compacto', '1.2'], ['Normal', '1.5'], ['Amplio', '1.8']], f['line-height'] || '', function(v){ formatear(el, { 'line-height': v || null }); });
        opciones(gt, 'Espacio entre letras', [['Original', ''], ['Normal', '0'], ['Abierto', '0.04em'], ['Muy abierto', '0.1em']], f['letter-spacing'] || '', function(v){ formatear(el, { 'letter-spacing': v || null }); });
        opciones(gt, 'Mayúsculas', [['Original', ''], ['Como está escrito', 'none'], ['Todo en mayúsculas', 'uppercase']], f['text-transform'] || '', function(v){ formatear(el, { 'text-transform': v || null }); });
      }
      var gf = grupo('Fondo y forma');
      var tonos = [['Claro', '#ffffff'], ['Gris', '#f1f5f9'], ['Oscuro', '#1e293b'], ['Negro', '#000000']];
      (window.__lbEstilos || []).forEach(function(row){
        var v = row.color && /^#[0-9a-fA-F]{6}$/.test(row.value) ? row.value.toLowerCase() : '';
        if (v && tonos.length < 9 && !tonos.some(function(t){ return t[1] === v; })) tonos.push(['Color de la pieza', v]);
      });
      var fto = nodo('div', 'f'), sto = nodo('div', 'sw'); fto.appendChild(nodo('span', '', 'Fondo'));
      tonos.forEach(function(t){
        var b = accion('tono', '', t[0] + ' · ' + t[1], function(){ fondo(el, t[1]); pintarPanel(); });
        b.style.background = t[1]; b.setAttribute('aria-pressed', (f['background-color'] || '').toLowerCase() === t[1] ? 'true' : 'false');
        sto.appendChild(b);
      });
      fto.appendChild(sto); gf.appendChild(fto);
      colorDe(gf, 'Otro color de fondo', f['background-color'] ? aHex(cs.backgroundColor) : '#ffffff', 'background-color', el, f['background-color'] ? 'Sin fondo' : '');
      opciones(gf, 'Espacio arriba y abajo', [['Original', ''], ['Pequeño', '8px'], ['Medio', '20px'], ['Grande', '40px']], f['padding-top'] || '', function(v){ formatear(el, { 'padding-top': v || null, 'padding-bottom': v || null }); pintarPanel(); });
      // A medida: de nada a 200 px, arriba y abajo a la vez o por separado.
      var ra = nodo('input'), rb = nodo('input'), la = nodo('span'), lab = nodo('span'), liga = nodo('input');
      [[ra, cs.paddingTop], [rb, cs.paddingBottom]].forEach(function(x){
        x[0].type = 'range'; x[0].min = '0'; x[0].max = '200'; x[0].step = '2'; x[0].value = String(Math.min(200, Math.round(parseFloat(x[1]) || 0)));
      });
      liga.type = 'checkbox'; liga.checked = ra.value === rb.value;
      var medir = function(){ la.textContent = 'Arriba · ' + ra.value + ' px'; lab.textContent = 'Abajo · ' + rb.value + ' px'; };
      var espaciar = function(cual, aun){
        if (liga.checked) { if (cual === ra) rb.value = ra.value; else ra.value = rb.value; }
        medir(); formatear(el, { 'padding-top': ra.value + 'px', 'padding-bottom': rb.value + 'px' }, aun);
      };
      [ra, rb].forEach(function(r){
        r.addEventListener('input', function(){ espaciar(r, 'aun-no'); });
        // Al soltar, el panel se repinta: así «Pequeño», «Medio» y «Grande» dicen lo que hay.
        r.addEventListener('change', function(){ espaciar(r); pintarPanel(); });
      });
      medir();
      var fa = nodo('label', 'f'); fa.appendChild(la); fa.appendChild(ra); gf.appendChild(fa);
      var fb = nodo('label', 'f'); fb.appendChild(lab); fb.appendChild(rb); gf.appendChild(fb);
      var lg = nodo('label', 'ch'); lg.appendChild(liga); lg.appendChild(document.createTextNode('El mismo espacio arriba y abajo')); gf.appendChild(lg);
      var esMedio = /^(IMG|FIGURE|VIDEO)$/.test(el.tagName);
      opciones(gf, 'Esquinas', [['Originales', ''], ['Rectas', '0'], ['Suaves', '8px'], ['Redondas', '20px']].concat(esMedio ? [['Círculo', '50%']] : []), f['border-radius'] || '', function(v){
        // Una figura recorta lo que lleva dentro para que el redondeo se vea en la imagen.
        formatear(el, { 'border-radius': v || null, 'overflow': v && v !== '0' && el.tagName === 'FIGURE' ? 'hidden' : null });
      });
      opciones(gf, 'Borde', [['Original', ''], ['Sin borde', '0'], ['Fino', '1px solid #cbd5e1'], ['Marcado', '2px solid #475569']], f['border'] || '', function(v){ formatear(el, { 'border': v || null }); });
      opciones(gf, 'Sombra', [['Original', ''], ['Sin sombra', 'none'], ['Suave', '0 4px 14px #0f172a1f'], ['Marcada', '0 12px 32px #0f172a40']], f['box-shadow'] || '', function(v){ formatear(el, { 'box-shadow': v || null }); });
      if (/^(IMG|FIGURE|VIDEO|TABLE)$/.test(el.tagName)) {
        var gz = grupo('Tamaño');
        opciones(gz, 'Ancho', [['Original', ''], ['25 %', '25%'], ['50 %', '50%'], ['75 %', '75%'], ['100 %', '100%']], f.width || '', function(v){
          var o = { width: v || null };
          if (el.tagName === 'IMG' || el.tagName === 'VIDEO') o.height = v ? 'auto' : null;
          formatear(el, o);
        });
        // Dónde queda cuando no ocupa todo el ancho. Una imagen o un video van en línea: para moverlos se vuelven bloque.
        var enLinea = el.tagName === 'IMG' || el.tagName === 'VIDEO';
        var sitio = f['margin-left'] === 'auto' && f['margin-right'] === 'auto' ? 'c' : f['margin-left'] === 'auto' ? 'd' : f['margin-right'] === 'auto' ? 'i' : '';
        var gp = grupo('Posición');
        opciones(gp, 'Dónde queda', [['Original', ''], ['Izquierda', 'i'], ['Centro', 'c'], ['Derecha', 'd']], sitio, function(v){
          formatear(el, {
            'margin-left': !v ? null : v === 'i' ? '0' : 'auto',
            'margin-right': !v ? null : v === 'd' ? '0' : 'auto',
            'display': v && enLinea ? 'block' : null
          });
          pintarPanel();
        });
      }
      // Llevar el aspecto de un bloque a otro: se copia lo que da el aspecto, no el tamaño ni el sitio.
      var ASPECTO = ['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'line-height', 'letter-spacing', 'text-transform', 'padding-top', 'padding-bottom', 'border-radius', 'border', 'box-shadow'];
      var guardado = null;
      try { guardado = JSON.parse(sessionStorage.getItem('lbEstiloCopiado') || 'null'); } catch (e) {}
      var ge = grupo('Llevar el estilo'), fe = nodo('div', 'sw');
      fe.appendChild(accion('b', 'Copiar estilo', 'Copiar el aspecto de este bloque', function(b){
        var o = {}; ASPECTO.forEach(function(k){ if (f[k]) o[k] = f[k]; });
        try { sessionStorage.setItem('lbEstiloCopiado', JSON.stringify(o)); } catch (e) {}
        pintarPanel();
      }));
      if (guardado && typeof guardado === 'object') fe.appendChild(accion('b', 'Pegar estilo', 'Dar a este bloque el aspecto copiado', function(){
        var o = {}; ASPECTO.forEach(function(k){ o[k] = typeof guardado[k] === 'string' && guardado[k] ? guardado[k] : null; });
        if (el.tagName !== 'FIGURE') o.overflow = null;
        formatear(el, o); pintarPanel();
      }));
      ge.appendChild(fe);
      // De una vez a todos los bloques de la misma clase de la página: un solo cambio, que se deshace de una vez.
      var iguales = el.hasAttribute('data-lb-b') ? Array.prototype.filter.call(document.querySelectorAll('[data-lb-b]'), function(o){
        return o !== el && o.tagName === el.tagName && !o.closest('[data-lb-copia],[data-lb-kit],[data-lb-guion],[data-lb-barra]') && !esSuelto(o);
      }) : [];
      if (iguales.length) {
        var ft2 = nodo('div', 'sw');
        ft2.style.marginTop = '6px';
        ft2.appendChild(accion('b larga', 'Dar este estilo a ' + (iguales.length > 1 ? 'los otros ' + iguales.length + ' bloques' : 'el otro bloque') + ' «' + nombreDe(el) + '»', 'Todos los bloques de esta clase en la página quedan con el mismo aspecto', function(){
          var filas = [];
          iguales.forEach(function(o){
            var g = formatoDe(o), partes = [], k;
            ASPECTO.forEach(function(p){
              if (f[p]) { g[p] = f[p]; o.style.setProperty(p, f[p]); } else if (g[p]) { delete g[p]; o.style.removeProperty(p); }
            });
            for (k in g) partes.push(k + ':' + g[k]);
            o.__lbFmt = partes.join(';'); pintarFormato(o);
            filas.push({ at: Number(o.getAttribute('data-lb-b')), value: o.__lbFmt });
          });
          pedir(); avisar({ type: 'fmt-many', rows: filas }); pintarPanel();
        }));
        ge.appendChild(ft2);
      }
      if (guardado) { var nt = nodo('p', 'nota', 'Hay un estilo copiado: elige otro bloque y pulsa «Pegar estilo».'); nt.style.marginTop = '8px'; ge.appendChild(nt); }
      // Cada grupo dice si tiene cambios, y deja deshacer solo los suyos.
      var soloGrupo = function(g, props){
        if (!g || !props.some(function(k){ return !!f[k]; })) return;
        g.classList.add('cambiado');
        var pie = nodo('div', 'pie');
        pie.appendChild(accion('enl', 'Volver al original', 'Deshacer solo los cambios de este grupo', function(){
          var o = {}; props.forEach(function(k){ o[k] = null; });
          formatear(el, o); pintarPanel();
        }));
        g.appendChild(pie);
      };
      soloGrupo(gt, ['color', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'line-height', 'letter-spacing', 'text-transform']);
      soloGrupo(gf, ['background-color', 'padding-top', 'padding-bottom', 'border-radius', 'overflow', 'border', 'box-shadow']);
      soloGrupo(gz, ['width', 'height']);
      soloGrupo(gp, ['margin-left', 'margin-right', 'display']);
      var hay = false; for (var k in f) hay = true;
      if (hay || el.__lbRico) cuerpo.appendChild(accion('b r', 'Quitar todo el formato', 'Volver al aspecto que traía la pieza', function(){ bLimpia.click(); pintarPanel(); }));
    }

    // Muchos cambios recargan la pieza. Lo elegido y el panel vuelven como estaban.
    function recordar(copiaNueva){
      try {
        var el = fijo;
        sessionStorage.setItem('lbElegido', JSON.stringify({
          d: location.pathname + location.search, t: Date.now(),
          b: !copiaNueva && el && el.hasAttribute('data-lb-b') ? el.getAttribute('data-lb-b') : null,
          c: typeof copiaNueva === 'string' ? copiaNueva : (el ? el.getAttribute('data-lb-copia') : null),
          p: abierto, e: pestana, i: panel.classList.contains('izq')
        }));
      } catch (e) {}
    }
    anfitrion.addEventListener('pointerdown', function(){ recordar(); }, true);
    try {
      var antes = JSON.parse(sessionStorage.getItem('lbElegido') || 'null');
      if (antes && antes.d === location.pathname + location.search && Date.now() - antes.t < 180000) {
        var vuelve = antes.c ? document.querySelector('[data-lb-copia="' + String(antes.c).replace(/[^\\w-]/g, '') + '"]')
          : antes.b !== null ? document.querySelector('[data-lb-b="' + Number(antes.b) + '"]') : null;
        if (vuelve) {
          pestana = antes.e === 'estilo' ? 'estilo' : 'contenido';
          try { vuelve.scrollIntoView({ block: 'nearest' }); } catch (e) {}
          fijar(vuelve);
          if (antes.p) { abrirPanel(); panel.classList.toggle('izq', !!antes.i); encajar(); }
        }
      }
    } catch (e) {}
    window.__lbBarra = { anfitrion: anfitrion, caja: caja, panel: panel };
  })();

  // Ir a una sección desde el menú, y decirle al menú en cuál se está. Solo
  // se atiende al panel que tiene esta pieza dentro: cualquier otra ventana
  // podría mandar mensajes.
  window.addEventListener('message', function(event){
    if (event.source !== parent) return;
    var data = event.data;
    // El asistente pide la página: los bloques y sus tramos de texto, en el
    // orden en que se leen y con los mismos números que usan los retoques.
    if (data && data.source === 'lb-panel' && data.type === 'outline') {
      var filas = [], visto = -1;
      Array.prototype.forEach.call(document.body.querySelectorAll('[data-lb-b],[data-lb-t]'), function(el){
        if (el.closest('[data-lb-kit],[data-lb-guion],[data-lb-barra],[data-lb-copia]')) return;
        if (el.hasAttribute('data-lb-b')) {
          visto = Number(el.getAttribute('data-lb-b'));
          filas.push({ k: 'b', n: visto, tag: el.tagName.toLowerCase() });
        }
        if (el.hasAttribute('data-lb-t')) {
          var dicho = el.textContent || '';
          if (dicho.trim()) filas.push({ k: 't', n: Number(el.getAttribute('data-lb-t')), text: dicho });
        }
      });
      parent.postMessage({ source: 'lb-mirror', type: 'outline', id: data.id, rows: filas }, '*');
      return;
    }
    if (!data || data.source !== 'lb-panel' || data.type !== 'goto') return;
    var cabeza = cabezas[data.at];
    if (!cabeza) return;
    // El salto es seco a propósito: una lectura larga mide cientos de miles de
    // píxeles y el desplazamiento suave, ahí, no llega nunca. El destello de
    // abajo es lo que dice dónde ha caído.
    // En una pieza por pantallas la sección no está más abajo sino a un lado.
    // Ir solo hasta el título dejaría dos pantallas a medias: primero se trae
    // entera la pantalla que lo contiene, y dentro de ella, el título.
    for (var p = cabeza.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      var caja = p.getBoundingClientRect();
      if (caja.width >= innerWidth * 0.9 && caja.width <= innerWidth * 1.1 && Math.abs(caja.left) > 2) {
        p.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'instant' });
        break;
      }
    }
    cabeza.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
    cabeza.classList.add('lb-aqui');
    setTimeout(function(){ cabeza.classList.remove('lb-aqui'); }, 1200);
  });

  if (cabezas.length) {
    var ultima = -1, pedido = 0;
    function lbMirar(){
      pedido = 0;
      // Solo cuentan los títulos de la pantalla que se ve: en una pieza por
      // pantallas los de las demás están a los lados, a la misma altura. Si
      // ninguno ha pasado todavía la línea de arriba, manda el primero a la vista.
      var actual = -1, primera = -1;
      for (var s = 0; s < cabezas.length; s++) {
        var r = cabezas[s].getBoundingClientRect();
        if (r.right <= 0 || r.left >= innerWidth) continue;
        if (primera < 0) primera = s;
        if (r.top <= 80) actual = s; else break;
      }
      if (actual < 0) actual = primera < 0 ? 0 : primera;
      if (actual !== ultima) { ultima = actual; avisar({ type: 'at', at: actual }); }
    }
    // En captura y sobre el documento: quien se desplaza no siempre es la
    // ventana —en un carrusel es el cuerpo o una pantalla—, y ese aviso no sube.
    document.addEventListener('scroll', function(){
      if (!pedido) pedido = requestAnimationFrame(lbMirar);
    }, { passive: true, capture: true });
  }

  // ── El editor de funcionamiento y apariencia ──
  // Lo que la pieza hace y cómo se ve no está todo en el documento: sus datos
  // (las partes, los ítems, la respuesta correcta, la retroalimentación), sus
  // reglas (umbrales, intentos) y su estilo viven en el script, en atributos y
  // en la hoja de estilo. El servidor los trae ya numerados y aquí se ofrecen
  // como en un constructor: una ficha por ítem, con sus campos y sus opciones,
  // dentro de una raíz propia para que ni sus estilos ni sus textos se mezclen
  // con los de la pieza (ni entren en sus cuentas).
  var guion = window.__lbGuion || [], reglas = window.__lbReglas || [], estilos = window.__lbEstilos || [];
  var fondos = window.__lbFondos || [], atributos = window.__lbAtributos || [], listas = window.__lbListas || [];

  // Los datos que la página lleva en sus elementos se reconocen en orden, por
  // su nombre: así un atributo que el propio programa añadió no descuadra nada.
  var ligados = [];
  (function(){
    if (!atributos.length) return;
    var k = 0, todos = document.body.getElementsByTagName('*');
    for (var e = 0; e < todos.length && k < atributos.length; e++) {
      var at = todos[e].attributes;
      for (var a = 0; a < at.length && k < atributos.length; a++) {
        if (at[a].name !== atributos[k].name) continue;
        ligados.push({ row: atributos[k], el: todos[e] });
        if (atributos[k].now !== at[a].value) todos[e].setAttribute(atributos[k].name, atributos[k].now);
        k++;
      }
    }
  })();

  if (guion.length || reglas.length || estilos.length || fondos.length || ligados.length) {
    var casa = document.createElement('div');
    casa.setAttribute('data-lb-guion', '');
    document.documentElement.appendChild(casa);
    var raiz = casa.attachShadow({ mode: 'open' });
    var estilo = document.createElement('style');
    estilo.textContent =
      ':host{all:initial}' +
      '*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,sans-serif}' +
      '.abrir{position:fixed;left:12px;bottom:12px;z-index:2147483600;border:0;border-radius:999px;background:#4f46e5;color:#fff;font-weight:700;font-size:12.5px;padding:10px 15px;cursor:pointer;box-shadow:0 6px 20px rgba(15,23,42,.35)}' +
      '.abrir:hover{background:#4338ca}' +
      '.panel{position:fixed;left:0;top:0;bottom:0;width:min(470px,94vw);z-index:2147483601;background:#f8fafc;color:#0f172a;border-right:1px solid #cbd5e1;box-shadow:8px 0 30px rgba(15,23,42,.25);display:flex;flex-direction:column}' +
      '.panel[hidden]{display:none}' +
      '.cab{padding:12px 14px 0;border-bottom:1px solid #e2e8f0;background:#fff}' +
      '.cab .t{display:flex;align-items:center;gap:8px}.cab b{flex:1;font-size:14.5px}' +
      '.cab p{margin:4px 0 8px;font-size:12px;line-height:1.4;color:#64748b}' +
      '.fila{display:flex;gap:6px;margin-bottom:10px}' +
      '.cab input[type=search]{flex:1;min-width:0;border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;font-size:13px}' +
      'button.b{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:700;color:#475569;cursor:pointer;white-space:nowrap}' +
      'button.b.p{background:#4f46e5;border-color:#4f46e5;color:#fff}' +
      '.tabs{display:flex;gap:2px}' +
      '.tabs button{all:unset;cursor:pointer;padding:8px 11px;font-size:12.5px;font-weight:700;color:#64748b;border-bottom:2px solid transparent}' +
      '.tabs button[aria-selected=true]{color:#4338ca;border-bottom-color:#4f46e5}' +
      '.tabs button i{font-style:normal;font-weight:600;color:#94a3b8;margin-left:4px}' +
      '.lista{flex:1;overflow-y:auto;padding:12px 14px 28px}' +
      '.lista[hidden]{display:none}' +
      '.sec{margin:18px 0 8px;font-size:13px;font-weight:800;color:#0f172a}.sec:first-child{margin-top:0}' +
      '.sec small{display:block;margin-top:2px;font-size:11.5px;font-weight:500;color:#64748b;line-height:1.35}' +
      '.caja{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;margin:0 0 8px}' +
      'details.ficha{background:#fff;border:1px solid #e2e8f0;border-radius:10px;margin:0 0 8px;overflow:hidden}' +
      'details.ficha[open]{border-color:#c7d2fe;box-shadow:0 1px 4px rgba(79,70,229,.12)}' +
      'details.ficha>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px;padding:9px 12px;font-size:12.5px;font-weight:700;color:#0f172a}' +
      'details.ficha>summary::-webkit-details-marker{display:none}' +
      'details.ficha>summary::before{content:"";width:6px;height:6px;border-right:2px solid #94a3b8;border-bottom:2px solid #94a3b8;transform:rotate(-45deg);flex:none;transition:transform .12s}' +
      'details.ficha[open]>summary::before{transform:rotate(45deg)}' +
      'details.ficha>summary em{font-style:normal;flex:none;background:#eef2ff;color:#4338ca;border-radius:6px;padding:2px 7px;font-size:11px}' +
      'details.ficha>summary span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;color:#475569}' +
      'details.ficha>.cuerpo{padding:4px 12px 12px;border-top:1px solid #eef2f7}' +
      'details.ficha details.ficha{background:#f8fafc}' +
      '.f{display:block;margin:8px 0 0}.f[hidden],.ficha[hidden],.caja[hidden],.sec[hidden],.grupo[hidden]{display:none}' +
      '.f .r{display:block;margin:0 0 3px;font-size:11px;font-weight:700;color:#475569}' +
      '.f textarea,.f input,.f select{width:100%;border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;font-size:13px;line-height:1.45;color:#0f172a;background:#fff}' +
      '.f textarea{resize:vertical}' +
      '.f textarea:focus,.f input:focus,.f select:focus{outline:0;border-color:#4f46e5;box-shadow:0 0 0 2px rgba(79,70,229,.2)}' +
      '.f.c textarea,.f.c input,.f.c select{border-color:#10b981;background:#ecfdf5}' +
      '.f.m>.r::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:#6366f1;margin-right:5px;vertical-align:middle}' +
      '.f .rest{display:none;margin-top:4px;border:0;background:none;padding:0;font:600 11px system-ui,sans-serif;color:#4f46e5;cursor:pointer;text-decoration:underline}' +
      '.f.m .rest{display:inline-block}.f .rest:hover{color:#312e81}' +
      '.fila .solo{flex:none;border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:0 10px;font:600 12px system-ui,sans-serif;color:#475569;cursor:pointer;white-space:nowrap}' +
      '.fila .solo[aria-pressed="true"]{background:#4f46e5;border-color:#4f46e5;color:#fff}.fila .solo:disabled{opacity:.5;cursor:default}' +
      '.fila input{flex:1;min-width:0}' +
      '.f .color{display:flex;gap:6px;align-items:center}' +
      '.f .color input[type=color]{flex:none;width:36px;height:32px;padding:2px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;cursor:pointer}' +
      '.f .color .hex{flex:1;min-width:0;font-family:ui-monospace,Menlo,monospace;text-transform:lowercase}' +
      '.fondo-c{margin:0}.fondo-c.m .fondo{outline:2px solid #6366f1;outline-offset:1px}' +
      '.f.h{flex-wrap:wrap}.f.h .rest{flex-basis:100%;text-align:right;margin-top:0}.f.h .color{width:160px}.f.h .color .hex{width:auto}.fondo-c .fondo{width:100%;display:block}' +
      '.vacio{margin:14px 0;padding:14px;border:1px dashed #cbd5e1;border-radius:10px;text-align:center;font:500 12px system-ui,sans-serif;color:#64748b}' +
      '.f.h{display:flex;align-items:center;gap:10px}.f.h .r{flex:1;margin:0;font-size:12.5px;font-weight:600;color:#334155}' +
      '.f.h input[type=number]{width:110px}.f.h input[type=text]{width:160px}.f.h select{width:auto;max-width:210px}.f.h input[type=color]{width:42px;height:30px;padding:1px}' +
      '.f.int .r{color:#b45309}.f.int .r::after{content:" · valor del programa"}' +
      '.grupo{margin:10px 0 0;padding:8px 10px;border:1px dashed #cbd5e1;border-radius:8px}' +
      '.grupo>.g{display:block;margin:0 0 2px;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#64748b}' +
      '.op{display:flex;align-items:flex-start;gap:8px;margin:7px 0 0;font-size:12.5px;line-height:1.4;color:#1e293b;cursor:pointer}' +
      '.op input{margin:2px 0 0;flex:none;width:15px;height:15px;accent-color:#059669}' +
      '.op.si span{font-weight:700;color:#047857}' +
      '.fondos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}' +
      '.fondo{position:relative;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;background:#f1f5f9;aspect-ratio:4/3;cursor:pointer;padding:0}' +
      '.fondo img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.fondo b{position:absolute;inset:auto 0 0 0;background:rgba(15,23,42,.72);color:#fff;font-size:10.5px;font-weight:700;padding:3px 0;text-align:center}' +
      '.mandos{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 2px}' +
      'button.mini{border:1px solid #cbd5e1;background:#fff;border-radius:7px;padding:4px 9px;font-size:11.5px;font-weight:700;color:#475569;cursor:pointer;flex:none}' +
      'button.mini:hover{border-color:#94a3b8;background:#f1f5f9}button.mini.ojo{border-color:#e11d48;background:#fff1f2;color:#be123c}' +
      '.f.h button.mini{padding:4px 8px}' +
      'button.mas{display:block;width:100%;margin:8px 0 2px;border:1px dashed #a5b4fc;background:#eef2ff;border-radius:9px;padding:8px 10px;font-size:12.5px;font-weight:700;color:#4338ca;cursor:pointer}' +
      'button.mas:hover{background:#e0e7ff}' +
      '.aviso{margin:0 0 10px;padding:9px 11px;border-radius:8px;background:#fffbeb;color:#92400e;font-size:12px;line-height:1.4}' +
      '.nota{margin:8px 0 2px;font-size:11.5px;line-height:1.4;color:#64748b}' +
      '.aviso.rojo{background:#fff1f2;color:#9f1239;border:1px solid #fecdd3}' +
      '.vacio{padding:26px 8px;text-align:center;font-size:12.5px;color:#64748b}';
    raiz.appendChild(estilo);

    function E(tag, cls, text){ var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
    var DIC = { titulo:'Título', title:'Título', texto:'Texto', text:'Texto', enunciado:'Enunciado', fb:'Retroalimentación', feedback:'Retroalimentación', retro:'Retroalimentación',
      cat:'Categoría correcta', categoria:'Categoría correcta', ok:'Respuesta correcta', correcta:'Respuesta correcta', correct:'Respuesta correcta', answer:'Respuesta correcta', clave:'Respuesta correcta',
      respuesta:'Respuesta', modo:'Modo', nom:'Nombre en singular', noms:'Nombre en plural', items:'Ítems', categorias:'Categorías', opciones:'Opciones', options:'Opciones',
      pregunta:'Pregunta', question:'Pregunta', letra:'Letra', label:'Rótulo', nombre:'Nombre', descripcion:'Descripción', desc:'Descripción', pista:'Pista', hint:'Pista',
      explicacion:'Explicación', puntos:'Puntos', score:'Puntaje', total:'Total de ítems', maxint:'Intentos máximos', intentos:'Intentos', umbral:'Umbral', min:'Mínimo', max:'Máximo',
      bandas:'Bandas de resultado', partes:'Partes', preguntas:'Preguntas', escenas:'Escenas', pantallas:'Pantallas', pasos:'Pasos', c:'Categoría', q:'Pregunta', p:'Parte', i:'Posición' };
    function humano(k){
      var s = String(k), d = DIC[s.toLowerCase()];
      if (d) return d;
      if (s.length <= 4 && s === s.toUpperCase() && /^[A-Z]+$/.test(s)) return s;
      s = s.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
      return s.charAt(0).toUpperCase() + s.slice(1);
    }
    function singular(rotulo){ var w = String(rotulo).split(' ')[0]; return w.length > 3 && w.charAt(w.length - 1) === 's' ? w.slice(0, -1) : w; }
    function corto(t, n){ t = String(t || '').replace(/[ \\t\\r\\n]+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
    function filas(v){ return Math.max(1, Math.min(8, Math.ceil(String(v).length / 52))); }
    function esNum(k){ return typeof k === 'number'; }

    // Todo campo se apunta aquí: es lo que recorre el buscador.
    var campos = [], textoCampos = [];
    function apuntar(it, texto){ campos.push({ it: it, texto: String(texto).toLowerCase() }); }
    function selector(pares, valor){
      var s = document.createElement('select');
      pares.forEach(function(o){ var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; s.appendChild(op); });
      s.value = valor; return s;
    }

    // ── El árbol de los datos del programa ──
    function nodo(clave){ return { clave: clave, campos: [], hijos: {}, orden: [], pos: 1e15, orig: null, enCopia: false, posOrig: 0 }; }
    var arbol = nodo(''), ajustes = [], condiciones = [], sueltos = [], avanzados = [], delMotor = {}, motores = [];
    var entradas = guion.map(function(r){ return { tipo: 'text', at: r.at, value: r.value, label: r.label, internal: r.internal, path: r.path, pos: r.pos, motor: r.motor, original: r.original, base: r.base }; })
      .concat(reglas.map(function(r){ return { tipo: r.kind, at: r.at, value: r.value, label: r.label, internal: r.internal, path: r.path, pos: r.pos, motor: r.motor, base: r.base }; }));
    entradas.sort(function(a, b){ return a.pos - b.pos; });

    // ── Las listas rehechas ──
    // Un retoque «list» dice qué elementos quedan, en qué orden y cuáles son
    // copias nuevas. Los campos se recolocan aquí igual que el servidor
    // reescribe el programa: los que siguen, con su número de siempre; los de
    // una copia, con el número de orden que tienen dentro de su elemento.
    entradas.forEach(function(e){ e.orig = e.path ? e.path.slice() : null; });
    var pristinas = entradas.map(function(e){ return { vivo: e, tipo: e.tipo, pos: e.pos, path: e.orig, label: e.label, internal: e.internal, motor: e.motor, base: e.base }; });
    function enTramo(pos, tramo){ return pos >= tramo[0] && pos < tramo[1]; }
    listas.forEach(function(L){
      L.actual = L.items ? L.items.slice() : L.elems.map(function(_, n){ return n; });
      if (!L.items) return;
      var hondo = L.path.length;
      var mias = entradas.filter(function(e){ return !e.copia && e.pos > L.open && e.pos < L.close; });
      var resto = entradas.filter(function(e){ return mias.indexOf(e) < 0; });
      var nuevas = [];
      L.items.forEach(function(it, k){
        if (typeof it === 'number') {
          mias.forEach(function(e){
            if (!enTramo(e.pos, L.elems[it])) return;
            if (e.path && e.path.length > hondo) { e.path = e.path.slice(); e.path[hondo] = k; }
            nuevas.push(e);
          });
          return;
        }
        var nt = 0, nr = 0;
        pristinas.forEach(function(o){
          if (!enTramo(o.pos, L.elems[it.from])) return;
          var rel = o.tipo === 'text' ? nt++ : nr++;
          var propios = (o.tipo === 'text' ? it.texts : it.rules) || {};
          var ruta = o.path ? o.path.slice() : null;
          if (ruta && ruta.length > hondo) ruta[hondo] = k;
          nuevas.push({ tipo: o.tipo, at: -1, value: propios[rel] !== undefined ? propios[rel] : o.base, label: o.label, internal: o.internal, motor: o.motor,
            path: ruta, orig: o.path, pos: o.pos, base: o.base, copia: { L: L, k: k, rel: rel, hondo: hondo } });
        });
      });
      entradas = resto.concat(nuevas);
    });
    // Cada cosa sigue saliendo donde está en el programa, se haya rehecho o no su lista.
    entradas.sort(function(a, b){ return a.pos - b.pos; });
    function listaDe(h){
      if (!h || h.enCopia || !h.orig) return null;
      for (var n = 0; n < listas.length; n++) {
        var L = listas[n];
        if (L.path.length !== h.orig.length || !(h.posOrig > L.open && h.posOrig < L.close)) continue;
        if (L.path.every(function(v, k){ return String(v) === String(h.orig[k]); })) return L;
      }
      return null;
    }
    // Lo que una copia nueva de un elemento lleva al nacer: lo que el original dice ahora.
    function copiaDe(L, k){
      var it = L.actual[k];
      if (typeof it !== 'number') return JSON.parse(JSON.stringify(it));
      var copia = { from: it, texts: {}, rules: {} }, nt = 0, nr = 0;
      pristinas.forEach(function(o){
        if (!enTramo(o.pos, L.elems[it])) return;
        var rel = o.tipo === 'text' ? nt++ : nr++;
        if (o.vivo.value !== o.base) (o.tipo === 'text' ? copia.texts : copia.rules)[rel] = o.vivo.value;
      });
      return copia;
    }
    function rehacer(L, items){
      // Por si la pieza no arranca con la lista nueva: se recuerda cómo estaba.
      try { sessionStorage.setItem('lb-lista-ultima', JSON.stringify({ t: Date.now(), at: L.at, antes: L.actual })); } catch (err) {}
      L.actual = items;
      avisar({ type: 'list', at: L.at, items: items });
      // La pieza se vuelve a servir con la lista nueva, y el cajón vuelve a abrirse donde estaba.
      try { sessionStorage.setItem('lb-cajon', JSON.stringify({ t: Date.now(), y: vFunc.scrollTop, abiertas: Array.prototype.map.call(vFunc.querySelectorAll('details.ficha'), function(d){ return d.open ? 1 : 0; }) })); } catch (err) {}
      setTimeout(function(){ avisar({ type: 'reload' }); }, 450);
    }
    function boton(texto, titulo, alPulsar){
      var b = E('button', 'mini', texto); b.type = 'button'; b.title = titulo;
      b.addEventListener('click', function(ev){ ev.preventDefault(); ev.stopPropagation(); alPulsar(b); });
      return b;
    }
    // Los mandos de un elemento: subir, bajar, duplicar, quitar.
    function mandos(L, k, nombre){
      var caja = E('div', 'mandos'), n = L.actual.length;
      function mover(a, b){ var items = L.actual.slice(), t = items[a]; items[a] = items[b]; items[b] = t; rehacer(L, items); }
      if (k > 0) caja.appendChild(boton('Subir', 'Mover antes', function(){ mover(k, k - 1); }));
      if (k < n - 1) caja.appendChild(boton('Bajar', 'Mover después', function(){ mover(k, k + 1); }));
      caja.appendChild(boton('Duplicar', 'Añadir una copia de ' + nombre + ' justo después', function(){
        var items = L.actual.slice(); items.splice(k + 1, 0, copiaDe(L, k)); rehacer(L, items);
      }));
      caja.appendChild(boton('Quitar', 'Quitar ' + nombre, function(b){
        if (!b.classList.contains('ojo')) { b.classList.add('ojo'); b.textContent = '¿Quitar? Confirmar'; setTimeout(function(){ b.classList.remove('ojo'); b.textContent = 'Quitar'; }, 3500); return; }
        var items = L.actual.slice(); items.splice(k, 1); rehacer(L, items);
      }));
      return caja;
    }
    function anadir(L, nombre){
      var b = E('button', 'mas', '+ Añadir ' + nombre.toLowerCase()); b.type = 'button';
      b.title = 'Añade una copia del último, para reescribirla';
      b.addEventListener('click', function(){
        var items = L.actual.slice();
        items.push(items.length ? copiaDe(L, items.length - 1) : { from: 0 });
        rehacer(L, items);
      });
      return b;
    }
    function porClave(a, b){ return Number(a.clave) - Number(b.clave); }
    entradas.forEach(function(e){
      var p = e.path;
      // Lo del motor de la pieza va aparte: sus textos sí, sus números y su marcado a «Avanzado».
      if (e.motor) {
        if (e.internal || e.tipo !== 'text') { avanzados.push(e); return; }
        if (!delMotor[e.motor]) { delMotor[e.motor] = []; motores.push(e.motor); }
        delMotor[e.motor].push(e); return;
      }
      // Una posición dentro de una lista («banda[0]») es del programa, no una regla que se ajuste.
      if (!p) { (e.internal || (e.tipo !== 'text' && / · lista$/.test(String(e.label))) ? avanzados : e.tipo === 'text' ? sueltos : condiciones).push(e); return; }
      if (p.length === 1) { (e.internal ? avanzados : ajustes).push(e); return; }
      var n = arbol;
      for (var k = 0; k < p.length - 1; k++) {
        var key = String(p[k]);
        if (!n.hijos[key]) {
          n.hijos[key] = nodo(p[k]); n.orden.push(key);
          n.hijos[key].orig = e.orig ? e.orig.slice(0, k + 1) : null; n.hijos[key].posOrig = e.pos;
          n.hijos[key].enCopia = !!(e.copia && k >= e.copia.hondo);
        }
        n = n.hijos[key]; if (e.pos < n.pos) n.pos = e.pos;
      }
      e.clave = p[p.length - 1]; n.campos.push(e);
    });
    function esLista(n){ return !n.orden.length && n.campos.length > 0 && n.campos.every(function(e){ return esNum(e.clave); }); }
    function esColeccion(n){ return n.orden.length > 0 && !n.campos.length && n.orden.every(function(k){ return esNum(n.hijos[k].clave); }); }
    function vistazo(n){
      for (var a = 0; a < n.campos.length; a++) if (n.campos[a].tipo === 'text' && !n.campos[a].internal) return n.campos[a].value;
      for (var b = 0; b < n.orden.length; b++) { var v = vistazo(n.hijos[n.orden[b]]); if (v) return v; }
      return '';
    }
    // Un número que dice «cuál de las opciones»: se elige por nombre, no por posición.
    function opcionesDe(e, cadena){
      if (e.tipo !== 'number' || !/^(cat|categoria|correcta|correct|ok|answer|respuesta|resp|clave|solucion)$/i.test(String(e.clave))) return null;
      for (var k = cadena.length - 1; k >= 0; k--) {
        var n = cadena[k];
        for (var o = 0; o < n.orden.length; o++) {
          var h = n.hijos[n.orden[o]];
          if (!esLista(h) || !/categ|opcion|option|choice|alternativ|respuest|label/i.test(String(h.clave))) continue;
          if (!h.campos.every(function(c){ return c.tipo === 'text'; }) || Number(e.value) >= h.campos.length) continue;
          return h.campos.map(function(c){ return c.value; });
        }
      }
      return null;
    }
    function campo(e, rotulo, cadena, enLinea){
      var it = E('label', 'f' + (enLinea ? ' h' : '') + (e.internal ? ' int' : ''));
      it.appendChild(E('span', 'r', rotulo));
      var c, ops = cadena ? opcionesDe(e, cadena) : null;
      if (e.tipo === 'text') { c = document.createElement('textarea'); c.value = e.value; c.rows = filas(e.value); }
      else if (e.tipo === 'boolean') c = selector([['true', 'Sí'], ['false', 'No']], e.value);
      else if (ops) c = selector(ops.map(function(t, n){ return [String(n), (n + 1) + '. ' + corto(t, 44)]; }), e.value);
      else { c = document.createElement('input'); c.type = 'number'; c.step = 'any'; c.min = '0'; c.value = e.value; }
      var marcar = function(){ it.classList.toggle('m', e.base !== undefined && String(e.value) !== String(e.base)); if (window.__lbContar) window.__lbContar(); };
      c.addEventListener('change', function(){
        it.classList.add('c'); e.value = String(c.value); marcar();
        if (!e.copia) { avisar({ type: e.tipo === 'text' ? 'script' : 'rule', at: e.at, value: e.value }); return; }
        // Un campo de una copia nueva se guarda dentro de su lista.
        var L = e.copia.L, item = L.actual[e.copia.k], donde = e.tipo === 'text' ? 'texts' : 'rules';
        if (!item || typeof item === 'number') return;
        item[donde] = item[donde] || {}; item[donde][e.copia.rel] = e.value;
        avisar({ type: 'list', at: L.at, items: L.actual });
      });
      it.appendChild(c);
      if (e.base !== undefined) {
        // Volver al valor con el que llegó la pieza, campo por campo.
        var rest = E('button', 'rest', 'Restaurar el original'); rest.type = 'button';
        rest.title = 'Original: ' + corto(String(e.base), 160);
        rest.addEventListener('click', function(ev){
          ev.preventDefault(); c.value = String(e.base);
          c.dispatchEvent(new Event('change'));
        });
        it.appendChild(rest); marcar();
      }
      apuntar(it, rotulo + ' ' + e.value);
      if (e.tipo === 'text') textoCampos.push({ e: e, it: it, area: c, alAbrir: String(e.value).trim() });
      return it;
    }
    function rotuloDe(e){ return esNum(e.clave) ? (e.tipo === 'text' ? 'Texto' : 'Valor') : humano(e.clave); }
    function pintar(n, cadena, destino){
      var piezas = n.campos.map(function(e){ return { pos: e.pos, e: e }; })
        .concat(n.orden.map(function(k){ return { pos: n.hijos[k].pos, h: n.hijos[k] }; }));
      piezas.sort(function(a, b){ return a.pos - b.pos; });
      var sub = cadena.concat([n]);
      piezas.forEach(function(x){
        if (x.e) { destino.appendChild(campo(x.e, rotuloDe(x.e), sub, x.e.tipo !== 'text')); return; }
        var h = x.h, titulo = humano(h.clave);
        if (esLista(h)) {
          var g = E('div', 'grupo'); g.appendChild(E('span', 'g', titulo));
          listaSimple(h, sub, g);
          destino.appendChild(g); return;
        }
        if (esColeccion(h)) { coleccion(h, titulo, sub, destino, true); return; }
        var g2 = E('div', 'grupo'); g2.appendChild(E('span', 'g', titulo)); pintar(h, sub, g2); destino.appendChild(g2);
      });
    }
    function coleccion(h, titulo, cadena, destino, conRotulo){
      if (conRotulo) { var r = E('div', 'grupo'); r.appendChild(E('span', 'g', titulo)); destino.appendChild(r); destino = r; }
      var L = listaDe(h), uno = singular(titulo);
      var hijos = h.orden.map(function(k){ return h.hijos[k]; }); hijos.sort(porClave);
      hijos.forEach(function(hijo, idx){
        var d = E('details', 'ficha'), s = E('summary');
        s.appendChild(E('em', '', uno + ' ' + (idx + 1)));
        s.appendChild(E('span', '', corto(vistazo(hijo), 70)));
        d.appendChild(s);
        var cuerpo = E('div', 'cuerpo');
        if (L && !L.dibujada && L.actual.length === hijos.length) cuerpo.appendChild(mandos(L, idx, uno.toLowerCase() + ' ' + (idx + 1)));
        pintar(hijo, cadena.concat([h]), cuerpo); d.appendChild(cuerpo);
        destino.appendChild(d);
      });
      if (L && !L.dibujada && L.actual.length === hijos.length) destino.appendChild(anadir(L, uno));
      else if (L && L.dibujada) destino.appendChild(E('div', 'nota', 'Estos elementos también están dibujados en la página: para añadir o quitar aquí hay que usar «Código».'));
    }
    // Una lista de valores sueltos (las categorías, las opciones): cada uno con su «quitar».
    function listaSimple(h, cadena, destino){
      var L = listaDe(h), campos = h.campos.slice().sort(porClave);
      var cabal = L && !L.dibujada && L.actual.length === campos.length;
      campos.forEach(function(e, k){
        var fila = campo(e, (k + 1) + '.', cadena.concat([h]), true);
        if (cabal) fila.appendChild(boton('×', 'Quitar', function(b){
          if (!b.classList.contains('ojo')) { b.classList.add('ojo'); b.textContent = '¿Quitar?'; setTimeout(function(){ b.classList.remove('ojo'); b.textContent = '×'; }, 3500); return; }
          var items = L.actual.slice(); items.splice(k, 1); rehacer(L, items);
        }));
        destino.appendChild(fila);
      });
      if (cabal) destino.appendChild(anadir(L, singular(humano(h.clave))));
    }
    function seccion(destino, titulo, nota){
      var h = E('div', 'sec', titulo);
      if (nota) h.appendChild(E('small', '', nota));
      destino.appendChild(h); return h;
    }

    // ── Pestaña: Funcionamiento ──
    var vFunc = E('div', 'lista'), vApar = E('div', 'lista'), vAvan = E('div', 'lista');
    vApar.hidden = true; vAvan.hidden = true;
    if (ajustes.length) {
      seccion(vFunc, 'Ajustes', 'Los valores con los que trabaja la pieza: cuántos ítems, cuántos intentos.');
      var cajaA = E('div', 'caja'); ajustes.forEach(function(e){ cajaA.appendChild(campo(e, humano(e.path[0]), null, e.tipo !== 'text')); });
      vFunc.appendChild(cajaA);
    }
    if (condiciones.length) {
      seccion(vFunc, 'Condiciones', 'Los cortes que el programa compara: desde qué nota se aprueba, cuántos aciertos abren cada resultado.');
      var cajaC = E('div', 'caja');
      condiciones.forEach(function(e){
        var partes = String(e.label).split(' ');
        var signo = { '>=': 'es al menos', '>': 'es mayor que', '<=': 'es como máximo', '<': 'es menor que', '===': 'es igual a', '==': 'es igual a', '!==': 'es distinto de', '!=': 'es distinto de' }[partes[1]] || partes[1];
        cajaC.appendChild(campo(e, 'Si ' + (partes[0] === 'valor' ? 'el valor' : '«' + partes[0] + '»') + ' ' + signo, null, true));
      });
      vFunc.appendChild(cajaC);
    }
    // Cada dato con nombre del programa es una sección. Si es un objeto que a su
    // vez guarda partes («OVA» con sus «pantallas»), cada parte es la sección.
    function bloque(h, cadena){
      var titulo = humano(h.clave);
      if (esColeccion(h)) { seccion(vFunc, titulo, ''); coleccion(h, titulo, cadena, vFunc, false); return; }
      if (esLista(h)) {
        seccion(vFunc, titulo, '');
        var cl = E('div', 'caja'); listaSimple(h, cadena, cl); vFunc.appendChild(cl); return;
      }
      if (cadena.length === 1 && h.orden.length) {
        if (h.campos.length) {
          seccion(vFunc, titulo, '');
          var propio = E('div', 'caja');
          h.campos.forEach(function(e){ propio.appendChild(campo(e, rotuloDe(e), cadena.concat([h]), e.tipo !== 'text')); });
          vFunc.appendChild(propio);
        }
        var partes = h.orden.map(function(k){ return h.hijos[k]; });
        partes.sort(function(x, y){ return x.pos - y.pos; });
        partes.forEach(function(hijo){ bloque(hijo, cadena.concat([h])); });
        return;
      }
      seccion(vFunc, titulo, '');
      var co = E('div', 'caja'); pintar(h, cadena, co); vFunc.appendChild(co);
    }
    arbol.orden.map(function(k){ return arbol.hijos[k]; }).sort(function(x, y){ return x.pos - y.pos; }).forEach(function(h){ bloque(h, [arbol]); });

    // Los datos que la página lleva en sus elementos: cuál opción es la correcta, a qué categoría va cada ficha.
    var utiles = ligados.filter(function(l){ return !ligados.some(function(o){ return o !== l && l.el.contains(o.el); }); });
    ligados.filter(function(l){ return utiles.indexOf(l) === -1; }).forEach(function(l){ avanzados.push({ atributo: l }); });
    if (utiles.length) {
      var cabPreg = seccion(vFunc, 'Preguntas y respuestas de la página', 'Lo que cada pantalla lleva marcado en sus opciones: cuál es la correcta, a qué grupo pertenece.');
      var grupos = [], porCont = [];
      utiles.forEach(function(l){
        var cont = (l.el.parentElement && l.el.parentElement.closest('section,article,fieldset,form,li,.slide')) || document.body;
        var en = porCont.indexOf(cont);
        if (en < 0) { porCont.push(cont); grupos.push({ cont: cont, filas: [] }); en = grupos.length - 1; }
        grupos[en].filas.push(l);
      });
      // Una numeración (0, 1, 2…) es la seña con la que el programa reconoce
      // cada elemento, no un dato del contenido: va a «Avanzado».
      grupos.forEach(function(g){
        var porN = {};
        g.filas.forEach(function(l){ (porN[l.row.name] = porN[l.row.name] || []).push(l); });
        g.filas = g.filas.filter(function(l){
          // Un número que no dice «esta es la correcta» es una seña del programa.
          var lista = porN[l.row.name];
          var corrida = !/ok|correct|answer|resp|valid|right|acierto|clave/i.test(l.row.name) &&
            lista.every(function(x){ return /^[0-9]+$/.test(x.row.now); });
          if (corrida) avanzados.push({ atributo: l });
          return !corrida;
        });
      });
      grupos = grupos.filter(function(g){ return g.filas.length > 0; });
      utiles = []; grupos.forEach(function(g){ utiles = utiles.concat(g.filas); });
      if (!grupos.length) cabPreg.remove();
      function verdad(v){ return v === '1' || v === 'true'; }
      function binario(lista){ return lista.length > 1 && lista.every(function(l){ return /^(0|1|true|false)$/.test(l.row.now); }); }
      grupos.forEach(function(g, idx){
        var cabeza = g.cont.querySelector('h1,h2,h3,h4,legend,.t,.pregunta,.enunciado');
        var d = E('details', 'ficha'), s = E('summary');
        s.appendChild(E('em', '', 'Pantalla ' + (idx + 1)));
        s.appendChild(E('span', '', corto(cabeza ? cabeza.textContent : g.cont.textContent, 70)));
        d.appendChild(s);
        var cuerpo = E('div', 'cuerpo'), porNombre = {};
        g.filas.forEach(function(l){ (porNombre[l.row.name] = porNombre[l.row.name] || []).push(l); });
        Object.keys(porNombre).forEach(function(nombre){
          var rot = humano(nombre.replace('data-', ''));
          // La misma marca suele ir en la opción y en su retroalimentación: son
          // dos series del mismo dato. Si dicen lo mismo, se editan como una.
          var series = [], firmas = [];
          porNombre[nombre].forEach(function(l){
            var firma = l.el.tagName + '.' + String(l.el.getAttribute('class') || '').split(' ')[0];
            var en = firmas.indexOf(firma);
            if (en < 0) { firmas.push(firma); series.push([]); en = series.length - 1; }
            series[en].push(l);
          });
          var sueltas = [];
          series.forEach(function(serie){
            for (var k = 0; k < sueltas.length; k++) {
              var otra = sueltas[k].lista;
              if (otra.length === serie.length && otra.every(function(l, n){ return l.row.now === serie[n].row.now; })) { sueltas[k].espejos.push(serie); return; }
            }
            sueltas.push({ lista: serie, espejos: [] });
          });
          function poner(l, valor){
            if (l.row.now === valor) return;
            l.row.now = valor; l.el.setAttribute(nombre, valor);
            avisar({ type: 'attr', at: l.row.at, value: valor });
          }
          sueltas.forEach(function(serie, ns){
            var lista = serie.lista;
            function ponerTodos(n, valor){ poner(lista[n], valor); serie.espejos.forEach(function(e){ poner(e[n], valor); }); }
            if (binario(lista)) {
              // Una sola marcada: se elige una. Varias: se marcan las que valgan.
              var una = lista.filter(function(l){ return verdad(l.row.now); }).length === 1;
              var si = lista.some(function(l){ return l.row.now === 'true' || l.row.now === 'false'; }) ? ['true', 'false'] : ['1', '0'];
              var gr = E('div', 'grupo'); gr.appendChild(E('span', 'g', rot + (una ? ' · elige una' : ' · marca las que valgan')));
              var filasOp = [];
              lista.forEach(function(l, n){
                var fila = E('label', 'op'), inp = document.createElement('input');
                inp.type = una ? 'radio' : 'checkbox'; inp.name = 'g' + idx + nombre + ns; inp.checked = verdad(l.row.now);
                fila.appendChild(inp); fila.appendChild(E('span', '', corto(l.el.textContent, 150) || 'Elemento sin texto'));
                fila.classList.toggle('si', inp.checked);
                inp.addEventListener('change', function(){
                  filasOp.forEach(function(f){ ponerTodos(f.n, f.inp.checked ? si[0] : si[1]); f.fila.classList.toggle('si', f.inp.checked); });
                });
                filasOp.push({ n: n, inp: inp, fila: fila });
                gr.appendChild(fila); apuntar(fila, rot + ' ' + l.el.textContent);
              });
              cuerpo.appendChild(gr);
            } else {
              lista.forEach(function(l, n){
                var it = E('label', 'f h'); it.appendChild(E('span', 'r', rot + ' · ' + (corto(l.el.textContent, 60) || 'elemento')));
                var c = document.createElement('input'); c.type = /^[0-9]+([.][0-9]+)?$/.test(l.row.now) ? 'number' : 'text'; c.value = l.row.now;
                c.addEventListener('change', function(){ it.classList.add('c'); ponerTodos(n, String(c.value)); });
                it.appendChild(c); cuerpo.appendChild(it); apuntar(it, rot + ' ' + l.el.textContent);
              });
            }
          });
        });
        d.appendChild(cuerpo); vFunc.appendChild(d);
      });
    }
    if (sueltos.length) {
      seccion(vFunc, 'Mensajes y avisos', 'Lo que la pieza dice al responder o al avanzar, escrito dentro de su programa.');
      var cajaM = E('div', 'caja'); sueltos.forEach(function(e){ cajaM.appendChild(campo(e, e.label ? humano(e.label) : 'Mensaje', null, false)); });
      vFunc.appendChild(cajaM);
    }
    motores.forEach(function(archivo, n){
      if (!n) seccion(vFunc, 'Textos del programa', 'Rótulos, botones y avisos que escribe el motor de la pieza, no su contenido.');
      var d = E('details', 'ficha'), s = E('summary');
      s.appendChild(E('em', '', String(archivo).split('/').pop()));
      s.appendChild(E('span', '', delMotor[archivo].length + ' textos'));
      d.appendChild(s);
      var cuerpo = E('div', 'cuerpo');
      delMotor[archivo].forEach(function(e){
        var rot = e.path ? e.path.map(function(k){ return esNum(k) ? String(k + 1) : humano(k); }).join(' › ') : (e.label ? humano(e.label) : 'Texto');
        cuerpo.appendChild(campo(e, rot, null, false));
      });
      d.appendChild(cuerpo); vFunc.appendChild(d);
    });
    if (!vFunc.children.length) vFunc.appendChild(E('div', 'vacio', 'Esta pieza no guarda reglas ni datos fuera de lo que ya se ve y se edita en pantalla.'));

    // ── Pestaña: Apariencia ──
    if (estilos.length) {
      seccion(vApar, 'Colores y medidas', 'Las variables de la hoja de estilo: cambiar una la cambia en toda la pieza, y se ve al momento.');
      var cajaE = E('div', 'caja');
      // Los colores que la pieza ya usa, a mano en cada selector: su paleta.
      var hex6 = function(v){
        v = String(v).trim();
        if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase();
        if (/^#[0-9a-fA-F]{3}$/.test(v)) return ('#' + v.charAt(1) + v.charAt(1) + v.charAt(2) + v.charAt(2) + v.charAt(3) + v.charAt(3)).toLowerCase();
        return '';
      };
      var paleta = document.createElement('datalist'); paleta.id = 'lb-paleta';
      var vistos = {};
      estilos.forEach(function(row){
        [row.base, row.value].forEach(function(v){
          var h = row.color ? hex6(v) : '';
          if (!h || vistos[h]) return;
          vistos[h] = 1; var o = document.createElement('option'); o.value = h; paleta.appendChild(o);
        });
      });
      cajaE.appendChild(paleta);
      estilos.forEach(function(row){
        var it = E('label', 'f h'); it.appendChild(E('span', 'r', humano(row.name.replace(/^--/, ''))));
        var esColor = !!row.color && !!hex6(row.value) && !!hex6(row.base === undefined ? row.value : row.base);
        var c = document.createElement('input'); c.type = 'text'; c.value = row.value; c.spellcheck = false;
        var muestra = null;
        var ver = function(v){ try { document.documentElement.style.setProperty(row.name, v); } catch (e) {} };
        var marcar = function(){ it.classList.toggle('m', row.base !== undefined && String(row.value).trim() !== String(row.base).trim()); if (window.__lbContar) window.__lbContar(); };
        var guardar = function(v){
          row.value = String(v); it.classList.add('c'); marcar();
          avisar({ type: 'style', at: row.at, value: row.value });
        };
        if (esColor) {
          // Como en un editor visual: la muestra abre el selector y el código se puede escribir.
          muestra = document.createElement('input'); muestra.type = 'color'; muestra.value = hex6(row.value);
          muestra.setAttribute('list', 'lb-paleta'); muestra.setAttribute('aria-label', 'Elegir el color');
          muestra.addEventListener('input', function(){ c.value = muestra.value; ver(muestra.value); });
          muestra.addEventListener('change', function(){ c.value = muestra.value; guardar(muestra.value); });
          c.className = 'hex'; c.maxLength = 7;
          c.addEventListener('input', function(){ var h = hex6(c.value); if (h) { muestra.value = h; ver(h); } });
          c.addEventListener('change', function(){
            var h = hex6(c.value);
            if (!h) { c.value = row.value; return; }
            c.value = h; muestra.value = h; ver(h); guardar(h);
          });
          var par = E('span', 'color'); par.appendChild(muestra); par.appendChild(c); it.appendChild(par);
        } else {
          c.addEventListener('change', function(){ ver(c.value); guardar(c.value); });
          it.appendChild(c);
        }
        if (row.base !== undefined) {
          var rest = E('button', 'rest', 'Restaurar el original'); rest.type = 'button'; rest.title = 'Original: ' + row.base;
          rest.addEventListener('click', function(ev){
            ev.preventDefault(); c.value = row.base; if (muestra) muestra.value = hex6(row.base);
            ver(row.base); row.value = String(row.base); it.classList.add('c'); marcar();
            avisar({ type: 'unpatch', op: 'style', at: row.at });
          });
          it.appendChild(rest); marcar();
        }
        cajaE.appendChild(it); apuntar(it, row.name + ' ' + row.value);
      });
      vApar.appendChild(cajaE);
    }
    if (fondos.length) {
      seccion(vApar, 'Imágenes de fondo', 'Las fotos que la hoja de estilo pone detrás de las pantallas. Pulsa una para cambiarla.');
      var rejilla = E('div', 'fondos');
      fondos.forEach(function(row, n){
        var celda = E('div', 'f fondo-c' + (row.cambiado ? ' m' : ''));
        var boton = E('button', 'fondo'); boton.type = 'button';
        var mini = null;
        if (row.src) { mini = document.createElement('img'); mini.src = row.src; mini.alt = ''; boton.appendChild(mini); }
        boton.appendChild(E('b', '', 'Fondo ' + (n + 1) + ' · cambiar'));
        boton.addEventListener('click', function(){ avisar({ type: 'bg', at: row.at }); });
        celda.appendChild(boton);
        var rest = E('button', 'rest', 'Restaurar el original'); rest.type = 'button';
        rest.addEventListener('click', function(){
          celda.classList.remove('m'); celda.classList.add('c');
          if (mini && row.base) mini.src = row.base;
          avisar({ type: 'unpatch', op: 'bg', at: row.at });
          if (window.__lbContar) window.__lbContar();
        });
        celda.appendChild(rest);
        rejilla.appendChild(celda); apuntar(celda, 'fondo ' + (n + 1) + ' imagen');
      });
      vApar.appendChild(rejilla);
    }
    if (!vApar.children.length) vApar.appendChild(E('div', 'vacio', 'Esta pieza no declara colores ni fondos en su hoja de estilo. Su apariencia se cambia desde «Código».'));

    // ── Pestaña: Avanzado ──
    if (avanzados.length) {
      vAvan.appendChild(E('div', 'aviso', 'Estos valores son del programa de la pieza —modos, contadores, identificadores—, no de su contenido. Cambiarlos puede dejarla sin funcionar; se deshace con «Deshacer esta página».'));
      var cajaV = E('div', 'caja');
      avanzados.forEach(function(e){
        if (e.atributo) {
          var l = e.atributo, it = E('label', 'f h'); it.appendChild(E('span', 'r', l.row.name + ' · ' + (corto(l.el.textContent, 40) || l.el.tagName.toLowerCase())));
          var c = document.createElement('input'); c.type = 'text'; c.value = l.row.now;
          c.addEventListener('change', function(){ it.classList.add('c'); l.row.now = String(c.value); l.el.setAttribute(l.row.name, l.row.now); avisar({ type: 'attr', at: l.row.at, value: l.row.now }); });
          it.appendChild(c); cajaV.appendChild(it); apuntar(it, l.row.name + ' ' + l.row.now); return;
        }
        cajaV.appendChild(campo(e, e.path ? e.path.join(' › ') : (e.label || 'valor'), null, e.tipo !== 'text'));
      });
      vAvan.appendChild(cajaV);
    } else vAvan.appendChild(E('div', 'vacio', 'No hay valores internos del programa que mostrar.'));

    // ── El cajón ──
    var nFunc = ajustes.length + condiciones.length + sueltos.length + utiles.length + entradas.filter(function(e){ return !e.motor && e.path && e.path.length > 1; }).length;
    motores.forEach(function(m){ nFunc += delMotor[m].length; });
    var abrir = E('button', 'abrir', 'Editar funcionamiento y apariencia'); abrir.type = 'button';
    var panel = E('div', 'panel'); panel.hidden = true;
    var cab = E('div', 'cab'), fila0 = E('div', 't');
    fila0.appendChild(E('b', '', 'Funcionamiento y apariencia'));
    var aplicar = E('button', 'b p', 'Aplicar y recargar'); aplicar.type = 'button';
    var cerrar = E('button', 'b', 'Cerrar'); cerrar.type = 'button';
    fila0.appendChild(aplicar); fila0.appendChild(cerrar);
    cab.appendChild(fila0);
    cab.appendChild(E('p', '', 'Lo que la pieza hace y cómo se ve. Cada cambio se guarda al salir del campo; pulsa «Aplicar y recargar» para verla funcionar con ellos.'));
    var fila1 = E('div', 'fila'), buscar = document.createElement('input'); buscar.type = 'search'; buscar.placeholder = 'Buscar un texto, una regla, un color…';
    var solo = E('button', 'solo', 'Cambios'); solo.type = 'button'; solo.setAttribute('aria-pressed', 'false');
    solo.title = 'Ver solo lo que ya no es como llegó la pieza';
    fila1.appendChild(buscar); fila1.appendChild(solo); cab.appendChild(fila1);
    var vacio = E('p', 'vacio', 'Nada coincide. Borra la búsqueda o quita el filtro de cambios.'); vacio.hidden = true;
    var tabs = E('div', 'tabs'); tabs.setAttribute('role', 'tablist');
    var vistas = [['Funcionamiento', vFunc, nFunc], ['Apariencia', vApar, estilos.length + fondos.length], ['Avanzado', vAvan, avanzados.length]];
    var botones = vistas.map(function(v, n){
      var b = E('button', '', v[0]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', n === 0 ? 'true' : 'false');
      b.appendChild(E('i', '', String(v[2])));
      b.addEventListener('click', function(){ vistas.forEach(function(o, m){ o[1].hidden = m !== n; botones[m].setAttribute('aria-selected', m === n ? 'true' : 'false'); }); });
      tabs.appendChild(b); return b;
    });
    cab.appendChild(tabs);
    panel.appendChild(cab); panel.appendChild(vacio); vistas.forEach(function(v){ panel.appendChild(v[1]); });
    raiz.appendChild(abrir); raiz.appendChild(panel);

    abrir.addEventListener('click', function(){ panel.hidden = false; abrir.hidden = true; });
    // Una pieza que también lleva sus ítems dibujados en la página no arranca si
    // solo se le cambia la lista: se nota porque da un error. El último cambio
    // se deshace solo; si ya no se sabe cuál fue, se ofrece deshacerlos todos.
    function cartel(texto, accion, alPulsar){
      var c = E('div', 'aviso rojo', texto);
      if (accion) { var b = boton(accion, accion, alPulsar); b.style.marginLeft = '8px'; c.appendChild(b); }
      vFunc.insertBefore(c, vFunc.firstChild); panel.hidden = false; abrir.hidden = true; vFunc.scrollTop = 0;
    }
    var avisado = false;
    function alError(){
      if (avisado || !listas.some(function(L){ return !!L.items; })) return;
      avisado = true;
      var ultima = null;
      try { ultima = JSON.parse(sessionStorage.getItem('lb-lista-ultima') || 'null'); sessionStorage.removeItem('lb-lista-ultima'); } catch (err) {}
      if (ultima && Date.now() - ultima.t < 30000) {
        try { sessionStorage.setItem('lb-lista-deshecha', '1'); } catch (err) {}
        avisar({ type: 'list', at: ultima.at, items: ultima.antes });
        setTimeout(function(){ avisar({ type: 'reload' }); }, 450);
        return;
      }
      cartel('La pieza dio un error con sus listas cambiadas.', 'Deshacer los cambios de listas', function(){
        listas.forEach(function(L){ if (L.items) avisar({ type: 'list', at: L.at, items: L.elems.map(function(_, n){ return n; }) }); });
        setTimeout(function(){ avisar({ type: 'reload' }); }, 450);
      });
    }
    try {
      if (sessionStorage.getItem('lb-lista-deshecha')) {
        sessionStorage.removeItem('lb-lista-deshecha');
        cartel('Ese cambio dejó la pieza sin funcionar y se deshizo. Esta pieza lleva sus ítems también dibujados en la página, así que no basta con cambiar su lista: para añadir o quitar aquí hay que usar «Código».');
      }
    } catch (err) {}
    window.__lbAlError = alError;
    if (window.__lbErrores && window.__lbErrores.length) alError();
    // Tras rehacer una lista la pieza se recarga: el cajón vuelve abierto y donde estaba.
    try {
      var antes = JSON.parse(sessionStorage.getItem('lb-cajon') || 'null');
      sessionStorage.removeItem('lb-cajon');
      if (antes && Date.now() - antes.t < 20000) {
        panel.hidden = false; abrir.hidden = true;
        var fichas = vFunc.querySelectorAll('details.ficha');
        (antes.abiertas || []).forEach(function(v, n){ if (v && fichas[n]) fichas[n].open = true; });
        if (!vFunc.querySelector('.aviso.rojo')) vFunc.scrollTop = antes.y || 0;
      }
    } catch (err) {}
    cerrar.addEventListener('click', function(){ panel.hidden = true; abrir.hidden = false; });
    aplicar.addEventListener('click', function(){
      // Lo que esté a medio escribir en un campo también cuenta.
      var activo = raiz.activeElement;
      if (activo && /^(TEXTAREA|INPUT|SELECT)$/.test(activo.tagName)) activo.dispatchEvent(new Event('change'));
      setTimeout(function(){ avisar({ type: 'reload' }); }, 400);
    });
    var filtrar = function(){
      var q = buscar.value.trim().toLowerCase(), cambios = solo.getAttribute('aria-pressed') === 'true', activo = !!q || cambios;
      campos.forEach(function(c){
        var fuera = (!!q && c.texto.indexOf(q) === -1) || (cambios && !c.it.classList.contains('m') && !c.it.classList.contains('c'));
        c.it.hidden = fuera;
      });
      // Una ficha o un grupo sin nada a la vista se esconde; con filtro, lo que queda se abre.
      Array.prototype.slice.call(raiz.querySelectorAll('.grupo,.caja,details.ficha')).reverse().forEach(function(c){
        var alguno = c.querySelector('.f:not([hidden]),.op:not([hidden])');
        c.hidden = activo && !alguno;
        if (activo && alguno && c.tagName === 'DETAILS') c.open = true;
      });
      // El título de un apartado se va con él: se queda solo si algo de lo suyo sigue a la vista.
      Array.prototype.slice.call(raiz.querySelectorAll('.sec')).forEach(function(t){
        var queda = false, sel = '.f:not([hidden]),.op:not([hidden])';
        for (var x = t.nextElementSibling; x && !x.classList.contains('sec'); x = x.nextElementSibling) {
          if (!x.hidden && (x.matches(sel) || x.querySelector(sel))) { queda = true; break; }
        }
        t.hidden = activo && !queda;
      });
      vacio.hidden = !activo || campos.some(function(c){ return !c.it.hidden; });
    };
    window.__lbContar = function(){
      var n = campos.filter(function(c){ return c.it.classList.contains('m'); }).length;
      solo.textContent = n ? 'Cambios · ' + n : 'Cambios';
      if (!n && solo.getAttribute('aria-pressed') === 'true') { solo.setAttribute('aria-pressed', 'false'); filtrar(); }
      solo.disabled = !n;
    };
    window.__lbContar();
    buscar.addEventListener('input', filtrar);
    solo.addEventListener('click', function(){ solo.setAttribute('aria-pressed', solo.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); filtrar(); });
    // Un texto del documento que el programa repite: se cambia en los dos sitios.
    window.__lbGuionCambiar = function(antes, ahora){
      textoCampos.forEach(function(c){
        // Se reconoce por lo que decía de origen o, si ya se había retocado, por lo que decía al abrir.
        if ((c.e.original !== antes && c.alAbrir !== antes) || c.area.value === ahora) return;
        c.area.value = ahora; c.it.classList.add('c');
        avisar({ type: 'script', at: c.e.at, value: ahora });
      });
    };
  }

  avisar({
    type: 'ready', textos: textos.length, imagenes: imagenes.length,
    bloques: bloques.length, secciones: secciones,
    propiedades: document.querySelectorAll('[data-lb-p]').length
  });
})();
`

/**
 * Lo editable tiene que verse editable antes de pulsarlo. Sin una señal al
 * pasar por encima, quien abre la pieza no la distingue de una vista previa y
 * no llega a intentarlo.
 */
const EDITOR_CSS = `
.lb-slot{border-radius:3px;transition:background .12s,box-shadow .12s}
.lb-slot:hover{cursor:text;background:rgba(79,70,229,.10);box-shadow:0 0 0 2px rgba(79,70,229,.25)}
.lb-slot:focus{outline:0;background:rgba(79,70,229,.14);box-shadow:0 0 0 2px #4f46e5}
.lb-slot.lb-changed{background:rgba(16,185,129,.14);box-shadow:0 0 0 2px rgba(16,185,129,.45)}
tspan.lb-slot{cursor:pointer}
tspan.lb-slot.lb-foco{text-decoration:underline;text-decoration-color:#4f46e5;text-decoration-thickness:3px}
span.lb-slot.lb-foco{background:rgba(79,70,229,.14);box-shadow:0 0 0 2px #4f46e5}
tspan.lb-slot:hover{text-decoration:underline;text-decoration-thickness:2px}
tspan.lb-slot.lb-changed{text-decoration:underline;text-decoration-color:#10b981;text-decoration-thickness:2px}
.lb-img{cursor:pointer;transition:box-shadow .12s}
.lb-img:hover{box-shadow:0 0 0 3px #4f46e5}
.lb-block{position:relative}
.lb-block:hover{box-shadow:0 0 0 1px rgba(79,70,229,.3)}
.lb-block.lb-sel{box-shadow:0 0 0 2px #4f46e5}
.lb-sel:not(.lb-block){outline:2px solid #4f46e5;outline-offset:2px}
.lb-mov{opacity:.4}
/* Al saltar desde el menú, la sección se señala un momento: en un documento
   largo, sin eso no se sabe dónde ha caído el salto. */
@keyframes lb-aqui{from{background:rgba(79,70,229,.22)}to{background:transparent}}
.lb-aqui{animation:lb-aqui 1.2s ease-out}
`

/** ¿Hay algún componente de la biblioteca entre lo insertado? */
function hasKit(patches: LbPatch[]): boolean {
  return patches.some((patch) => patch.op === 'insert' && patch.html.includes(KIT_MARK))
}

/** La hoja de los componentes, para la página que los recibe. */
function kitStyle(): string {
  return `<style>${kitHostCss()}${blocksCss()}</style>`
}

export type MirrorLayer = {
  /**
   * Carpeta de la página que se sirve, no la del paquete: es lo que va en
   * <base>, y es lo que hace que «../img/foto.png» resuelva igual que
   * resolvía en el original.
   */
  baseHref: string
  /** Raíz del paquete, para saber qué enlaces son de dentro. */
  packageRoot: string
  /** Los retoques de esta página. */
  patches: LbPatch[]
  /** Prefijo al que redirigir los enlaces internos; vacío para no tocarlos. */
  viewBase?: string
  /** true solo dentro del editor del builder. */
  editable?: boolean
}

/** Lo que un HTML dice, sin scripts, estilos, etiquetas ni entidades: para comparar textos. */
function plainText(html: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', iquest: '¿', iexcl: '¡', hellip: '…', mdash: '—', ndash: '–' }
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi, ' ')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
      if (code[0] !== '#') return named[code.toLowerCase()] ?? all
      const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return point > 0 && point < 0x110000 ? String.fromCodePoint(point) : all
    })
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * ¿Es un trozo de marcado o de código, y no un texto para leer? Un texto puede
 * llevar etiquetas completas («<b>así</b>»); un trozo suelto de una etiqueta
 * («<img src=») o una cadena que es solo etiquetas, no.
 */
function looksLikeCode(value: string): boolean {
  if (!/[<>]|="/.test(value)) return false
  const bare = value.replace(/<[^<>]*>/g, '')
  if (/[<>]|="/.test(bare)) return true
  return bare.replace(/[^\p{L}]/gu, '').length < 3
}

/** El script que aplica los retoques, con o sin puente de edición. */
function layerScript(patches: LbPatch[], editable: boolean): string {
  // Los componentes de la biblioteca traen su comportamiento: se enciende
  // cuando ya están puestos en la página.
  const kit = hasKit(patches) ? `try { ${widgetsScript()} } catch (e) {}` : ''
  return `<script>
${WALKERS}${APPLY}${REVEAL}
${editable ? "window.__lbErrores = []; window.addEventListener('error', function(e){ window.__lbErrores.push(String((e && e.message) || 'error')); if (window.__lbAlError) window.__lbAlError(); });" : ''}
(function(){
  var patches = ${jsonInScript(patches)};
  if (patches.length) {
    document.documentElement.classList.add('lb-pending');
    // Plazo de seguridad: pase lo que pase, la pieza se ve.
    setTimeout(lbReveal, 1500);
  }
  function start(){
    ${editable ? 'try { lbNumerar(); } catch (e) {}' : ''}
    try { if (patches.length) lbApply(patches); } catch (e) { /* el original manda */ }
    ${kit}
    lbReveal();
    ${editable ? 'try { lbEditor(); } catch (e) {}' : ''}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
${editable ? `function lbEditor(){${EDITOR_BRIDGE}}` : ''}
</script>`
}

/**
 * Devuelve el HTML original con la capa añadida. No reescribe nada del
 * cuerpo: todo lo que se inserta va en la cabecera.
 */
export function injectMirrorLayer(html: string, layer: MirrorLayer): string {
  const patches = layer.patches || []
  // Los textos que la pieza guarda en su programa. Se leen del original —la
  // numeración es la suya— y el editor recibe cada uno con lo que vale ahora.
  let guion = ''
  if (layer.editable) {
    const now = new Map<number, string>()
    for (const patch of patches) if (patch.op === 'script') now.set(patch.at, patch.value)
    const strings = scriptStrings(html)
    const allRules = scriptRules(html)
    // Un archivo traído que casi no guarda datos con nombre es el motor de la
    // pieza, no su contenido: lo suyo se ofrece aparte, para no mezclarlo.
    const perFile = new Map<string, { total: number; deep: number }>()
    for (const row of [...strings, ...allRules]) {
      if (!row.file) continue
      const count = perFile.get(row.file) || { total: 0, deep: 0 }
      count.total += 1
      if (row.path && row.path.length > 1) count.deep += 1
      perFile.set(row.file, count)
    }
    const engine = (file?: string) => {
      const count = file ? perFile.get(file) : null
      return count && count.deep < count.total / 2 ? file : undefined
    }
    const list = strings.map((row) => ({
      at: row.at,
      label: row.label,
      internal: row.internal || looksLikeCode(row.value),
      path: row.path,
      pos: row.pos,
      motor: engine(row.file),
      original: row.value.trim(),
      base: row.value,
      value: now.get(row.at) ?? row.value,
    }))
    const of = (op: string) => {
      const map = new Map<number, string>()
      for (const patch of patches) if (patch.op === op) map.set(patch.at, (patch as { value?: string; url?: string }).value ?? (patch as { url?: string }).url ?? '')
      return map
    }
    const ruleNow = of('rule'), styleNow = of('style'), bgNow = of('bg')
    const rules = allRules.map((row) => ({ ...row, file: undefined, motor: engine(row.file), base: row.value, value: ruleNow.get(row.at) ?? row.value }))
    const styles = styleVars(html).map((row) => ({ ...row, base: row.value, value: styleNow.get(row.at) ?? row.value }))
    // Las imágenes de fondo viajan con su propia imagen para la miniatura, salvo las muy pesadas.
    const fondos = styleImages(html).filter((row) => row.image).map((row) => {
      const url = bgNow.get(row.at) ?? row.url
      const changed = bgNow.has(row.at) && url !== row.url
      return { at: row.at, src: url.length <= 700_000 ? url : '', cambiado: changed, base: changed && row.url.length <= 700_000 ? row.url : '' }
    })
    // Los datos de los elementos viajan con su valor original, que es con el que
    // el editor los reconoce en la página, y con el retocado, que es el que enseña.
    const attrNow = of('attr')
    const attrs = pageAttrs(html).map((row) => ({ ...row, now: attrNow.get(row.at) ?? row.value }))
    if (list.length || rules.length || styles.length || fondos.length || attrs.length) {
// Las listas de los datos, con lo que cada una lleva ahora si se rehízo.
      const listNow = new Map<number, unknown>()
      for (const patch of patches) if (patch.op === 'list') listNow.set(patch.at, patch.items)
      // Una pieza hecha a mano suele llevar sus ítems dos veces: en los datos del
      // programa y dibujados en la página. Cambiar solo la lista la dejaría
      // descuadrada, así que esas listas se marcan y el editor no ofrece rehacerlas.
      const drawn = plainText(html)
      const listas = scriptLists(html).map((row) => {
        const own = strings.filter((text) => text.pos > row.open && text.pos < row.close).map((text) => plainText(text.value)).filter((text) => text.length >= 12)
        const hits = own.filter((text) => drawn.includes(text)).length
        return { at: row.at, path: row.path, open: row.open, close: row.close, elems: row.elems, items: listNow.get(row.at) ?? null, dibujada: hits > 0 && hits >= own.length / 2 }
      })
      // Lo que cuelga de una lista dibujada también lo está, aunque sus textos sean cortos.
      for (const inner of listas) {
        if (!inner.dibujada && listas.some((outer) => outer.dibujada && outer.open < inner.open && outer.close > inner.close)) inner.dibujada = true
      }
      guion = `<script>window.__lbGuion = ${jsonInScript(list)}; window.__lbReglas = ${jsonInScript(rules)}; window.__lbEstilos = ${jsonInScript(styles)}; window.__lbFondos = ${jsonInScript(fondos)}; window.__lbAtributos = ${jsonInScript(attrs)}; window.__lbListas = ${jsonInScript(listas)};</script>`
    }
  }
  // Y se reescriben en el propio script, antes de añadir nada: lo que se
  // añade después es de la plataforma y no entra en esa cuenta.
  html = applyStyleEdits(applyScriptEdits(html, patches), patches)
  // En el editor los datos de los elementos se dejan como llegaron: el puente
  // los reconoce por su valor original y les pone el retocado él mismo.
  if (!layer.editable) html = applyAttrEdits(html, patches)
  const head = [
    guion,
    `<base href="${escapeHtml(layer.baseHref)}">`,
    hasKit(patches) ? kitStyle() : '',
    patches.length ? '<style>html.lb-pending{visibility:hidden}</style>' : '',
    layer.editable ? `<style>${EDITOR_CSS}</style>` : '',
    layerScript(patches, !!layer.editable),
    `<script>${FRAGMENTOS}</script>`,
    layer.viewBase ? `<script>${linkRewriter(layer.viewBase, layer.packageRoot, layer.baseHref)}</script>` : '',
  ]
    .filter(Boolean)
    .join('\n')

  // Se entra justo después de <head> para que el <base> gane al que pudiera
  // traer el original. Un documento sin cabecera se envuelve en una.
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}\n${head}`)
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (match) => `${match}\n<head>\n${head}\n</head>`)
  }
  return `<!DOCTYPE html><html><head>\n${head}\n</head><body>\n${html}\n</body></html>`
}

/**
 * El mismo recorrido de textos sin pedirle nada al documento por devolución:
 * con los scripts de la página apagados, el recorrido del navegador no llama
 * a su filtro. Cuenta los mismos nodos y en el mismo orden que lbTextNodes.
 */
const PLAIN_WALK = `
function lbTextNodes(){
  var found = [];
  (function walk(el){
    for (var node = el.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 1) {
        if (!/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE)$/.test(node.nodeName) && !node.hasAttribute('data-lb-kit')) walk(node);
      } else if (node.nodeType === 3 && node.nodeValue && node.nodeValue.trim()) found.push(node);
    }
  })(document.body);
  return found;
}
`

/** Qué lista numera cada retoque; los que reescriben el código no dependen del documento abierto. */
const COUNTED_BY: Partial<Record<LbPatch['op'], number>> = { text: 0, image: 1, alt: 1, insert: 2, remove: 2, html: 2, fmt: 2, link: 3, media: 4, aria: 5 }

/** Expresión que dice qué hay en cada sitio que tocan los retoques, para comparar dos formas de abrir la página. */
export function patchedSpots(patches: LbPatch[]): string {
  const spots = patches.flatMap((patch) => (COUNTED_BY[patch.op] === undefined ? [] : [[COUNTED_BY[patch.op], patch.at]]))
  return `(function(){${WALKERS}${PLAIN_WALK} var listas = [lbTextNodes(), lbImages(), lbBlocks(), lbLinks(), lbMedia(), lbArias()];
    return JSON.stringify(${JSON.stringify(spots)}.map(function(s){ var n = listas[s[0]][s[1]]; return n ? n.nodeName + '|' + (n.textContent || '').trim().slice(0, 200) + '|' + (n.getAttribute ? (n.getAttribute('src') || n.getAttribute('href') || n.getAttribute('aria-label') || '').slice(0, 200) : '') : ''; })) })()`
}

/**
 * Los retoques de una página para un navegador que no ejecuta sus scripts —el
 * que la imprime—: el HTML con lo que se reescribe en el código, y el programa
 * que aplica lo demás cuando ya está cargada.
 */
export function printEdits(html: string, patches: LbPatch[]): { html: string; program: string } {
  return {
    html: applyAttrEdits(applyStyleEdits(applyScriptEdits(html, patches), patches), patches).replace(/<head[^>]*>/i, (match) => `${match}${hasKit(patches) ? kitStyle() : ''}`),
    program: `(function(){${WALKERS}${PLAIN_WALK}${APPLY} lbApply(${jsonInScript(patches)}); })()`,
  }
}

/**
 * Los retoques y nada más: sin <base> y sin el puente del editor.
 *
 * Lo usa el contenido que ya vive dentro de otra página —los bloques HTML de
 * un Rise, que su propio reproductor pinta en un marco— donde meter un <base>
 * rompería las rutas que ese reproductor ya resuelve bien.
 */
export function injectEditsOnly(html: string, patches: LbPatch[]): string {
  if (!patches.length) return html
  html = applyAttrEdits(applyStyleEdits(applyScriptEdits(html, patches), patches), patches)
  const patch = `<style>html.lb-pending{visibility:hidden}</style>${hasKit(patches) ? kitStyle() : ''}${layerScript(patches, false)}`
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (match) => `${match}\n${patch}`)
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (match) => `${match}\n<head>${patch}</head>`)
  return `${patch}${html}`
}

/** Tipos de contenido por extensión, para servir el paquete tal cual. */
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  xhtml: 'application/xhtml+xml',
  xml: 'text/xml; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  vtt: 'text/vtt; charset=utf-8',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
}

export function contentTypeFor(path: string): string {
  const ext = (path.split('.').pop() || '').toLowerCase()
  return TYPES[ext] || 'application/octet-stream'
}

export function isHtmlPath(path: string): boolean {
  return /\.x?html?$/i.test(path)
}
