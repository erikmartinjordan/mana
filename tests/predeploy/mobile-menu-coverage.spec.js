const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

// Guards the full-screen mobile menu wiring. When a page renders the shared
// burger (`.site-navbar__more`) it MUST load `/js/mobile-menu.js`; otherwise the
// native panel is hidden by `site-navbar.css` below 760 px and the button does
// nothing on phones. The changelog used to fall through exactly like that.
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SITE_ROOT = path.join(REPO_ROOT, 'site');

function htmlFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) htmlFiles(full, acc);
    else if (entry.name.endsWith('.html')) acc.push(full);
  }
  return acc;
}

test.describe('shared mobile menu coverage', () => {
  test('every page with a burger loads /js/mobile-menu.js', () => {
    const offenders = [];
    for (const file of htmlFiles(SITE_ROOT)) {
      const html = fs.readFileSync(file, 'utf8');
      if (html.includes('site-navbar__more') && !html.includes('/js/mobile-menu.js')) {
        offenders.push(path.relative(SITE_ROOT, file));
      }
    }
    expect(offenders, `pages with a burger but no mobile-menu.js: ${offenders.join(', ')}`).toEqual([]);
  });

  test('the changelog generator keeps the mobile menu script', () => {
    const generator = fs.readFileSync(
      path.join(REPO_ROOT, '.github', 'scripts', 'generate_changelog.py'),
      'utf8'
    );
    expect(generator).toContain('/js/mobile-menu.js');
  });
});
