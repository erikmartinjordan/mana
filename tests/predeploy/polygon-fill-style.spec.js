const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// Regresión de BACKLOG «Cambiar el color de relleno de las capas de polígono»:
// el selector de color de una capa poligonal solo cambia el borde, el selector
// de relleno (y su opacidad) van por separado, el grupo sincroniza su color y
// al exportar/reabrir se conservan relleno y borde. Líneas y puntos mantienen
// su comportamiento de un único color.
//
// Todo corre con dobles de Leaflet en /404.html: no toca Firestore ni CDN.

const repoRoot = path.resolve(__dirname, '..', '..');
const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

function extractFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  expect(start).toBeGreaterThan(-1);
  let depth = 0;
  const open = src.indexOf('{', start);
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced function ' + name);
}

async function boot(page) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });

  await page.evaluate(() => {
    class FakeLayer {
      constructor(options) {
        this.options = Object.assign({}, options || {});
        this.geometryType = 'Polygon';
      }
      setStyle(style) { Object.assign(this.options, style); }
      setOpacity(op) { this.options.opacity = op; }
      setIcon(icon) { this.icon = icon; }
      bindPopup() { return this; }
      toGeoJSON() {
        return { type: 'Feature', properties: {}, geometry: { type: this.geometryType, coordinates: [] } };
      }
    }
    class FakePolyline extends FakeLayer { constructor(o) { super(o); this.geometryType = 'LineString'; } }
    class FakePolygon extends FakePolyline { constructor(o) { super(o); this.geometryType = 'Polygon'; } }
    class FakeMarker extends FakeLayer { constructor(o) { super(o); this.geometryType = 'Point'; } }
    class FakeCircleMarker extends FakeMarker {}

    window.L = {
      Marker: FakeMarker,
      CircleMarker: FakeCircleMarker,
      Polyline: FakePolyline,
      Polygon: FakePolygon,
      geoJSON: function (data, opts) {
        const obj = {
          _opts: opts,
          _layers: [],
          addData: function (geo) {
            (geo.features || []).forEach(function (f) {
              const style = typeof opts.style === 'function' ? opts.style(f) : {};
              const layer = f.geometry.type === 'Point'
                ? (opts.pointToLayer ? opts.pointToLayer(f, [0, 0]) : new FakeMarker(style))
                : new FakePolygon(style);
              if (opts.onEachFeature) opts.onEachFeature(f, layer);
              obj._layers.push(layer);
              window.__reloaded = layer;
            });
          },
          eachLayer: function (cb) { obj._layers.forEach(cb); },
          getBounds: function () { return { isValid: () => true }; }
        };
        return obj;
      }
    };

    window.__globeRefreshes = 0;
    window.__toasts = [];
    window.__undo = 0;
    window.__saves = 0;
    window.drawColor = '#e8b86d';
    window.markerType = 'circle';
    window.t = function (key) {
      const es = {
        ctx_color: 'Color', ctx_border_color: 'Borde', ctx_fill_color: 'Relleno',
        ctx_fill_opacity: 'Opacidad del relleno', toast_color_applied: 'Color aplicado',
        toast_fill_applied: 'Relleno aplicado', toast_fill_opacity: 'Opacidad del relleno aplicada',
        ctx_weight: 'Grosor', lctx_hide_label: 'Ocultar etiqueta', lctx_show_label: 'Mostrar etiqueta'
      };
      return es[key] || key;
    };
    window.showToast = function (msg) { window.__toasts.push(msg); };
    window.pushUndo = function () { window.__undo++; };
    window.saveState = function () { window.__saves++; };
    window.stats = function () {};
    window.renderLayers = function () {};
    window.renderLegend = function () {};
    window.refreshLabelsForLayer = function () {};
    window.refreshGlobeLayers = function () { window.__globeRefreshes++; };
    window.makeMarkerIcon = function (color, type) { return { color: color, type: type }; };
    window.manaReadableColor = function (c) { return c; };
    window.manaReadableLineColor = function (c) { return c; };
    window.manaAlert = function () {};
    window._normalizeLabelStyle = function (s) { return Object.assign({ enabled: false, field: 'name' }, s || {}); };
    window.updateLabelStyle = function () {};
    window._parseArea = function () { return 0; };
    window._emojiSizeFromArea = function () { return 0; };
    window.cloneFeatureProperties = function (p) { return Object.assign({}, p); };
    window.registerGroupMeta = function (id, name, color) {
      window._manaGroupMeta[id] = { name: name, color: color, allLayers: [], attrs: {}, labelStyle: null, visible: true };
    };
    window.addLayerToGroupMeta = function (id, layer) {
      if (window._manaGroupMeta[id]) window._manaGroupMeta[id].allLayers.push(layer);
    };
    window.map = {
      on: function () {},
      off: function () {},
      fitBounds: function () {},
      setView: function () {},
      getZoom: function () { return 3; }
    };
    window.drawnItems = {
      _layers: [],
      eachLayer: function (cb) { this._layers.forEach(cb); },
      addLayer: function (l) { this._layers.push(l); },
      hasLayer: function (l) { return this._layers.indexOf(l) !== -1; },
      removeLayer: function (l) { this._layers = this._layers.filter(x => x !== l); }
    };
    window._manaGroupCounter = 0;
    window._manaGroupMeta = {};

    document.body.insertAdjacentHTML('beforeend', `
<div id="toast" role="status"></div>
<div id="map-wrap"></div><div id="drop-overlay"></div>
<div id="layer-ctx-menu" class="ctx-menu-float">
  <div id="lctx-title" class="ctx-section-label"></div>
  <div id="lctx-color-label" class="ctx-section-label" data-i18n="ctx_color">Color</div>
  <div class="ctx-color-row"></div>
  <div id="lctx-fill-row" style="display:none">
    <div id="lctx-fill-color-row" class="ctx-color-row"></div>
    <input id="lctx-fill-opacity" type="range" min="0" max="100" value="18"/>
    <span id="lctx-fill-opacity-val">18%</span>
  </div>
  <div id="lctx-marker-row" style="display:none"><div id="lctx-marker-grid"></div></div>
  <div id="lctx-weight-row"></div>
  <input id="lctx-opacity" type="range" value="100"/><span id="lctx-opacity-val">100%</span>
  <div id="lctx-categorize" style="display:none"><div id="lctx-cat-list"></div></div>
  <button id="lctx-label-toggle"><span></span></button>
</div>
<div id="ctx-menu">
  <div id="ctx-coords"></div>
  <div id="ctx-style-section">
    <div id="ctx-color-label" class="ctx-section-label" data-i18n="ctx_color">Color</div>
    <div class="ctx-color-row"></div>
    <div id="ctx-fill-row" style="display:none">
      <div id="ctx-fill-color-row" class="ctx-color-row"></div>
      <input id="ctx-fill-opacity" type="range" min="0" max="100" value="18"/>
      <span id="ctx-fill-opacity-val">18%</span>
    </div>
    <div id="ctx-marker-row" style="display:none"><div id="ctx-marker-grid"></div></div>
    <div id="ctx-weight-row"></div>
    <input id="ctx-opacity" type="range" value="100"/><span id="ctx-opacity-val">100%</span>
    <button id="ctx-style-group"></button>
    <div id="ctx-categorize-section" style="display:none"><div id="ctx-categorize-list"></div></div>
    <button id="ctx-label-toggle"><span></span></button>
    <button id="ctx-measure-polygon"></button>
    <button id="ctx-delete-layer"></button>
  </div>
</div>`);
  });

  await page.addScriptTag({ url: '/js/context-menu.js' });
  await page.addScriptTag({ url: '/js/import-export.js' });
  // Puebla los swatches reales del menú (el evento ya pasó al cargar el script).
  await page.evaluate(() => document.dispatchEvent(new Event('DOMContentLoaded')));
}

test('el menú de elemento separa relleno, borde y opacidad de relleno', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    const polygon = new L.Polygon({ color: '#ef4444', fillColor: '#0ea5e9', fillOpacity: 0.2, weight: 2, opacity: 1 });
    polygon._manaColor = '#0ea5e9';
    polygon._manaGroupId = 7;
    polygon._manaName = 'Polígono';
    ctxTargetLayer = polygon;
    _manaGroupMeta[7] = { name: 'Regiones', color: '#0ea5e9', allLayers: [polygon], attrs: {}, labelStyle: { enabled: true }, visible: true };

    updateCtxStyleSection();
    const opened = {
      fillRow: getComputedStyle(document.getElementById('ctx-fill-row')).display,
      label: document.getElementById('ctx-color-label').textContent,
      opacity: document.getElementById('ctx-fill-opacity').value,
      opacityOut: document.getElementById('ctx-fill-opacity-val').textContent,
      activeFill: (document.querySelector('#ctx-fill-color-row .ctx-swatch.active') || {}).dataset?.color || null,
      swatches: document.querySelectorAll('#ctx-fill-color-row .ctx-swatch').length
    };

    ctxSetFillColor('#10b981');
    const filled = {
      fillColor: polygon.options.fillColor,
      border: polygon.options.color,
      mana: polygon._manaColor,
      groupColor: _manaGroupMeta[7].color,
      globe: window.__globeRefreshes
    };

    ctxSetColor('#f59e0b');
    const bordered = { fillColor: polygon.options.fillColor, border: polygon.options.color, mana: polygon._manaColor };

    ctxSetFillOpacity('65');
    const fillOpacity = { value: polygon.options.fillOpacity, out: document.getElementById('ctx-fill-opacity-val').textContent };

    ctxSetOpacity('40');
    const layerOpacity = { opacity: polygon.options.opacity, fillOpacity: polygon.options.fillOpacity };

    return { opened: opened, filled: filled, bordered: bordered, fillOpacity: fillOpacity, layerOpacity: layerOpacity };
  });

  expect(r.opened.fillRow).toBe('block');
  expect(r.opened.label).toBe('Borde');
  expect(r.opened.swatches).toBeGreaterThan(0);
  expect(r.opened.activeFill.toLowerCase()).toBe('#0ea5e9');
  expect(r.opened.opacity).toBe('20');
  expect(r.opened.opacityOut).toBe('20%');

  expect(r.filled.fillColor).toBe('#10b981');
  expect(r.filled.mana).toBe('#10b981');
  expect(r.filled.border).toBe('#ef4444');
  expect(r.filled.groupColor).toBe('#10b981');
  expect(r.filled.globe).toBeGreaterThan(0);

  expect(r.bordered.border).toBe('#f59e0b');
  expect(r.bordered.fillColor).toBe('#10b981');
  expect(r.bordered.mana).toBe('#10b981');

  expect(r.fillOpacity.value).toBeCloseTo(0.65, 5);
  expect(r.fillOpacity.out).toBe('65%');
  // La opacidad de capa ya no pisa la del relleno.
  expect(r.layerOpacity.opacity).toBeCloseTo(0.4, 5);
  expect(r.layerOpacity.fillOpacity).toBeCloseTo(0.65, 5);
});

test('el menú de grupo aplica relleno solo a polígonos y sincroniza el color', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    const p1 = new L.Polygon({ color: '#ef4444', fillColor: '#0ea5e9', fillOpacity: 0.2 });
    const p2 = new L.Polygon({ color: '#111111', fillColor: '#0ea5e9', fillOpacity: 0.3 });
    const line = new L.Polyline({ color: '#10b981' });
    line._manaColor = '#10b981';
    const marker = new L.Marker({});
    marker._manaColor = '#e8b86d';
    [p1, p2].forEach((p) => { p._manaColor = '#0ea5e9'; p._manaGroupId = 9; });
    line._manaGroupId = 9;
    marker._manaGroupId = 9;
    const meta = { name: 'Regiones', color: '#0ea5e9', allLayers: [p1, p2, line, marker], attrs: {}, labelStyle: { enabled: true }, visible: true };
    _manaGroupMeta[9] = meta;

    _openLayerCtx(10, 10, 'group', 9);
    const opened = {
      fillRow: getComputedStyle(document.getElementById('lctx-fill-row')).display,
      label: document.getElementById('lctx-color-label').textContent,
      opacity: document.getElementById('lctx-fill-opacity').value
    };

    lctxSetFillColor('#6366f1');
    const filled = {
      p1: p1.options.fillColor, p2: p2.options.fillColor,
      borders: [p1.options.color, p2.options.color],
      marker: marker._manaColor, line: line._manaColor,
      groupColor: meta.color
    };

    lctxSetFillOpacity('80');
    const opacity = { p1: p1.options.fillOpacity, p2: p2.options.fillOpacity, marker: marker.options.opacity };

    lctxSetColor('#f97316');
    const bordered = { p1: p1.options.color, p2: p2.options.color, p1fill: p1.options.fillColor, marker: marker._manaColor };

    return { opened: opened, filled: filled, opacity: opacity, bordered: bordered };
  });

  expect(r.opened.fillRow).toBe('block');
  expect(r.opened.label).toBe('Borde');
  expect(r.opened.opacity).toBe('20');
  expect(r.filled.p1).toBe('#6366f1');
  expect(r.filled.p2).toBe('#6366f1');
  expect(r.filled.borders).toEqual(['#ef4444', '#111111']);
  expect(r.filled.marker).toBe('#e8b86d');
  expect(r.filled.line).toBe('#10b981');
  expect(r.filled.groupColor).toBe('#6366f1');
  expect(r.opacity.p1).toBeCloseTo(0.8, 5);
  expect(r.opacity.p2).toBeCloseTo(0.8, 5);
  expect(r.opacity.marker).toBeUndefined();
  expect(r.bordered.p1).toBe('#f97316');
  expect(r.bordered.p2).toBe('#f97316');
  expect(r.bordered.p1fill).toBe('#6366f1');
  expect(r.bordered.marker).toBe('#f97316');
});

test('el par dual aplica relleno y borde y el campo de opacidad es editable', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    const polygon = new L.Polygon({ color: '#ef4444', fillColor: '#0ea5e9', fillOpacity: 0.2 });
    polygon._manaColor = '#0ea5e9';
    polygon._manaGroupId = 11;
    polygon._manaName = 'Polígono';
    _manaGroupMeta[11] = { name: 'Regiones', color: '#0ea5e9', allLayers: [polygon], attrs: {}, labelStyle: { enabled: true }, visible: true };
    ctxTargetLayer = polygon;

    const fillRow = document.getElementById('ctx-fill-row');
    fillRow.style.display = 'block';
    fillRow.insertAdjacentHTML('beforeend',
      '<span class="ctx-op-val"><span class="ctx-op-num" id="ctx-op-num-test">20</span><span>%</span><input class="ctx-op-input" type="text" hidden></span>');
    _bindDualOpacityFields();

    ctxApplyPair('#10b981', '#065f46');
    const pair = {
      fill: polygon.options.fillColor,
      border: polygon.options.color,
      mana: polygon._manaColor,
      group: _manaGroupMeta[11].color
    };

    const wrap = fillRow.querySelector('.ctx-op-val');
    wrap.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = wrap.querySelector('.ctx-op-input');
    const edit = { visible: !input.hidden, focused: document.activeElement === input };
    input.value = '55';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const opacity = { value: polygon.options.fillOpacity, num: wrap.querySelector('.ctx-op-num').textContent };

    CUSTOM_PAIRS.length = 0;
    CUSTOM_PAIRS.push({ fill: '#123456', border: '#0b2438' });
    fillRow.insertAdjacentHTML('beforeend',
      '<div id="ctx-custom-sec" style="display:none"></div><div id="ctx-custom-row" style="display:none"></div>');
    _renderCustomPairsUI();
    const custom = {
      count: document.querySelectorAll('#ctx-custom-row .ctx-dual').length,
      display: getComputedStyle(document.getElementById('ctx-custom-row')).display
    };

    return { pair: pair, edit: edit, opacity: opacity, custom: custom };
  });

  expect(r.pair.fill).toBe('#10b981');
  expect(r.pair.border).toBe('#065f46');
  expect(r.pair.mana).toBe('#10b981');
  expect(r.pair.group).toBe('#10b981');
  expect(r.edit.visible).toBe(true);
  expect(r.edit.focused).toBe(true);
  expect(r.opacity.value).toBeCloseTo(0.55, 5);
  expect(r.opacity.num).toBe('55');
  expect(r.custom.count).toBe(1);
  expect(r.custom.display).toBe('flex');
});

test('líneas y puntos conservan un único color y ocultan el relleno', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    const line = new L.Polyline({ color: '#111111' });
    line._manaColor = '#111111';
    ctxTargetLayer = line;
    updateCtxStyleSection();
    const lineOpen = {
      fillRow: getComputedStyle(document.getElementById('ctx-fill-row')).display,
      label: document.getElementById('ctx-color-label').textContent
    };
    ctxSetColor('#22c55e');
    const lineColor = { border: line.options.color, mana: line._manaColor };

    const marker = new L.Marker({});
    marker._manaColor = '#e8b86d';
    marker._manaMarkerType = 'circle';
    ctxTargetLayer = marker;
    updateCtxStyleSection();
    const markerOpen = {
      fillRow: getComputedStyle(document.getElementById('ctx-fill-row')).display,
      label: document.getElementById('ctx-color-label').textContent
    };
    ctxSetColor('#ef4444');
    const markerColor = { mana: marker._manaColor, icon: marker.icon };

    return { lineOpen: lineOpen, lineColor: lineColor, markerOpen: markerOpen, markerColor: markerColor };
  });

  expect(r.lineOpen.fillRow).toBe('none');
  expect(r.lineOpen.label).toBe('Color');
  // En una línea el trazo es el único color.
  expect(r.lineColor.border).toBe('#22c55e');
  expect(r.lineColor.mana).toBe('#22c55e');

  expect(r.markerOpen.fillRow).toBe('none');
  expect(r.markerOpen.label).toBe('Color');
  expect(r.markerColor.mana).toBe('#ef4444');
  expect(r.markerColor.icon).toEqual({ color: '#ef4444', type: 'circle' });
});

test('exportar y reabrir conserva relleno, borde y opacidad del polígono', async ({ page }) => {
  const mapCore = fs.readFileSync(path.join(repoRoot, 'site/js/map-core.js'), 'utf8');
  const fnSource = extractFunction(mapCore, 'getEnrichedGeoJSON');

  await boot(page);

  const r = await page.evaluate((source) => {
    window.getEnrichedGeoJSON = (new Function('return (' + source + ')'))();

    const polygon = new L.Polygon({ color: '#ef4444', fillColor: '#0ea5e9', fillOpacity: 0.65, weight: 2, opacity: 1 });
    polygon._manaColor = '#0ea5e9';
    polygon._manaName = 'Polígono';
    const line = new L.Polyline({ color: '#10b981' });
    line._manaColor = '#10b981';
    line._manaName = 'Línea';
    const marker = new L.Marker({});
    marker._manaColor = '#e8b86d';
    marker._manaName = 'Punto';
    drawnItems._layers = [polygon, line, marker];

    const geo = getEnrichedGeoJSON();
    const byName = {};
    geo.features.forEach((f) => { byName[f.properties.name] = f.properties; });

    // Reabrir el GeoJSON guardado por el mismo camino que usa la app.
    const saved = { type: 'FeatureCollection', features: geo.features.filter((f) => f.properties.name === 'Polígono') };
    loadGeoJSON(saved, 'Regiones reabiertas');
    const reopened = window.__reloaded.options;

    return {
      polygon: byName['Polígono'],
      line: byName['Línea'],
      marker: byName['Punto'],
      reopened: { color: reopened.color, fillColor: reopened.fillColor, fillOpacity: reopened.fillOpacity, mana: window.__reloaded._manaColor }
    };
  }, fnSource);

  expect(r.polygon._manaColor).toBe('#0ea5e9');
  expect(r.polygon._manaBorderColor).toBe('#ef4444');
  expect(r.polygon._manaFillOpacity).toBeCloseTo(0.65, 5);

  // Líneas: un solo color de trazo, sin relleno.
  expect(r.line._manaColor).toBe('#10b981');
  expect(r.line._manaBorderColor).toBe('#10b981');

  // Puntos: color de marcador, sin borde de polígono.
  expect(r.marker._manaColor).toBe('#e8b86d');
  expect(r.marker._manaBorderColor).toBeUndefined();

  expect(r.reopened.color).toBe('#ef4444');
  expect(r.reopened.fillColor).toBe('#0ea5e9');
  expect(r.reopened.fillOpacity).toBeCloseTo(0.65, 5);
  expect(r.reopened.mana).toBe('#0ea5e9');
});

test('los dos editores y el i18n incluyen los controles de relleno', () => {
  for (const file of ['site/map/index.html', 'site/en/index.html']) {
    const html = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    for (const id of ['ctx-fill-row', 'ctx-dual-row', 'ctx-fill-opacity', 'ctx-fill-opacity-val',
      'ctx-custom-row', 'ctx-mini-ring', 'ctx-fill-name',
      'lctx-fill-row', 'lctx-dual-row', 'lctx-fill-opacity', 'lctx-fill-opacity-val',
      'lctx-custom-row', 'lctx-mini-ring', 'lctx-fill-name']) {
      expect(html).toContain('id="' + id + '"');
    }
    expect(html).toContain('ctxSetFillOpacity(this.value)');
    expect(html).toContain('lctxSetFillOpacity(this.value)');
  }

  const i18n = fs.readFileSync(path.join(repoRoot, 'site/js/i18n.js'), 'utf8');
  const enStart = i18n.indexOf('\n  en: {');
  expect(enStart).toBeGreaterThan(-1);
  const es = i18n.slice(0, enStart);
  const en = i18n.slice(enStart);
  for (const key of ['ctx_border_color', 'ctx_fill_color', 'ctx_fill_opacity', 'ctx_fill_border',
    'ctx_custom_colors', 'ctx_custom_add', 'ctx_apply_pair', 'toast_fill_applied', 'toast_fill_opacity']) {
    expect(es).toContain(key + ':');
    expect(en).toContain(key + ':');
  }
});
