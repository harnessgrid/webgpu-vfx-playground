// Deterministic tests for the adaptive resolution controller (node >= 22.6, type stripping).
//   node scripts/test-perf.mjs
import assert from 'node:assert/strict';
import { AdaptiveResolution } from '../src/perf.ts';

const feed = (a, ms, seconds) => { let changed = 0; for (let t = 0; t < seconds * 1000; t += ms) if (a.sample(ms)) changed++; return changed; };

// 1. Smooth 90 fps on a 120 Hz panel keeps full resolution.
let a = new AdaptiveResolution({ maxDpr: 1.5, enabled: true });
feed(a, 11.1, 10);
assert.equal(a.dpr, 1.5, 'steady 90 fps must not downscale');

// 2. Sustained 30 fps steps down, bounded at 50 %.
a = new AdaptiveResolution({ maxDpr: 1.5, enabled: true });
feed(a, 33.3, 3);
assert.ok(a.dpr < 1.5, `30 fps should downscale within 3 s (dpr=${a.dpr})`);
feed(a, 33.3, 60);
assert.ok(a.dpr >= 0.75 - 1e-9, `never below 50 % of max (dpr=${a.dpr})`);

// 3. Recovery: once frames are fast again it climbs back to max.
feed(a, 8, 120);
assert.equal(a.dpr, 1.5, 'recovers to full resolution');

// 4. A single long frame (e.g. shader compile) does not trigger a change.
a = new AdaptiveResolution({ maxDpr: 1.5, enabled: true });
feed(a, 8, 2); a.sample(200); feed(a, 8, 2);
assert.equal(a.dpr, 1.5, 'one spike is ignored');

// 5. Disabled controller (fixed ?dpr or bench) never changes.
a = new AdaptiveResolution({ maxDpr: 1, enabled: false });
assert.equal(feed(a, 50, 10), 0);
console.log('perf controller: 5/5 tests passed');
