const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// Regresión de BACKLOG «Elegir el tipo de geometría al crear una capa vacía»:
// «Nueva capa» pregunta puntos/líneas/polígonos con cancelación explícita, la
// elección llega a `createNewLayer(name, geometryType)`, el panel muestra tipo
// e icono, y dibujar una geometría incompatible no se hace en silencio: se usa
// o se crea una capa compatible y se avisa con un toast.
//
// Todo corre con dobles en /404.html: no toca Firestore ni CDN.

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

  // Traducciones reales: el diálogo debe hablar ES/EN como el resto del editor.
  const hasI18n = await page.evaluate(() => typeof I18N !== 'undefined');
  if (!hasI18n) await page.addScriptTag({ url: '/js/i18n.js' });

  await page.evaluate(() => {
    LANG = 'es';
    window.__created = [];
    window.__toasts = [];
    window.createNewLayer = function (name, type) {
      window.__created.push({ name: name, type: type || null });
      return 90 + window.__created.length;
    };
    window.showToast = function (msg) { window.__toasts.push(msg); };
  });

  await page.addScriptTag({ url: '/js/layer-create.js' });
}

test('el diálogo ofrece puntos, líneas y polígonos y crea la capa elegida', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    openNewLayerDialog();
    const modal = document.getElementById('layer-geometry-modal');
    const create = modal.querySelector('[data-action="create"]');
    const opened = {
      visible: modal.classList.contains('open'),
      role: modal.getAttribute('role'),
      title: modal.querySelector('.layer-geometry-title').textContent,
      choices: Array.from(modal.querySelectorAll('[data-geometry]')).map((b) => ({
        type: b.getAttribute('data-geometry'),
        label: b.querySelector('.layer-geometry-label').textContent,
        checked: b.getAttribute('aria-checked')
      })),
      createDisabled: create.disabled,
      focused: document.activeElement === modal.querySelector('[data-geometry="point"]')
    };

    selectLayerGeometry('polygon');
    const selected = {
      polygon: modal.querySelector('[data-geometry="polygon"]').getAttribute('aria-checked'),
      point: modal.querySelector('[data-geometry="point"]').getAttribute('aria-checked'),
      createDisabled: create.disabled
    };

    create.click();
    const after = {
      open: modal.classList.contains('open'),
      created: window.__created
    };
    return { opened, selected, after };
  });

  expect(r.opened.visible).toBe(true);
  expect(r.opened.role).toBe('dialog');
  expect(r.opened.title).toBe('Nueva capa');
  expect(r.opened.choices.map((c) => c.label)).toEqual(['Puntos', 'Líneas', 'Polígonos']);
  expect(r.opened.choices.every((c) => c.checked === 'false')).toBe(true);
  expect(r.opened.createDisabled).toBe(true);
  expect(r.opened.focused).toBe(true);

  expect(r.selected.polygon).toBe('true');
  expect(r.selected.point).toBe('false');
  expect(r.selected.createDisabled).toBe(false);
  expect(r.after.open).toBe(false);
  expect(r.after.created).toEqual([{ name: null, type: 'polygon' }]);
});

test('cancelar, Escape y clic en el fondo cierran sin crear ninguna capa', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    const modal = () => document.getElementById('layer-geometry-modal');

    openNewLayerDialog();
    selectLayerGeometry('line');
    modal().querySelector('[data-action="cancel"]').click();
    const cancel = { open: modal().classList.contains('open'), created: window.__created.slice() };

    openNewLayerDialog();
    selectLayerGeometry('point');
    modal().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const escape = { open: modal().classList.contains('open'), created: window.__created.slice() };

    openNewLayerDialog();
    selectLayerGeometry('polygon');
    modal().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const backdrop = { open: modal().classList.contains('open'), created: window.__created.slice() };

    return { cancel, escape, backdrop };
  });

  expect(r.cancel).toEqual({ open: false, created: [] });
  expect(r.escape).toEqual({ open: false, created: [] });
  expect(r.backdrop).toEqual({ open: false, created: [] });
});

test('el teclado mueve la selección y Enter crea la capa', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    openNewLayerDialog();
    const modal = document.getElementById('layer-geometry-modal');
    const point = modal.querySelector('[data-geometry="point"]');
    point.focus();
    point.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const afterRight = {
      selected: getSelectedLayerGeometry(),
      checked: modal.querySelector('[data-geometry="line"]').getAttribute('aria-checked'),
      focused: document.activeElement === modal.querySelector('[data-geometry="line"]')
    };
    modal.querySelector('[data-geometry="line"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    const afterHome = getSelectedLayerGeometry();
    modal.querySelector('[data-geometry="point"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    return { afterRight, afterHome, created: window.__created };
  });

  expect(r.afterRight.selected).toBe('line');
  expect(r.afterRight.checked).toBe('true');
  expect(r.afterRight.focused).toBe(true);
  expect(r.afterHome).toBe('point');
  expect(r.created).toEqual([{ name: null, type: 'point' }]);
});

test('el diálogo se traduce al inglés en cada apertura', async ({ page }) => {
  await boot(page);

  const r = await page.evaluate(() => {
    openNewLayerDialog();
    const modal = document.getElementById('layer-geometry-modal');
    const es = {
      title: modal.querySelector('.layer-geometry-title').textContent,
      labels: Array.from(modal.querySelectorAll('.layer-geometry-label')).map((n) => n.textContent)
    };
    closeNewLayerDialog();

    LANG = 'en';
    openNewLayerDialog();
    const en = {
      title: modal.querySelector('.layer-geometry-title').textContent,
      sub: modal.querySelector('.layer-geometry-sub').textContent,
      labels: Array.from(modal.querySelectorAll('.layer-geometry-label')).map((n) => n.textContent),
      cancel: modal.querySelector('[data-action="cancel"]').textContent,
      create: modal.querySelector('[data-action="create"]').textContent
    };
    return { es, en };
  });

  expect(r.es.title).toBe('Nueva capa');
  expect(r.es.labels).toEqual(['Puntos', 'Líneas', 'Polígonos']);
  expect(r.en.title).toBe('New layer');
  expect(r.en.sub).toContain('Choose what');
  expect(r.en.labels).toEqual(['Points', 'Lines', 'Polygons']);
  expect(r.en.cancel).toBe('Cancel');
  expect(r.en.create).toBe('Create layer');
});

test('dibujar en una capa incompatible avisa y usa o crea una capa del tipo correcto', async ({ page }) => {
  const mapCore = fs.readFileSync(path.join(repoRoot, 'site/js/map-core.js'), 'utf8');
  const parts = {
    label: extractFunction(mapCore, '_geometryTypeLabel'),
    notify: extractFunction(mapCore, '_notifyGeometryMismatch'),
    getOrCreate: extractFunction(mapCore, 'getOrCreateActiveGroup')
  };

  await boot(page);

  const r = await page.evaluate((source) => {
    LANG = 'es';
    window._geometryTypeLabel = (new Function('return (' + source.label + ')'))();
    window._notifyGeometryMismatch = (new Function('return (' + source.notify + ')'))();
    window.getOrCreateActiveGroup = (new Function('return (' + source.getOrCreate + ')'))();
    window.__creates = [];
    window.__renders = 0;
    window.renderLayers = function () { window.__renders++; };
    window.createNewLayer = function (name, type) {
      window.__creates.push({ name: name, type: type });
      return 99;
    };
    window._manaGroupMeta = {};
    window._groupOrder = [];
    window._activeGroupId = null;
    window.__toasts = [];

    // 1) Capa activa de puntos + grupo de polígonos compatible → lo reutiliza.
    _manaGroupMeta[1] = { name: 'Puntos', geometryType: 'point', filter: [] };
    _manaGroupMeta[2] = { name: 'Áreas', geometryType: 'polygon', filter: [] };
    _groupOrder = [1, 2];
    _activeGroupId = 1;
    const reused = getOrCreateActiveGroup('polygon');
    const reusedToast = window.__toasts.slice();
    const reusedState = { active: _activeGroupId, renders: window.__renders, creates: window.__creates.slice() };

    // 2) Sin grupo compatible → crea uno nuevo del tipo pedido.
    window.__toasts = [];
    _manaGroupMeta[3] = { name: 'Líneas', geometryType: 'line', filter: [] };
    _groupOrder = [1, 3];
    _activeGroupId = 1;
    const created = getOrCreateActiveGroup('polygon');
    const createdToast = window.__toasts.slice();

    // 3) Capa sin tipo: la adopta sin avisar ni crear nada.
    window.__toasts = [];
    _manaGroupMeta[4] = { name: 'Sin tipo', geometryType: null, filter: [] };
    _groupOrder = [4];
    _activeGroupId = 4;
    const untyped = getOrCreateActiveGroup('point');
    const untypedToast = window.__toasts.slice();

    return { reused, reusedToast, reusedState, created, createdToast, untyped, untypedToast };
  }, parts);

  expect(r.reused).toBe(2);
  expect(r.reusedState.active).toBe(2);
  expect(r.reusedState.renders).toBe(1);
  expect(r.reusedState.creates).toEqual([]);
  expect(r.reusedToast.join(' ')).toContain('La capa activa es de Puntos');
  expect(r.reusedToast.join(' ')).toContain('Áreas');
  expect(r.reusedToast.join(' ')).toContain('Polígonos');

  expect(r.created).toBe(99);
  expect(r.createdToast.join(' ')).toContain('se ha creado una capa nueva de Polígonos');

  expect(r.untyped).toBe(4);
  expect(r.untypedToast).toEqual([]);
});

test('los dos editores, el panel, el i18n y el service worker incluyen el flujo', () => {
  const esEditor = fs.readFileSync(path.join(repoRoot, 'site/map/index.html'), 'utf8');
  const enEditor = fs.readFileSync(path.join(repoRoot, 'site/en/index.html'), 'utf8');
  const mapCore = fs.readFileSync(path.join(repoRoot, 'site/js/map-core.js'), 'utf8');
  const i18n = fs.readFileSync(path.join(repoRoot, 'site/js/i18n.js'), 'utf8');
  const sw = fs.readFileSync(path.join(repoRoot, 'site/sw.js'), 'utf8');
  const css = fs.readFileSync(path.join(repoRoot, 'site/css/main.css'), 'utf8');
  const enStart = i18n.indexOf('\n  en: {');
  const es = i18n.slice(0, enStart);
  const en = i18n.slice(enStart);

  expect(esEditor).toContain('/js/layer-create.js');
  expect(enEditor).toContain('/js/layer-create.js');
  expect(sw).toContain('/js/layer-create.js');
  expect(mapCore).toContain('onclick="openNewLayerDialog()"');
  expect(mapCore).toContain('function createNewLayer(name, geometryType)');
  expect(mapCore).toContain('_geometryTypeLabel(meta.geometryType)');
  expect(css).toContain('.layer-geometry-choice');

  const keys = [
    'layer_geometry_title', 'layer_geometry_sub', 'layer_geometry_aria',
    'layer_geometry_point', 'layer_geometry_line', 'layer_geometry_polygon',
    'layer_geometry_create', 'layer_geometry_cancel',
    'layer_geometry_switch_existing', 'layer_geometry_switch_new'
  ];
  keys.forEach((key) => {
    expect(es).toContain(key + ':');
    expect(en).toContain(key + ':');
  });
});
