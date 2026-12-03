#!/usr/bin/env node
'use strict';
// ── scripts/tools/add-news-map-cta.js ───────────────────────────────────────
// Prioridad 2 de la directiva 2026-12: el informe ya mide el clic
// artículo→mapa de los enlaces existentes, pero cada pieza de News seguía sin
// un CTA de mapa propio en el cuerpo. Este script inserta de forma idempotente
// un <aside class="map-cta"> justo después del bloque de datos clave (o, si no
// existe, antes de las fuentes), con un enlace al visor del mapa embebido.
//
// Reglas:
//  - solo artículos con `data-map-slug` (los que embeben un mapa);
//  - nunca dentro de `.map-embed` ni del pie `.footer-cta-dark`;
//  - una sola vez por artículo: si ya hay `.map-cta`, no se toca.
//
// El HTML queda estático (visible sin JavaScript y para los buscadores); el
// clic lo instrumenta `site/js/tracking.js` como `placement: map_cta`.

const fs = require('fs');
const path = require('path');

const SITE_ROOT = path.join(__dirname, '..', '..', 'site');

const NEWS_DIRS = [
  { dir: ['news'], lang: 'es' },
  { dir: ['en', 'news'], lang: 'en' },
];

const COPY = {
  es: {
    label: 'Mapa interactivo del artículo',
    lead: 'El mapa completo, con todos sus datos.',
    text: 'Abre la ficha interactiva para mover el zoom, tocar cada territorio y comparar las cifras de esta pieza.',
    cta: 'Abrir el mapa completo',
  },
  en: {
    label: 'Interactive map for this article',
    lead: 'The full map, with all its data.',
    text: 'Open the interactive page to zoom in, tap each territory and compare the numbers behind this story.',
    cta: 'Open the full map',
  },
};

// Piezas donde un CTA de mapa se retiró a propósito por no forzar el enlace
// editorial (commit 5bd3ea17). No se reintroducen.
const EXCLUDED = new Set(['rebote-ia-bolsa-laboratorios', 'ai-rebound-fourteen-cities']);

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function mapSlug(html) {
  const attr = html.match(/<html\b[^>]*\bdata-map-slug\s*=\s*"([^"]+)"/i);
  if (attr) return attr[1];
  const iframe = html.match(/<iframe\b[^>]*\bsrc\s*=\s*"[^"]*[?&]gallery=([a-z0-9-]+)/i);
  return iframe ? iframe[1] : '';
}

function indentOf(line) {
  const match = line.match(/^[ \t]*/);
  return match ? match[0] : '';
}

// Cierra el <div> que empieza en `start` contando aperturas y cierres.
function endOfDiv(html, start) {
  const re = /<div\b|<\/div>/gi;
  re.lastIndex = start;
  let depth = 0;
  let match;
  while ((match = re.exec(html))) {
    if (match[0].toLowerCase() === '</div>') {
      depth -= 1;
      if (depth === 0) return match.index + match[0].length;
    } else {
      depth += 1;
    }
  }
  return -1;
}

function ctaBlock(lang, slug, indent) {
  const copy = COPY[lang] || COPY.es;
  const href = '/gallery/' + escapeHtml(slug) + '/';
  const lines = [
    '<aside class="map-cta" aria-label="' + escapeHtml(copy.label) + '">',
    '  <p class="map-cta__text"><strong>' + escapeHtml(copy.lead) + '</strong> ' + escapeHtml(copy.text) + '</p>',
    '  <a class="map-cta__link" href="' + href + '">' + escapeHtml(copy.cta) + '</a>',
    '</aside>',
  ];
  return lines.map((line) => indent + line).join('\n');
}

// Devuelve { html, changed, reason } para un artículo.
function insertCta(html, lang, options) {
  const opts = options || {};
  if (opts.article && EXCLUDED.has(opts.article)) return { html, changed: false, reason: 'excluded' };
  if (/class="map-cta"/.test(html)) return { html, changed: false, reason: 'already' };
  const slug = mapSlug(html);
  if (!slug) return { html, changed: false, reason: 'no-map' };

  const keyData = html.search(/<div\b[^>]*class="key-data"[^>]*>/i);
  const embed = html.search(/<section\b[^>]*class="map-embed"/i);
  let at = -1;
  if (keyData !== -1) {
    const end = endOfDiv(html, keyData);
    if (end !== -1) at = end;
  }
  if (embed !== -1) {
    const close = html.indexOf('</section>', embed);
    if (close !== -1) {
      const embedEnd = close + '</section>'.length;
      // Hay piezas con los datos clave antes del mapa: el CTA va detrás de
      // ambos para que el lector ya haya visto el mapa que se le ofrece.
      if (at === -1 || embedEnd > at) at = embedEnd;
    }
  }
  if (at === -1) {
    const sources = html.search(/<section\b[^>]*class="sources"/i);
    if (sources !== -1) at = sources;
  }
  if (at === -1) return { html, changed: false, reason: 'no-anchor' };

  // El pie del artículo no puede alojar el CTA: si el ancla cae dentro, aborta.
  const footer = html.search(/<div\b[^>]*class="footer-cta-dark"/i);
  if (footer !== -1 && at > footer) return { html, changed: false, reason: 'footer' };

  // Sangría de la línea del ancla (el cierre del bloque), no de la siguiente.
  const lineStart = html.lastIndexOf('\n', Math.max(0, at - 1)) + 1;
  const lineEnd = html.indexOf('\n', lineStart);
  const indent = indentOf(html.slice(lineStart, lineEnd === -1 ? at : lineEnd));
  const block = '\n\n' + ctaBlock(lang, slug, indent);
  return { html: html.slice(0, at) + block + html.slice(at), changed: true, reason: 'inserted' };
}

function articleFiles(siteRoot) {
  const files = [];
  for (const source of NEWS_DIRS) {
    const dir = path.join(siteRoot, ...source.dir);
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const file = path.join(dir, entry.name, 'index.html');
      if (fs.existsSync(file)) files.push({ file, lang: source.lang, slug: entry.name });
    }
  }
  return files;
}

function run(options) {
  const opts = options || {};
  const siteRoot = opts.siteRoot || SITE_ROOT;
  const write = opts.write !== false;
  const summary = { scanned: 0, inserted: 0, already: 0, skipped: 0, files: [] };
  for (const { file, lang, slug } of articleFiles(siteRoot)) {
    summary.scanned += 1;
    const html = fs.readFileSync(file, 'utf8');
    const result = insertCta(html, lang, { article: slug });
    if (result.changed) {
      summary.inserted += 1;
      summary.files.push(file);
      if (write) fs.writeFileSync(file, result.html);
    } else if (result.reason === 'already') {
      summary.already += 1;
    } else {
      summary.skipped += 1;
    }
  }
  return summary;
}

if (require.main === module) {
  const summary = run({ write: true });
  console.log(
    'news map CTA: ' + summary.inserted + ' insertados, ' + summary.already +
    ' ya tenían CTA, ' + summary.skipped + ' sin mapa, ' + summary.scanned + ' artículos'
  );
}

module.exports = { COPY, EXCLUDED, NEWS_DIRS, mapSlug, insertCta, articleFiles, run };
