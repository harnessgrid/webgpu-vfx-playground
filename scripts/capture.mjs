// Single clean frame (UI hidden):  node scripts/capture.mjs <effectId> <out.png> [webgpu|webgl] [waitMs] [baseUrl]
import { chromium } from 'playwright-core';
const [id, out, backend = 'webgpu', wait = '3500', base = 'http://localhost:4173/'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: false, args: ['--enable-unsafe-webgpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('[console]', m.type(), m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${base}?dpr=1&ui=0${backend === 'webgl' ? '&backend=webgl' : ''}#${id}`);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60000 });
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out });
await browser.close();
