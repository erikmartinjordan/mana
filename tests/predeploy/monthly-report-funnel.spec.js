// ── monthly-report-funnel.spec.js ─
// Regresión del embudo mapa→cuenta y de la atribución del descubrimiento
// interno en el informe mensual (BACKLOG 29-11, directiva 2026-11 prioridades 1
// y 3). `cta_click`, `login`, `map_saved` y `discovery_click` se emiten desde
// la app; si el informe deja de contarlos, la siguiente directiva mensual vuelve
// a decidir a ciegas qué colocación interna mueve visitas y dónde se rompe el
// paso a cuenta.
const { test, expect } = require('@playwright/test');
const { buildReport, markdownSkeleton } = require('../../scripts/tools/monthly-report-metrics');

const MONTH = '2026-10';
const ts = (iso) => iso;

function event(name, timestamp, params) {
  return params === undefined
    ? { name, timestamp }
    : { name, timestamp, params };
}

const MAPS = [
  { _id: 'mapa-con-trafico', slug: 'mapa-con-trafico', title: 'Con tráfico', isPublished: true, views: 40, featureCount: 10 },
  { _id: 'mapa-apenas-visto', slug: 'mapa-apenas-visto', title: 'Apenas visto', isPublished: true, views: 2, featureCount: 12 },
  { _id: 'mapa-invisible', slug: 'mapa-invisible', title: 'Invisible', isPublished: true, views: 0, featureCount: 8 },
  { _id: 'enlace-compartido', slug: 'enlace-compartido', title: 'Compartido', isPublished: true, unlisted: true, views: 0, featureCount: 3 },
];

const EVENTS = [
  // Sesiones del mes (QA incluido en los eventos de producto, no aquí).
  event('sessionstart', ts('2026-10-02T09:00:00.000Z')),
  event('sessionstart', ts('2026-10-05T09:00:00.000Z')),
  // Vistas de mapa y embudo de activación.
  event('mapview', ts('2026-10-02T09:01:00.000Z'), { slug: 'mapa-con-trafico' }),
  event('cta_click', ts('2026-10-02T09:02:00.000Z'), { target: 'save_map', source: 'gallery_slug' }),
  event('cta_click', ts('2026-10-02T09:03:00.000Z'), { target: 'save_map', source: 'static_landing' }),
  event('cta_click', ts('2026-10-06T09:03:00.000Z'), { target: 'create_map', source: 'gallery_slug' }),
  event('login', ts('2026-10-06T09:04:00.000Z'), { method: 'google' }),
  event('signup', ts('2026-10-06T09:05:00.000Z'), { method: 'email' }),
  event('map_saved', ts('2026-10-06T09:06:00.000Z'), { source: 'gallery_slug' }),
  // Descubrimiento interno: dos clics de la misma landing a un mapa invisible.
  event('discovery_click', ts('2026-10-07T10:00:00.000Z'), { source: 'mapa-con-trafico', target: 'mapa-invisible', placement: 'related' }),
  event('discovery_click', ts('2026-10-07T10:05:00.000Z'), { source: 'mapa-con-trafico', target: 'mapa-invisible', placement: 'related' }),
  event('discovery_click', ts('2026-10-08T10:00:00.000Z'), { source: 'mapa-con-trafico', target: 'mapa-apenas-visto', placement: 'news' }),
  // Mes anterior: sirve para comparar el embudo.
  event('sessionstart', ts('2026-09-10T10:00:00.000Z')),
  event('mapview', ts('2026-09-10T10:01:00.000Z'), { slug: 'mapa-con-trafico' }),
  event('mapview', ts('2026-09-11T10:01:00.000Z'), { slug: 'mapa-con-trafico' }),
  event('mapview', ts('2026-09-12T10:01:00.000Z'), { slug: 'mapa-con-trafico' }),
  event('cta_click', ts('2026-09-12T10:02:00.000Z'), { target: 'create_map', source: 'home' }),
  event('discovery_click', ts('2026-09-12T10:03:00.000Z'), { source: 'mapa-con-trafico', target: 'mapa-invisible', placement: 'preview' }),
];

test('monthly report counts the activation funnel events', () => {
  const report = buildReport(MONTH, EVENTS, MAPS);

  for (const name of ['cta_click', 'login', 'map_saved', 'discovery_click']) {
    expect(report.product_events[name]).toBeTruthy();
  }
  expect(report.product_events.cta_click).toEqual({ month: 3, previous_month: 1, all_time: 4 });
  expect(report.product_events.map_saved).toEqual({ month: 1, previous_month: 0, all_time: 1 });
  expect(report.product_events.discovery_click).toEqual({ month: 3, previous_month: 1, all_time: 4 });

  const funnel = report.funnel;
  expect(funnel.map_views).toBe(1);
  expect(funnel.cta_clicks).toBe(3);
  expect(funnel.signups).toBe(1);
  expect(funnel.logins).toBe(1);
  expect(funnel.maps_saved).toBe(1);
  expect(funnel.previous_month).toEqual({ map_views: 3, cta_clicks: 1, signups: 0, logins: 0, maps_saved: 0 });

  // Desglose por destino y por origen del CTA: es lo que dice si el botón de
  // «guardar» del visor o el de crear mapa es el que se pulsa.
  expect(funnel.cta_by_target).toEqual([
    { name: 'save_map', count: 2 },
    { name: 'create_map', count: 1 },
  ]);
  expect(funnel.cta_by_source).toEqual([
    { name: 'gallery_slug', count: 2 },
    { name: 'static_landing', count: 1 },
  ]);

  // Tasas: 3 CTA sobre 1 vista, 1 signup sobre 3 CTA y 1 guardado sobre 1 vista.
  expect(funnel.rates.cta_per_100_map_views).toBe(300);
  expect(funnel.rates.signup_per_100_cta).toBe(33.3);
  expect(funnel.rates.save_per_100_map_views).toBe(100);
});

test('monthly report attributes internal discovery clicks to placements', () => {
  const report = buildReport(MONTH, EVENTS, MAPS);
  const discovery = report.discovery;

  expect(discovery.clicks).toBe(3);
  expect(discovery.previous_month).toBe(1);
  expect(discovery.by_placement).toEqual([
    { name: 'related', count: 2 },
    { name: 'news', count: 1 },
  ]);
  expect(discovery.distinct_targets).toBe(2);
  expect(discovery.top_pairs).toEqual([
    { source: 'mapa-con-trafico', target: 'mapa-invisible', count: 2 },
    { source: 'mapa-con-trafico', target: 'mapa-apenas-visto', count: 1 },
  ]);

  // El corte es el mismo que la auditoría (≤2 visitas): el mapa invisible y el
  // apenas visto entran, el que tiene tráfico queda fuera y el enlace
  // compartido no cuenta porque no es catálogo.
  expect(discovery.low_view_targets).toEqual([
    { slug: 'mapa-invisible', views: 0, clicks: 2 },
    { slug: 'mapa-apenas-visto', views: 2, clicks: 1 },
  ]);
});

test('monthly report tolerates funnel events without params', () => {
  const events = [
    event('cta_click', ts('2026-10-02T09:01:00.000Z')),
    event('discovery_click', ts('2026-10-02T09:02:00.000Z'), { source: 'mapa-con-trafico' }),
  ];
  const report = buildReport(MONTH, events, MAPS);

  expect(report.funnel.cta_clicks).toBe(1);
  expect(report.funnel.cta_by_target).toEqual([{ name: 'sin_dato', count: 1 }]);
  expect(report.funnel.cta_by_source).toEqual([{ name: 'sin_dato', count: 1 }]);
  // Sin vistas no hay denominador: «sin datos» no es «0 %».
  expect(report.funnel.rates.cta_per_100_map_views).toBeNull();
  expect(report.funnel.rates.save_per_100_map_views).toBeNull();
  // Con clics pero sin signups el denominador sí existe: 0 %.
  expect(report.funnel.rates.signup_per_100_cta).toBe(0);
  expect(report.discovery.clicks).toBe(1);
  expect(report.discovery.top_pairs).toEqual([
    { source: 'mapa-con-trafico', target: 'sin_dato', count: 1 },
  ]);
  expect(report.discovery.by_placement).toEqual([{ name: 'sin_dato', count: 1 }]);
});

test('monthly report markdown shows the funnel and discovery summary', () => {
  const report = buildReport(MONTH, EVENTS, MAPS);
  const md = markdownSkeleton(report);

  expect(md).toContain('## Embudo y descubrimiento');
  expect(md).toContain('| Clics en CTA (`cta_click`) | 3 | 1 |');
  expect(md).toContain('| Mapas guardados (`map_saved`) | 1 | 0 |');
  expect(md).toContain('CTA por cada 100 vistas 300%');
  expect(md).toContain('Descubrimiento interno: 3 clics (related 2 · news 1).');
  expect(md).toContain('Mapas con ≤2 visitas que reciben clics: mapa-invisible (2), mapa-apenas-visto (1).');
});
