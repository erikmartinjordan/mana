#!/usr/bin/env node
// ── gen-ganador-provincia-29n.js ─
// Genera data/maps/ganador-provincia-29n-espana.geojson:
//   coropleta provincial «Ganador por provincia en las generales del 29N».
//
// Datos: data/sources/elecciones-29n-2026/escrutinio-29n-2026.json
//   Ministerio del Interior — resultados provisionales del escrutinio del
//   29 de noviembre de 2026 (Congreso) por circunscripción. Nacional: 99,99 %
//   de mesas escrutadas; Lleida 99,82 % y Sevilla 99,96 %. El escrutinio
//   general oficial se celebra del 4 al 7 de diciembre de 2026.
// Geometría: data/sources/housing-price-spain/nuts3-es-2021.geojson
//   (Eurostat GISCO NUTS-3 2021, escala 1:3M, EPSG:4326). Las 7 NUTS-3 de
//   Canarias se agrupan en sus 2 provincias y las 3 de Baleares en una.
//   Recorte + simplificación Douglas–Peucker y descarte de islas menores de
//   0,0005°² (~5 km²), igual que gen-housing-price-spain.js.
//
// Paleta: cualitativa por partido (variable categórica, excepción justificada
// a la rampa mono de §3) con los colores oficiales del escrutinio: PP azul,
// PSOE rojo y EH Bildu verde. Borde blanco fino.
//
// Uso: node scripts/maps/gen-ganador-provincia-29n.js
'use strict';
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SRC_DATA = path.join(ROOT, 'data', 'sources', 'elecciones-29n-2026', 'escrutinio-29n-2026.json');
const SRC_GEOM = path.join(ROOT, 'data', 'sources', 'housing-price-spain', 'nuts3-es-2021.geojson');
const PROV_INFO = path.join(ROOT, 'data', 'sources', 'housing-price-spain', 'provincias.json');
const OUT = path.join(ROOT, 'data', 'maps', 'ganador-provincia-29n-espana.geojson');

const GROUP_NAME = 'Ganador por provincia';
const GROUP_ID = 'ganador-provincia-29n';
const LEGEND_KEY = 'Ganador';
const SIMPLIFY_TOLERANCE = 0.008; // grados (~0,9 km)
const MIN_PART_AREA = 0.0005;     // grados² (~5 km²)
const ELECTION_LABEL = 'Elecciones generales del 29 de noviembre de 2026';

const FAMILY_LABEL = { PP: 'PP', PSOE: 'PSOE', 'EH Bildu': 'EH Bildu' };
const FAMILY_NAME = {
  PP: 'Partido Popular',
  PSOE: 'Partido Socialista Obrero Español (PSOE)',
  'EH Bildu': 'Euskal Herria Bildu',
};

// Douglas–Peucker (tolerancia en grados) + redondeo a 3 decimales (~100 m).
function simplifyLine(points, tol) {
  if (points.length <= 2) return points.map(p => [round3(p[0]), round3(p[1])]);
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxDist = -1, idx = -1;
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((points[i][0] - ax) * dx + (points[i][1] - ay) * dy) / len2));
      const px = ax + t * dx, py = ay + t * dy;
      const d = (points[i][0] - px) ** 2 + (points[i][1] - py) ** 2;
      if (d > maxDist) { maxDist = d; idx = i; }
    }
    if (maxDist > tol * tol && idx > 0) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]).map(p => [round3(p[0]), round3(p[1])]);
}
const round3 = n => Math.round(n * 1000) / 1000;

function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] * ring[i][1]) - (ring[i][0] * ring[j][1]);
  }
  return Math.abs(a / 2);
}

function mergeProvinceGeometry(polys) {
  const parts = [];
  for (const poly of polys) {
    const simplified = poly.map((ring, i) => simplifyLine(ring, i === 0 ? SIMPLIFY_TOLERANCE : SIMPLIFY_TOLERANCE / 2));
    const outer = simplified[0];
    if (!outer || outer.length < 4) continue;
    if (ringArea(outer) < MIN_PART_AREA) continue;
    const closed = simplified.map(r => {
      if (!r.length) return r;
      const first = r[0], last = r[r.length - 1];
      return (first[0] === last[0] && first[1] === last[1]) ? r : r.concat([[first[0], first[1]]]);
    });
    if (closed[0].length < 4) continue;
    parts.push(closed);
  }
  return parts.length === 1
    ? { type: 'Polygon', coordinates: parts[0] }
    : { type: 'MultiPolygon', coordinates: parts };
}

const fmtNum = (n, dec = 1) => {
  const [ent, frac] = n.toFixed(dec).split('.');
  const grouped = ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return dec > 0 ? `${grouped},${frac}` : grouped;
};
const fmtInt = n => fmtNum(n, 0);

function labelStyle() {
  return {
    enabled: true, fontSize: 12, fontFamily: 'DM Sans, sans-serif',
    fontWeight: '600', color: '#1e293b', haloWidth: 3, haloColor: '#FFFFFF',
    placement: 'point', field: '_manaName',
  };
}

function main() {
  if (!fs.existsSync(SRC_DATA)) { console.error('ERROR: falta', SRC_DATA); process.exit(1); }
  if (!fs.existsSync(SRC_GEOM)) { console.error('ERROR: falta', SRC_GEOM); process.exit(1); }
  if (!fs.existsSync(PROV_INFO)) { console.error('ERROR: falta', PROV_INFO); process.exit(1); }
  const data = JSON.parse(fs.readFileSync(SRC_DATA, 'utf8'));
  const geo = JSON.parse(fs.readFileSync(SRC_GEOM, 'utf8'));
  const records = data.provinces;
  if (!Array.isArray(records) || records.length !== 52) {
    console.error(`ERROR: se esperaban 52 provincias, hay ${records && records.length}`);
    process.exit(1);
  }

  const byNuts = new Map();
  for (const f of geo.features) {
    const id = f.properties && f.properties.NUTS_ID;
    if (id) byNuts.set(id, f);
  }
  const provInfo = new Map();
  for (const p of JSON.parse(fs.readFileSync(PROV_INFO, 'utf8')).provinces) provInfo.set(p.code, p);

  const features = [];
  const used = new Set();
  const counts = {};
  for (const rec of records) {
    const info = provInfo.get(rec.code);
    if (!info) { console.error(`ERROR: sin geometría para la provincia ${rec.code} ${rec.name}`); process.exit(1); }
    const missing = info.nuts.filter(n => !byNuts.has(n));
    if (missing.length) { console.error(`ERROR: NUTS ausentes para ${info.name}: ${missing.join(', ')}`); process.exit(1); }
    const polys = [];
    for (const n of info.nuts) {
      const g = byNuts.get(n).geometry;
      if (g.type === 'Polygon') polys.push(g.coordinates);
      else if (g.type === 'MultiPolygon') polys.push(...g.coordinates);
      used.add(n);
    }
    const geometry = mergeProvinceGeometry(polys);
    const family = rec.winnerFamily;
    const color = rec.winnerColor;
    if (!FAMILY_LABEL[family] || !/^#[0-9a-fA-F]{6}$/.test(color)) {
      console.error(`ERROR: familia/color inválido en ${info.name}: ${family} ${color}`);
      process.exit(1);
    }
    counts[family] = (counts[family] || 0) + 1;
    const seats = Number(rec.winnerSeats) || 0;
    const candidacy = `${rec.winnerSiglas} — ${rec.winnerParty}`;
    const second = rec.secondSiglas
      ? `${rec.secondSiglas} — ${fmtInt(rec.secondVotes)} votos (${fmtNum(rec.secondPct)} %)`
      : 'Sin segunda candidatura';
    const props = {
      _manaName: info.name,
      name: info.name,
      _manaGroupName: GROUP_NAME,
      _manaGroupId: GROUP_ID,
      _manaLabelStyle: labelStyle(),
      _manaColor: color,
      _manaFillOpacity: 0.9,
      _manaWeight: 0.6,
      _manaBorderColor: '#FFFFFF',
      'Provincia': info.name,
      'Comunidad autónoma': info.ccaa,
      'Código': `ES-${rec.code}`,
      'Ganador': FAMILY_LABEL[family],
      'Partido': FAMILY_NAME[family],
      'Candidatura': candidacy,
      'Segunda candidatura': second,
      'Cita electoral': ELECTION_LABEL,
      'Dato': `${FAMILY_LABEL[family]} gana en ${info.name} con ${fmtInt(rec.winnerVotes)} votos (${fmtNum(rec.winnerPct)} %) y ${seats} ${seats === 1 ? 'escaño' : 'escaños'}; participación ${fmtNum(rec.turnout)} %.`,
      'Description': `${info.name} (${info.ccaa}) — ${candidacy} es la candidatura más votada con ${fmtInt(rec.winnerVotes)} votos (${fmtNum(rec.winnerPct)} %) y ${seats} ${seats === 1 ? 'escaño' : 'escaños'}. Participación: ${fmtNum(rec.turnout)} %. Escrutado: ${fmtNum(rec.scrutinyPct)} %. Fuente: Ministerio del Interior, resultados provisionales del 29-N de 2026.`,
    };
    features.push({ type: 'Feature', properties: props, geometry });
  }

  const orphans = geo.features.filter(f => !used.has(f.properties.NUTS_ID));
  if (orphans.length) console.warn('WARN: NUTS sin provincia asignada:', orphans.map(f => f.properties.NUTS_ID).join(', '));

  const out = { type: 'FeatureCollection', features };
  const text = JSON.stringify(out);

  const hexOk = features.every(f => /^#[0-9a-fA-F]{6}$/.test(f.properties._manaColor));
  const haloOk = features.every(f => f.properties._manaLabelStyle && f.properties._manaLabelStyle.haloWidth >= 2 && f.properties._manaLabelStyle.enabled === true);
  let coordsOk = true;
  const walk = c => {
    if (typeof c[0] === 'number') {
      if (c[0] < -180 || c[0] > 180 || c[1] < -90 || c[1] > 90) coordsOk = false;
    } else c.forEach(walk);
  };
  features.forEach(f => walk(f.geometry.coordinates));
  const names = new Set(features.map(f => f.properties._manaName));
  const families = new Set(features.map(f => f.properties.Ganador));
  const withData = features.filter(f => f.properties.Ganador && f.properties.Dato && f.properties.Description).length;

  console.log(`features: ${features.length} | con dato: ${withData} | KB: ${(text.length / 1024).toFixed(1)}`);
  console.log(`hex: ${hexOk} | halo: ${haloOk} | coords: ${coordsOk} | uniqueNames: ${names.size === features.length}`);
  console.log(`familias: ${[...families].sort().join(', ')} | recuento: ${JSON.stringify(counts)}`);
  console.log(`primeras: ${features.slice(0, 5).map(f => `${f.properties._manaName} (${f.properties.Ganador})`).join(' | ')}`);

  const ok = hexOk && haloOk && coordsOk && names.size === features.length &&
    features.length === 52 && families.size === 3 && text.length <= 1048576;
  if (!ok) { console.error('VALIDATION FAILED'); process.exit(1); }

  fs.writeFileSync(OUT, text, 'utf8');
  console.log('OK →', OUT);
}

main();
