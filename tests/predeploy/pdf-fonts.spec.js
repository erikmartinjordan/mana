const { test, expect } = require('@playwright/test');
const fs = require('fs');

// Regresión de «Fuentes y tildes» (BACKLOG): el PDF vectorial embebe DM Sans y
// DM Mono desde /fonts, así que los acentos, la ñ, el punto medio, la raya y
// las comillas tipográficas deben viajar como texto real en todas las
// plantillas, sin depender de las fuentes instaladas en el sistema. Se lee el
// ToUnicode de las fuentes DM Sans incrustadas: si un carácter falta en el TTF
// o se sustituye por .notdef, no aparece en el mapa de códigos.

const EXTERNAL = /^https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)/;

// Título y fuente reúnen los caracteres del criterio: á é í ó ú ñ · — « » ‘ ’ “ ”.
const TITLE = 'España · «ñ» — áéíóú';
const SOURCE = 'Fuente ‘curly’ “quotes”';
const REQUIRED = 'áéíóúñ·—«»‘’“”';
const TEMPLATES = ['dossier', 'atlas', 'ficha', 'cartel', 'minimal'];

const GEO = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        _manaName: 'España',
        _manaColor: '#7fb3d5',
        Superficie: 42,
        Dato: 'Comunidad · «Quito» — raya',
        Fuente: SOURCE,
        _manaGroupName: 'Regiones',
        _manaGroupId: 'regiones',
        _manaLabelStyle: { enabled: true, field: '_manaName', haloWidth: 2 },
      },
      geometry: { type: 'Polygon', coordinates: [[[-10, 36], [30, 36], [30, 58], [-10, 58], [-10, 36]]] },
    },
  ],
};

async function boot(page, template) {
  await page.route(EXTERNAL, (route) => route.abort());
  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ url: '/css/pdf-export.css' });
  await page.evaluate(({ geo, title }) => {
    window.__events = [];
    window.trackEvent = (name, params) => window.__events.push({ name, params });
    window.LANG = 'es';
    window.getProjectName = () => title;
    window.getEnrichedGeoJSON = () => JSON.parse(JSON.stringify(geo));
  }, { geo: GEO, title: TITLE });
  await page.addScriptTag({ url: '/js/markers.js' });
  await page.addScriptTag({ url: '/js/vendor/jspdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/vendor/svg2pdf.umd.min.js' });
  await page.addScriptTag({ url: '/js/pdf-export.js' });
  await page.evaluate(() => window.openPdfExport());
  await expect(page.locator('#pdfx-modal')).toBeVisible();
  await expect(page.locator('#pdfx-preview img')).toHaveCount(1, { timeout: 15_000 });
  if (template !== 'dossier') {
    await page.locator(`.pdfx-card[data-id="${template}"]`).click();
    await expect(page.locator(`.pdfx-card[data-id="${template}"]`)).toHaveClass(/on/);
  }
  await expect(page.locator('#pdfx-download')).toBeEnabled();
}

function readPdf(file) {
  const bytes = fs.readFileSync(file);
  return { bytes, text: bytes.toString('latin1') };
}

function pdfObjects(text) {
  const objects = new Map();
  const re = /(\d+) 0 obj\b([\s\S]*?)endobj/g;
  let m;
  while ((m = re.exec(text))) objects.set(Number(m[1]), m[2]);
  return objects;
}

// Caracteres Unicode que las fuentes DM Sans incrustadas saben dibujar: se
// resuelve el /ToUnicode de cada Type0 cuyo /BaseFont es DM Sans. El CMap es
// texto plano porque jsPDF no comprime los streams por defecto.
function embeddedUnicodes(text) {
  const objects = pdfObjects(text);
  const codes = new Set();
  for (const body of objects.values()) {
    if (!/\/BaseFont \/DM#20Sans/.test(body) || !/\/Type0/.test(body)) continue;
    const ref = /\/ToUnicode (\d+) 0 R/.exec(body);
    if (!ref) continue;
    const cmap = objects.get(Number(ref[1])) || '';
    const stream = /stream\r?\n([\s\S]*?)endstream/.exec(cmap);
    if (!stream) continue;
    const pair = /<([0-9a-fA-F]{4})><([0-9a-fA-F]{4})>/g;
    let m;
    while ((m = pair.exec(stream[1]))) codes.add(parseInt(m[2], 16));
  }
  return codes;
}

for (const template of TEMPLATES) {
  test(`the ${template} PDF embeds accents, ñ and typographic marks in DM Sans`, async ({ page }) => {
    await boot(page, template);

    const downloadPromise = page.waitForEvent('download');
    await page.locator('#pdfx-download').click();
    const download = await downloadPromise;
    const { bytes, text } = readPdf(await download.path());

    // Fuente incrustada (FontFile2) y texto real, no una página rasterizada.
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).not.toMatch(/DCTDecode/);
    expect(text).toMatch(/\/BaseFont \/DM#20Sans/);
    expect(text).toMatch(/\/FontFile2/);
    expect((text.match(/T[jJ]/g) || []).length).toBeGreaterThan(3);

    // El ToUnicode de DM Sans contiene todos los caracteres del criterio; si
    // el TTF no tuviera el glifo o se hubiera caído a una fuente del sistema,
    // faltaría aquí.
    const codes = embeddedUnicodes(text);
    const missing = Array.from(REQUIRED).filter((ch) => !codes.has(ch.codePointAt(0)));
    expect(missing, `caracteres sin glifo en ${template}: ${missing.join('')}`).toEqual([]);

    // Los metadatos también conservan las tildes: jsPDF los escribe como
    // UTF-16BE con BOM, no como Latin-1.
    const utf16Title = '\u00fe\u00ff' + Array.from(TITLE)
      .map((ch) => {
        const cp = ch.codePointAt(0);
        return String.fromCharCode(cp >> 8, cp & 0xff);
      }).join('');
    expect(text).toContain('/Title (' + utf16Title + ')');
    expect(bytes.length).toBeGreaterThan(10_000);
  });
}
