const { test, expect } = require('@playwright/test');

// Regresión de rendimiento del estudio PDF con mapas densos (BACKLOG «Mapas
// grandes»): la apertura debe pintar una vista previa muestreada en menos de
// un segundo y las cinco miniaturas se componen con geometría reducida, sin
// bloquear la interfaz con seis renders completos del mapa. La descarga sigue
// usando la geometría completa (no se prueba aquí porque depende del raster).

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

function denseGeo(layers, pointsPerLayer) {
  const features = [];
  let n = 0;
  for (let layer = 0; layer < layers; layer++) {
    const coordinates = [];
    for (let i = 0; i < pointsPerLayer; i++) {
      const lon = -170 + ((n * 7.13) % 340);
      const lat = -55 + ((n * 3.71) % 125);
      coordinates.push([Number(lon.toFixed(3)), Number(lat.toFixed(3))]);
      n++;
    }
    features.push({
      type: 'Feature',
      properties: {
        _manaName: 'Capa ' + layer,
        _manaColor: '#7fb3d5',
        _manaGroupName: 'Red de prueba',
        _manaGroupId: 'red-prueba',
        Dato: 'Antena ' + layer,
        Valor: layer,
      },
      geometry: { type: 'MultiPoint', coordinates },
    });
  }
  return { type: 'FeatureCollection', features };
}

const SMALL_GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { _manaName: 'Europa', _manaColor: '#7fb3d5', Superficie: 42, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'África', _manaColor: '#f0a868', Superficie: 31, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Asia', _manaColor: '#c98474', Superficie: 27, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[45, -5], [140, -5], [140, 55], [45, 55], [45, -5]]] },
    },
  ],
};

async function bootPdfModal(page, geo) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(
    ({ geo }) => {
      window.trackEvent = () => {};
      window.LANG = 'es';
      window.getProjectName = () => 'Mapa de prueba';
      // Doble de Leaflet: «Vista actual» necesita bounds reales.
      window.map = {
        getBounds: () => ({
          getWest: () => -12,
          getEast: () => 34,
          getSouth: () => 34,
          getNorth: () => 60,
        }),
      };
      window.getEnrichedGeoJSON = () => geo;
    },
    { geo }
  );
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

function readDebug(page) {
  return page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
}

test('dense map opens with a fast sampled preview and simplified thumbnails', async ({ page }) => {
  const geo = denseGeo(120, 100); // 12.000 puntos
  await bootPdfModal(page, geo);

  const first = await readDebug(page);
  expect(first.mode).toBe('progressive');
  expect(first.cost.points).toBe(12_000);
  expect(first.previewCost.points).toBeLessThanOrEqual(6_000);
  // El criterio de producto es <1 s en un portátil; en CI se deja margen.
  expect(first.firstPaintMs).toBeLessThan(1_500);

  // El detalle llega después, una sola vez, y sustituye la vista previa.
  await expect.poll(async () => (await readDebug(page)).detailRendered, { timeout: 15_000 }).toBe(true);
  const detailed = await readDebug(page);
  expect(detailed.detailCost.points).toBe(12_000);
  expect(detailed.detailBytes).toBeGreaterThan(detailed.fastBytes);
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1);

  // Las cinco miniaturas usan como máximo 1.200 puntos (más el mínimo de un
  // punto por capa para no perder ninguna) y pesan menos que el SVG de detalle.
  await expect.poll(async () => ((await readDebug(page)).thumbs || []).length, { timeout: 15_000 }).toBe(5);
  const withThumbs = await readDebug(page);
  for (const thumb of withThumbs.thumbs) {
    expect(thumb.cost.points).toBeLessThanOrEqual(1_200 + geo.features.length);
    expect(thumb.bytes).toBeLessThan(withThumbs.detailBytes);
  }

  // El selector de región también se dibuja muestreado.
  await page.locator('[data-frame="region"]').click();
  await expect(page.locator('#pdfx-picker-canvas svg')).toHaveCount(1);
  const withPicker = await readDebug(page);
  expect(withPicker.pickerCost.points).toBeLessThanOrEqual(12_000);
});

test('light maps render the full preview in one pass', async ({ page }) => {
  await bootPdfModal(page, SMALL_GEO);

  const debug = await readDebug(page);
  expect(debug.mode).toBe('direct');
  expect(debug.previewCost.total).toBe(debug.cost.total);
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1);
});

test('dense map downloads a real PDF while the interface stays responsive', async ({ page }) => {
  await bootPdfModal(page, denseGeo(120, 100));
  await expect.poll(async () => (await readDebug(page)).detailRendered, { timeout: 15_000 }).toBe(true);

  // El JPEG se codifica con `toBlob`: si la exportación volviera a usar
  // `toDataURL`, el PDF no se generaría. Así la regresión cubre el camino
  // asíncrono además del nombre y el tamaño del archivo.
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toDataURL = function () {
      throw new Error('toDataURL no debe usarse en la exportación');
    };
  });

  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
  await page.locator('#pdfx-download').click();

  // Mientras se compone el PDF la interfaz sigue pintando: el estado informa
  // del progreso y el botón queda deshabilitado para no duplicar descargas.
  await expect(page.locator('#pdfx-status')).toContainText(/Preparando|Construyendo/);
  await expect(page.locator('#pdfx-download')).toBeDisabled();

  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const file = await download.path();
  expect(file).toBeTruthy();
  expect(require('fs').statSync(file).size).toBeGreaterThan(1_000);

  // El modal se cierra solo y queda listo para la siguiente apertura.
  await expect(page.locator('#pdfx-modal')).toBeHidden({ timeout: 10_000 });
});

async function measureReal(page, throttle) {
  const fs = require('fs');
  const path = require('path');
  const body = fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'maps', 'antenas-moviles-espana.geojson'), 'utf8');
  await page.route(EXTERNAL, (r) => r.abort());
  const cdp = await page.context().newCDPSession(page);
  if (throttle) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/__antenas.geojson', (r) => r.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(async () => {
    window.trackEvent = () => {};
    window.LANG = 'es';
    window.getProjectName = () => 'Antenas';
    window.map = { getBounds: () => ({ getWest: () => -10, getEast: () => 5, getSouth: () => 35, getNorth: () => 44 }) };
    const geo = await (await fetch('/__antenas.geojson')).json();
    window.getEnrichedGeoJSON = () => geo;
  });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => {
    window.__long = [];
    try {
      new PerformanceObserver((list) => list.getEntries().forEach((e) => window.__long.push({ s: Math.round(e.startTime), d: Math.round(e.duration) }))).observe({ entryTypes: ['longtask'] });
    } catch (e) {}
  });
  const t1 = Date.now();
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 30000 });
  const visibleMs = await page.evaluate(() => new Promise((resolve) => {
    const img = document.querySelector('#pdfx-preview img');
    const s = performance.now();
    const done = () => requestAnimationFrame(() => resolve({ waitMs: performance.now() - s, natural: img.naturalWidth }));
    if (img.complete && img.naturalWidth) return done();
    img.addEventListener('load', done, { once: true });
    setTimeout(done, 8000);
  }));
  console.log('throttle', throttle, 'open+img', Date.now() - t1, JSON.stringify(visibleMs));
  console.log('longtasks', JSON.stringify(await page.evaluate(() => window.__long)));
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)))).detailRendered, { timeout: 60000 }).toBe(true);
  const dbg = await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  console.log('debug', JSON.stringify({ firstPaintMs: dbg.firstPaintMs, previewCost: dbg.previewCost, fastBytes: dbg.fastBytes, detailCost: dbg.detailCost, detailBytes: dbg.detailBytes }));
  await page.evaluate(() => {
    window.__lag = { max: 0, last: performance.now(), n: 0 };
    window.__lagTimer = setInterval(() => {
      const now = performance.now();
      const d = now - window.__lag.last;
      if (d > window.__lag.max) window.__lag.max = d;
      window.__lag.last = now;
      window.__lag.n++;
    }, 50);
  });
  const dl = page.waitForEvent('download', { timeout: 90000 });
  const t2 = Date.now();
  await page.locator('#pdfx-download').click();
  const d = await dl;
  console.log('download ms', Date.now() - t2, d.suggestedFilename());
  console.log('lag', JSON.stringify(await page.evaluate(() => { clearInterval(window.__lagTimer); return { max: Math.round(window.__lag.max), n: window.__lag.n }; })));
  console.log('build', JSON.stringify(await page.evaluate(() => { const d = window.ManaPdfExport._debug.last; return { buildMs: d.buildMs, buildBytes: d.buildBytes, rasterMs: d.rasterMs, canvasPoints: d.canvasPoints, overlayMs: d.overlayMs, encodeMs: d.encodeMs, jpegWorker: d.jpegWorker, bitmapMs: d.bitmapMs, transferMs: d.transferMs }; })));
}

test('MEASURE real antenas mobile', async ({ page }) => { await measureReal(page, 4); });
test('MEASURE real antenas desktop', async ({ page }) => { await measureReal(page, 0); });
