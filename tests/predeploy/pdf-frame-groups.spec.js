const { test, expect } = require('@playwright/test');

// Regresión del encuadre por capa/grupo: el desplegable «Ajustar a…» lista los
// `_manaGroupName` visibles y encuadra el mapa sobre sus bounds, de modo que se
// puede exportar solo un grupo (p. ej. los volcanes) sin dibujar la zona a mano.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { _manaName: 'Teide', _manaColor: '#c98474', Dato: 'Volcán', _manaGroupName: 'Volcanes', _manaGroupId: 'volcanes' },
      geometry: { type: 'Point', coordinates: [-16.64, 28.27] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Etna', _manaColor: '#c98474', Dato: 'Volcán', _manaGroupName: 'Volcanes', _manaGroupId: 'volcanes' },
      geometry: { type: 'Point', coordinates: [14.99, 37.75] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Mallorca', _manaColor: '#7fb3d5', Dato: 'Isla', _manaGroupName: 'Islas', _manaGroupId: 'islas' },
      geometry: { type: 'Polygon', coordinates: [[[2.35, 39.27], [3.44, 39.27], [3.44, 39.96], [2.35, 39.96], [2.35, 39.27]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Sin capa', _manaColor: '#e8b86d', Dato: 'Suelta' },
      geometry: { type: 'Polygon', coordinates: [[[-5, 40], [-4, 40], [-4, 41], [-5, 41], [-5, 40]]] },
    },
    {
      type: 'Feature',
      properties: { _manaName: 'Capa oculta', _manaColor: '#7fb3d5', _manaGroupName: 'Ocultos', _manaGroupId: 'ocultos', _manaGroupHidden: true },
      geometry: { type: 'Polygon', coordinates: [[[10, 45], [11, 45], [11, 46], [10, 46], [10, 45]]] },
    },
  ],
};

async function bootPdfModal(page, geo, lang) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ data, language }) => {
    // `let LANG` de i18n.js sombrea window.LANG: se usa el mecanismo real.
    if (typeof window.applyTranslations === 'function') window.applyTranslations(language);
    else window.LANG = language;
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(data));
  }, { data: geo, language: lang || 'es' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

// Texto del SVG de la vista previa (se comprueba qué grupos citan leyenda y
// tabla). Se lee junto a la URL para no confundirlo con un blob revocado.
async function previewSvg(page) {
  return page.evaluate(async () => {
    const img = document.querySelector('#pdfx-preview img');
    if (!img || !img.src) return '';
    try { return await (await fetch(img.src)).text(); } catch (e) { return ''; }
  });
}

test('the fit-to-group dropdown frames only the chosen group', async ({ page }) => {
  await bootPdfModal(page, GEO);

  const groups = page.locator('#pdfx-groups');
  const select = page.locator('#pdfx-group-select');
  await expect(groups).toBeVisible();
  await expect(groups.locator('.pdfx-groups-label')).toHaveText('Ajustar a…');

  // Solo los grupos visibles, ordenados: la capa oculta no aparece.
  await expect(select.locator('option')).toHaveText(['Elige un grupo', 'Islas', 'Volcanes']);

  // Estado inicial: todo el mapa (leyenda/tabla citan ambos grupos).
  const whole = await previewSvg(page);
  expect(whole).toContain('Volcanes');
  expect(whole).toContain('Islas');

  await select.selectOption('Volcanes');
  await expect(select).toHaveValue('Volcanes');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo el grupo «Volcanes».');
  // El segmentado de jaula queda sin opción activa: manda el desplegable.
  for (const frame of ['fit', 'view', 'region']) {
    await expect(page.locator('[data-frame="' + frame + '"]')).toHaveAttribute('aria-pressed', 'false');
  }
  await expect.poll(async () => (await previewSvg(page)).includes('Volcanes')).toBe(true);
  const onlyGroup = await previewSvg(page);
  expect(onlyGroup).not.toContain('Islas');
  expect(onlyGroup).not.toContain('Mallorca');

  // Volver a «Todo el mapa» limpia la selección y recupera ambos grupos.
  await page.locator('[data-frame="fit"]').click();
  await expect(select).toHaveValue('');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará todo el mapa.');
  await expect.poll(async () => (await previewSvg(page)).includes('Islas')).toBe(true);
});

test('the group frame survives cancelling the area picker', async ({ page }) => {
  await bootPdfModal(page, GEO);
  const select = page.locator('#pdfx-group-select');
  await select.selectOption('Islas');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo el grupo «Islas».');

  await page.locator('[data-frame="region"]').click();
  await expect(page.locator('#pdfx-picker')).toBeVisible();
  await expect(select).toHaveValue('');
  await page.locator('[data-picker-cancel]').click();
  await expect(page.locator('#pdfx-picker')).toBeHidden();

  // Cancelar restaura el encuadre por grupo previo, no «Todo el mapa».
  await expect(select).toHaveValue('Islas');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Se usará solo el grupo «Islas».');
});

test('the group dropdown is hidden when the map has no groups', async ({ page }) => {
  const plain = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { _manaName: 'Única', _manaColor: '#7fb3d5', Dato: 'Suelta' },
      geometry: { type: 'Polygon', coordinates: [[[-5, 40], [-4, 40], [-4, 41], [-5, 41], [-5, 40]]] },
    }],
  };
  await bootPdfModal(page, plain);
  await expect(page.locator('#pdfx-groups')).toBeHidden();
  await expect(page.locator('#pdfx-group-select option')).toHaveCount(0);
});

test('the group dropdown speaks English', async ({ page }) => {
  await bootPdfModal(page, GEO, 'en');
  await expect(page.locator('.pdfx-groups-label')).toHaveText('Fit to…');
  const select = page.locator('#pdfx-group-select');
  await expect(select.locator('option')).toHaveText(['Choose a group', 'Islas', 'Volcanes']);
  await select.selectOption('Volcanes');
  await expect(page.locator('#pdfx-frame-hint')).toHaveText('Only the group “Volcanes” will be used.');
});
