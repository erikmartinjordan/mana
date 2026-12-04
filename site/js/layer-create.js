// ── layer-create.js — elegir el tipo de geometría al crear una capa vacía ──
// «Nueva capa» abre un diálogo con tres opciones (puntos, líneas, polígonos) y
// una cancelación explícita. La elección se pasa a `createNewLayer(name, type)`,
// que ya guarda `geometryType` en el grupo: el icono y el resumen del panel lo
// reflejan y las herramientas de dibujo no mezclan geometrías sin avisar.
//
// El diálogo se inyecta aquí (no en las dos copias del editor) y usa `t()` en
// cada apertura para respetar el idioma activo. Teclado: flechas mueven la
// selección del radiogroup, Enter crea, Escape o el fondo cierran sin crear.

(function () {
  if (window.__manaLayerCreateLoaded) return;
  window.__manaLayerCreateLoaded = true;

  var GEOMETRIES = ['point', 'line', 'polygon'];
  var _selected = null;
  var _lastFocus = null;

  var ICONS = {
    point: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="2.5" fill="currentColor" stroke="none"/></svg>',
    line: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="4" y1="20" x2="20" y2="4"/><circle cx="4" cy="20" r="2" fill="currentColor" stroke="none"/><circle cx="20" cy="4" r="2" fill="currentColor" stroke="none"/></svg>',
    polygon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="12,3 21,19 3,19"/></svg>'
  };

  function _tr(key, params, fallback) {
    try {
      if (typeof t === 'function') {
        var value = t(key, params);
        if (value && value !== key) return value;
      }
    } catch (e) {}
    return fallback || key;
  }

  function geometryLabel(type) {
    if (GEOMETRIES.indexOf(type) === -1) return '';
    return _tr('layer_geometry_' + type, null, type);
  }

  function _canEdit() {
    return !(window.manaSharedAccess && window.manaSharedAccess.canEdit === false);
  }

  function _ensureDialog() {
    var modal = document.getElementById('layer-geometry-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'layer-geometry-modal';
    modal.className = 'confirm-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'layer-geometry-title');
    modal.setAttribute('aria-describedby', 'layer-geometry-sub');
    modal.innerHTML =
      '<div class="confirm-modal-box layer-geometry-box">' +
        '<h4 id="layer-geometry-title" class="layer-geometry-title"></h4>' +
        '<p id="layer-geometry-sub" class="layer-geometry-sub"></p>' +
        '<div class="layer-geometry-choices" role="radiogroup" aria-labelledby="layer-geometry-title">' +
          GEOMETRIES.map(function (type) {
            return '<button type="button" class="layer-geometry-choice" role="radio" aria-checked="false" tabindex="-1" data-geometry="' + type + '">' +
              ICONS[type] + '<span class="layer-geometry-label"></span></button>';
          }).join('') +
        '</div>' +
        '<div class="confirm-modal-btns layer-geometry-btns">' +
          '<button type="button" class="modal-btn modal-btn-cancel" data-action="cancel"></button>' +
          '<button type="button" class="modal-btn modal-btn-ok" data-action="create" disabled></button>' +
        '</div>' +
      '</div>';

    modal.addEventListener('click', function (e) {
      if (e.target === modal) { closeNewLayerDialog(); return; }
      var choice = e.target.closest && e.target.closest('[data-geometry]');
      if (choice) { selectLayerGeometry(choice.getAttribute('data-geometry')); return; }
      var action = e.target.closest && e.target.closest('[data-action]');
      if (!action) return;
      if (action.getAttribute('data-action') === 'create') _confirm();
      else closeNewLayerDialog();
    });

    modal.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeNewLayerDialog(); return; }
      if (e.key === 'Enter') {
        var action = e.target.closest && e.target.closest('[data-action]');
        if (action && action.getAttribute('data-action') === 'cancel') return;
        e.preventDefault();
        _confirm();
        return;
      }
      if (e.key === 'Tab') {
        if (typeof _trapFocus === 'function') { _trapFocus(modal, e); return; }
        var focusables = modal.querySelectorAll('button:not([disabled])');
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        var current = e.target.closest && e.target.closest('[data-geometry]');
        if (!current) return;
        e.preventDefault();
        var idx = GEOMETRIES.indexOf(current.getAttribute('data-geometry'));
        if (e.key === 'Home') idx = 0;
        else if (e.key === 'End') idx = GEOMETRIES.length - 1;
        else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') idx = (idx + 1) % GEOMETRIES.length;
        else idx = (idx - 1 + GEOMETRIES.length) % GEOMETRIES.length;
        var next = modal.querySelector('[data-geometry="' + GEOMETRIES[idx] + '"]');
        if (next) { selectLayerGeometry(GEOMETRIES[idx]); next.focus(); }
      }
    });

    document.body.appendChild(modal);
    return modal;
  }

  function _createButton(modal) {
    return modal.querySelector('[data-action="create"]');
  }

  function _applyTexts(modal) {
    modal.querySelector('.layer-geometry-title').textContent = _tr('layer_geometry_title', null, 'Nueva capa');
    modal.querySelector('.layer-geometry-sub').textContent = _tr('layer_geometry_sub', null, 'Elige qué vas a dibujar en esta capa.');
    modal.querySelector('.layer-geometry-choices').setAttribute('aria-label', _tr('layer_geometry_aria', null, 'Tipo de geometría'));
    GEOMETRIES.forEach(function (type) {
      var btn = modal.querySelector('[data-geometry="' + type + '"]');
      if (!btn) return;
      var label = geometryLabel(type);
      btn.querySelector('.layer-geometry-label').textContent = label;
      btn.setAttribute('aria-label', label);
    });
    modal.querySelector('[data-action="cancel"]').textContent = _tr('layer_geometry_cancel', null, 'Cancelar');
    _createButton(modal).textContent = _tr('layer_geometry_create', null, 'Crear capa');
  }

  function selectLayerGeometry(type) {
    if (GEOMETRIES.indexOf(type) === -1) return;
    var modal = _ensureDialog();
    _selected = type;
    modal.querySelectorAll('[data-geometry]').forEach(function (btn) {
      var on = btn.getAttribute('data-geometry') === type;
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.setAttribute('tabindex', on ? '0' : '-1');
    });
    var create = _createButton(modal);
    if (create) create.disabled = false;
  }

  function getSelectedLayerGeometry() {
    return _selected;
  }

  function _confirm() {
    if (!_selected) return;
    var type = _selected;
    closeNewLayerDialog();
    if (typeof createNewLayer === 'function') createNewLayer(null, type);
  }

  function openNewLayerDialog() {
    if (!_canEdit()) {
      if (typeof showToast === 'function') {
        showToast(typeof LANG !== 'undefined' && LANG === 'en'
          ? 'This shared map is view only.'
          : 'Este mapa compartido es de solo lectura.');
      }
      return;
    }
    _lastFocus = document.activeElement;
    var modal = _ensureDialog();
    _selected = null;
    _applyTexts(modal);
    modal.querySelectorAll('[data-geometry]').forEach(function (btn) {
      btn.setAttribute('aria-checked', 'false');
      btn.setAttribute('tabindex', '-1');
    });
    var create = _createButton(modal);
    if (create) create.disabled = true;
    modal.classList.add('open');
    var first = modal.querySelector('[data-geometry="point"]');
    if (first) first.focus();
  }

  function closeNewLayerDialog() {
    var modal = document.getElementById('layer-geometry-modal');
    if (modal) modal.classList.remove('open');
    _selected = null;
    if (_lastFocus && typeof _lastFocus.focus === 'function') {
      try { _lastFocus.focus(); } catch (e) {}
    }
    _lastFocus = null;
  }

  window.openNewLayerDialog = openNewLayerDialog;
  window.closeNewLayerDialog = closeNewLayerDialog;
  window.selectLayerGeometry = selectLayerGeometry;
  window.getSelectedLayerGeometry = getSelectedLayerGeometry;
  window.geometryTypeLabel = geometryLabel;
})();
