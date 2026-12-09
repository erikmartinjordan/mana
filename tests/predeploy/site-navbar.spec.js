const { test, expect } = require('@playwright/test');

// The public pages share one header component: same markup, same link order
// and the same mobile behaviour. Keep third-party requests blocked so the
// assertions only depend on the local HTML/CSS/JS.
const EXTERNAL = /^https?:\/\/(?!127\.0\.0\.1)/i;

async function blockExternal(page) {
  await page.route(EXTERNAL, (route) => route.abort());
}

// Distance (px) between the centre of the burger glyph and the centre of the
// header. Negative = too high, positive = too low. The icon is drawn with two
// absolutely-positioned lines, so a shrunken button box would push it off-centre.
async function burgerCentreOffset(page) {
  return page.evaluate(() => {
    const summary = document.querySelector('header.site-navbar .site-navbar__more summary');
    const header = document.querySelector('header.site-navbar');
    if (!summary || !header) return null;
    const sr = summary.getBoundingClientRect();
    const hr = header.getBoundingClientRect();
    const before = getComputedStyle(summary, '::before');
    const after = getComputedStyle(summary, '::after');
    const bTop = parseFloat(before.top) || 0;
    const bH = parseFloat(before.height) || 0;
    const aTop = parseFloat(after.top) || 0;
    const aH = parseFloat(after.height) || 0;
    const line1 = sr.top + bTop + bH / 2;
    const line2 = sr.top + aTop + aH / 2;
    return (line1 + line2) / 2 - (hr.top + hr.height / 2);
  });
}

const PUBLIC_PAGES = ['/', '/gallery/', '/news/', '/pricing/', '/changelog/', '/about/'];

test.describe('shared site navbar', () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path} renders the shared position and link order`, async ({ page }) => {
      await blockExternal(page);
      await page.goto(path, { waitUntil: 'domcontentloaded' });

      const header = page.locator('header.site-navbar').first();
      await expect(header).toBeVisible();
      await expect(header.locator('.site-navbar__inner > a.brand')).toHaveCount(1);

      const nav = header.locator('.site-navbar__inner > nav.site-navbar__actions');
      await expect(nav).toHaveCount(1);
      await expect(nav).toHaveAttribute('aria-label', /Navegación principal/i);
      const desktopLinks = path === '/gallery/'
        ? ['News', 'Changelog', 'Precios', 'Mis mapas']
        : ['News', 'Changelog', 'Precios'];
      await expect(nav.locator('.site-navbar__link--desktop')).toHaveText(desktopLinks);
      await expect(nav.locator('.site-navbar__cta')).toHaveAttribute('href', '/map/');

      // The old per-page headers are gone: hierarchy now comes from one template.
      await expect(page.locator('.masthead, .topbar')).toHaveCount(0);
    });
  }

  test('every public page keeps the floating overlay variant', async ({ page }) => {
    await blockExternal(page);
    await page.setViewportSize({ width: 390, height: 844 });

    for (const path of PUBLIC_PAGES) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });

      const header = page.locator('header.site-navbar').first();
      await expect(header, path).toHaveClass(/site-navbar--overlay/);

      const box = await header.boundingBox();
      expect(box, path).not.toBeNull();
      expect(box.y, path).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, path).toBeLessThan(80);
      expect(box.height, path).toBe(48);
      expect(box.x, path).toBeGreaterThan(0);
      expect(box.x + box.width, path).toBeLessThan(390);
      await expect(header.locator('.site-navbar__cta'), path).toHaveCSS('font-size', '12px');
    }
  });

  test('320 px keeps the header inside the viewport', async ({ page }) => {
    await blockExternal(page);
    for (const path of PUBLIC_PAGES) {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(path, { waitUntil: 'domcontentloaded' });

      expect(
        await page.locator('body').evaluate((body) => body.scrollWidth <= window.innerWidth),
        `${path} overflows`
      ).toBe(true);

      const header = page.locator('header.site-navbar').first();
      const box = await header.boundingBox();
      expect(box, path).not.toBeNull();
      expect(box.x, path).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, path).toBeLessThanOrEqual(320);

      const actions = header.locator('.site-navbar__more, .site-navbar__cta');
      await expect(actions).toHaveCount(2);
      for (const action of await actions.all()) {
        await expect(action).toBeVisible();
        const rect = await action.evaluate((element) => element.getBoundingClientRect().toJSON());
        expect(rect.left, path).toBeGreaterThanOrEqual(0);
        expect(rect.right, path).toBeLessThanOrEqual(320);
      }
    }
  });

  test('the burger stays vertically centred in the header', async ({ page }) => {
    await blockExternal(page);
    await page.setViewportSize({ width: 390, height: 844 });

    for (const path of PUBLIC_PAGES) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(150);
      const offset = await burgerCentreOffset(page);
      expect(offset, `${path} has no burger`).not.toBeNull();
      expect(Math.abs(offset), `${path} burger is ${offset}px off centre`).toBeLessThanOrEqual(2);
    }
  });

  test('the mobile menu opens the same panel on home, gallery and changelog', async ({ page }) => {
    await blockExternal(page);
    await page.setViewportSize({ width: 320, height: 640 });

    for (const path of ['/', '/gallery/', '/changelog/']) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });

      const header = page.locator('header.site-navbar').first();
      await expect(header.locator('.site-navbar__link--desktop').first()).toBeHidden();

      const summary = header.locator('.site-navbar__more summary');
      await expect(summary).toHaveAttribute('aria-expanded', 'false');
      await summary.click();

      await expect(page.locator('body')).toHaveClass(/mana-menu-open/);
      const overlay = page.locator('#mana-mobile-menu');
      await expect(overlay).toHaveAttribute('aria-hidden', 'false');
      const links = overlay.locator('.mana-menu__link');
      if (path === '/gallery/') {
        await expect(links).toHaveText(['News', 'Changelog', 'Precios', 'Mis mapas']);
        await expect(overlay.locator('.mana-menu__cta')).toHaveText('Crear mapa');
      } else {
        await expect(links).toHaveText(['News', 'Changelog', 'Precios']);
        await expect(overlay.locator('.mana-menu__cta')).toHaveText('Abrir app');
      }

      await page.keyboard.press('Escape');
      await expect(page.locator('body')).not.toHaveClass(/mana-menu-open/);
      await expect(overlay).toHaveAttribute('aria-hidden', 'true');
    }
  });
});

test('the fixed overlay header stays inside the mobile visual viewport', async ({ page }) => {
  await blockExternal(page);
  await page.setViewportSize({ width: 390, height: 844 });

  // Long unbreakable FAQ/source strings used to widen the mobile layout
  // viewport and drag the fixed masthead off-screen.
  for (const path of ['/', '/gallery/', '/gallery/housing-price-spain/', '/news/paro-eeuu-eurozona-antes-fed/']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const box = await page.evaluate(() => {
      const header = document.querySelector('header.site-navbar');
      const rect = header.getBoundingClientRect();
      return { innerWidth, visualWidth: window.visualViewport ? window.visualViewport.width : innerWidth, left: rect.left, right: rect.right };
    });
    expect(box.innerWidth, path).toBe(390);
    expect(box.visualWidth, path).toBe(390);
    expect(box.left, path).toBeGreaterThanOrEqual(0);
    expect(box.right, path).toBeLessThanOrEqual(390);
  }
});
