const { chromium } = require('@playwright/test');
const { spawn } = require('child_process');
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', '4181', '--bind', '127.0.0.1'], { cwd: 'site', stdio: 'ignore' });
  const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: 'Europe/Madrid' });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('http://127.0.0.1:4181/map/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => {
    if (typeof _manaGroupMeta === 'undefined' || typeof renderLayers !== 'function') return { ok: false };
    const gid = 991;
    _manaGroupMeta[gid] = {
      name: 'Volcanes de prueba', color: '#e8b86d', allLayers: [], hiddenLayers: new Set(),
      filter: [], visible: true, labelStyle: { enabled: true }, attrs: {}, geometryType: 'point',
    };
    _groupOrder = [gid];
    renderLayers();
    return { ok: true, buttons: document.querySelectorAll('.layer-group-actions [data-tip]').length };
  });
  console.log(info);
  if (info.ok) {
    const btn = page.locator('.layer-group-actions [data-tip]').nth(1);
    await btn.hover();
    await page.waitForTimeout(400);
    const tip = await page.evaluate(() => {
      const t = document.querySelector('.mana-tip');
      const r = t.getBoundingClientRect();
      return { text: t.textContent, show: t.getAttribute('data-show'), place: t.getAttribute('data-placement'),
        rect: { t: r.top, l: r.left, w: r.width, h: r.height }, bg: getComputedStyle(t).backgroundColor };
    });
    console.log(tip);
    await page.screenshot({ path: '/private/var/folders/n8/skblxyt506z7d5pl4t3sr0k80000gn/T/opencode/tip-light.png' });
    await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
    await page.mouse.move(600, 600);
    await btn.hover();
    await page.waitForTimeout(400);
    await page.screenshot({ path: '/private/var/folders/n8/skblxyt506z7d5pl4t3sr0k80000gn/T/opencode/tip-dark.png' });
  }
  await browser.close();
  srv.kill();
})();
