// Headless screenshot of the TischManagement web UI (logs in first).
// Usage: node screenshot.cjs <path> <out.png> [width] [height] [action ...]
//   path    e.g. /  /statistik  /verwaltung
//   actions (run in order, ~0.9 s apart):
//     type:199            type text (on the floor screen: table number)
//     key:Enter           press a key (Enter, Escape, a, z, w, PageDown ...)
//     click:<css>         click the first element matching a CSS selector
//     text:<css>|<text>   click the first element matching <css> whose text contains <text>
// Env: TM_URL (default http://localhost:8099), TM_USER / TM_PASS (default admin/admin),
//      CHROMIUM (default /usr/bin/chromium)
// Prints PAGEERROR / CONSOLE errors so broken pages are visible without looking at the picture.
const puppeteer = require('puppeteer-core');

const [, , path = '/', out = 'shot.png', w = '1920', h = '1080', ...actions] = process.argv;
const base = process.env.TM_URL || 'http://localhost:8099';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--no-sandbox', '--force-device-scale-factor=1', '--lang=de-AT'],
    headless: true,
  });
  const page = await browser.newPage();
  await page.setViewport({ width: Number(w), height: Number(h) });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => {
    // the unauthenticated /api/auth/me probe before login is expected
    if (m.type() === 'error' && !m.text().includes('401')) console.log('CONSOLE', m.text());
  });

  await page.goto(base + '/', { waitUntil: 'networkidle2' });
  if (await page.$('input[autocomplete=username]')) {
    await page.type('input[autocomplete=username]', process.env.TM_USER || 'admin');
    await page.type('input[type=password]', process.env.TM_PASS || 'admin');
    await page.keyboard.press('Enter');
    await sleep(1500);
  }
  await page.goto(base + path, { waitUntil: 'networkidle2' });
  await sleep(1200);

  for (const a of actions) {
    if (a.startsWith('click:')) {
      const el = await page.$(a.slice(6));
      if (el) await el.click();
      else console.log('MISSING', a);
    } else if (a.startsWith('text:')) {
      const [sel, txt] = a.slice(5).split('|');
      let done = false;
      for (const e of await page.$$(sel)) {
        const t = await e.evaluate((n) => n.textContent);
        if (t && t.includes(txt)) {
          await e.click();
          done = true;
          break;
        }
      }
      if (!done) console.log('MISSING', a);
    } else if (a.startsWith('key:')) {
      await page.keyboard.press(a.slice(4));
    } else if (a.startsWith('type:')) {
      await page.keyboard.type(a.slice(5));
    } else if (a.startsWith('scroll:')) {
      // scroll:<css selector>|<pixels> - scrolls the first matching element (e.g. a scroll container) down
      const [sel, px] = a.slice(7).split('|');
      const ok = await page.evaluate((s, y) => {
        const el = document.querySelector(s);
        if (el) el.scrollTop += y;
        return !!el;
      }, sel, Number(px) || 400);
      if (!ok) console.log('MISSING', a);
    }
    await sleep(900);
  }

  await page.screenshot({ path: out });
  console.log('saved', out);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
