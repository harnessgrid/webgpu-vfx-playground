# VFX Playground

Ten real-time GPU effects in the browser, built with **Three.js r187 (`WebGPURenderer` + TSL node shaders)**, **TypeScript** and **Vite**. It runs on WebGPU and falls back to WebGL 2 automatically, compiling the same node shaders to GLSL.

![Solar Lotus](public/og.jpg)

| # | Effect | Technique |
|---|---|---|
| 1 | **Solar Lotus** | 60 merged petals animated in the vertex stage (opens layer by layer on a 22 s cycle) over a magic circle drawn entirely in the fragment shader (rings, 36 procedural 3×3 glyphs, counter-rotating hexagram, spokes, pulse rings), plus instanced embers and a corona sprite |
| 2 | **Fire Vortex** | 131k particles (262k on High) integrated with **GPU compute** in storage buffers: swirl, funnel pull, lift and 3D noise turbulence |
| 3 | **Spiral Galaxy** | 160k stars placed and orbited from `instanceIndex` alone, with Keplerian differential rotation |
| 4 | **Storm Orb** | Noise-displaced plasma sphere, a ridged-noise lightning shell that strikes in bursts, and orbiting sparks |
| 5 | **Event Horizon** | Per-pixel ray marcher that bends light around a black hole, with a lensed, Doppler-beamed accretion disk |
| 6 | **Sunset Ocean** | Five wave trains synthesised in the vertex stage, normals by finite differences, Fresnel sky reflection and a sun glitter path |
| 7 | **Aurora Veil** | Vertex-displaced curtain ribbons with ray-streak noise over a reflective lake and a procedural starfield |
| 8 | **Neon Horizon** | Scrolling vertex terrain with `fwidth()` anti-aliased grid lines and a striped sun |
| 9 | **Warp Tunnel** | Polar-inverted, seamless angular noise in one fragment shader |
| 10 | **Nebula Drift** | Nested domain-warped fBm (five fBm evaluations per pixel) |

## Controls

- Keys `1`–`9` and `0` select an effect; `←`/`→` step through them; `Space` pauses; `H` hides the UI.
- Quality is Low, Medium (the default) or High. It scales particle counts, tessellation, ray-march steps, noise octaves and the internal render scale.
- The URL hash remembers the current effect (`#solar-lotus`), so you can link straight to one.

### URL parameters

| Param | Effect |
|---|---|
| `backend=webgl` | Force the WebGL 2 backend (to test the fallback) |
| `quality=low\|medium\|high` | Initial quality |
| `dpr=<n>` | Fixed pixel ratio; turns off adaptive resolution |
| `gpu=low-power\|high-performance` | Adapter power preference |
| `ui=0` | Start with the UI hidden |
| `bench=<seconds>` | Benchmark mode: cycles every effect and writes results to `window.__bench` |

## Fallback chain

1. **WebGPU**, when `navigator.gpu` gives an adapter. Compute shaders, storage buffers and WGSL are all used.
2. **WebGL 2**, which `WebGPURenderer` selects automatically. The TSL node graphs compile to GLSL ES 3.0. Fire Vortex is the one effect that relies on storage buffers in the vertex stage, so on this backend it switches to an analytic particle path that looks the same but keeps no persistent state.
3. **No GPU context.** The page shows a static poster and a plain-language message instead of a blank canvas.

## Performance design (target: a smooth 60 fps on a mid-range laptop)

- **Adaptive resolution** (`src/perf.ts`) holds a 60 fps floor. It scales the pixel ratio down by 15 % after about 0.5 s with the median frame over 18.3 ms, and up by 10 % after about 3 s under 13.3 ms. The floor is 50 % of the maximum, and the maximum DPR is capped at 1.5. It deliberately does *not* chase the panel refresh, so a steady 90 fps on a 120 Hz display keeps full resolution. Unit tests: `npm test`.
- **Per-effect internal render scale.** The smooth, per-pixel-heavy shaders (ray marcher, nebula, tunnel) render at 0.5–0.75× and are upscaled by the composite pass.
- **Bloom** runs at 0.5× resolution (0.35× on Low).
- **Lazy effects.** Only the active effect exists on the GPU. Switching precompiles the next one with `compileAsync`, then disposes the previous scene, geometries, materials, compute nodes and render pipeline.
- **One draw call per particle system.** Particles are instanced sprites positioned in the vertex shader, so there are no CPU-side particle updates.
- **Vendor chunk.** Three.js is split into its own long-cacheable chunk (227 kB gzip); the app chunk is about 13 kB gzip.

## Development

```bash
npm install
npm run dev          # http://localhost:5173
npm run typecheck
npm test             # adaptive-resolution controller tests
npm run build        # dist/
npm run preview      # serve dist/ on :4173
npm run smoke        # screenshot every effect in Chrome and fail on console/shader errors (needs preview running)
npm run bench -- http://localhost:4173/ my-run --gpu=low-power   # see scripts/bench.mjs for options
REPO_URL=https://github.com/<owner>/<repo> npm run deploy          # build + publish to gh-pages, tagged
bash scripts/rollback.sh [deploy-tag]                               # list or restore a previous deploy
```

Benchmarks drive installed Chrome through `playwright-core` (`CHROME_PATH` overrides the default path) with vsync and the frame-rate limiter off. They render a 1920×1080 canvas from a 1280×720 window at DPR 1.5, so the window fits fully on screen and Chrome does not throttle it. `node scripts/aggregate.mjs` summarises the runs.

## Build notes

The workspace defaults to a Canvas 2D software renderer for animated environments. This project uses WebGPU instead, because the brief asks for it and the effects need what Canvas 2D cannot provide: per-pixel lighting and ray marching at 1080p, GPU compute over 100k+ particles, and real-time bloom.

## Release notes

See [docs/RELEASE-1.0.0.md](docs/RELEASE-1.0.0.md) for verification results, benchmarks and rollback steps.

## License

[MIT](LICENSE)
