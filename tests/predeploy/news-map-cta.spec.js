const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { insertCta, mapSlug } = require('../../scripts/tools/add-news-map-cta');

// CTA de mapa en el cuerpo de News (prioridad 2 de la directiva 2026-12). El
// informe ya medía el clic artículo→mapa de los enlaces existentes; cada pieza
// necesita además un CTA propio fuera del mapa embebido y del pie
// `.footer-cta-dark`, que sigue llevando solo su CTA. El bloque es HTML
// estático (visible sin JavaScript) y se mide como `placement: body_cta`.

const repoRoot = path.resolve(__dirname, '..', '..');
const siteRoot = path.join(repoRoot, 'site');
const NEWS_DIRS = [
  { dir: ['news'], lang: 'es' },
  { dir: ['en', 'news'], lang: 'en' },
];
// Piezas donde un CTA de mapa se retiró a propósito (commit 5bd3ea17).
const EXCLUDED = new Set(['rebote-ia-bolsa-laboratorios', 'ai-rebound-fourteen-cities']);

function articles() {
  const list = [];
  for (const source of NEWS_DIRS) {
    const dir = path.join(siteRoot, ...source.dir);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(dir, entry.name, 'index.html');
      if (!fs.existsSync(file)) continue;
      list.push({ file, lang: source.lang, name: entry.name, html: fs.readFileSync(file, 'utf8') });
    }
  }
  return list;
}

test('every News article with a map has one body map CTA to its landing', () => {
  let withCta = 0;
  for (const article of articles()) {
    const slug = mapSlug(article.html);
    const count = (article.html.match(/class="map-cta"/g) || []).length;
    if (!slug || EXCLUDED.has(article.name)) {
      // Sin mapa no hay CTA de mapa; las piezas excluidas tampoco lo recuperan.
      expect(count, article.file).toBe(0);
      continue;
    }
    withCta += 1;
    expect(count, article.file).toBe(1);

    const cta = article.html.indexOf('<aside class="map-cta"');
    const link = article.html.match(/<a class="map-cta__link" href="([^"]+)">([^<]+)<\/a>/);
    expect(link, article.file).not.toBeNull();
    expect(link[1], article.file).toBe('/gallery/' + slug + '/');
    expect(link[2].trim().length, article.file).toBeGreaterThan(8);

    // Fuera del mapa embebido: el CTA es una colocación distinta.
    const embed = article.html.indexOf('<section class="map-embed"');
    if (embed !== -1) {
      const embedEnd = article.html.indexOf('</section>', embed);
      expect(cta, article.file).toBeGreaterThan(embedEnd);
    }
    // Fuera del pie: `footer-cta-dark` solo lleva su CTA.
    const footer = article.html.indexOf('class="footer-cta-dark"');
    expect(footer, article.file).toBeGreaterThan(-1);
    expect(cta, article.file).toBeLessThan(footer);
    expect(article.html.slice(footer)).not.toContain('map-cta');
    // El CTA va en el cuerpo, después de la entradilla y no en las fuentes.
    expect(article.html.indexOf('class="map-cta"'), article.file)
      .toBeGreaterThan(article.html.indexOf('class="key-data"'));
    expect(article.html.indexOf('class="map-cta"'), article.file)
      .toBeLessThan(article.html.indexOf('<section class="sources"'));
  }
  expect(withCta).toBe(90);
});

test('the CTA generator is idempotent and skips articles without a map', () => {
  const sample = [
    '<html data-map-slug="internet-users-world"><body><article class="post">',
    '    <div class="key-data"><div><strong>1</strong><span>dato</span></div></div>',
    '    <section class="sources"><h2>Fuentes</h2></section>',
    '    <div class="footer-cta-dark"></div>',
    '</article></body></html>',
  ].join('\n');
  const first = insertCta(sample, 'es', { article: 'pieza' });
  expect(first.changed).toBe(true);
  expect(first.html).toContain('<a class="map-cta__link" href="/gallery/internet-users-world/">');
  const second = insertCta(first.html, 'es', { article: 'pieza' });
  expect(second.changed).toBe(false);
  expect(second.reason).toBe('already');
  expect((second.html.match(/class="map-cta"/g) || []).length).toBe(1);

  const plain = '<html data-slug="x"><body><article class="post"></article></body></html>';
  expect(insertCta(plain, 'es', { article: 'x' }).reason).toBe('no-map');

  const excluded = '<html data-map-slug="internet-users-world"><body><article class="post"></article></body></html>';
  expect(insertCta(excluded, 'es', { article: 'rebote-ia-bolsa-laboratorios' }).reason).toBe('excluded');
});

async function bootNewsPage(page, lang = 'es') {
  await page.route(/^https:\/\/ipwho\.is\//, (route) => route.abort());
  await page.route(/^https:\/\/firestore\.googleapis\.com\//, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate((articleLang) => {
    const root = document.documentElement;
    root.setAttribute('lang', articleLang);
    root.setAttribute('data-page-type', 'news');
    root.setAttribute('data-slug', 'pieza-de-prueba');
    root.setAttribute('data-map-slug', 'internet-users-world');
    document.body.innerHTML = `
      <article class="post">
        <aside class="map-cta" aria-label="Mapa interactivo del artículo">
          <p class="map-cta__text"><strong>El mapa completo.</strong> Abre la ficha.</p>
          <a class="map-cta__link" href="/gallery/internet-users-world/">Abrir el mapa completo</a>
        </aside>
        <section class="post-footer">
          <div class="footer-cta-dark"><a href="/map/">Crea un mapa gratis</a></div>
        </section>
      </article>`;
  }, lang);
  await page.addScriptTag({ url: '/js/tracking.js' });
  await page.evaluate(() => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    document.addEventListener('click', (event) => event.preventDefault(), true);
  });
}

test('the body CTA emits article_map_click as body_cta and the footer CTA stays silent', async ({ page }) => {
  await bootNewsPage(page);
  await page.locator('.map-cta__link').click();
  await page.locator('.footer-cta-dark a').click();
  const clicks = await page.evaluate(() => window.__events.filter((e) => e.name === 'article_map_click'));
  expect(clicks).toHaveLength(1);
  expect(clicks[0].params).toEqual({
    slug: 'pieza-de-prueba',
    mapSlug: 'internet-users-world',
    target: 'internet-users-world',
    kind: 'landing',
    placement: 'body_cta',
    lang: 'es',
    matchesArticle: true,
  });
});

test('a published article measures its body CTA against its own map', async ({ page }) => {
  await page.route(/^https:\/\/ipwho\.is\//, (route) => route.abort());
  await page.route(/^https:\/\/firestore\.googleapis\.com\//, (route) => route.abort());
  await page.goto('/news/smi-1286-euros-mapa-europeo/', { waitUntil: 'load' });
  await page.evaluate(() => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    document.addEventListener('click', (event) => event.preventDefault(), true);
  });
  const cta = page.locator('.map-cta .map-cta__link');
  await expect(cta).toHaveAttribute('href', '/gallery/minimum-wage-by-country/');
  await cta.click();
  const clicks = await page.evaluate(() => window.__events.filter((e) => e.name === 'article_map_click'));
  expect(clicks).toHaveLength(1);
  expect(clicks[0].params).toMatchObject({
    slug: 'smi-1286-euros-mapa-europeo',
    mapSlug: 'minimum-wage-by-country',
    target: 'minimum-wage-by-country',
    kind: 'landing',
    placement: 'body_cta',
    lang: 'es',
    matchesArticle: true,
  });
});

test('each language gets its own CTA copy', () => {
  const es = articles().filter((a) => a.lang === 'es' && mapSlug(a.html) && !EXCLUDED.has(a.name));
  const en = articles().filter((a) => a.lang === 'en' && mapSlug(a.html) && !EXCLUDED.has(a.name));
  expect(es.length).toBe(45);
  expect(en.length).toBe(45);
  for (const item of es) {
    expect(item.html, item.file).toContain('Abrir el mapa completo');
    expect(item.html, item.file).not.toContain('Open the full map');
  }
  for (const item of en) {
    expect(item.html, item.file).toContain('Open the full map');
    expect(item.html, item.file).not.toContain('Abrir el mapa completo');
  }
});
