#!/usr/bin/env node
'use strict';

// Verificación de fidelidad de un PDF del estudio (ver BACKLOG, «Pruebas de
// fidelidad»). Pensado para la comprobación manual antes de dar por buena una
// plantilla: se descarga el PDF desde el modal, se abre al 400–800 % en el visor
// y se ejecuta este script para confirmar por escrito que la página es
// vectorial, tiene texto real con fuentes incrustadas y el mapa no está vacío.
//
// Uso:
//   node scripts/tools/check-pdf-fidelity.js <archivo.pdf> [--template=dossier]
//        [--pages=1]
//
// Sale con código 1 si detecta una página rasterizada, texto sin fuente
// incrustada, mapa vacío, cuerpo tipográfico ilegible o un tamaño distinto al
// de la plantilla indicada.

const fs = require('fs');
const { checkFidelity, templateFor, TEMPLATES } = require('../lib/pdf-fidelity');

function parseArgs(argv) {
  const options = { pages: 1, template: null, file: null };
  argv.forEach((arg) => {
    if (arg.startsWith('--template=')) options.template = arg.split('=')[1];
    else if (arg.startsWith('--pages=')) options.pages = Number(arg.split('=')[1]) || 1;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (!arg.startsWith('--')) options.file = arg;
  });
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || !options.file) {
    console.log('Uso: node scripts/tools/check-pdf-fidelity.js <archivo.pdf> [--template=' +
      Object.keys(TEMPLATES).join('|') + '] [--pages=1]');
    process.exit(options.help ? 0 : 1);
  }
  if (options.template && !TEMPLATES[options.template]) {
    console.error('Plantilla desconocida: ' + options.template);
    process.exit(1);
  }

  const bytes = fs.readFileSync(options.file);
  const { report, issues } = checkFidelity(bytes, { template: options.template, pages: options.pages });
  const page = report.pages[0] || {};
  const detected = templateFor(page);
  const round = (n) => Math.round(n * 100) / 100;

  console.log('Archivo: ' + options.file);
  console.log('Páginas: ' + report.pageCount + (options.pages ? ' (esperadas ' + options.pages + ')' : ''));
  report.pages.forEach((item, index) => {
    const size = item.width ? round(item.width) + ' × ' + round(item.height) + ' pt' : 'sin MediaBox';
    const name = templateFor(item);
    console.log('  Página ' + (index + 1) + ': ' + size + (name ? ' · ' + TEMPLATES[name].size : ''));
  });
  console.log('Plantilla detectada: ' + (detected ? detected + ' (' + TEMPLATES[detected].size + ')' : 'ninguna conocida'));
  console.log('Texto: ' + report.text.trim().length + ' caracteres · cuerpo mínimo ' +
    (page.minFontSize == null ? 'n/d' : round(page.minFontSize)) + ' pt');
  console.log('Fuentes: ' + (report.fonts.length ? report.fonts.join(', ') : 'ninguna') +
    (report.embeddedFont ? ' · incrustadas' : ' · SIN incrustar'));
  console.log('Mapa: ' + report.pathOps + ' operadores de trazado · ' + report.paintOps + ' de pintado');
  console.log('Imágenes: ' + report.images.length +
    (report.images.length ? ' (' + report.images.map((image) => image.width + '×' + image.height).join(', ') + ')' : ''));

  if (issues.length) {
    console.log('Fidelidad: FALLA');
    issues.forEach((issue) => console.log('  - ' + issue));
    process.exit(1);
  }
  console.log('Fidelidad: OK — texto y geometría vectoriales, nítidos al ampliar e imprimir.');
}

main();
