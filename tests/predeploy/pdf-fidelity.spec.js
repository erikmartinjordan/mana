const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { checkFidelity, hasFeatureColor, TEMPLATES } = require('../../scripts/lib/pdf-fidelity');

// Regresión de «Pruebas de fidelidad» (BACKLOG): antes solo se comprobaba que
// el PDF existiera. Ahora se lee su estructura real y se exige que cada
// plantilla mantenga el tamaño exacto de página, siga siendo una sola página,
// lleve texto vectorial con fuentes incrustadas y pinte el mapa (no una hoja
// vacía). El respaldo raster debe quedar marcado como no-fiel: así no puede
// colarse una página borrosa al 400–800 % sin que nadie lo note.
//
// La comprobación manual (visor al 400–800 % e impresión al 100 %) se apoya en
// `scripts/tools/check-pdf-fidelity.js`; el checklist vive en
// `docs/pdf-fidelity.md`.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;
const TEMPLATE_IDS = ['dossier', 'atlas', 'ficha', 'cartel', 'minimal'];
const TITLE = 'Mapa de prueba';

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'Europa',
        _manaColor: '#7fb3d5',
        Superficie: 42,
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
    {
      type: 'Feature',
      properties: {
        _manaName: 'África',
        _manaColor: '#f0a868',
        Superficie: 31,
        Dato: 'Zona de prueba',
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
      },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

async function bootStudio(page, { raster = false } = {}) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((data) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, GEO);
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

async function selectTemplate(page, id) {
  if (id === 'dossier') return;
  await page.locator(`.pdfx-card[data-id="${id}"]`).click();
  await expect(page.locator(`.pdfx-card[data-id="${id}"]`)).toHaveClass(/on/);
}

async function downloadPdf(page) {
  const promise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await promise;
  return { bytes: fs.readFileSync(await download.path()), download };
}

for (const template of TEMPLATE_IDS) {
  test(`the ${template} PDF keeps its exact page, one page and vector text`, async ({ page }) => {
    await bootStudio(page);
    await selectTemplate(page, template);
    const { bytes } = await downloadPdf(page);
    const { report, issues } = checkFidelity(bytes, { template, pages: 1 });

    // Sin avisos: tamaño exacto, una página, texto con fuente incrustada y mapa
    // con tinta vectorial. Cualquier página rasterizada aparecería aquí.
    expect(issues).toEqual([]);
    expect(report.pageCount).toBe(1);
    expect(report.pdf.eof).toBe(true);

    const sheet = report.pages[0];
    expect(Math.abs(sheet.width - TEMPLATES[template].pw)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(sheet.height - TEMPLATES[template].ph)).toBeLessThanOrEqual(0.02);

    // El texto es real y decodificable desde el /ToUnicode (seleccionable y
    // buscable al ampliar); el título y la tabla del mapa están presentes.
    expect(report.text).toContain(TITLE);
    expect(report.text).toContain('Regiones');
    expect(report.embeddedFont).toBe(true);
    expect(sheet.minFontSize).toBeGreaterThanOrEqual(6);

    // No hay imagen que cubra la hoja: el mapa son paths, no un JPEG.
    expect(report.images).toEqual([]);
    expect(bytes.toString('latin1')).not.toMatch(/DCTDecode/);
    expect(report.pathOps).toBeGreaterThan(10);
    // Y el mapa no está vacío: los dos rellenos de las features llegan al PDF.
    expect(hasFeatureColor(report, '#7fb3d5')).toBe(true);
    expect(hasFeatureColor(report, '#f0a868')).toBe(true);
  });
}

test('the inspector expects the same page sizes the studio really exports', async ({ page }) => {
  // `scripts/lib/pdf-fidelity.js` repite a propósito los tamaños de
  // `site/js/pdf-export.js` para que un cambio de plantilla obligue a revisar la
  // expectativa. Esta guardia cierra el otro lado: si el estudio cambia de
  // tamaño y el inspector no, la regresión falla en vez de validar la hoja
  // equivocada.
  await bootStudio(page);
  const actual = await page.evaluate(() => window.ManaPdfExport._templates.map((template) => ({
    id: template.id,
    pw: template.pw,
    ph: template.ph,
    size: template.size,
  })));
  const expected = Object.keys(TEMPLATES).map((id) => ({
    id,
    pw: TEMPLATES[id].pw,
    ph: TEMPLATES[id].ph,
    size: TEMPLATES[id].size,
  }));
  const byId = (a, b) => a.id.localeCompare(b.id);

  expect(actual.sort(byId)).toEqual(expected.sort(byId));
});

test('a full-page raster is flagged so a blurry page can never pass unnoticed', async ({ page }) => {
  await bootStudio(page, { raster: true });
  const { bytes } = await downloadPdf(page);
  const { report, issues } = checkFidelity(bytes, { pages: 1 });

  // El respaldo raster es legítimo como salida, pero no es fiel: la hoja entera
  // es una imagen (JPEG) y no queda texto vectorial. El inspector lo denuncia.
  expect(report.pageCount).toBe(1);
  expect(report.images.length).toBeGreaterThanOrEqual(1);
  expect(report.images.some((image) => image.width > report.pages[0].width * 2)).toBe(true);
  expect(bytes.toString('latin1')).toMatch(/DCTDecode/);
  expect(issues).toContain('page-1:full-page-raster');
  expect(issues).toContain('page-1:no-text');
});

test('the manual-fidelity CLI accepts the vector PDF and rejects the raster one', async ({ page }) => {
  const cli = path.join(__dirname, '..', '..', 'scripts', 'tools', 'check-pdf-fidelity.js');
  const vectorFile = test.info().outputPath('vector.pdf');
  const rasterFile = test.info().outputPath('raster.pdf');

  await bootStudio(page);
  const vector = await downloadPdf(page);
  await vector.download.saveAs(vectorFile);

  const ok = execFileSync(process.execPath, [cli, vectorFile, '--template=dossier'], { encoding: 'utf8' });
  expect(ok).toContain('Fidelidad: OK');
  expect(ok).toContain('595.28 × 841.89 pt');
  expect(ok).toContain('· incrustadas');

  const rasterPage = await page.context().newPage();
  await bootStudio(rasterPage, { raster: true });
  const raster = await downloadPdf(rasterPage);
  await raster.download.saveAs(rasterFile);

  let failure = null;
  try {
    execFileSync(process.execPath, [cli, rasterFile], { encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    failure = error;
  }
  expect(failure).not.toBeNull();
  expect(failure.status).toBe(1);
  expect(String(failure.stdout)).toContain('Fidelidad: FALLA');
  expect(String(failure.stdout)).toContain('full-page-raster');
});
