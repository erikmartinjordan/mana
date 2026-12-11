'use strict';
const https = require('https'), fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const RAW_DIR = path.join(ROOT, 'data', 'sources', 'indice-civismo-mundial');
const OUT = path.join(ROOT, 'data', 'maps', 'indice-civismo-mundial.geojson');

const OWID_CSV_URL = 'https://ourworldindata.org/grapher/civil-society-participation-index.csv?csvType=full';
const WB_BASE = 'https://api.worldbank.org/v2/country/all/indicator';
const WB_QUERY = '?format=json&per_page=500&mrnev=1&date=2018:2026';
const NE110_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';
const NE50_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson';

const DATA_SOURCE = 'Maña Maps — índice compuesto de civismo (0–100) a partir de V-Dem v16 (2025), Banco Mundial Worldwide Governance Indicators (2025), UNODC/World Bank (homicidios) y World Bank (PM2,5). Geometrías: Natural Earth 110m/50m.';

const GROUP_NAME = 'Civismo';
const GROUP_ID = 'civismo';
const NUM_KEY = 'Índice de civismo (num)';
const HUE = 168;
const RAMP_STEPS = 9;
const NO_DATA = '#d9d9d9';

const WB_INDICATORS = {
  rule: 'GOV_WGI_RL_SC',
  corruption: 'GOV_WGI_CC_SC',
  stability: 'GOV_WGI_PV_SC',
  homicide: 'VC.IHR.PSRC.P5',
  pm25: 'EN.ATM.PM25.MC.M3',
};

const ADMIN_TO_ES = {
  'United States of America': 'Estados Unidos',
  'United Republic of Tanzania': 'Tanzania',
  'Democratic Republic of the Congo': 'República Democrática del Congo',
  'Republic of the Congo': 'República del Congo',
  'Congo': 'República del Congo',
  "Côte d'Ivoire": 'Costa de Marfil',
  'Ivory Coast': 'Costa de Marfil',
  'Swaziland': 'Suazilandia',
  'eSwatini': 'Suazilandia',
  'Macedonia': 'Macedonia del Norte',
  'North Macedonia': 'Macedonia del Norte',
  'Czech Republic': 'República Checa',
  'Czechia': 'República Checa',
  'South Korea': 'Corea del Sur',
  'North Korea': 'Corea del Norte',
  'Laos': 'Laos',
  'Vietnam': 'Vietnam',
  'Syria': 'Siria',
  'Russia': 'Rusia',
  'Iran': 'Irán',
  'Egypt': 'Egipto',
  'Venezuela': 'Venezuela',
  'Bolivia': 'Bolivia',
  'Micronesia': 'Micronesia',
  'Federated States of Micronesia': 'Micronesia',
  'Brunei': 'Brunéi',
  'Timor-Leste': 'Timor Oriental',
  'East Timor': 'Timor Oriental',
  'Cape Verde': 'Cabo Verde',
  'São Tomé and Principe': 'Santo Tomé y Príncipe',
  'West Bank': 'Palestina',
  'Palestine': 'Palestina',
  'Somaliland': 'Somalilandia',
  'Northern Cyprus': 'República Turca del Norte de Chipre',
  'N. Cyprus': 'República Turca del Norte de Chipre',
  'Kosovo': 'Kosovo',
  'Taiwan': 'Taiwán',
  'Greenland': 'Groenlandia',
  'Falkland Islands': 'Islas Malvinas',
  'Fr. S. Antarctic Lands': 'Tierras Australes y Antárticas Francesas',
  'Solomon Islands': 'Islas Salomón',
  'Marshall Islands': 'Islas Marshall',
  'Saint Kitts and Nevis': 'San Cristóbal y Nieves',
  'Saint Lucia': 'Santa Lucía',
  'Saint Vincent and the Grenadines': 'San Vicente y las Granadinas',
  'Trinidad and Tobago': 'Trinidad y Tobago',
  'Central African Republic': 'República Centroafricana',
  'Equatorial Guinea': 'Guinea Ecuatorial',
  'Papua New Guinea': 'Papúa Nueva Guinea',
  'Bosnia and Herzegovina': 'Bosnia y Herzegovina',
  'Dominican Republic': 'República Dominicana',
  'United Arab Emirates': 'Emiratos Árabes Unidos',
  'United Kingdom': 'Reino Unido',
  'South Africa': 'Sudáfrica',
  'South Sudan': 'Sudán del Sur',
  'United States': 'Estados Unidos',
  'W. Sahara': 'Sáhara Occidental',
  'Gambia': 'Gambia',
  'The Bahamas': 'Bahamas',
  'Bahamas': 'Bahamas',
  'Turks and Caicos Islands': 'Islas Turcas y Caicos',
  'St. Kitts and Nevis': 'San Cristóbal y Nieves',
  'St. Vin. and Gren.': 'San Vicente y las Granadinas',
  'Virgin Islands (U.S.)': 'Islas Vírgenes de EE. UU.',
  'British Virgin Islands': 'Islas Vírgenes Británicas',
  'Cayman Islands': 'Islas Caimán',
  'Sint Maarten': 'Sint Maarten',
  'St. Martin': 'San Martín',
  'Saint Martin': 'San Martín',
  'Faeroe Islands': 'Islas Feroe',
  'Faroe Islands': 'Islas Feroe',
  'Channel Islands': 'Islas del Canal',
  'Isle of Man': 'Isla de Man',
  'Macao': 'Macao',
  'Hong Kong': 'Hong Kong',
};

const ISO3_TO_NE = {
  USA: 'United States of America', KOR: 'South Korea', PRK: 'North Korea',
  RUS: 'Russia', IRN: 'Iran', SYR: 'Syria', LAO: 'Laos', TWN: 'Taiwan',
  PSE: 'West Bank', SSD: 'South Sudan', COD: 'Democratic Republic of the Congo',
  COG: 'Republic of the Congo', CIV: "Côte d'Ivoire", GMB: 'Gambia',
  BHS: 'The Bahamas', TZA: 'Tanzania', MDA: 'Moldova', BRN: 'Brunei',
  MKD: 'Macedonia', SWZ: 'eSwatini', TLS: 'East Timor', CPV: 'Cape Verde',
  STM: 'São Tomé and Príncipe', XKX: 'Kosovo', OWID_KOS: 'Kosovo',
  FSM: 'Micronesia', MMR: 'Myanmar', MNE: 'Montenegro', SRB: 'Serbia',
};

const CONTINENT_ES = {
  Africa: 'África', Asia: 'Asia', Europe: 'Europa',
  'North America': 'América del Norte', 'South America': 'América del Sur',
  Oceania: 'Oceanía', Antarctica: 'Antártida', 'Seven seas (open ocean)': 'Océano',
};

function hslToHex(h, s, l) {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const ll = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0, g = 0, b = 0;
  if (hh < 60) { r = c; g = x; }
  else if (hh < 120) { r = x; g = c; }
  else if (hh < 180) { g = c; b = x; }
  else if (hh < 240) { g = x; b = c; }
  else if (hh < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const hx = n => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return `#${hx(r)}${hx(g)}${hx(b)}`;
}
function buildMonoRamp(hue, steps) {
  const ramp = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0 : i / (steps - 1);
    ramp.push(hslToHex(hue, 48 + t * 28, 92 - t * 72));
  }
  return ramp;
}

const fmt1 = v => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
const fmt2 = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');

function levelFor(v) {
  if (v == null) return 'Sin datos';
  if (v >= 80) return 'Muy alto';
  if (v >= 70) return 'Alto';
  if (v >= 55) return 'Medio';
  if (v >= 40) return 'Bajo';
  return 'Muy bajo';
}

function labelStyle() {
  return {
    enabled: true, fontSize: 11, fontFamily: 'DM Sans, sans-serif',
    fontWeight: '600', color: '#1e293b', haloWidth: 3, haloColor: '#FFFFFF',
    placement: 'point', field: '_manaName',
  };
}

function fetchText(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'mana-maps-publish/1.0' } }, res => {
      if (res.statusCode === 301 || res.statusCode === 302) return fetchText(res.headers.location).then(resolve, reject);
      if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      res.setEncoding('utf8');
      let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(d));
    }).on('error', reject);
  });
}

function parseCsv(text) {
  const rows = [];
  let i = 0, field = '', row = [], inQ = false;
  while (i < text.length) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"') { inQ = true; i++; continue; }
    if (ch === ',') { row.push(field); field = ''; i++; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = []; i++; continue;
    }
    field += ch; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function loadWb(text, code) {
  let arr;
  try { arr = JSON.parse(text); } catch (e) { throw new Error(`JSON inválido ${code}`); }
  if (!Array.isArray(arr) || !Array.isArray(arr[1])) {
    throw new Error(`Respuesta inesperada de World Bank para ${code}: ${text.slice(0, 160)}`);
  }
  const byIso = {};
  for (const r of arr[1]) {
    const iso = r && r.countryiso3code;
    const raw = r && r.value;
    if (!iso || raw == null || !isFinite(Number(raw))) continue;
    const year = parseInt(r.date, 10);
    if (!isFinite(year)) continue;
    if (!byIso[iso] || year > byIso[iso].year) {
      byIso[iso] = { year, value: Number(raw) };
    }
  }
  return byIso;
}

function loadCspart(text) {
  const rows = parseCsv(text);
  const idx = {};
  rows[0].forEach((h, i) => { idx[h] = i; });
  const valKey = 'Civil society participation index';
  if (idx[valKey] == null) throw new Error('Falta la columna de V-Dem CSPART');
  const byIso = {};
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const entity = (row[idx.Entity] || '').trim();
    let code = (row[idx.Code] || '').trim();
    const year = parseInt(row[idx.Year], 10);
    const raw = row[idx[valKey]];
    if (!entity || !code || !isFinite(year) || raw == null || raw === '') continue;
    if (code === 'OWID_KOS') code = 'XKX';
    else if (code.startsWith('OWID_')) continue;
    const v01 = parseFloat(raw);
    if (!isFinite(v01)) continue;
    if (!byIso[code] || year > byIso[code].year) {
      byIso[code] = { year, value: v01 * 100, entity };
    }
  }
  return byIso;
}

function roundCoords(c) {
  if (typeof c[0] === 'number') return [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100];
  return c.map(roundCoords);
}

function spearmanRho(xs, ys) {
  const n = xs.length;
  if (n < 3) return 0;
  const rank = arr => {
    const s = arr.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
    const r = new Array(arr.length);
    let i = 0;
    while (i < s.length) {
      let j = i;
      while (j + 1 < s.length && s[j + 1].x === s[i].x) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[s[k].i] = avg;
      i = j + 1;
    }
    return r;
  };
  const rv = rank(xs), rl = rank(ys);
  const mean = a => a.reduce((x, y) => x + y, 0) / n;
  const mv = mean(rv), ml = mean(rl);
  let num = 0, dv = 0, dl = 0;
  for (let i = 0; i < n; i++) {
    num += (rv[i] - mv) * (rl[i] - ml);
    dv += (rv[i] - mv) ** 2; dl += (rl[i] - ml) ** 2;
  }
  return (dv && dl) ? num / Math.sqrt(dv * dl) : 0;
}
function hexToLum(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function hexToHue(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return h * 360;
}
function hueSpanDegrees(hues) {
  if (!hues || hues.length < 2) return 0;
  const hs = hues.slice().sort((a, b) => a - b);
  if (hs[hs.length - 1] === hs[0]) return 0;
  let maxGap = 0;
  for (let i = 0; i < hs.length - 1; i++) maxGap = Math.max(maxGap, hs[i + 1] - hs[i]);
  maxGap = Math.max(maxGap, (hs[0] + 360) - hs[hs.length - 1]);
  return 360 - maxGap;
}

function logNorm(value, lo, hi, invert) {
  const x = Math.log1p(value), a = Math.log1p(lo), b = Math.log1p(hi);
  let t = b > a ? (x - a) / (b - a) : 0.5;
  t = Math.max(0, Math.min(1, t));
  return (invert ? 1 - t : t) * 100;
}

async function main() {
  console.log('Descargando World Bank: gobernanza, homicidios y PM2,5...');
  const raw = {};
  const wb = {};
  for (const [name, code] of Object.entries(WB_INDICATORS)) {
    const text = await fetchText(`${WB_BASE}/${code}${WB_QUERY}`);
    raw[name] = { code, text };
    wb[name] = loadWb(text, code);
    console.log(`  ${name} (${code}): ${Object.keys(wb[name]).length} países con dato`);
  }

  console.log('Descargando V-Dem CSPART vía Our World in Data...');
  const csvText = await fetchText(OWID_CSV_URL);
  const cspart = loadCspart(csvText);
  console.log(`  participación civil: ${Object.keys(cspart).length} países con dato`);

  if (!fs.existsSync(RAW_DIR)) fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.writeFileSync(path.join(RAW_DIR, 'vdem-cspart.csv'), csvText, 'utf8');
  for (const [name, rec] of Object.entries(raw)) {
    fs.writeFileSync(path.join(RAW_DIR, `wb-${name}.json`), rec.text, 'utf8');
  }

  console.log('Descargando Natural Earth 110m + 50m...');
  const ne110 = JSON.parse(await fetchText(NE110_URL));
  const ne50 = JSON.parse(await fetchText(NE50_URL));

  const baseFeatures = ne110.features.filter(f => f.properties.ADMIN !== 'Antarctica');
  const adminSet = new Set(baseFeatures.map(f => f.properties.ADMIN));
  const extra = [];
  for (const f of ne50.features) {
    const admin = f.properties.ADMIN;
    if (admin === 'Antarctica') continue;
    if (!adminSet.has(admin) && (f.properties.TYPE === 'Sovereign country' || f.properties.TYPE === 'Country')) {
      extra.push({ type: 'Feature', properties: f.properties, geometry: JSON.parse(JSON.stringify(f.geometry)) });
    }
  }
  console.log(`  base 110m: ${baseFeatures.length} | microestados 50m: ${extra.length}`);

  const seen = new Set();
  const dedup = [];
  for (const f of [...baseFeatures, ...extra]) {
    const a = f.properties.ADMIN;
    if (seen.has(a)) continue;
    seen.add(a);
    dedup.push(f);
  }

  function findRecord(p) {
    const iso3 = p.ISO_A3;
    const candidates = [];
    if (iso3 && iso3 !== '-99') candidates.push(iso3);
    if (p.ISO_A3_EH && p.ISO_A3_EH !== '-99') candidates.push(p.ISO_A3_EH);
    if (p.ADM0_A3 && p.ADM0_A3 !== '-99') candidates.push(p.ADM0_A3);
    const fields = ['rule', 'corruption', 'stability', 'homicide', 'pm25'];
    const out = {};
    let any = false;
    for (const field of fields) {
      const map = wb[field];
      let hit = null;
      for (const c of candidates) { if (map[c]) { hit = map[c]; break; } }
      if (hit) { out[field] = hit; any = true; }
    }
    let csHit = null;
    for (const c of candidates) { if (cspart[c]) { csHit = cspart[c]; break; } }
    if (csHit) { out.cspart = csHit; any = true; }
    const neName = ISO3_TO_NE[candidates[0]] || p.ADMIN;
    if (!any && neName === 'Kosovo' && cspart.XKX) { out.cspart = cspart.XKX; any = true; }
    return any ? out : null;
  }

  const matched = dedup.map(f => ({ f, rec: findRecord(f.properties) })).filter(x => x.rec);

  const ranges = {};
  for (const field of ['homicide', 'pm25']) {
    const vals = matched.map(x => x.rec[field]).filter(Boolean).map(x => x.value);
    ranges[field] = { lo: Math.min(...vals), hi: Math.max(...vals) };
  }
  console.log(`  rangos normalización — homicidios: ${fmt2(ranges.homicide.lo)}–${fmt2(ranges.homicide.hi)} | PM2,5: ${fmt2(ranges.pm25.lo)}–${fmt2(ranges.pm25.hi)}`);

  function composite(rec) {
    const parts = [];
    if (rec.rule) parts.push(rec.rule.value);
    if (rec.corruption) parts.push(rec.corruption.value);
    if (rec.stability) parts.push(rec.stability.value);
    if (rec.homicide) parts.push(logNorm(rec.homicide.value, ranges.homicide.lo, ranges.homicide.hi, true));
    if (rec.pm25) parts.push(logNorm(rec.pm25.value, ranges.pm25.lo, ranges.pm25.hi, true));
    if (rec.cspart) parts.push(rec.cspart.value);
    if (parts.length < 3) return { value: null, n: parts.length };
    return { value: parts.reduce((a, b) => a + b, 0) / parts.length, n: parts.length };
  }

  const scored = dedup.map(f => {
    const rec = findRecord(f.properties);
    return { f, rec, score: rec ? composite(rec) : { value: null, n: 0 } };
  });
  const allValues = scored.filter(x => x.score.value != null).map(x => x.score.value);
  const lo = Math.min(...allValues), hi = Math.max(...allValues);
  const ramp = buildMonoRamp(HUE, RAMP_STEPS);
  const colorFor = v => {
    if (v == null || !isFinite(v)) return NO_DATA;
    const t = hi === lo ? 1 : (v - lo) / (hi - lo);
    const step = Math.max(0, Math.min(RAMP_STEPS - 1, Math.round(t * (RAMP_STEPS - 1))));
    return ramp[step];
  };

  const geo = { type: 'FeatureCollection', features: [] };
  const seenNames = new Set();
  let withData = 0, sinDatos = 0, orphan = 0;

  for (const { f, rec: matchedRec, score } of scored) {
    const rec = matchedRec || {};
    const p = f.properties;
    const admin = p.ADMIN;
    let esName = p.NAME_ES;
    if (!esName || esName === '-99') esName = ADMIN_TO_ES[admin] || p.NAME || admin;
    const continente = CONTINENT_ES[p.CONTINENT] || p.CONTINENT || '—';

    let uniqueEs = esName;
    let dup = 1;
    while (seenNames.has(uniqueEs)) { dup++; uniqueEs = `${esName} (${dup})`; }
    seenNames.add(uniqueEs);

    const v = score.value;
    if (v == null) { sinDatos++; } else { withData++; }

    const years = [rec.rule, rec.corruption, rec.stability, rec.homicide, rec.pm25, rec.cspart]
      .filter(Boolean).map(x => x.year);
    const dataYear = years.length ? Math.max(...years) : null;

    const comps = [];
    if (rec.rule) comps.push(`estado de derecho ${fmt1(rec.rule.value)}`);
    if (rec.corruption) comps.push(`corrupción ${fmt1(rec.corruption.value)}`);
    if (rec.stability) comps.push(`estabilidad ${fmt1(rec.stability.value)}`);
    if (rec.homicide) comps.push(`homicidios ${fmt1(rec.homicide.value)}/100k`);
    if (rec.pm25) comps.push(`PM2,5 ${fmt1(rec.pm25.value)} µg/m³`);
    if (rec.cspart) comps.push(`participación civil ${fmt1(rec.cspart.value)}`);

    const vStr = v != null ? `${fmt1(v)} / 100` : 'Sin datos';
    const description = v != null
      ? `${uniqueEs} — índice de civismo ${fmt1(v)}/100 (${levelFor(v)}) — ${continente}. Componentes: ${comps.join('; ')}.`
      : `${uniqueEs} — sin datos suficientes para el índice de civismo (${score.n}/6 componentes) — ${continente}.`;

    const props = {
      'Índice de civismo': vStr,
      'Nivel': levelFor(v),
      'Componentes': `${score.n} de 6`,
      'Año de datos': dataYear ? String(dataYear) : 'Sin datos',
      'Estado de derecho': rec.rule ? `${fmt1(rec.rule.value)} / 100` : 'Sin datos',
      'Control de la corrupción': rec.corruption ? `${fmt1(rec.corruption.value)} / 100` : 'Sin datos',
      'Estabilidad y seguridad': rec.stability ? `${fmt1(rec.stability.value)} / 100` : 'Sin datos',
      'Seguridad (homicidios)': rec.homicide ? `${fmt1(rec.homicide.value)} por 100.000` : 'Sin datos',
      'Limpieza ambiental (PM2,5)': rec.pm25 ? `${fmt1(rec.pm25.value)} µg/m³` : 'Sin datos',
      'Participación civil': rec.cspart ? `${fmt1(rec.cspart.value)} / 100` : 'Sin datos',
      [NUM_KEY]: v == null ? null : Math.round(v * 10) / 10,
      'País': uniqueEs,
      'Continente': continente,
      'Fuente': 'V-Dem v16 · World Bank WGI · UNODC · World Bank (PM2,5)',
      'Dato': v != null ? `Civismo ${fmt1(v)}/100 — ${levelFor(v)}` : 'Sin datos',
      'Description': description,
    };

    geo.features.push({
      type: 'Feature',
      properties: {
        _manaName: uniqueEs, name: admin,
        _manaColor: colorFor(v),
        _manaFillOpacity: v == null ? 0.5 : 0.82,
        _manaWeight: 0.7, _manaBorderColor: '#FFFFFF',
        _manaGroupName: GROUP_NAME, _manaGroupId: GROUP_ID,
        _manaLabelStyle: labelStyle(),
        ...props,
      },
      geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
    });
  }

  const unmatched = scored.filter(x => x.score.value == null && x.score.n >= 1).map(x => `${x.f.properties.ADMIN} (${x.score.n})`);
  if (unmatched.length) console.log(`Sin índice (<3 componentes, ${unmatched.length}): ${unmatched.join(', ')}`);
  orphan = scored.filter(x => x.score.n === 0).length;
  console.log(`Features sin ningún dato (${orphan})`);

  geo.features.sort((a, b) => (b.properties[NUM_KEY] || 0) - (a.properties[NUM_KEY] || 0));

  const geojsonText = JSON.stringify(geo);
  console.log(`Features: ${geo.features.length} | con índice: ${withData} | sin índice: ${sinDatos} | KB: ${(geojsonText.length / 1024).toFixed(1)}`);
  console.log(`Rango del índice: ${fmt1(lo)} — ${fmt1(hi)}`);

  const hexOk = geo.features.every(f => /^#[0-9a-fA-F]{6}$/.test(f.properties._manaColor));
  const haloOk = geo.features.every(f => f.properties._manaLabelStyle && f.properties._manaLabelStyle.haloWidth >= 2 && f.properties._manaLabelStyle.enabled === true);
  let coordsOk = true;
  const walk = c => {
    if (typeof c[0] === 'number') {
      if (c[0] < -180 || c[0] > 180 || c[1] < -90 || c[1] > 90) coordsOk = false;
    } else c.forEach(walk);
  };
  geo.features.forEach(f => walk(f.geometry.coordinates));
  const names = new Set(geo.features.map(f => f.properties._manaName));
  const borderOk = geo.features.every(f => f.properties._manaBorderColor === '#FFFFFF');

  const pairs = geo.features
    .filter(f => f.properties[NUM_KEY] != null)
    .map(f => ({ v: Number(f.properties[NUM_KEY]), hex: f.properties._manaColor, l: hexToLum(f.properties._manaColor) }));
  const rho = spearmanRho(pairs.map(p => p.v), pairs.map(p => p.l));
  const span = hueSpanDegrees(pairs.map(p => hexToHue(p.hex)));

  console.log(`hex: ${hexOk} | halo: ${haloOk} | coords: ${coordsOk} | uniqueNames: ${names.size === geo.features.length} | whiteBorder: ${borderOk}`);
  console.log(`§3 rho(valor,luminancia)=${rho.toFixed(3)} (≤ -0.65 OK) | span tono=${span.toFixed(1)}° (≤ 60 OK)`);

  const ranked = geo.features.filter(f => f.properties[NUM_KEY] != null).sort((a, b) => b.properties[NUM_KEY] - a.properties[NUM_KEY]);
  console.log(`Top 5: ${ranked.slice(0, 5).map(f => `${f.properties._manaName} ${fmt1(f.properties[NUM_KEY])}`).join(' | ')}`);
  console.log(`Bottom 5: ${ranked.slice(-5).reverse().map(f => `${f.properties._manaName} ${fmt1(f.properties[NUM_KEY])}`).join(' | ')}`);

  const ok = hexOk && haloOk && coordsOk && names.size === geo.features.length && borderOk &&
    rho <= -0.65 && span <= 60 && withData >= 150 && geojsonText.length <= 1048576;
  if (!ok) { console.error('VALIDATION FAILED'); process.exit(1); }

  fs.writeFileSync(path.join(RAW_DIR, 'civismo-raw.json'), JSON.stringify({
    _source: DATA_SOURCE,
    _date: new Date().toISOString().slice(0, 10),
    _method: 'Media de 6 componentes normalizados 0–100; homicidios y PM2,5 con log1p e invertidos; mínimo 3 componentes.',
    index: { min: Math.round(lo * 10) / 10, max: Math.round(hi * 10) / 10 },
    countries: geo.features.map(f => ({
      iso3: f.properties.name,
      pais: f.properties._manaName,
      indice: f.properties[NUM_KEY],
      nivel: f.properties['Nivel'],
      componentes: f.properties['Componentes'],
      anio: f.properties['Año de datos'],
    })),
  }, null, 2), 'utf8');

  if (!fs.existsSync(path.join(ROOT, 'data', 'maps'))) fs.mkdirSync(path.join(ROOT, 'data', 'maps'), { recursive: true });
  fs.writeFileSync(OUT, geojsonText, 'utf8');
  console.log('OK →', OUT);
}

main().catch(e => { console.error('Fatal', e); process.exit(1); });
