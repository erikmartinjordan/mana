const { test, expect } = require('@playwright/test');

// Keep the suite deterministic and fast: no third-party fonts, tiles or
// Firestore reads. The language selector works entirely on the local markup.
async function blockExternal(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/i, (route) => route.abort());
}

test('home uses the shared language selector and metadata', async ({ page }) => {
  await blockExternal(page);
  await page.addInitScript(() => {
    localStorage.removeItem('mana-lang');
    localStorage.removeItem('mana-landing-lang');
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });

  const langBtn = page.locator('#lang-btn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page).toHaveTitle(/Diseña mapas con claridad/i);
  await expect(langBtn).toHaveText('EN');
  await expect(langBtn).toHaveAttribute('aria-label', /Idioma actual: español/i);
  await expect(page.locator('.site-footer__tagline')).toHaveText('Mapas claros, decisiones acertadas.');

  await langBtn.click();

  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle(/Design maps with clarity/i);
  await expect(langBtn).toHaveText('ES');
  await expect(langBtn).toHaveAttribute('aria-label', /Current language: English.*Switch to Spanish/i);
  await expect(page.locator('h1')).toContainText('Clear maps.');
  await expect(page.locator('.site-footer__tagline')).toHaveText('Clear maps, right decisions.');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Maña Maps — Design maps with clarity');
  await expect(page.locator('meta[name="twitter:image:alt"]')).toHaveAttribute('content', 'Maña Maps — Online map editor');
  expect(await page.evaluate(() => localStorage.getItem('mana-lang'))).toBe('en');
});

test('the selected language survives home → gallery → pricing → news → landing → home', async ({ page }) => {
  await blockExternal(page);
  await page.addInitScript(() => {
    localStorage.setItem('mana-lang', 'en');
    localStorage.removeItem('mana-landing-lang');
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#lang-btn')).toHaveAttribute('aria-label', /Current language: English/i);
  await expect(page.locator('h1')).toContainText('Clear maps.');

  await page.goto('/gallery/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Maña Maps — Gallery');
  await expect(page.locator('h1')).toHaveText('Map gallery');
  // The gallery still uses its own topbar (a separate backlog task unifies it
  // with the shared navbar); its own strings must follow the same language.
  await expect(page.locator('.topbar-more summary')).toHaveText('Menu');
  await expect(page.locator('.topbar-actions .btn-primary')).toHaveText('Create map');
  await expect(page.locator('#lang-btn')).toHaveAttribute('aria-label', /Current language: English/i);

  await page.goto('/pricing/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Pricing · Maña Maps');
  await expect(page.locator('h1')).toHaveText('Pricing');
  await expect(page.locator('.site-navbar__cta')).toHaveText('Open app');

  await page.goto('/news/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('News in maps — Maña Maps');
  await expect(page.locator('h1')).toHaveText('Current affairs, explained with maps');
  await expect(page.locator('.site-footer__tagline')).toHaveText('Clear maps, right decisions.');
  await expect(page.locator('#lang-btn')).toHaveText('ES');

  await page.goto('/gallery/antenas-moviles-espana/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.site-navbar__cta')).toHaveText('Open app');
  await expect(page.locator('.site-footer__tagline')).toHaveText('Clear maps, right decisions.');
  await expect(page.locator('#lang-btn')).toHaveText('ES');
  await expect(page.locator('.breadcrumb a').first()).toHaveText('Home');

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('h1')).toContainText('Clear maps.');

  // Switching back on the landing keeps the shared key and the Spanish copy.
  await page.goto('/gallery/antenas-moviles-espana/', { waitUntil: 'domcontentloaded' });
  await page.locator('#lang-btn').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('.site-navbar__cta')).toHaveText('Abrir app');
  await expect(page.locator('.breadcrumb a').first()).toHaveText('Inicio');
  expect(await page.evaluate(() => localStorage.getItem('mana-lang'))).toBe('es');
});

test('mobile navigation and language button fit without overflow', async ({ page }) => {
  await blockExternal(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => localStorage.setItem('mana-lang', 'en'));

  await page.goto('/news/', { waitUntil: 'domcontentloaded' });
  const langBtn = page.locator('#lang-btn');
  await expect(langBtn).toBeVisible();
  const box = await langBtn.evaluate((element) => element.getBoundingClientRect().toJSON());
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(320);
  expect(await page.locator('body').evaluate((body) => body.scrollWidth <= window.innerWidth)).toBe(true);
});
