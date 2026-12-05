const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// Regresión del tooltip propio de la fila de acciones de cada capa: sustituye
// los `title` nativos por el mismo lenguaje visual que las tarjetas de mapa base
// (`#basemap-stack .bm-tip`), con retardo de entrada, salida inmediata, foco de
// teclado, Escape y colocación arriba/abajo sin recortarse en el panel estrecho.

const repoRoot = path.resolve(__dirname, '..', '..');

const HOST_PAGE = '/changelog/';

async function boot(page) {
  await page.goto(HOST_PAGE, { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/main.css' });
  // La cabecera fija de la página anfitriona intercepta el puntero: aquí solo
  // interesa el panel sintético con la fila de acciones.
  await page.addStyleTag({ content: 'header.site-navbar,footer.site-footer{display:none!important}' });
  await page.addScriptTag({ url: '/js/ui-tooltip.js' });
}

async function addActions(page, style) {
  await page.evaluate((s) => {
    const host = document.createElement('div');
    host.id = 'tip-host';
    host.setAttribute('style', 'z-index:10000;' + s);
    host.innerHTML =
      '<button id="tip-a" class="layer-group-action-btn" data-tip="Ocultar capa" aria-label="Ocultar capa">A</button>' +
      '<button id="tip-b" class="layer-group-action-btn" data-tip="Ver tabla de atributos de esta capa con un texto bastante largo" aria-label="Ver tabla de atributos">B</button>';
    document.body.appendChild(host);
  }, style);
}

test.beforeEach(async ({ page }) => {
  await boot(page);
});

test('hover shows the shared tooltip above the button and leaves instantly', async ({ page }) => {
  await addActions(page, 'position:fixed;left:40px;top:320px;display:flex;gap:4px;');

  const tip = page.locator('.mana-tip');
  await expect(tip).toHaveAttribute('data-show', 'false');
  await expect(tip).toHaveAttribute('aria-hidden', 'true');

  await page.locator('#tip-a').hover();
  await expect(tip).toHaveAttribute('data-show', 'true');
  await expect(tip).toHaveText('Ocultar capa');
  await expect(tip).toHaveAttribute('aria-hidden', 'false');
  await expect(tip).toHaveAttribute('data-placement', 'above');

  // Por encima de los menús flotantes (`.ctx-menu-float`, z-index 10000).
  const zIndex = await tip.evaluate((el) => Number(getComputedStyle(el).zIndex));
  expect(zIndex).toBeGreaterThan(10000);

  const box = await page.evaluate(() => {
    const b = document.getElementById('tip-a').getBoundingClientRect();
    const t = document.querySelector('.mana-tip').getBoundingClientRect();
    return { b: { top: b.top, bottom: b.bottom, left: b.left, right: b.right }, t: { top: t.top, bottom: t.bottom, left: t.left, right: t.right } };
  });
  // Arriba del botón y sin taparlo.
  expect(box.t.bottom).toBeLessThanOrEqual(box.b.top);
  // Centrado sobre el botón (con tolerancia de 1 px por el redondeo).
  const buttonCenter = (box.b.left + box.b.right) / 2;
  const tipCenter = (box.t.left + box.t.right) / 2;
  expect(Math.abs(buttonCenter - tipCenter)).toBeLessThanOrEqual(2.5);

  // Salida inmediata al salir del botón.
  await page.mouse.move(5, 5);
  await expect(tip).toHaveAttribute('data-show', 'false');
  await expect(tip).toHaveAttribute('aria-hidden', 'true');
});

test('moving between actions keeps the tooltip visible and travels like the basemap tooltip', async ({ page }) => {
  // Lejos del borde izquierdo: el texto largo del segundo botón cabe centrado.
  await addActions(page, 'position:fixed;left:300px;top:320px;display:flex;gap:4px;');
  const tip = page.locator('.mana-tip');

  await page.locator('#tip-a').hover();
  await expect(tip).toHaveAttribute('data-show', 'true');
  const transition = await tip.evaluate((el) => getComputedStyle(el).transition);
  expect(transition).toContain('translate 0.16s cubic-bezier(0.22, 1, 0.36, 1)');

  // Al pasar al botón vecino no se oculta: cambia el texto y viaja hasta él.
  await page.locator('#tip-b').hover();
  await expect(tip).toHaveText(/Ver tabla de atributos/);
  await expect(tip).toHaveAttribute('data-show', 'true');
  await expect.poll(() => page.evaluate(() => {
    const t = document.querySelector('.mana-tip').getBoundingClientRect();
    const b = document.getElementById('tip-b').getBoundingClientRect();
    return Math.abs((t.left + t.width / 2) - (b.left + b.width / 2));
  })).toBeLessThanOrEqual(2.5);
});

test('keyboard focus shows the tooltip and Escape hides it', async ({ page }) => {
  await addActions(page, 'position:fixed;left:40px;top:320px;display:flex;gap:4px;');
  const tip = page.locator('.mana-tip');

  await page.keyboard.press('Tab');
  await page.locator('#tip-b').evaluate((el) => el.focus());
  await expect(tip).toHaveAttribute('data-show', 'true');
  await expect(tip).toHaveText(/Ver tabla de atributos/);

  await page.keyboard.press('Escape');
  await expect(tip).toHaveAttribute('data-show', 'false');

  // Al salir del foco también desaparece.
  await page.locator('#tip-a').evaluate((el) => el.focus());
  await expect(tip).toHaveAttribute('data-show', 'true');
  await page.locator('#tip-a').evaluate((el) => el.blur());
  await expect(tip).toHaveAttribute('data-show', 'false');
});

test('clicking (tap) never leaves the tooltip stuck on screen', async ({ page }) => {
  await addActions(page, 'position:fixed;left:40px;top:320px;display:flex;gap:4px;');
  const tip = page.locator('.mana-tip');

  await page.locator('#tip-a').hover();
  await expect(tip).toHaveText('Ocultar capa');
  await expect(tip).toHaveAttribute('data-show', 'true');

  // Un tap/click esconde el tooltip aunque el puntero siga encima.
  await page.locator('#tip-a').dispatchEvent('pointerdown', { pointerType: 'touch' });
  await expect(tip).toHaveAttribute('data-show', 'false');

  // Y si el botón desaparece en un repintado, el tooltip no queda huérfano.
  await page.mouse.move(5, 5);
  await page.locator('#tip-a').hover();
  await expect(tip).toHaveAttribute('data-show', 'true');
  await page.locator('#tip-a').dispatchEvent('click');
  await page.evaluate(() => document.getElementById('tip-a').remove());
  await expect(tip).toHaveAttribute('data-show', 'false');
});

test('flips below near the top edge and stays inside a narrow panel', async ({ page }) => {
  await addActions(page, 'position:fixed;left:0;top:2px;display:flex;gap:4px;flex-direction:column;width:180px;padding:0;');

  const tip = page.locator('.mana-tip');
  await page.locator('#tip-b').hover();
  await expect(tip).toHaveAttribute('data-show', 'true');
  await expect(tip).toHaveAttribute('data-placement', 'below');

  const geo = await page.evaluate(() => {
    const t = document.querySelector('.mana-tip').getBoundingClientRect();
    const b = document.getElementById('tip-b').getBoundingClientRect();
    return { t: { top: t.top, bottom: t.bottom, left: t.left, right: t.right }, b: { top: b.top, bottom: b.bottom }, vw: window.innerWidth };
  });
  expect(geo.t.top).toBeGreaterThanOrEqual(geo.b.bottom);
  expect(geo.t.left).toBeGreaterThanOrEqual(5);
  expect(geo.t.right).toBeLessThanOrEqual(geo.vw - 5);
});

test('the layer action row uses data-tip + aria-label instead of native titles', async () => {
  const src = fs.readFileSync(path.join(repoRoot, 'site/js/map-core.js'), 'utf8');
  const start = src.indexOf("html += '<div class=\"layer-group-actions\">';");
  expect(start).toBeGreaterThan(-1);
  const block = src.slice(start, src.indexOf("html += '</div>';", start));

  expect(block).not.toMatch(/\stitle="/);
  const tips = block.match(/data-tip="/g) || [];
  const labels = block.match(/aria-label="/g) || [];
  expect(tips).toHaveLength(7);
  expect(labels).toHaveLength(7);
  // Las siete acciones de la fila siguen existiendo.
  for (const action of ['toggleGroupVisibility', 'showLayerCtxBtn', 'openLayerLabelModal', 'toggleFilterPanel', 'openAttrTable', 'focusGroup', 'deleteGroup']) {
    expect(block).toContain(action);
  }
  // La tabla de atributos ya no lleva copy en español hardcodeado.
  expect(block).not.toContain('title="Tabla de atributos"');
  expect(block).toContain("t('lctx_attr_table')");

  // El módulo se carga en los dos editores y el estilo vive en los tokens.
  for (const html of ['site/map/index.html', 'site/en/index.html']) {
    const page = fs.readFileSync(path.join(repoRoot, html), 'utf8');
    expect(page).toContain('/js/ui-tooltip.js');
  }
  const css = fs.readFileSync(path.join(repoRoot, 'site/css/main.css'), 'utf8');
  expect(css).toContain('.mana-tip{');
  expect(css).toMatch(/prefers-reduced-motion[\s\S]{0,120}\.mana-tip\{transition:none/);
  const dark = fs.readFileSync(path.join(repoRoot, 'site/css/editor-dark.css'), 'utf8');
  expect(dark).toMatch(/data-theme="dark"\]\s*\.mana-tip/);
});

test('layer action tooltips have Spanish and English copy', () => {
  const i18n = fs.readFileSync(path.join(repoRoot, 'site/js/i18n.js'), 'utf8');
  const enStart = i18n.indexOf('\n  en: {');
  expect(enStart).toBeGreaterThan(-1);
  const es = i18n.slice(0, enStart);
  const en = i18n.slice(enStart);

  for (const key of ['layer_hide', 'layer_show', 'panel_style_title', 'label_section', 'filter_title', 'lctx_attr_table', 'lctx_zoom', 'lctx_delete']) {
    expect(es).toContain(key + ':');
    expect(en).toContain(key + ':');
  }
});
