// ── ui-tooltip.js — tooltip compartido para controles con icono ──
// Sustituye los `title` nativos (feos, con retardo del sistema y sin control de
// posición) por el mismo lenguaje visual que las tarjetas de mapa base
// (#basemap-stack .bm-tip): superficie del tema, borde fino, sombra suave,
// entrada con fade/scale y ligero retardo, salida inmediata.
//
// Uso: <button data-tip="Texto" aria-label="Texto">. El texto visible lo pone
// cada módulo con `t(...)`, así que funciona en ES/EN sin lógica propia.
// `aria-label` sigue siendo el nombre accesible; el tooltip es decorativo
// (`aria-hidden="true"`) para no duplicar el anuncio en lector de pantalla.
//
// Delegación en `document`: los paneles que se repintan con innerHTML (lista de
// capas, filtros…) no necesitan volver a enganchar nada.

(function () {
  if (window.__manaTooltipLoaded) return;
  window.__manaTooltipLoaded = true;

  var tip = null;
  var current = null;

  function hoverCapable() {
    return !(window.matchMedia && window.matchMedia('(hover: none)').matches);
  }

  function ensureTip() {
    if (tip && tip.isConnected) return tip;
    if (!document.body) return null;
    tip = document.createElement('span');
    tip.className = 'mana-tip';
    tip.setAttribute('role', 'tooltip');
    tip.setAttribute('aria-hidden', 'true');
    tip.setAttribute('data-show', 'false');
    document.body.appendChild(tip);
    return tip;
  }

  function place(el) {
    var node = ensureTip();
    if (!node) return;
    var rect = el.getBoundingClientRect();
    if (!rect.width && !rect.height) return;

    var text = el.getAttribute('data-tip') || '';
    if (!text) return;

    // Se cambia el texto y se mide sin mostrar para no parpadear al recolocar.
    var wasVisible = node.getAttribute('data-show') === 'true';
    node.textContent = text;
    var tw = node.offsetWidth;
    var th = node.offsetHeight;
    var vw = window.innerWidth || document.documentElement.clientWidth;
    var vh = window.innerHeight || document.documentElement.clientHeight;

    // Arriba por defecto; abajo si no cabe (fila de acciones pegada al borde
    // superior o panel desplazado). Nunca tapa el propio botón.
    var above = rect.top - th - 8;
    var placement = 'above';
    if (above < 6) {
      above = rect.bottom + 8;
      placement = 'below';
    }
    if (above + th > vh - 6) above = Math.max(6, vh - th - 6);

    var left = rect.left + rect.width / 2 - tw / 2;
    left = Math.max(6, Math.min(vw - tw - 6, left));

    // Se posiciona con `translate` para que, al pasar de un botón a otro de la
    // misma fila, el tooltip viaje con la misma curva que el del selector de
    // mapa base. La primera aparición se coloca sin animar desde la esquina.
    if (!wasVisible) {
      node.style.transition = 'none';
      node.style.setProperty('--mana-tip-x', Math.round(left) + 'px');
      node.style.setProperty('--mana-tip-y', Math.round(above) + 'px');
      void node.offsetWidth;
      node.style.transition = '';
    } else {
      node.style.setProperty('--mana-tip-x', Math.round(left) + 'px');
      node.style.setProperty('--mana-tip-y', Math.round(above) + 'px');
    }
    node.setAttribute('data-placement', placement);

    node.setAttribute('data-show', 'true');
    node.setAttribute('aria-hidden', 'false');
    current = el;
  }

  function hide() {
    current = null;
    if (tip) {
      tip.setAttribute('data-show', 'false');
      tip.setAttribute('aria-hidden', 'true');
    }
  }

  function scheduleShow(el) {
    if (!el || el === current) return;
    if (!hoverCapable()) return;
    place(el);
  }

  function triggerFrom(target) {
    if (!target || !target.closest) return null;
    return target.closest('[data-tip]');
  }

  document.addEventListener('pointerover', function (e) {
    if (e.pointerType === 'touch') return;
    var el = triggerFrom(e.target);
    if (el) { scheduleShow(el); return; }
    if (current && current.parentElement && current.parentElement.contains(e.target)) return;
    hide();
  }, true);

  document.addEventListener('pointerout', function (e) {
    var el = triggerFrom(e.target);
    if (!el) return;
    var to = e.relatedTarget;
    if (to && el.contains(to)) return;
    // Mantener el tooltip visible al pasar de un botón a otro de la misma fila
    // (incluidos los huecos entre iconos) para que viaje en vez de parpadear.
    if (to && el.parentElement && el.parentElement.contains(to)) return;
    hide();
  }, true);

  document.addEventListener('focusin', function (e) {
    var el = triggerFrom(e.target);
    if (!el) return;
    // Solo con foco de teclado: al hacer clic no aparece el tooltip.
    var visible = true;
    try { visible = el.matches(':focus-visible'); } catch (err) { visible = false; }
    if (!visible) { hide(); return; }
    place(el);
  }, true);

  document.addEventListener('focusout', function (e) {
    if (triggerFrom(e.target)) hide();
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && current) {
      hide();
    }
  }, true);

  // Un tap no deja el tooltip pegado, y los repintados con click no lo dejan
  // huérfano apuntando a un botón que ya no existe.
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('click', hide, true);
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);

  // Si el panel se repinta (innerHTML) y el botón ancla desaparece, el tooltip
  // no puede quedarse flotando sobre un control que ya no existe.
  if (typeof MutationObserver === 'function' && document.body) {
    try {
      new MutationObserver(function () {
        if (current && !current.isConnected) hide();
      }).observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
  }

  window.ManaTooltip = { hide: hide };

  // Nodo único desde el inicio: evita duplicados y permite que el CSS/lector
  // encuentre el tooltip aunque aún no se haya mostrado.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureTip);
  } else {
    ensureTip();
  }
})();
