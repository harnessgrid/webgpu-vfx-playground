# Release report: VFX Playground 1.0.0

| | |
|---|---|
| Live site | https://harnessgrid.github.io/webgpu-vfx-playground/ |
| Source (MIT) | https://github.com/harnessgrid/webgpu-vfx-playground |
| Source tag | `v1.0.0` → `cdb21db` |
| Deploy tag | `deploy-1.0.0-cdb21db` → gh-pages `5a6da4c` |
| Host | GitHub Pages (static; serves the `gh-pages` branch) |
| Date | 2026-11-30 |
| Stack | Three.js 0.187.0 (`WebGPURenderer`, TSL), TypeScript 7.0.2, Vite 8.4.0 |

## What shipped

Ten switchable effects: Solar Lotus (a lotus blooming over a glowing magic circle), Fire Vortex (GPU compute), Spiral Galaxy, Storm Orb, Event Horizon (ray-marched black hole), Sunset Ocean, Aurora Veil, Neon Horizon, Warp Tunnel and Nebula Drift. The app also has keyboard shortcuts, Low/Medium/High quality, a speed control, pause, hide-UI and fullscreen, deep links (`#effect-id`) and an fps/frame-time HUD.

Fallback chain: WebGPU → WebGL 2 (automatic, same TSL shaders compiled to GLSL) → static poster with a message when there is no GPU context.

## Build

| Asset | Raw | Gzip |
|---|---:|---:|
| `three-*.js` (vendor chunk) | 842 kB | 228 kB (measured over the wire) |
| `index-*.js` (app) | 32 kB | 13 kB |
| `index-*.css` | 3.5 kB | 1.3 kB |
| `og.jpg` poster | 118 kB | — |

## Verification

| Check | Result |
|---|---|
| `tsc --noEmit` (strict) | Pass |
| `npm test`: adaptive-resolution controller, 5 cases | 5/5 pass |
| Live site: all 10 effects on **WebGPU** (Chrome 158, real GPU) | 10/10 render, 0 console/shader errors |
| Live site: all 10 effects on **forced WebGL 2** (`?backend=webgl`) | 10/10 render, 0 console/shader errors |
| Live site: no GPU (`--disable-gpu --disable-webgl --disable-webgpu`) | Fallback poster and message shown |
| Live assets (`index.html`, JS, CSS, `og.jpg`, `favicon.svg`) | All HTTP 200, gzip served |
| Rollback drill (deploy A → deploy B → rollback to A, on a local bare remote) | Pass: gh-pages tree is byte-identical to tag A, and B's marker is gone |

Screenshots were inspected visually for every effect on both backends. On WebGL 2, Fire Vortex uses its analytic particle path, which is the designed behaviour.

## Performance

**Test machine:** a laptop with an Intel Core Ultra 7 155H and **Intel Arc integrated graphics (Xe-LPG)**, plus an NVIDIA RTX 4050 Laptop GPU, with a 120 Hz panel, on AC power. The Intel iGPU is the browser's default adapter here and stands in for the "mid-range laptop" target. The RTX 4050 numbers are an upper reference.

**Method:** `scripts/bench.mjs` drives installed Chrome with a **1920×1080 canvas**, Medium quality and adaptive resolution **off**, so it measures raw cost. Vsync and the frame-rate limiter are disabled (except in the vsync rows). Each effect warms up for 2 s (6 s for the first one), then frame intervals are sampled for 5 s. The raw JSON for every run is in `bench-results/`, and `summary.json` holds the aggregates.

**Caveat:** the machine was not idle. A long-running `find` process (about one core continuously since 12:26) and Blender were active throughout. Runs show time-correlated slow phases that hit whichever effects were sampling at that moment. The same effect on the same build varied by up to 7×: Storm Orb measured 26.9 fps in one run and 201 fps in another, and the Low-quality run came out *slower* than Medium. CPU and integrated GPU share one power budget on this chip, so CPU load starving the iGPU is the likely cause, but I did not prove it. Read the medians and best runs as the cost of the effects, and the worst runs as the interference floor.

### Intel Arc iGPU · WebGPU · 1080p · Medium · uncapped (3 runs)

| Effect | Median fps | Worst–best fps | Median frame ms | Median p95 ms |
|---|---:|---:|---:|---:|
| Solar Lotus | 101.7 | 41.9–111.3 | 9.83 | 18.8 |
| Fire Vortex | 116.4 | 49.2–125.3 | 8.59 | 17.1 |
| Spiral Galaxy | 122.7 | 108.2–182.7 | 8.15 | 14.2 |
| Storm Orb | 124.6 | 26.9–201.2 | 8.03 | 11.3 |
| Event Horizon | 95.4 | 75.3–182.0 | 10.48 | 17.1 |
| Sunset Ocean | 111.7 | 100.9–196.1 | 8.95 | 12.7 |
| Aurora Veil | 117.7 | 104.0–232.4 | 8.50 | 12.7 |
| Neon Horizon | 142.5 | 107.3–242.9 | 7.02 | 9.5 |
| Warp Tunnel | 129.6 | 110.2–238.1 | 7.71 | 10.6 |
| Nebula Drift | 107.5 | 106.6–212.5 | 9.30 | 13.8 |

Every effect has a median above 95 fps at full 1080p on the integrated GPU, which is over 1.5× the 60 fps target before adaptive resolution does anything.

### Other configurations (1 run each, 1080p, uncapped)

| Effect | RTX 4050 WebGPU | Intel WebGL 2 fallback | Live site, Intel WebGPU |
|---|---:|---:|---:|
| Solar Lotus | 192.2 | 401.4 | 50.2* |
| Fire Vortex | 212.6 | 206.0 | 23.5* |
| Spiral Galaxy | 204.8 | 377.6 | 40.2* |
| Storm Orb | 183.3 | 325.7 | 37.8* |
| Event Horizon | 191.3 | 123.3 | 34.7* |
| Sunset Ocean | 169.8 | 52.1* | 154.5 |
| Aurora Veil | 241.9 | 54.2* | 140.3 |
| Neon Horizon | 196.4 | 71.3* | 200.9 |
| Warp Tunnel | 244.5 | 302.3 | 230.0 |
| Nebula Drift | 213.5 | 191.6 | 89.1 |

\* Inside a slow phase. In each of these runs the slow phase covers a contiguous block of effects, and the same effects ran 3–5× faster in other runs. The vsync runs (120 Hz panel, 3 runs) were affected the same way and are in `bench-results/` but not tabulated. The Low-quality run was fully inside an interference phase and is not usable as a quality comparison.

### What was not measured

- Adaptive resolution under real GPU contention, end to end. The controller is unit-tested and was disabled during benchmarks so they measure raw cost.
- GPU timestamp queries. I tried them, but `resolveTimestampsAsync` gave implausible values (about 0.04 ms per frame), so I removed them rather than report them.
- Browsers other than Chrome (Firefox, Safari), mobile devices and other GPUs.

## Optimizations applied

- Per-effect internal render scale: Event Horizon 0.6× (0.85× on High), Nebula 0.5× (0.75×), Warp Tunnel 0.75×. Bloom runs at 0.5× (0.35× on Low).
- Nebula uses 3 fBm octaves at Medium (2 on Low, 4 on High), cut down from 4/3/5 after the first measurement on the iGPU.
- Adaptive pixel ratio with a 60 fps floor and hysteresis. It does not try to match the 120 Hz panel refresh, which would cost resolution needlessly.
- Only the active effect is resident on the GPU. The next effect is precompiled with `compileAsync`, and the previous one's geometry, materials, compute nodes and pipeline are disposed.
- Particles are drawn as one instanced draw per system, with positions computed on the GPU and no per-frame CPU work.
- Three.js is split into a separate vendor chunk.

## Known limitations

- GitHub Pages sends `Cache-Control: max-age=600` for every file and does not allow custom headers, so hashed assets cannot be marked immutable.
- On WebGL 2, Fire Vortex shows an analytic approximation rather than the persistent compute simulation.
- The first switch to each effect compiles its shaders. A "Compiling shaders…" pill appears; on the test machine it lasted well under a second, but slower devices may see a short pause.

## Rollback

Every deploy is one commit on `gh-pages` plus an immutable tag `deploy-<version>-<sourceSha>`.

1. List deploys: `bash scripts/rollback.sh`
2. Roll back: `bash scripts/rollback.sh deploy-<version>-<sha>`. This adds a new commit to `gh-pages` whose tree equals that release, so the rollback can itself be undone.
3. GitHub Pages republishes within about 1 minute. Check by loading the site and confirming the asset hash in `index.html`, or run `node scripts/shoot.mjs https://harnessgrid.github.io/webgpu-vfx-playground/ out webgpu`.

Emergency options:

- **Take the site offline:** repo Settings → Pages → Source: *None* (or `DELETE /repos/harnessgrid/webgpu-vfx-playground/pages`). Re-enable it by pointing Pages back at `gh-pages`.
- **Without the script:** `git push --force origin <deploy-tag>:gh-pages`. This rewrites the branch history; the tags keep every release recoverable.

For 1.0.0 there is no earlier release to roll back to. The fallback for 1.0.0 itself is to take the site offline as above.

To redeploy after a fix: commit, then `REPO_URL=https://github.com/harnessgrid/webgpu-vfx-playground npm run deploy`. The script refuses to run with uncommitted source changes, and it runs the typecheck and tests before building.
