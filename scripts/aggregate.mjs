// Aggregates bench-results/*.json into a per-config summary (median and best across runs).
//   node scripts/aggregate.mjs  ->  bench-results/summary.json + markdown table on stdout
import fs from 'node:fs';
const files = fs.readdirSync('bench-results').filter((f) => f.endsWith('.json') && f !== 'summary.json');
const groups = {};
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(`bench-results/${f}`, 'utf8'));
  const key = d.label.replace(/-r\d+$/, '');
  (groups[key] ??= []).push(d);
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const summary = {};
for (const [key, runs] of Object.entries(groups)) {
  const ids = runs[0].results.map((r) => r.id);
  summary[key] = {
    runs: runs.length, backend: runs[0].backend, adapter: runs[0].adapter, glRenderer: runs[0].glRenderer, canvas: `${runs[0].width}x${runs[0].height}`, vsync: runs[0].vsync,
    effects: ids.map((id) => {
      const rs = runs.map((r) => r.results.find((x) => x.id === id));
      return {
        id,
        medianFps: +med(rs.map((r) => r.fps)).toFixed(1),
        bestFps: Math.max(...rs.map((r) => r.fps)),
        worstFps: Math.min(...rs.map((r) => r.fps)),
        medianMeanMs: +med(rs.map((r) => r.meanMs)).toFixed(2),
        medianP95Ms: +med(rs.map((r) => r.p95Ms)).toFixed(2),
        hitches: rs.map((r) => r.hitches).join('/'),
      };
    }),
  };
}
fs.writeFileSync('bench-results/summary.json', JSON.stringify(summary, null, 2));
for (const [key, s] of Object.entries(summary)) {
  console.log(`\n### ${key} — ${s.backend}, ${s.canvas}, ${s.runs} run(s)${s.vsync ? ', vsync (120 Hz panel)' : ', uncapped'}`);
  console.log('| Effect | Median fps | Best | Worst | Median mean ms | Median p95 ms | >33 ms frames per run |');
  console.log('|---|---:|---:|---:|---:|---:|---|');
  for (const e of s.effects) console.log(`| ${e.id} | ${e.medianFps} | ${e.bestFps} | ${e.worstFps} | ${e.medianMeanMs} | ${e.medianP95Ms} | ${e.hitches} |`);
}
