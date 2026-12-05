const { test, expect } = require('@playwright/test');

// The public pages share one header component: same markup, same link order
// and the same mobile behaviour. Keep third-party requests blocked so the
// assertions only depend on the local HTML/CSS/JS.
const EXTERNAL = /^https?:\/\/(?!127\.0\.0\.1)/i;

async function blockExternal(page) {
  await page.route(EXTERNAL, (route) => route.abort());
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

  test('the home page keeps the floating overlay variant', async ({ page }) => {
    await blockExternal(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const header = page.locator('header.site-navbar');
    await expect(header).toHaveClass(/site-navbar--overlay/);

    const box = await header.boundingBox();
    expect(box).not.toBeNull();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThan(120);

    // The sticky variant belongs to the other public pages.
    await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('header.site-navbar')).not.toHaveClass(/site-navbar--overlay/);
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

  test('the mobile menu opens the same panel on home and gallery', async ({ page }) => {
    await blockExternal(page);
    await page.setViewportSize({ width: 320, height: 640 });

    for (const path of ['/', '/gallery/']) {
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
