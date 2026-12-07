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
import { applyScriptEdits, applyStyleEdits, scriptRules, scriptStrings, styleImages, styleVars } from './lb-script-text.js'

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

function lbImages(){
  return Array.prototype.slice.call(document.body.querySelectorAll('img')).filter(function(img){ return !img.closest('[data-lb-kit]'); });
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
function lbApply(patches){
  var textos = lbTextNodes(), imagenes = lbImages(), bloques = lbBlocks();

  patches.filter(function(p){ return p.op === 'text'; }).forEach(function(p){
    var node = textos[p.at];
    if (!node) return;
    var raw = node.nodeValue || '';
    // Se conservan los espacios de alrededor: entre etiquetas en línea
    // —«Hola <b>mundo</b>»— ese espacio es lo único que separa las palabras.
    var lead = (raw.match(/^\\s*/) || [''])[0];
    var trail = (raw.match(/\\s*$/) || [''])[0];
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

  var estructura = patches.filter(function(p){ return p.op === 'insert' || p.op === 'remove'; });
  estructura.sort(function(a, b){ return b.at - a.at; });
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
      inicio.push(i);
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

  textos.forEach(function(node, index){
    var span = document.createElement('span');
    span.setAttribute('data-lb-t', String(index));
    span.className = 'lb-slot';
    node.parentNode.insertBefore(span, node);
    span.appendChild(node);
    span.setAttribute('contenteditable', 'plaintext-only');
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
    if (t && t.closest && t.closest('[data-lb-t],[data-lb-guion]')) event.stopPropagation();
  }, true);

  imagenes.forEach(function(img, index){
    img.setAttribute('data-lb-i', String(index));
    img.classList.add('lb-img');
  });

  bloques.forEach(function(el, index){
    el.setAttribute('data-lb-b', String(index));
    el.classList.add('lb-block');
  });

  function avisar(mensaje){
    mensaje.source = 'lb-mirror';
    parent.postMessage(mensaje, '*');
  }

  document.addEventListener('input', function(event){
    var span = event.target && event.target.closest ? event.target.closest('[data-lb-t]') : null;
    if (!span) return;
    span.classList.add('lb-changed');
    var dicho = (span.textContent || '').trim();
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
        avisar({ type: accion.getAttribute('data-lb-do'), id: kit.getAttribute('data-lb-kit'), src: kit.getAttribute('data-lb-kit-src') || '' });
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

  // Un componente de la biblioteca trae su propia barra: editarlo entero,
  // añadir junto a él o quitarlo.
  Array.prototype.forEach.call(document.querySelectorAll('[data-lb-kit]'), function(kit){
    var bar = document.createElement('span');
    bar.className = 'lb-kitbar';
    bar.innerHTML =
      '<button type="button" data-lb-do="kit-edit" title="Editar este componente">editar</button>' +
      '<button type="button" data-lb-do="kit-remove" title="Quitar este componente">quitar</button>';
    kit.appendChild(bar);
  });

  // La barra de cada bloque se monta una sola vez, al pasar por encima.
  document.addEventListener('mouseover', function(event){
    var el = event.target && event.target.closest ? event.target.closest('[data-lb-b]') : null;
    if (!el || el.getAttribute('data-lb-bar')) return;
    if (el.tagName === 'IMG' || el.tagName === 'HR') return;
    el.setAttribute('data-lb-bar', '1');
    var bar = document.createElement('span');
    bar.className = 'lb-bar';
    bar.setAttribute('contenteditable', 'false');
    bar.innerHTML =
      '<button type="button" data-lb-do="add-before" title="Añadir un componente encima">+ componente arriba</button>' +
      '<button type="button" data-lb-do="add-after" title="Añadir un componente debajo">+ componente abajo</button>' +
      '<button type="button" data-lb-do="remove" title="Quitar este bloque">quitar</button>';
    el.appendChild(bar);
  });

  // Ir a una sección desde el menú, y decirle al menú en cuál se está. Solo
  // se atiende al panel que tiene esta pieza dentro: cualquier otra ventana
  // podría mandar mensajes.
  window.addEventListener('message', function(event){
    if (event.source !== parent) return;
    var data = event.data;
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

  // ── Los textos del programa ──
  // Lo que la pieza solo dice al responder —retroalimentaciones, avisos,
  // resultados— no está en el documento sino en su script. El servidor los
  // trae ya numerados en __lbGuion y aquí se ofrecen en un cajón aparte, dentro
  // de una raíz propia para que ni sus estilos ni sus textos se mezclen con
  // los de la pieza (ni entren en sus cuentas).
  var guion = window.__lbGuion || [];
  var reglas = window.__lbReglas || [], estilos = window.__lbEstilos || [], fondos = window.__lbFondos || [];
  if (guion.length || reglas.length || estilos.length || fondos.length) {
    var casa = document.createElement('div');
    casa.setAttribute('data-lb-guion', '');
    document.documentElement.appendChild(casa);
    var raiz = casa.attachShadow({ mode: 'open' });
    var estilo = document.createElement('style');
    estilo.textContent =
      ':host{all:initial}' +
      '*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,sans-serif}' +
      '.abrir{position:fixed;left:12px;bottom:12px;z-index:2147483600;border:0;border-radius:999px;background:#4f46e5;color:#fff;font-weight:700;font-size:12.5px;padding:9px 14px;cursor:pointer;box-shadow:0 6px 20px rgba(15,23,42,.35)}' +
      '.abrir:hover{background:#4338ca}' +
      '.panel{position:fixed;left:0;top:0;bottom:0;width:min(440px,92vw);z-index:2147483601;background:#fff;color:#0f172a;border-right:1px solid #cbd5e1;box-shadow:8px 0 30px rgba(15,23,42,.25);display:flex;flex-direction:column}' +
      '.panel[hidden]{display:none}' +
      '.cab{padding:12px 14px;border-bottom:1px solid #e2e8f0}' +
      '.cab b{display:block;font-size:14px}.cab p{margin:4px 0 8px;font-size:12px;line-height:1.4;color:#64748b}' +
      '.fila{display:flex;gap:6px}' +
      '.cab input{flex:1;min-width:0;border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;font-size:13px}' +
      'button.b{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:700;color:#475569;cursor:pointer;white-space:nowrap}' +
      'button.b.p{background:#4f46e5;border-color:#4f46e5;color:#fff}' +
      '.lista{flex:1;overflow-y:auto;padding:10px 14px 24px}' +
      '.it{margin:0 0 10px}.it[hidden]{display:none}' +
      '.it span{display:block;margin:0 0 3px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8}' +
      '.it textarea{width:100%;border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;font-size:13px;line-height:1.45;resize:vertical;color:#0f172a}' +
      '.it textarea:focus{outline:0;border-color:#4f46e5;box-shadow:0 0 0 2px rgba(79,70,229,.2)}' +
      '.it.c textarea{border-color:#10b981;background:#ecfdf5}' +
      'details{margin-top:14px;border-top:1px dashed #cbd5e1;padding-top:10px}' +
      'summary{cursor:pointer;font-size:12px;font-weight:700;color:#b45309;margin-bottom:8px}' +
      '.sec{margin:16px 0 8px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:12px;font-weight:800;color:#0f172a}' +
      '.sec:first-child{margin-top:0;padding-top:0;border-top:0}' +
      '.sec small{display:block;margin-top:2px;font-size:11px;font-weight:500;color:#64748b;line-height:1.35}' +
      '.it.l{display:flex;align-items:center;gap:8px;margin:0 0 6px}.it.l span{flex:1;min-width:0;margin:0;text-transform:none;letter-spacing:0;font-size:12px;font-weight:600;color:#334155;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.it.l input,.it.l select{border:1px solid #cbd5e1;border-radius:7px;padding:5px 7px;font-size:12.5px;color:#0f172a;background:#fff}' +
      '.it.l input[type=number]{width:104px}.it.l input[type=text]{width:150px}.it.l input[type=color]{width:38px;height:28px;padding:1px}' +
      '.it.l.c input,.it.l.c select{border-color:#10b981;background:#ecfdf5}.it.l[hidden]{display:none}' +
      '.fondos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}' +
      '.fondo{position:relative;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;background:#f1f5f9;aspect-ratio:4/3;cursor:pointer;padding:0}' +
      '.fondo img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.fondo b{position:absolute;inset:auto 0 0 0;background:rgba(15,23,42,.72);color:#fff;font-size:10.5px;font-weight:700;padding:3px 0;text-align:center}';
    raiz.appendChild(estilo);

    var abrir = document.createElement('button');
    abrir.className = 'abrir'; abrir.type = 'button';
    abrir.textContent = 'Programa y estilo · ' + (guion.length + reglas.length + estilos.length + fondos.length);
    var panel = document.createElement('div');
    panel.className = 'panel'; panel.hidden = true;
    var cab = document.createElement('div'); cab.className = 'cab';
    var tit = document.createElement('b'); tit.textContent = 'Programa y estilo de la pieza';
    var exp = document.createElement('p');
    exp.textContent = 'Lo que no está a la vista en el documento: los textos que la pieza muestra al responder, sus reglas (umbrales, intentos), sus colores y sus imágenes de fondo. Se guarda al salir de cada campo y se ve al recargar.';
    var fila = document.createElement('div'); fila.className = 'fila';
    var buscar = document.createElement('input'); buscar.type = 'search'; buscar.placeholder = 'Buscar un texto…';
    var aplicar = document.createElement('button'); aplicar.className = 'b p'; aplicar.type = 'button'; aplicar.textContent = 'Aplicar y recargar';
    var cerrar = document.createElement('button'); cerrar.className = 'b'; cerrar.type = 'button'; cerrar.textContent = 'Cerrar';
    fila.appendChild(buscar); fila.appendChild(aplicar); fila.appendChild(cerrar);
    cab.appendChild(tit); cab.appendChild(exp); cab.appendChild(fila);
    var lista = document.createElement('div'); lista.className = 'lista';
    var internos = document.createElement('details');
    var resumen = document.createElement('summary');
    internos.appendChild(resumen);
    var campos = [];
    var nInternos = 0;
    guion.forEach(function(row){
      var it = document.createElement('div'); it.className = 'it';
      var rot = document.createElement('span'); rot.textContent = row.label || 'texto';
      var area = document.createElement('textarea');
      area.value = row.value;
      area.rows = Math.max(1, Math.min(8, Math.ceil(row.value.length / 48)));
      area.addEventListener('change', function(){
        it.classList.add('c');
        avisar({ type: 'script', at: row.at, value: area.value });
      });
      it.appendChild(rot); it.appendChild(area);
      if (row.internal) { internos.appendChild(it); nInternos++; } else lista.appendChild(it);
      campos.push({ row: row, it: it, area: area });
    });
    function seccion(titulo, nota){
      var h = document.createElement('div'); h.className = 'sec'; h.textContent = titulo;
      var n = document.createElement('small'); n.textContent = nota; h.appendChild(n);
      lista.appendChild(h);
    }
    function linea(rotulo, control, row, destino){
      var it = document.createElement('label'); it.className = 'it l';
      var rot = document.createElement('span'); rot.textContent = rotulo; rot.title = rotulo;
      it.appendChild(rot); it.appendChild(control);
      (destino || lista).appendChild(it);
      campos.push({ row: { label: rotulo, original: null }, it: it, area: control });
      return it;
    }
    if (guion.length && (reglas.length || estilos.length || fondos.length)) {
      var primera = document.createElement('div'); primera.className = 'sec'; primera.textContent = 'Textos';
      lista.insertBefore(primera, lista.firstChild);
    }
    // Reglas: los números y los sí/no de los que depende el comportamiento.
    var reglasVista = reglas.filter(function(r){ return !r.internal; });
    if (reglasVista.length) {
      seccion('Reglas y números', 'Umbrales, intentos, puntajes: lo que decide cómo califica y avanza la pieza.');
      reglasVista.forEach(function(row){
        var control;
        if (row.kind === 'boolean') {
          control = document.createElement('select');
          [['true', 'Sí'], ['false', 'No']].forEach(function(o){ var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; control.appendChild(op); });
          control.value = row.value;
        } else {
          control = document.createElement('input'); control.type = 'number'; control.min = '0'; control.step = 'any'; control.value = row.value;
        }
        var it = linea(row.label, control, row);
        control.addEventListener('change', function(){ it.classList.add('c'); avisar({ type: 'rule', at: row.at, value: String(control.value) }); });
      });
    }
    // Estilo: las variables que la hoja de la pieza declara.
    if (estilos.length) {
      seccion('Colores y medidas', 'Las variables de la hoja de estilo: cambiar una la cambia en toda la pieza.');
      estilos.forEach(function(row){
        var control = document.createElement('input');
        control.type = row.color && /^#[0-9a-fA-F]{6}$/.test(row.value) ? 'color' : 'text';
        control.value = row.value;
        var it = linea(row.name.replace(/^--/, ''), control, row);
        control.addEventListener(control.type === 'color' ? 'input' : 'change', function(){
          // Se ve al momento si la variable es de la raíz; en todo caso, al recargar.
          try { document.documentElement.style.setProperty(row.name, control.value); } catch (e) {}
        });
        control.addEventListener('change', function(){ it.classList.add('c'); avisar({ type: 'style', at: row.at, value: String(control.value) }); });
      });
    }
    // Fondos: las imágenes que la hoja de estilo pone detrás.
    if (fondos.length) {
      seccion('Imágenes de fondo', 'Las fotos que la hoja de estilo pone detrás de las pantallas. Pulsa una para cambiarla.');
      var rejilla = document.createElement('div'); rejilla.className = 'fondos';
      fondos.forEach(function(row, n){
        var boton = document.createElement('button'); boton.type = 'button'; boton.className = 'fondo';
        if (row.src) { var mini = document.createElement('img'); mini.src = row.src; mini.alt = ''; boton.appendChild(mini); }
        var pie = document.createElement('b'); pie.textContent = 'Fondo ' + (n + 1) + ' · cambiar'; boton.appendChild(pie);
        boton.addEventListener('click', function(){ avisar({ type: 'bg', at: row.at }); });
        rejilla.appendChild(boton);
      });
      lista.appendChild(rejilla);
    }
    // Lo que es del programa y no de la pieza, aparte y con aviso.
    reglas.filter(function(r){ return r.internal; }).forEach(function(row){
      var control = document.createElement('input'); control.type = row.kind === 'boolean' ? 'text' : 'number'; control.value = row.value;
      var it = linea(row.label, control, row, internos); nInternos++;
      control.addEventListener('change', function(){ it.classList.add('c'); avisar({ type: 'rule', at: row.at, value: String(control.value) }); });
    });
    if (nInternos) {
      resumen.textContent = 'Valores del programa · ' + nInternos + ' — cambiarlos puede dejar la pieza sin funcionar';
      lista.appendChild(internos);
    }
    panel.appendChild(cab); panel.appendChild(lista);
    raiz.appendChild(abrir); raiz.appendChild(panel);

    abrir.addEventListener('click', function(){ panel.hidden = false; abrir.hidden = true; buscar.focus(); });
    cerrar.addEventListener('click', function(){ panel.hidden = true; abrir.hidden = false; });
    aplicar.addEventListener('click', function(){
      // Lo que esté a medio escribir en un campo también cuenta.
      var activo = raiz.activeElement;
      if (activo && /^(TEXTAREA|INPUT|SELECT)$/.test(activo.tagName)) activo.dispatchEvent(new Event('change'));
      setTimeout(function(){ avisar({ type: 'reload' }); }, 400);
    });
    buscar.addEventListener('input', function(){
      var q = buscar.value.trim().toLowerCase();
      if (q) internos.open = true;
      campos.forEach(function(c){
        c.it.hidden = !!q && (c.area.value + ' ' + (c.row.label || '')).toLowerCase().indexOf(q) === -1;
      });
    });
    // Un texto del documento que el programa repite: se cambia en los dos sitios.
    window.__lbGuionCambiar = function(antes, ahora){
      campos.forEach(function(c){
        if (c.row.original !== antes || c.area.value === ahora) return;
        c.area.value = ahora; c.it.classList.add('c');
        avisar({ type: 'script', at: c.row.at, value: ahora });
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
.lb-img{cursor:pointer;transition:box-shadow .12s}
.lb-img:hover{box-shadow:0 0 0 3px #4f46e5}
.lb-block{position:relative}
.lb-block:hover{box-shadow:0 0 0 1px rgba(79,70,229,.3)}
.lb-bar{position:absolute;top:0;right:0;display:none;gap:1px;z-index:2147483000;
  background:#4f46e5;border-radius:0 0 0 6px;padding:1px}
.lb-block:hover > .lb-bar{display:flex}
.lb-bar button{all:unset;cursor:pointer;color:#fff;font:600 11px/1 system-ui;padding:5px 7px;border-radius:4px}
.lb-bar button:hover{background:rgba(255,255,255,.28)}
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

/** El script que aplica los retoques, con o sin puente de edición. */
function layerScript(patches: LbPatch[], editable: boolean): string {
  // Los componentes de la biblioteca traen su comportamiento: se enciende
  // cuando ya están puestos en la página.
  const kit = hasKit(patches) ? `try { ${widgetsScript()} } catch (e) {}` : ''
  return `<script>
${WALKERS}${APPLY}${REVEAL}
(function(){
  var patches = ${jsonInScript(patches)};
  if (patches.length) {
    document.documentElement.classList.add('lb-pending');
    // Plazo de seguridad: pase lo que pase, la pieza se ve.
    setTimeout(lbReveal, 1500);
  }
  function start(){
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
    const list = scriptStrings(html).map((row) => ({
      at: row.at,
      label: row.label,
      internal: row.internal,
      original: row.value.trim(),
      value: now.get(row.at) ?? row.value,
    }))
    const of = (op: string) => {
      const map = new Map<number, string>()
      for (const patch of patches) if (patch.op === op) map.set(patch.at, (patch as { value?: string; url?: string }).value ?? (patch as { url?: string }).url ?? '')
      return map
    }
    const ruleNow = of('rule'), styleNow = of('style'), bgNow = of('bg')
    const rules = scriptRules(html).map((row) => ({ ...row, value: ruleNow.get(row.at) ?? row.value }))
    const styles = styleVars(html).map((row) => ({ ...row, value: styleNow.get(row.at) ?? row.value }))
    // Las imágenes de fondo viajan con su propia imagen para la miniatura, salvo las muy pesadas.
    const fondos = styleImages(html).filter((row) => row.image).map((row) => {
      const url = bgNow.get(row.at) ?? row.url
      return { at: row.at, src: url.length <= 700_000 ? url : '' }
    })
    if (list.length || rules.length || styles.length || fondos.length) {
      guion = `<script>window.__lbGuion = ${jsonInScript(list)}; window.__lbReglas = ${jsonInScript(rules)}; window.__lbEstilos = ${jsonInScript(styles)}; window.__lbFondos = ${jsonInScript(fondos)};</script>`
    }
  }
  // Y se reescriben en el propio script, antes de añadir nada: lo que se
  // añade después es de la plataforma y no entra en esa cuenta.
  html = applyStyleEdits(applyScriptEdits(html, patches), patches)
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
 * Los retoques y nada más: sin <base> y sin el puente del editor.
 *
 * Lo usa el contenido que ya vive dentro de otra página —los bloques HTML de
 * un Rise, que su propio reproductor pinta en un marco— donde meter un <base>
 * rompería las rutas que ese reproductor ya resuelve bien.
 */
export function injectEditsOnly(html: string, patches: LbPatch[]): string {
  if (!patches.length) return html
  html = applyStyleEdits(applyScriptEdits(html, patches), patches)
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
