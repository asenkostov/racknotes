// README screenshots from the demo (invented data). Needs Chromium and playwright-core, which are not
// dependencies of the app:  npm run build:demo && npx vite preview --base=/racknotes/ --outDir dist-demo &
//   CHROME_PATH=<chromium> node scripts/screenshots.mjs http://localhost:4173/racknotes/
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:4173/racknotes/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 412, height: 820 }, deviceScaleFactor: 1.5 });
mkdirSync('docs/img', { recursive: true });
const shot = name => page.screenshot({ path: `docs/img/${name}.jpg`, type: 'jpeg', quality: 82 });

await page.goto(base);
await page.waitForSelector('text=Примерна фирма ООД');
await page.goto(base + '#/r/demo-r01');
await page.waitForTimeout(3000); // elevation images come from the device type library
await shot('rack');
await page.goto(base + '#/d/demo-srv1');
await page.click('.photos .thumb');
await page.waitForSelector('.caption');
await page.waitForTimeout(400);
await shot('photo');
await page.goto(base + '#/');
await page.goto(base + '#/s/demo-survey/export');
await page.waitForTimeout(1200);
await shot('export');
await browser.close();
