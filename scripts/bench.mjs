// Benchmark harness. Runs the production build in real Chrome with vsync and the frame-rate
// limiter disabled, so frame times show real headroom rather than the display refresh cap.
//
//   node scripts/bench.mjs <baseUrl> <label> [--gpu=low-power|high-performance] [--backend=webgl]
//                          [--quality=low|medium|high] [--seconds=5] [--size=1280x720] [--dpr=1.5] [--vsync]
//
// The canvas is size × dpr device pixels (default 1920×1080) while the window itself stays small
// enough to sit fully on a laptop screen; Chrome throttles windows that are occluded or off-screen.
//
// Writes bench-results/<label>.json. Every effect is warmed for 2 s, then sampled.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const [base, label, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const [w, h] = String(opt.size ?? '1280x720').split('x').map(Number);
const dpr = String(opt.dpr ?? '1.5');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const args = [
  '--enable-unsafe-webgpu', `--window-size=${w},${h + 140}`, '--window-position=0,0',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
];
if (!opt.vsync) args.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
if (opt.gpu === 'high-performance') args.push('--force_high_performance_gpu');
if (opt.gpu === 'low-power') args.push('--force_low_power_gpu');

const browser = await chromium.launch({ executablePath: CHROME, headless: false, args });
const page = await browser.newPage({ viewport: { width: w, height: h } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const q = new URLSearchParams({ bench: String(opt.seconds ?? 5), dpr, quality: String(opt.quality ?? 'medium') });
if (opt.backend === 'webgl') q.set('backend', 'webgl');
if (opt.gpu) q.set('gpu', String(opt.gpu));
await page.goto(`${base}?${q}`);
await page.waitForFunction(() => document.documentElement.dataset.bench === 'done', null, { timeout: 15 * 60 * 1000, polling: 1000 });

const result = await page.evaluate(async () => {
  const a = navigator.gpu ? await navigator.gpu.requestAdapter() : null;
  return { ...window.__bench, adapter: a?.info ? { vendor: a.info.vendor, architecture: a.info.architecture } : null, ua: navigator.userAgent };
});
const gl = await page.evaluate(() => {
  const c = document.createElement('canvas').getContext('webgl2');
  const ext = c?.getExtension('WEBGL_debug_renderer_info');
  return ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
});
const out = { label, options: opt, viewport: `${w}x${h}@${dpr}`, vsync: !!opt.vsync, glRenderer: gl, ...result, errors, date: new Date().toISOString() };
fs.mkdirSync('bench-results', { recursive: true });
fs.writeFileSync(`bench-results/${label}.json`, JSON.stringify(out, null, 2));
console.log(`${label}: canvas=${out.width}x${out.height} backend=${out.backend} adapter=${JSON.stringify(out.adapter)} gl=${gl}`);
console.table(out.results.map((r) => ({ id: r.id, fps: r.fps, meanMs: r.meanMs, p95Ms: r.p95Ms, p99Ms: r.p99Ms, hitches: r.hitches })));
if (errors.length) console.log('ERRORS', errors.slice(0, 10));
await browser.close();
