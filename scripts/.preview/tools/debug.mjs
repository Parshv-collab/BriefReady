import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
page.on('console', m => { if (m.type()==='error') console.log('CONSOLE ERR', m.text()); });
page.on('pageerror', e => console.log('PAGE ERR', e.message));
await page.setViewport({ width: 1440, height: 900 });
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.type('#auth-email', 'parshv@orbit.studio');
await page.type('#auth-password', 'briefready-demo');
const btns = await page.$$('button');
for (const b of btns) { const t = await b.evaluate(el => el.textContent.trim()); if (t === 'Sign in') { await b.click(); break; } }
await page.waitForFunction(() => document.body.innerText.includes('Client Pipeline'));
await new Promise(r => setTimeout(r, 1200));
const articles = await page.$$eval('article', els => els.map(e => e.innerText.slice(0,120)));
console.log('ARTICLES', JSON.stringify(articles, null, 1));
const allBtns = await page.$$eval('button', els => els.map(e => e.textContent.trim()).filter(Boolean));
console.log('BUTTONS', allBtns);
await browser.close();
