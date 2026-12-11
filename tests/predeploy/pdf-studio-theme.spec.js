const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// Regresión de «Auditar el estudio PDF contra el design system de la app».
// El estudio conserva su superficie editorial de papel en claro/galería, pero
// toda la interfaz usa tokens `--pdfx-*`, tiene un juego oscuro completo para
// el editor y comparte foco/escala con `main.css`. Este test evita que vuelvan
// los colores sueltos y comprueba que el tema oscuro se aplica de verdad.

const repoRoot = path.resolve(__dirname, '..', '..');
const cssPath = path.join(repoRoot, 'site', 'css', 'pdf-export.css');

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Solo los dos bloques de definición de tokens pueden declarar colores.
function outsideTokenBlocks(css) {
  return css
    .replace(/^\.pdfx-overlay\{[\s\S]*?^\}/m, '')
    .replace(/^:root\[data-theme="dark"\] \.pdfx-overlay\{[\s\S]*?^\}/m, '');
}

async function boot(page, theme) {
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  // Los controles base viven en ui-controls.css; el estudio solo aporta el
  // papel y el mapeo de tokens `--ui-*` desde `--pdfx-*`.
  await page.addStyleTag({ url: '/css/ui-controls.css' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate((nextTheme) => {
    document.documentElement.setAttribute('data-theme', nextTheme);
    document.body.innerHTML =
      '<div class="pdfx-overlay" id="pdfx-test">' +
        '<div class="pdfx-dialog">' +
          '<span class="pdfx-logo"></span>' +
          '<button type="button" class="mana-icon-btn pdfx-close" id="pdfx-test-close">×</button>' +
          '<button type="button" class="mana-choice-card pdfx-card" id="pdfx-test-card">Plantilla</button>' +
          '<button type="button" class="mana-btn mana-btn--primary pdfx-btn" id="pdfx-test-primary">Descargar PDF</button>' +
          '<span id="pdfx-test-ink" style="color:var(--pdfx-ink)">x</span>' +
          '<span id="pdfx-test-primary-ink" style="color:var(--pdfx-primary-text)">x</span>' +
        '</div>' +
      '</div>';
  }, theme);
}

async function studioTheme(page) {
  return page.evaluate(() => {
    const overlay = document.getElementById('pdfx-test');
    const styles = getComputedStyle(overlay);
    const dialog = document.querySelector('#pdfx-test .pdfx-dialog');
    const primary = document.getElementById('pdfx-test-primary');
    return {
      paper: styles.getPropertyValue('--pdfx-paper').trim(),
      ink: styles.getPropertyValue('--pdfx-ink').trim(),
      overlay: styles.getPropertyValue('--pdfx-overlay').trim(),
      dialogColor: getComputedStyle(dialog).color,
      inkProbe: getComputedStyle(document.getElementById('pdfx-test-ink')).color,
      primaryBg: getComputedStyle(primary).backgroundColor,
      primaryColor: getComputedStyle(primary).color,
      primaryInkProbe: getComputedStyle(document.getElementById('pdfx-test-primary-ink')).color,
      logoFilter: getComputedStyle(document.querySelector('#pdfx-test .pdfx-logo')).filter,
    };
  });
}

test('PDF studio declares no raw colors outside its token blocks', async () => {
  const css = outsideTokenBlocks(stripComments(fs.readFileSync(cssPath, 'utf8')));
  const rawColors = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\([^)]*\)/g)].map((m) => m[0]);
  expect(rawColors).toEqual([]);
});

test('PDF studio keeps the editorial paper in light and a graphite chrome in dark', async ({ page }) => {
  await boot(page, 'light');
  const light = await studioTheme(page);
  expect(light.paper).toBe('#f7f1e5');
  expect(light.dialogColor).toBe(light.inkProbe);
  expect(light.primaryBg).toBe('rgb(35, 32, 23)');
  expect(light.primaryColor).toBe(light.primaryInkProbe);
  expect(light.logoFilter).toBe('none');

  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  // El botón anima fondo/color durante 160 ms; esperamos a que termine.
  await page.waitForTimeout(250);
  const dark = await studioTheme(page);
  expect(dark.paper).toBe('#0e0f0f');
  expect(dark.paper).not.toBe(light.paper);
  expect(dark.ink).not.toBe(light.ink);
  expect(dark.dialogColor).toBe(dark.inkProbe);
  expect(dark.overlay).toBe('rgba(0,0,0,.62)');
  // El botón primario se invierte como `.btn-primary` en editor-dark.css.
  expect(dark.primaryBg).toBe('rgb(240, 237, 244)');
  expect(dark.primaryColor).toBe('rgb(23, 23, 25)');
  // El logo conserva siempre sus colores originales: ningún filtro lo recolorea
  // en oscuro (ni silueta blanca ni invertido).
  expect(dark.logoFilter).toBe('none');
});

test('PDF studio shares the keyboard focus ring and respects reduced motion', async ({ page }) => {
  await boot(page, 'dark');
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.locator('#pdfx-test-close').focus();
  const focus = await page.locator('#pdfx-test-close').evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset };
  });
  expect(focus.style).toBe('solid');
  expect(focus.width).toBe('2px');
  expect(focus.offset).toBe('2px');

  const motion = await page.locator('#pdfx-test-card').evaluate((el) => {
    const s = getComputedStyle(el);
    return { property: s.transitionProperty, duration: s.transitionDuration };
  });
  expect(motion.property).toBe('none');
  expect(motion.duration).toBe('0s');
});
