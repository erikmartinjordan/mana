const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// Regresión de BACKLOG «Renombrar una capa con doble clic»: el título del grupo
// se edita inline (doble clic / F2 / Enter), Enter o blur confirman, Escape
// cancela, un nombre vacío no se aplica y el cambio se propaga a
// `_manaGroupMeta`, al `_manaGroupName` de todas las features (de ahí al
// GeoJSON exportado), a las etiquetas y al panel sin activar ni plegar la capa.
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
      toGeoJSON() {
        return { type: 'Feature', properties: {}, geometry: { type: this.geometryType, coordinates: [] } };
      }
    }
    class FakePolygon extends FakeLayer {}
    class FakeMarker extends FakeLayer { constructor(o) { super(o); this.geometryType = 'Point'; } }

    window.L = { Marker: FakeMarker, Polygon: FakePolygon };

    window.__undo = 0;
    window.__saves = 0;
    window.__toasts = [];
    window.__renders = 0;
    window.__labelRefreshes = 0;
    window.__activeCalls = [];
    window.markerType = 'circle';
    window._manaGroupMeta = {};
    window.drawnItems = {
      _layers: [],
      eachLayer: function (cb) { this._layers.forEach(cb); },
      hasLayer: function (l) { return this._layers.indexOf(l) !== -1; }
    };
    window.t = function (key, params) {
      const es = {
        toast_renamed: 'Renombrado',
        layer_rename_hint: 'Doble clic o F2 para renombrar',
        layer_rename_aria: 'Renombrar capa: {name}',
        layer_rename_input: 'Renombrar capa'
      };
      let value = es[key] || key;
      if (params) Object.keys(params).forEach((k) => { value = value.replace('{' + k + '}', params[k]); });
      return value;
    };
    window.esc = function (s) { return String(s).replace(/</g, '&lt;').replace(/"/g, '&quot;'); };
    window.showToast = function (msg) { window.__toasts.push(msg); };
    window.pushUndo = function () { window.__undo++; };
    window.saveState = function () { window.__saves++; };
    window.refreshLabelsForLayer = function () { window.__labelRefreshes++; };
    window.renderLayers = function () { window.__renders++; };
    window.setActiveGroup = function (gid) { window.__activeCalls.push(gid); };

    document.body.insertAdjacentHTML('beforeend', '<div id="layer-list"></div>');
  });

  await page.addScriptTag({ url: '/js/layer-rename.js' });
}

async function mountGroup(page, name) {
  await page.evaluate((groupName) => {
    const polygon = new L.Polygon({ color: '#0ea5e9' });
    polygon._manaGroupId = 5;
    polygon._manaGroupName = groupName;
    polygon._manaName = 'Polígono';
    const marker = new L.Marker({});
    marker._manaGroupId = 5;
    marker._manaGroupName = groupName;
    marker._manaName = 'Punto';
    marker._manaColor = '#e8b86d';

    _manaGroupMeta[5] = {
      name: groupName,
      color: '#0ea5e9',
      allLayers: [polygon, marker],
      attrs: {},
      labelStyle: { enabled: true },
      visible: true
    };
    drawnItems._layers = [polygon, marker];
    _activeGroupId = 5;
    _groupOrder = [5];

    document.getElementById('layer-list').innerHTML =
      '<div class="layer-group active-layer" data-gid="5">' +
        '<div class="layer-group-header" onclick="onGroupHeaderClick(event, 5)">' +
          '<span class="layer-name" role="button" tabindex="0">' + groupName + '</span>' +
          '<span class="group-chevron"></span>' +
        '</div>' +
      '</div>' +
      '<button id="elsewhere" type="button">Otra acción</button>';
  }, name);
}

test('renameGroup valida, propaga el nombre y respeta el orden y la capa activa', async ({ page }) => {
  await boot(page);
  await mountGroup(page, 'Capa uno');

  const result = await page.evaluate(() => {
    const before = {
      active: _activeGroupId,
      order: _groupOrder.slice()
    };
    const ok = renameGroup(5, '  Regiones   del   sur  ');
    const after = {
      active: _activeGroupId,
      order: _groupOrder.slice(),
      meta: _manaGroupMeta[5].name,
      layers: _manaGroupMeta[5].allLayers.map((l) => l._manaGroupName)
    };

    const empty = renameGroup(5, '   ');
    const emptyState = {
      ok: empty,
      name: _manaGroupMeta[5].name,
      undo: window.__undo
    };

    const unchanged = renameGroup(5, 'Regiones del sur');
    const unchangedState = { ok: unchanged, undo: window.__undo };

    renameGroup(5, 'x'.repeat(100));
    const capped = _manaGroupMeta[5].name;

    return {
      ok, before, after, emptyState, unchangedState, capped,
      undo: window.__undo,
      saves: window.__saves,
      renders: window.__renders,
      labels: window.__labelRefreshes,
      toasts: window.__toasts.slice()
    };
  });

  expect(result.ok).toBe(true);
  expect(result.after.meta).toBe('Regiones del sur');
  expect(result.after.layers).toEqual(['Regiones del sur', 'Regiones del sur']);
  // El orden y la selección activa no cambian.
  expect(result.after.active).toBe(result.before.active);
  expect(result.after.order).toEqual(result.before.order);
  // Empieza vacío (capa azul, panel) y se sincroniza con undo/save/toast.
  expect(result.undo).toBe(2);
  expect(result.saves).toBe(2);
  expect(result.renders).toBe(2);
  expect(result.labels).toBe(2);
  expect(result.toasts).toEqual(['Renombrado', 'Renombrado']);
  expect(result.emptyState.ok).toBe(false);
  expect(result.emptyState.name).toBe('Regiones del sur');
  expect(result.emptyState.undo).toBe(1);
  expect(result.unchangedState.ok).toBe(false);
  expect(result.unchangedState.undo).toBe(1);
  // Longitud razonable.
  expect(result.capped.length).toBe(64);
});

test('doble clic abre el editor sin activar la capa y Enter lo aplica al GeoJSON', async ({ page }) => {
  await boot(page);

  const mapCore = fs.readFileSync(path.join(repoRoot, 'site/js/map-core.js'), 'utf8');
  const enrichedSource = extractFunction(mapCore, 'getEnrichedGeoJSON');
  await page.evaluate((source) => {
    window.getEnrichedGeoJSON = (new Function('return (' + source + ')'))();
    window._normalizeLabelStyle = function (s) { return Object.assign({ enabled: false, field: 'name' }, s || {}); };
  }, enrichedSource);

  await mountGroup(page, 'Capa uno');

  const name = page.locator('.layer-group-header .layer-name');
  await name.dblclick();

  const input = page.locator('.layer-name-input');
  await expect(input).toBeVisible();
  const opened = await input.evaluate((el) => ({
    value: el.value,
    focused: document.activeElement === el,
    start: el.selectionStart,
    end: el.selectionEnd
  }));
  expect(opened.value).toBe('Capa uno');
  expect(opened.focused).toBe(true);
  expect(opened.start).toBe(0);
  expect(opened.end).toBe('Capa uno'.length);

  // El doble clic no activa ni pliega la capa (el temporizador del clic simple
  // se cancela al abrir el editor).
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__activeCalls)).toEqual([]);

  await input.fill('Regiones del sur');
  await input.press('Enter');

  await expect(page.locator('.layer-name-input')).toHaveCount(0);
  const applied = await page.evaluate(() => ({
    meta: _manaGroupMeta[5].name,
    layers: _manaGroupMeta[5].allLayers.map((l) => l._manaGroupName),
    undo: window.__undo,
    saves: window.__saves,
    active: _activeGroupId,
    activeCalls: window.__activeCalls,
    geo: getEnrichedGeoJSON().features.map((f) => f.properties._manaGroupName)
  }));
  expect(applied.meta).toBe('Regiones del sur');
  expect(applied.layers).toEqual(['Regiones del sur', 'Regiones del sur']);
  expect(applied.undo).toBe(1);
  expect(applied.saves).toBe(1);
  expect(applied.active).toBe(5);
  expect(applied.activeCalls).toEqual([]);
  // El nombre nuevo viaja al GeoJSON exportado por feature.
  expect(applied.geo).toEqual(['Regiones del sur', 'Regiones del sur']);
});

test('Escape cancela, blur confirma y un nombre vacío no se aplica', async ({ page }) => {
  await boot(page);
  await mountGroup(page, 'Capa uno');

  // Escape: restaura el texto anterior y no toca el estado.
  await page.locator('.layer-group-header .layer-name').dblclick();
  await page.locator('.layer-name-input').fill('No se aplica');
  await page.locator('.layer-name-input').press('Escape');
  const cancelled = await page.evaluate(() => ({
    name: _manaGroupMeta[5].name,
    text: document.querySelector('.layer-name').textContent,
    undo: window.__undo,
    inputs: document.querySelectorAll('.layer-name-input').length
  }));
  expect(cancelled).toEqual({ name: 'Capa uno', text: 'Capa uno', undo: 0, inputs: 0 });

  // Blur: confirma el nombre escrito.
  await page.locator('.layer-group-header .layer-name').dblclick();
  await page.locator('.layer-name-input').fill('Capa confirmada');
  await page.locator('#elsewhere').click();
  const committed = await page.evaluate(() => ({
    name: _manaGroupMeta[5].name,
    layers: _manaGroupMeta[5].allLayers.map((l) => l._manaGroupName),
    undo: window.__undo,
    inputs: document.querySelectorAll('.layer-name-input').length
  }));
  expect(committed.name).toBe('Capa confirmada');
  expect(committed.layers).toEqual(['Capa confirmada', 'Capa confirmada']);
  expect(committed.undo).toBe(1);
  expect(committed.inputs).toBe(0);

  // Vacío: no se aplica ni deja el input abierto.
  await page.locator('.layer-group-header .layer-name').dblclick();
  await page.locator('.layer-name-input').fill('   ');
  await page.locator('.layer-name-input').press('Enter');
  const empty = await page.evaluate(() => ({
    name: _manaGroupMeta[5].name,
    text: document.querySelector('.layer-name').textContent,
    undo: window.__undo,
    inputs: document.querySelectorAll('.layer-name-input').length
  }));
  expect(empty).toEqual({ name: 'Capa confirmada', text: 'Capa confirmada', undo: 1, inputs: 0 });
});

test('el nombre se puede editar con F2/Enter y ambos editores cargan el módulo', async ({ page }) => {
  await boot(page);
  await mountGroup(page, 'Capa uno');

  const name = page.locator('.layer-group-header .layer-name');
  await name.focus();
  await name.press('F2');
  await expect(page.locator('.layer-name-input')).toBeVisible();
  await page.locator('.layer-name-input').press('Escape');

  await name.focus();
  await name.press('Enter');
  await expect(page.locator('.layer-name-input')).toBeVisible();
  await page.locator('.layer-name-input').press('Escape');

  // Integración estática de los dos editores y del i18n.
  for (const file of ['site/map/index.html', 'site/en/index.html']) {
    const html = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    expect(html).toContain('/js/layer-rename.js?v=20261204');
    expect(html.indexOf('/js/layer-rename.js')).toBeLessThan(html.indexOf('/js/map-core.js'));
  }

  const mapCore = fs.readFileSync(path.join(repoRoot, 'site/js/map-core.js'), 'utf8');
  expect(mapCore).toContain('onclick="onGroupHeaderClick(event,\' + gid + \')"');
  expect(mapCore).toContain('role="button" tabindex="0"');

  const i18n = fs.readFileSync(path.join(repoRoot, 'site/js/i18n.js'), 'utf8');
  const enStart = i18n.indexOf('\n  en: {');
  expect(enStart).toBeGreaterThan(-1);
  const es = i18n.slice(0, enStart);
  const en = i18n.slice(enStart);
  for (const key of ['layer_rename_hint', 'layer_rename_aria', 'layer_rename_input']) {
    expect(es).toContain(key + ':');
    expect(en).toContain(key + ':');
  }
});
