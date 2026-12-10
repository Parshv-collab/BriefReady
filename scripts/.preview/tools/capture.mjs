import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve(process.cwd(), '../../..');
const outDir = path.join(root, 'submission', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const BASE = 'http://localhost:5173';
const DEMO = { email: 'parshv@orbit.studio', password: 'briefready-demo' };

const consoleErrors = [];
const pageErrors = [];

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-device-scale-factor=2'],
});

const page = await browser.newPage();
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => pageErrors.push(err.message));

async function shot(name, options = {}) {
  await page.screenshot({ path: path.join(outDir, `${name}.png`), ...options });
  console.log('shot', name);
}

async function clickText(selector, text) {
  const handles = await page.$$(selector);
  for (const handle of handles) {
    const content = await handle.evaluate((el) => el.textContent?.trim() ?? '');
    if (content.includes(text)) {
      await handle.click();
      return true;
    }
  }
  throw new Error(`Could not find ${selector} containing "${text}"`);
}

async function waitForText(text) {
  await page.waitForFunction(
    (needle) => document.body.innerText.toLowerCase().includes(needle.toLowerCase()),
    { timeout: 15000 },
    text
  );
}

// 1. Desktop auth screens
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
await page.goto(BASE, { waitUntil: 'networkidle0' });
await waitForText('Sign in to BriefReady');
await shot('01-login-desktop');

await clickText('button', 'Create an account');
await waitForText('Create your account');
await shot('02-signup-desktop');

// 2. Sign in with the seeded account
await clickText('button', 'Sign in');
await waitForText('Sign in to BriefReady');
await page.type('#auth-email', DEMO.email);
await page.type('#auth-password', DEMO.password);
await clickText('button', 'Sign in');
await waitForText('Client Pipeline');
await page.waitForNetworkIdle({ idleTime: 300 });
await shot('03-dashboard-desktop');

// 3. New request form
await clickText('button', 'New request');
await waitForText('Start a new client brief');
await shot('04-new-request-desktop');

// 4. Open the completed brief
await clickText('button', 'Dashboard');
await waitForText('Client Pipeline');
await page.waitForNetworkIdle({ idleTime: 300 });
const openButtons = await page.$$('button');
for (const handle of openButtons) {
  const content = await handle.evaluate((el) => el.textContent?.trim() ?? '');
  const cardText = await handle.evaluate((el) => el.closest('article')?.innerText ?? '');
  if (content === 'Open Brief' && cardText.includes('Northside Dental')) {
    await handle.click();
    break;
  }
}
await waitForText('Final Client Requirements Report');
await page.waitForNetworkIdle({ idleTime: 300 });
await shot('05-report-desktop');
await page.evaluate(() => window.scrollBy(0, 900));
await shot('06-report-deliverables-desktop');

// 5. Interview management + transcript
await page.evaluate(() => window.scrollTo(0, 0));
await clickText('button', 'Client Interview & Transcript');
await waitForText('Client Interview Link');
await shot('07-interview-management-desktop');
await page.evaluate(() => window.scrollBy(0, 800));
await shot('08-interview-transcript-desktop');

// 6. Source evidence
await page.evaluate(() => window.scrollTo(0, 0));
await clickText('button', 'Source Evidence');
await waitForText('Original Client Request');
await shot('09-evidence-desktop');

// 7. Editable brief
await clickText('button', 'Editable Brief & Checklist');
await waitForText('Editable Project Brief');
await shot('10-editable-brief-desktop');

// 8. History drawer
await clickText('button', 'History');
await page.waitForNetworkIdle({ idleTime: 300 });
await shot('11-history-desktop');
await page.keyboard.press('Escape');

// 9. Client interview (public, no account)
await page.setViewport({ width: 1180, height: 900, deviceScaleFactor: 2 });
await page.goto(`${BASE}/interview/demo-client-interview-token-abc123xyz`, { waitUntil: 'networkidle0' });
await waitForText('Harbour Physio');
await shot('12-client-interview-desktop');

// 10. Tablet
await page.setViewport({ width: 834, height: 1112, deviceScaleFactor: 2 });
await page.goto(BASE, { waitUntil: 'networkidle0' });
await waitForText('Client Pipeline');
await page.waitForNetworkIdle({ idleTime: 300 });
await shot('13-dashboard-tablet');
await page.goto(`${BASE}/interview/demo-client-interview-token-abc123xyz`, { waitUntil: 'networkidle0' });
await waitForText('Harbour Physio');
await shot('14-client-interview-tablet');

// 11. Mobile
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page.goto(BASE, { waitUntil: 'networkidle0' });
await waitForText('Client Pipeline');
await page.waitForNetworkIdle({ idleTime: 300 });
await shot('15-dashboard-mobile');
await clickText('button', 'Menu');
await waitForText('Sign out');
await shot('16-mobile-nav');

await page.goto(`${BASE}/interview/demo-client-interview-token-abc123xyz`, { waitUntil: 'networkidle0' });
await waitForText('Harbour Physio');
await shot('17-client-interview-mobile');

// 12. Auth mobile: clear session via localStorage and reload
await page.evaluate(() => window.localStorage.clear());
await page.goto(BASE, { waitUntil: 'networkidle0' });
await waitForText('Sign in to BriefReady');
await shot('18-login-mobile');

const layout = await page.evaluate(() => {
  const doc = document.documentElement;
  return {
    scrollWidth: doc.scrollWidth,
    clientWidth: doc.clientWidth,
    overflow: doc.scrollWidth > doc.clientWidth + 1,
  };
});

await browser.close();
fs.writeFileSync(
  path.join(outDir, 'capture-report.json'),
  JSON.stringify({ consoleErrors, pageErrors, layout }, null, 2)
);
console.log(JSON.stringify({ consoleErrors, pageErrors, layout }, null, 2));
