const { test, expect } = require('@playwright/test');
const path = require('path');

// Regresión: al categorizar una capa de puntos recién importada (p. ej. un
// Shapefile), los colores deben verse al instante. Los puntos se pintan en la
// capa GL del vector-renderer; si no se re-sincroniza tras aplicar la paleta,
// había que hacer zoom para que el color se actualizara.

const FIXTURE = path.resolve(__dirname, '..', 'fixtures', 'categorize-points.zip');

test.setTimeout(120000);
test.use({ serviceWorkers: 'block' });

test('categorizar un shapefile de puntos recolorea al instante', async ({ page }) => {
  await page.goto('/map/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () =>
      typeof map !== 'undefined' &&
      typeof loadGeoJSON === 'function' &&
      typeof _initCat === 'function' &&
      typeof _getActiveGLMap === 'function' &&
      !!_getActiveGLMap(),
    null,
    { timeout: 60000 }
  );
  // En headless el bootstrap del vector-renderer puede perder la carrera con
  // el estilo del basemap; forzamos su inicialización para que la capa GL
  // exista antes de importar.
  await page.waitForFunction(() => typeof window.syncVectorRenderer === 'function', null, { timeout: 20000 });
  let glReady = false;
  for (let i = 0; i < 24 && !glReady; i++) {
    glReady = await page.evaluate(() => {
      try { window.syncVectorRenderer(); } catch (e) {}
      const gl = _getActiveGLMap();
      return !!(gl && gl.getSource && gl.getSource('mana-dp'));
    });
    if (!glReady) await page.waitForTimeout(250);
  }
  expect(glReady).toBe(true);
  await page.waitForTimeout(500);

  await page.setInputFiles('#file-import', FIXTURE);
  await page.waitForFunction(
    () => {
      for (const id in _manaGroupMeta) {
        const m = _manaGroupMeta[id];
        if (!m || !m.attrs) continue;
        const key = Object.keys(m.attrs).find((k) => k.toLowerCase() === 'category');
        if (key && m.attrs[key].values.size === 2) return true;
      }
      return false;
    },
    null,
    { timeout: 20000 }
  );

  const group = await page.evaluate(() => {
    let found = null;
    for (const id in _manaGroupMeta) {
      const m = _manaGroupMeta[id];
      if (!m || !m.attrs) continue;
      const key = Object.keys(m.attrs).find((k) => k.toLowerCase() === 'category');
      if (key && m.attrs[key].values.size === 2) found = { id, field: key };
    }
    return found;
  });
  expect(group).not.toBeNull();

  await page.waitForFunction(
    () => {
      const gl = _getActiveGLMap();
      if (!gl || !gl.querySourceFeatures) return false;
      return gl.querySourceFeatures('mana-dp').some((f) => f.properties && f.properties.name === 'Alpha');
    },
    null,
    { timeout: 8000 }
  );

  // Abre el menú real de capa (mismo código que el botón de estilo).
  await page.evaluate((gid) => {
    const row = document.querySelector('.layer-group[data-gid="' + gid + '"]');
    const header = row && row.querySelector('.layer-group-header');
    const r = header ? header.getBoundingClientRect() : { left: 100, top: 100 };
    showLayerCtx({ preventDefault() {}, stopPropagation() {}, clientX: r.left + 12, clientY: r.top + 12 }, 'group', gid);
  }, group.id);
  await expect(page.locator('#lctx-cat-list .ctx-cat-item').first()).toBeVisible();
  await page.locator('#lctx-cat-list .ctx-cat-item').filter({ hasText: group.field }).first().click();

  await page.waitForFunction(
    () => {
      const gl = _getActiveGLMap();
      if (!gl || !gl.querySourceFeatures) return false;
      const byName = {};
      gl.querySourceFeatures('mana-dp').forEach((f) => {
        const n = f.properties && f.properties.name;
        if (n) byName[n] = f.properties.color;
      });
      return !!(byName.Alpha && byName.Beta && byName.Alpha !== byName.Beta);
    },
    null,
    { timeout: 8000 }
  );

  const result = await page.evaluate((gid) => {
    const meta = _manaGroupMeta[gid];
    const gl = _getActiveGLMap();
    const byName = {};
    gl.querySourceFeatures('mana-dp').forEach((f) => {
      const n = f.properties && f.properties.name;
      if (n) byName[n] = f.properties.color;
    });
    return { colorMap: meta.categorization && meta.categorization.colorMap, byName };
  }, group.id);

  expect(result.colorMap).toBeTruthy();
  expect(new Set(Object.values(result.colorMap)).size).toBeGreaterThan(1);
  expect(result.byName.Alpha).toBe(result.colorMap.A);
  expect(result.byName.Gamma).toBe(result.colorMap.A);
  expect(result.byName.Beta).toBe(result.colorMap.B);
  expect(result.byName.Alpha).not.toBe(result.byName.Beta);
});
