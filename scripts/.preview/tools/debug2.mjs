import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
page.on('console', m => { if (m.type()==='error') console.log('CONSOLE ERR', m.text()); });
page.on('pageerror', e => console.log('PAGE ERR', e.message));
page.on('response', r => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
await page.setViewport({ width: 1440, height: 900 });
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.type('#auth-email', 'parshv@orbit.studio');
await page.type('#auth-password', 'briefready-demo');
const btns = await page.$$('button');
for (const b of btns) { const t = await b.evaluate(el => el.textContent.trim()); if (t === 'Sign in') { await b.click(); break; } }
await page.waitForFunction(() => document.body.innerText.includes('Client Pipeline'));
await new Promise(r => setTimeout(r, 1000));
const open = await page.$$('button');
for (const h of open) {
  const t = await h.evaluate(el => el.textContent.trim());
  if (t !== 'Open Brief') continue;
  const card = await h.evaluate(el => el.closest('article')?.innerText ?? '');
  console.log('CARD:', card.split('\n')[0]);
  if (card.includes('Northside Dental')) { await h.click(); console.log('clicked'); break; }
}
await new Promise(r => setTimeout(r, 2000));
console.log('BODY START:', (await page.evaluate(() => document.body.innerText)).slice(0, 400));
await browser.close();
