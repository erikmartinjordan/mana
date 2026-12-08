const { test, expect } = require('@playwright/test');
const fs = require('fs');

// Regresión de «Optimización de geometría para vectores» (BACKLOG): antes de
// escribir los paths se simplifica la geometría proyectada con Douglas-Peucker
// (tolerancia ligada al tamaño impreso), se descartan anillos sub-píxel y los
// paths repetidos se declaran una sola vez. Un mapa de polígonos detallados o
// de miles de puntos deja de inflar el PDF sin perder topología ni marcas.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

function noisyRing(cx, cy, radius, count) {
  const ring = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const jitter = 1 + Math.sin(i * 7.13) * 0.0003 + Math.cos(i * 3.71) * 0.0002;
    ring.push([cx + Math.cos(a) * radius * jitter, cy + Math.sin(a) * radius * jitter * 0.7]);
  }
  ring.push(ring[0].slice());
  return ring;
}

function polyFeature(name, color, ring, extraRings) {
  return {
    type: 'Feature',
    properties: {
      _manaName: name,
      _manaColor: color,
      Dato: 'Zona de prueba',
      _manaGroupName: 'Regiones',
      _manaGroupId: 'regiones',
      _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
    },
    geometry: { type: 'Polygon', coordinates: [ring].concat(extraRings || []) },
  };
}

function densePolygonGeo() {
  const ring = noisyRing(0, 10, 60, 3000);
  const tiny = [[0, 10], [0.05, 10], [0.05, 10.05], [0, 10.05], [0, 10]];
  return {
    type: 'FeatureCollection',
    features: [
      polyFeature('Detallada', '#7fb3d5', ring, [tiny]),
      // Misma geometría con otro color: el path d se comparte con <use>.
      polyFeature('Duplicada', '#c98474', ring),
      polyFeature('Sencilla', '#f0a868', [[-40, -30], [-10, -30], [-10, 0], [-40, 0], [-40, -30]]),
    ],
  };
}

function densePointGeo(count) {
  const coordinates = [];
  for (let i = 0; i < count; i++) {
    coordinates.push([
      Number((-170 + ((i * 7.13) % 340)).toFixed(3)),
      Number((-55 + ((i * 3.71) % 125)).toFixed(3)),
    ]);
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          _manaName: 'Red de prueba',
          _manaColor: '#7fb3d5',
          Dato: 'Antenas',
          _manaGroupName: 'Red',
          _manaGroupId: 'red',
        },
        geometry: { type: 'MultiPoint', coordinates },
      },
    ],
  };
}

async function bootVector(page, geo, options) {
  const raster = !!(options && options.raster);
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((data) => {
    window.trackEvent = () => {};
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, geo);
  await page.addScriptTag({ url: '/js/markers.js' });
  if (!raster) {
    await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
    await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  }
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

async function download(page) {
  const promise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const file = await promise;
  return fs.readFileSync(await file.path());
}

test('vector pages simplify rings, drop tiny islands and reuse repeated paths', async ({ page }) => {
  await bootVector(page, densePolygonGeo());
  const bytes = await download(page);
  const text = bytes.toString('latin1');

  const debug = await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  expect(debug.vector).toBe(true);
  expect(debug.geometry).toBeTruthy();

  // Douglas-Peucker elimina el ruido de la geometría de 3.000 vértices.
  expect(debug.geometry.ringPointsIn).toBeGreaterThan(6000);
  expect(debug.geometry.ringPointsOut).toBeLessThan(debug.geometry.ringPointsIn / 4);
  expect(debug.geometry.tolerance).toBeGreaterThan(0);
  // El islote sub-píxel no llega al PDF.
  expect(debug.geometry.ringsDropped).toBeGreaterThanOrEqual(1);
  // La geometría duplicada se declara una vez y se referencia con <use>.
  expect(debug.geometry.pathsReused).toBeGreaterThanOrEqual(1);

  // Sigue siendo un PDF vectorial, con texto y por debajo del límite de 10 MB.
  expect(text.startsWith('%PDF-')).toBe(true);
  expect(text).not.toMatch(/DCTDecode/);
  expect(bytes.length).toBeLessThan(10 * 1024 * 1024);
  expect(text).toMatch(/\/BaseFont \/DM#20Sans/);
  // El `<use>` conserva el relleno de cada feature: la geometría compartida no
  // pierde el color de la segunda.
  expect(text).toMatch(/0\.5\d* 0\.7\d* 0\.8\d* rg/);
  expect(text).toMatch(/0\.79\d* 0\.52\d* 0\.45\d* rg/);
});

test('anonymous points are sampled to the per-page budget', async ({ page }) => {
  const count = 2999; // por debajo del umbral de rasterizado (3.000)
  await bootVector(page, densePointGeo(count));
  await download(page);

  const debug = await page.evaluate(() => JSON.parse(JSON.stringify(window.ManaPdfExport._debug.last)));
  expect(debug.vector).toBe(true);
  expect(debug.geometry.pointsLimited).toBe(true);
  expect(debug.geometry.pointsIn).toBeGreaterThan(2500);
  expect(debug.geometry.pointsOut).toBeLessThanOrEqual(2500);
  expect(debug.geometry.pointsOut).toBeLessThan(debug.geometry.pointsIn);
});

test('raster fallback still renders the deduplicated geometry', async ({ page }) => {
  // Sin jsPDF/svg2pdf la hoja se rasteriza como SVG: los `<use>` internos
  // deben seguir decodificándose y el PDF contiene su imagen JPEG.
  await bootVector(page, densePolygonGeo(), { raster: true });
  const bytes = await download(page);
  const text = bytes.toString('latin1');
  expect(text.startsWith('%PDF-')).toBe(true);
  expect(text).toMatch(/DCTDecode/);
  expect(bytes.length).toBeGreaterThan(1_000);
});
