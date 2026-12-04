// ── layer-rename.js — renombrado inline de capas (doble clic / F2) ──
// El título de cada grupo del panel de capas se puede editar en el sitio:
// doble clic (o F2/Enter con el nombre enfocado) abre un input sobre el texto;
// Enter/blur confirma, Escape cancela. El cambio actualiza `_manaGroupMeta`,
// el `_manaGroupName` de todas las features del grupo, las etiquetas, el panel
// y el estado guardado, sin activar ni plegar la capa ni alterar el orden.
//
// Delegación en `document`: `renderLayers()` repinta el panel con innerHTML y
// no hay que volver a enganchar listeners. La lógica de clic del encabezado
// (`onGroupHeaderClick`) espera el umbral del doble clic para que dos clics
// seguidos sobre el nombre no alternen la capa activa.

(function () {
  if (window.__manaLayerRenameLoaded) return;
  window.__manaLayerRenameLoaded = true;

  var MAX_NAME_LENGTH = 64;
  var SINGLE_CLICK_DELAY = 220;
  var _clickTimer = null;
  var _editing = null; // { gid, nameEl, input, original }

  function _tr(key, fallback) {
    try {
      if (typeof t === 'function') {
        var value = t(key);
        if (value && value !== key) return value;
      }
    } catch (e) {}
    return fallback;
  }

  function normalizeLayerName(raw) {
    return String(raw == null ? '' : raw)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_NAME_LENGTH);
  }

  function _setNameText(nameEl, text, gid) {
    if (!nameEl) return;
    nameEl.textContent = text;
    var label = _tr('layer_rename_aria', 'Renombrar capa: {name}').replace('{name}', text);
    if (gid != null) nameEl.setAttribute('aria-label', label);
  }

  // Aplica un nombre ya validado al grupo y a todas sus features. Devuelve
  // false si el grupo no existe, el nombre queda vacío o no cambia nada.
  function renameGroup(gid, rawName, opts) {
    opts = opts || {};
    var meta = (typeof _manaGroupMeta !== 'undefined' && _manaGroupMeta) ? _manaGroupMeta[gid] : null;
    if (!meta) return false;

    var next = normalizeLayerName(rawName);
    if (!next || next === meta.name) return false;

    if (!opts.skipUndo && typeof pushUndo === 'function') pushUndo();

    meta.name = next;
    var layers = meta.allLayers || [];
    for (var i = 0; i < layers.length; i++) {
      var layer = layers[i];
      if (!layer) continue;
      layer._manaGroupName = next;
      if (layer._manaGroupId == null) layer._manaGroupId = gid;
    }

    if (typeof refreshLabelsForLayer === 'function') refreshLabelsForLayer(gid);
    if (typeof renderLayers === 'function') renderLayers();
    if (typeof saveState === 'function') saveState();
    if (!opts.silent && typeof showToast === 'function') showToast(_tr('toast_renamed', 'Renombrado'));
    return true;
  }

  function _groupFromNameEl(nameEl) {
    var groupEl = nameEl && nameEl.closest ? nameEl.closest('.layer-group') : null;
    if (!groupEl) return null;
    var gid = parseInt(groupEl.getAttribute('data-gid'), 10);
    return isNaN(gid) ? null : gid;
  }

  function _finishRename(apply) {
    var edit = _editing;
    if (!edit) return;
    _editing = null;

    var value = apply ? normalizeLayerName(edit.input.value) : '';
    if (apply && value && value !== edit.original) {
      // El render real reconstruye el panel; en un doble de test el nodo sigue
      // conectado, así que deja el texto nuevo también ahí.
      _setNameText(edit.nameEl, value, edit.gid);
      if (!renameGroup(edit.gid, value)) _setNameText(edit.nameEl, edit.original, edit.gid);
    } else {
      _setNameText(edit.nameEl, edit.original, edit.gid);
    }
  }

  function startGroupRename(gid, nameEl) {
    if (_editing) {
      // Solo puede haber una edición abierta: confirma la anterior.
      _finishRename(true);
    }
    var meta = (typeof _manaGroupMeta !== 'undefined' && _manaGroupMeta) ? _manaGroupMeta[gid] : null;
    if (!meta) return false;
    if (!nameEl) {
      nameEl = document.querySelector('.layer-group[data-gid="' + gid + '"] .layer-group-header .layer-name');
    }
    if (!nameEl || nameEl.querySelector('.layer-name-input')) return false;

    clearTimeout(_clickTimer);
    _clickTimer = null;

    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'layer-name-input';
    input.value = meta.name;
    input.maxLength = MAX_NAME_LENGTH;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.draggable = false;
    input.setAttribute('aria-label', _tr('layer_rename_input', 'Renombrar capa'));
    input.dataset.gid = String(gid);

    nameEl.textContent = '';
    nameEl.appendChild(input);
    _editing = { gid: gid, nameEl: nameEl, input: input, original: meta.name };

    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        _finishRename(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        _finishRename(false);
      }
    });
    input.addEventListener('blur', function () {
      if (_editing && _editing.input === input) _finishRename(true);
    });
    // El input vive dentro del encabezado arrastrable: ni el clic simple del
    // header ni el drag & drop del grupo deben reaccionar mientras se edita.
    ['click', 'dblclick', 'mousedown', 'pointerdown', 'dragstart'].forEach(function (type) {
      input.addEventListener(type, function (e) { e.stopPropagation(); });
    });

    input.focus();
    input.select();
    return true;
  }

  function cancelGroupRename() {
    if (_editing) _finishRename(false);
  }

  // Un clic simple sobre el nombre espera el umbral del doble clic: así el
  // doble clic abre el editor sin activar la capa; en el resto del encabezado
  // la activación sigue siendo inmediata. El segundo clic de un doble clic
  // (detail > 1) nunca activa.
  function onGroupHeaderClick(event, gid) {
    if (event && event.detail > 1) return;
    var target = event ? event.target : null;
    if (target && target.closest && target.closest('.layer-name-input')) return;
    if (target && target.closest && target.closest('.group-chevron, .layer-group-action-btn')) return;

    var nameEl = target && target.closest ? target.closest('.layer-name') : null;
    if (!nameEl) {
      if (typeof setActiveGroup === 'function') setActiveGroup(gid);
      return;
    }
    clearTimeout(_clickTimer);
    _clickTimer = setTimeout(function () {
      _clickTimer = null;
      if (typeof setActiveGroup === 'function') setActiveGroup(gid);
    }, SINGLE_CLICK_DELAY);
  }

  function _nameFromTarget(target) {
    if (!target || !target.closest) return null;
    return target.closest('.layer-group-header .layer-name');
  }

  document.addEventListener('dblclick', function (event) {
    var nameEl = _nameFromTarget(event.target);
    if (!nameEl || nameEl.querySelector('.layer-name-input')) return;
    var gid = _groupFromNameEl(nameEl);
    if (gid == null) return;
    event.preventDefault();
    event.stopPropagation();
    clearTimeout(_clickTimer);
    _clickTimer = null;
    startGroupRename(gid, nameEl);
  }, true);

  document.addEventListener('keydown', function (event) {
    if (_editing) return;
    if (event.key !== 'F2' && event.key !== 'Enter') return;
    var nameEl = _nameFromTarget(event.target);
    if (!nameEl) return;
    var gid = _groupFromNameEl(nameEl);
    if (gid == null) return;
    event.preventDefault();
    event.stopPropagation();
    startGroupRename(gid, nameEl);
  }, true);

  window.renameGroup = renameGroup;
  window.startGroupRename = startGroupRename;
  window.cancelGroupRename = cancelGroupRename;
  window.onGroupHeaderClick = onGroupHeaderClick;
  window.normalizeLayerName = normalizeLayerName;
})();
