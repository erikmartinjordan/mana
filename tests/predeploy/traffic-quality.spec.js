const { test, expect } = require('@playwright/test');
const { buildReport, markdownSkeleton, trafficKind } = require('../../scripts/tools/monthly-report-metrics');

// Regresión de la prioridad 1 de la directiva 2026-12: el +124,9 % de
// noviembre era casi todo «directo», así que el informe no puede seguir
// contando cada sessionstart como lector. tracking.js añade un bloque `ua`
// derivado (webdriver/headless/navegador/móvil, sin user-agent completo) y
// enriquece `location` con ASN, organización y flags de ipwho.is. El generador
// del informe clasifica cada sesión y publica `traffic_quality` + `shares`.

const IPWHO = {
  success: true,
  country: 'Spain',
  city: 'Barcelona',
  latitude: 41.3874,
  longitude: 2.1686,
  connection: { asn: 16509, org: 'Amazon.com, Inc.', isp: 'Amazon', domain: 'amazon.com' },
  security: { anonymous: false, proxy: false, vpn: false, tor: false, hosting: true },
};

function decodeField(v) {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) {
    const out = {};
    for (const [k, value] of Object.entries(v.mapValue.fields || {})) out[k] = decodeField(value);
    return out;
  }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeField);
  return undefined;
}

function decodeEvent(post) {
  const out = {};
  for (const [k, v] of Object.entries(post.fields || {})) out[k] = decodeField(v);
  return out;
}

async function bootTracking(page, { queue = [] } = {}) {
  const written = [];
  await page.route(/^https:\/\/ipwho\.is\/?/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(IPWHO),
  }));
  await page.route(/^https:\/\/firestore\.googleapis\.com\//, async (route) => {
    if (route.request().method() === 'POST') written.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"name":"projects/x/databases/(default)/documents/events/1"}' });
  });
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate((q) => {
    localStorage.removeItem('mana-notrack');
    window.__manaTrackQueue = q;
    // Sin SDK de Firebase en /404.html: se usa el fallback REST, que es lo que
    // interesa capturar para ver el payload real.
    window.MANA_FIREBASE_ENV = 'pro';
    window.MANA_FIREBASE_CONFIGS = { pro: { projectId: 'demo', apiKey: 'test-key' } };
  }, queue);
  await page.addScriptTag({ url: '/js/tracking.js' });
  return { written: () => written.map(decodeEvent) };
}

test('sessionstart sends derived user-agent signals and network classification', async ({ page }) => {
  const { written } = await bootTracking(page);
  await expect.poll(() => written().some((e) => e.name === 'sessionstart')).toBe(true);
  const session = written().find((e) => e.name === 'sessionstart');
  expect(session.params.path).toBe('/404.html');
  // Playwright usa Chromium headless: webdriver y el UA de automatización se
  // detectan, pero no se guarda el user-agent completo.
  expect(session.params.ua).toEqual({ webdriver: true, headless: true, mobile: false, browser: 'Chrome' });
  expect(JSON.stringify(session.params.ua)).not.toContain('Mozilla');
  expect(session.params.location).toMatchObject({
    country: 'Spain',
    city: 'Barcelona',
    asn: 16509,
    org: 'Amazon.com, Inc.',
    hosting: true,
  });
  expect(trafficKind({ name: 'sessionstart', params: session.params })).toBe('automated');
});

test('events fired before tracking.js loads are queued and flushed', async ({ page }) => {
  const { written } = await bootTracking(page, {
    queue: [{ name: 'share', params: { source: 'gallery_card' } }],
  });
  await expect.poll(() => written().some((e) => e.name === 'share')).toBe(true);
  const share = written().find((e) => e.name === 'share');
  expect(share.params.source).toBe('gallery_card');
});

test('monthly report separates human, datacenter, automated and unclassified traffic', () => {
  const at = (day, hour) => new Date(Date.UTC(2026, 11, day, hour, 0, 0)).toISOString();
  const loc = (asn, org, extra = {}) => ({ asn, org, country: 'Spain', city: 'Barcelona', ...extra });
  const ua = (extra = {}) => ({ webdriver: false, headless: false, mobile: false, browser: 'Chrome', ...extra });
  const session = (day, params) => ({ name: 'sessionstart', timestamp: at(day, 9), params });
  const events = [];

  for (let i = 0; i < 4; i++) {
    events.push(session(2 + i, { referrer: 'https://www.google.com/', path: '/gallery/' + i, location: loc(3352, 'Telefonica'), ua: ua() }));
  }
  for (let i = 0; i < 3; i++) {
    events.push(session(6 + i, { referrer: '', path: '/', location: loc(3352, 'Telefonica'), ua: ua() }));
  }
  for (let i = 0; i < 2; i++) {
    events.push(session(9 + i, { referrer: '', path: '/gallery/', location: loc(16509, 'Amazon.com, Inc.', { hosting: true }), ua: ua() }));
  }
  events.push(session(11, { referrer: '', path: '/api', ua: ua({ headless: true }) }));
  // Evento antiguo sin ASN ni UA: no se puede clasificar, pero tampoco se
  // cuenta como humano verificado.
  events.push(session(12, { referrer: '', path: '/news/' }));
  events.push({ name: 'share', timestamp: at(13, 10), params: { source: 'gallery_card' } });
  events.push({ name: 'share', timestamp: at(14, 10), params: { source: 'static_map', network: 'copy_link' } });

  const previous = [
    { name: 'sessionstart', timestamp: new Date(Date.UTC(2026, 10, 10, 9, 0, 0)).toISOString(), params: { referrer: '', path: '/', location: loc(3352, 'Telefonica'), ua: ua() } },
    { name: 'share', timestamp: new Date(Date.UTC(2026, 10, 11, 9, 0, 0)).toISOString(), params: { source: 'static_map' } },
  ];

  const report = buildReport('2026-12', [...events, ...previous], []);

  expect(report.sessions.external).toBe(11);
  expect(report.traffic_quality).toMatchObject({
    automated: 1,
    datacenter: 2,
    suspect: 3,
    suspect_pct: 27.3,
    human_verified: 7,
    human_estimated: 8,
    unclassified: 1,
  });
  expect(report.sessions.human_estimated).toBe(8);
  expect(report.sessions.previous_human_estimated).toBe(1);
  expect(report.sessions.human_delta_pct).toBe(700);
  expect(report.traffic_quality.signals).toMatchObject({ with_asn: 9, with_ua: 10, with_hosting_flag: 2 });
  expect(report.traffic_quality.top_asns.find((r) => r.name === 'AS16509 Amazon.com, Inc.')).toEqual({ name: 'AS16509 Amazon.com, Inc.', count: 2 });

  // El directo se lee sobre tráfico humano: 4 de 8 sesiones atribuibles.
  expect(report.sources.human_direct_pct).toBe(50);
  expect(report.sources.human_search_pct).toBe(50);
  expect(report.sources.human_categories.find((c) => c.name === 'buscadores')).toMatchObject({ count: 4, pct: 50 });

  expect(report.shares).toMatchObject({ month: 2, previous_month: 1, all_time: 3 });
  expect(report.shares.this_month_by_source).toEqual([
    { name: 'gallery_card', count: 1 },
    { name: 'static_map', count: 1 },
  ]);
  expect(report.shares.previous_month_by_source).toEqual([{ name: 'static_map', count: 1 }]);
  // El desglose por red también viaja al JSON: copy_link y el share sin red.
  expect(report.shares.this_month_by_network).toEqual([
    { name: 'copy_link', count: 1 },
    { name: 'sin_dato', count: 1 },
  ]);
  expect(report.shares.previous_month_by_network).toEqual([{ name: 'sin_dato', count: 1 }]);

  // El esqueleto Markdown debe publicar ambos bloques para que el informe se
  // redacte sin volver a consultar Firestore.
  const md = markdownSkeleton(report);
  expect(md).toContain('| Sesiones humanas estimadas | 8 |');
  expect(md).toContain('## Calidad del tráfico');
  expect(md).toContain('| Centro de datos / proxy | 2 |');
  expect(md).toContain('Directo sobre tráfico humano: 50%');
  expect(md).toContain('## Compartir');
  expect(md).toContain('| Fuente | Este mes | Mes anterior |');
  expect(md).toContain('| static_map | 1 | 1 |');
  expect(md).toContain('| Red | Este mes | Mes anterior |');
  expect(md).toContain('| copy_link | 1 | 0 |');
});

test('trafficKind ignores consumer ISPs and flags hosting/VPN networks', () => {
  const base = { name: 'sessionstart' };
  expect(trafficKind({ ...base, params: { location: { asn: 3352, org: 'Telefonica de Espana' }, ua: { browser: 'Safari' } } })).toBe('human');
  expect(trafficKind({ ...base, params: { location: { asn: 24940, org: 'Hetzner Online GmbH' } } })).toBe('datacenter');
  expect(trafficKind({ ...base, params: { location: { asn: 9001, org: 'Cliente', vpn: true } } })).toBe('datacenter');
  expect(trafficKind({ ...base, params: { location: { asn: 9002, org: 'Cliente' }, ua: { webdriver: true } } })).toBe('automated');
  expect(trafficKind({ ...base, params: {} })).toBe('unclassified');
});
