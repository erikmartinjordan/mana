const { test, expect } = require('@playwright/test');

// Regresión de los fallbacks de generación del estudio PDF (BACKLOG): si el
// canvas no puede codificar la imagen (Safari/iOS, memoria), el botón nunca
// queda bloqueado y el pie anuncia el error con alternativas: reintentar con
// menos resolución, descargar PNG o imprimir el SVG. Sin `URL.createObjectURL`
// la vista previa y la descarga siguen funcionando con data URLs.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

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
      properties: { _manaName: 'África', _manaColor: '#f0a868', Superficie: 31, Dato: 'Zona de prueba', _manaGroupName: 'Regiones', _manaGroupId: 'regiones' },
      geometry: { type: 'Polygon', coordinates: [[[-15, -30], [40, -30], [40, 30], [-15, 30], [-15, -30]]] },
    },
  ],
};

// `failures` = cuántas codificaciones de canvas fallan antes de recuperarse.
// `noBlobUrls` simula navegadores sin `URL.createObjectURL`.
async function bootPdfModal(page, { failures = 0, noBlobUrls = false } = {}) {
  await page.addInitScript(({ failures, noBlobUrls }) => {
    window.__canvasFailures = failures;
    if (noBlobUrls) {
      URL.createObjectURL = function () { throw new Error('createObjectURL no disponible'); };
    }
    const fail = () => {
      if (window.__canvasFailures > 0) { window.__canvasFailures--; return true; }
      return false;
    };
    if (typeof OffscreenCanvas === 'function') {
      const originalConvert = OffscreenCanvas.prototype.convertToBlob;
      OffscreenCanvas.prototype.convertToBlob = function (...args) {
        if (fail()) return Promise.reject(new Error('sin memoria'));
        return originalConvert.apply(this, args);
      };
    }
    const originalToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb, ...args) {
      if (fail()) { setTimeout(() => cb(null), 0); return; }
      return originalToBlob.call(this, cb, ...args);
    };
    HTMLCanvasElement.prototype.toDataURL = function () {
      throw new Error('SecurityError: canvas no exportable');
    };
  }, { failures, noBlobUrls });

  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((geo) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => 'Mapa de prueba';
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, GEO);
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
}

function events(page, name) {
  return page.evaluate((n) => window.__events.filter((e) => e.name === n), name);
}

test('an encode failure announces the error and offers fallbacks without blocking the button', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await bootPdfModal(page, { failures: 1 });

  await page.locator('#pdfx-download').click();

  const status = page.locator('#pdfx-status');
  await expect(status).toContainText('Prueba otra alternativa');
  await expect(status).toHaveAttribute('aria-live', 'polite');
  await expect(status).toHaveClass(/is-error/);
  await expect(page.locator('#pdfx-fallback')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reintentar con menos resolución' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Descargar PNG' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Imprimir' })).toBeVisible();

  // El botón principal queda libre: sin spinner, habilitado y el modal abierto.
  await expect(page.locator('#pdfx-download')).toBeEnabled();
  await expect(page.locator('#pdfx-download')).not.toHaveClass(/is-busy/);
  await expect(page.locator('#pdfx-modal')).toBeVisible();

  const [err] = await events(page, 'pdf_error');
  expect(err.params.stage).toBe('download');
  expect(err.params.reason).toBe('encode');

  // Al reintentar, la codificación ya funciona y el PDF se descarga.
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Reintentar con menos resolución' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/-mana-maps\.pdf$/);
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
  expect(errors).toEqual([]);
});

test('the PNG fallback downloads an image when the PDF cannot be encoded', async ({ page }) => {
  await bootPdfModal(page, { failures: 1 });

  await page.locator('#pdfx-download').click();
  await expect(page.getByRole('button', { name: 'Descargar PNG' })).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar PNG' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/-mana-maps\.png$/);
  await expect(page.locator('#pdfx-status')).toHaveText('PNG descargado ✓');

  const [png] = await events(page, 'export');
  expect(png.params.format).toBe('png');
  expect(png.params.via).toBe('download');
});

test('without URL.createObjectURL the preview and download still work through data URLs', async ({ page }) => {
  await bootPdfModal(page, { noBlobUrls: true });

  const src = await page.locator('#pdfx-preview img').getAttribute('src');
  expect(src).toMatch(/^data:image\/svg\+xml/);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pdfx-download').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/-mana-maps\.pdf$/);
  await expect(page.locator('#pdfx-status')).toHaveText('PDF descargado ✓');
});
