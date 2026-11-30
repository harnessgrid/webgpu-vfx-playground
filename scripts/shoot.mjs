// Visual + error smoke test: opens the app in real Chrome, visits every effect,
// saves a screenshot per effect and fails on any console error or page error.
//
//   node scripts/shoot.mjs <baseUrl> <outDir> [backend=webgpu|webgl] [gpu=low-power|high-performance]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [base = 'http://localhost:4173/', outDir = 'bench-results/shots', backend = 'webgpu', gpu = ''] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const args = ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'];
if (backend === 'nogpu') args.push('--disable-gpu', '--disable-webgpu', '--disable-webgl');

const browser = await chromium.launch({ executablePath: CHROME, headless: false, args });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' || (m.type() === 'warning' && /TSL|WGSL|GLSL|shader/i.test(m.text()))) errors.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));

const q = new URLSearchParams({ dpr: '1' });
if (backend === 'webgl') q.set('backend', 'webgl');
if (gpu) q.set('gpu', gpu);
await page.goto(`${base}?${q}`);

if (backend === 'nogpu') {
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(outDir, 'nogpu.png') });
  const fatal = await page.locator('#fatal').isVisible();
  console.log(JSON.stringify({ backend, fatalVisible: fatal, errors }, null, 2));
  await browser.close();
  process.exit(0);
}

await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60000 });
const info = await page.evaluate(() => ({ webgpu: window.__app.webgpu, effects: window.__app.effects }));
const report = { backend: info.webgpu ? 'webgpu' : 'webgl2', shots: [] };
for (const id of info.effects) {
  const before = errors.length;
  await page.evaluate((i) => window.__app.select(i), id);
  await page.waitForTimeout(3500);
  const file = path.join(outDir, `${id}.png`);
  await page.screenshot({ path: file });
  report.shots.push({ id, file, newErrors: errors.length - before });
}
report.errors = errors.slice(0, 40);
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exit(errors.length ? 1 : 0);
