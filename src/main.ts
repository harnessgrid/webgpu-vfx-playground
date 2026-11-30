import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { EFFECTS } from './effects';
import { QUALITY, type EffectDef, type EffectInstance, type QualityLevel } from './effects/types';
import { AdaptiveResolution } from './perf';
import { buildUI, showFatal, type UI } from './ui';
import './style.css';

// ------------------------------------------------------------------------------------------------
// Options (all optional, via query string): see README "URL parameters".
// ------------------------------------------------------------------------------------------------
const params = new URLSearchParams(location.search);
const forceWebGL = params.get('backend') === 'webgl';
const benchSeconds = Number(params.get('bench') ?? 0);
const benchMode = benchSeconds > 0;
const fixedDpr = params.has('dpr') ? Number(params.get('dpr')) : null;
const gpuPref = params.get('gpu') as GPUPowerPreference | null;
const initialQuality = (['low', 'medium', 'high'].includes(params.get('quality') ?? '') ? params.get('quality') : 'medium') as QualityLevel;

interface Active {
  def: EffectDef;
  fx: EffectInstance;
  pipeline: THREE.RenderPipeline;
  t: number;
}

async function main(): Promise<void> {
  const canvasHost = document.getElementById('stage')!;

  let renderer: THREE.WebGPURenderer;
  try {
    renderer = new THREE.WebGPURenderer({
      antialias: false,
      forceWebGL,
      powerPreference: gpuPref ?? undefined,
    });
    await renderer.init();
  } catch (err) {
    console.error(err);
    showFatal('Your browser could not start WebGPU or WebGL 2. Try a current Chrome, Edge, Firefox or Safari with hardware acceleration enabled.');
    return;
  }

  const webgpu = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  canvasHost.appendChild(renderer.domElement);

  const adaptive = new AdaptiveResolution({
    maxDpr: fixedDpr ?? Math.min(devicePixelRatio || 1, 1.5),
    enabled: fixedDpr === null && !benchMode,
  });

  let quality: QualityLevel = initialQuality;
  let active: Active | null = null;
  let switching = 0;
  let paused = false;
  let speed = 1;
  let lastNow = performance.now();

  const applySize = () => {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setPixelRatio(adaptive.dpr);
    renderer.setSize(w, h, true);
    active?.fx.resize(w, h);
  };

  async function activate(index: number): Promise<void> {
    const def = EFFECTS[(index + EFFECTS.length) % EFFECTS.length];
    const token = ++switching;
    ui.setLoading(true);
    const fx = def.create({ renderer, quality: QUALITY[quality], webgpu });
    fx.resize(innerWidth, innerHeight);
    fx.update(0, 1 / 60);
    try {
      await renderer.compileAsync(fx.scene, fx.camera);
    } catch (err) {
      console.warn('Precompile failed, compiling on first frame instead', err);
    }
    if (token !== switching) {
      fx.dispose();
      return;
    }
    const pipeline = new THREE.RenderPipeline(renderer);
    const scenePass = pass(fx.scene, fx.camera);
    scenePass.setResolutionScale(fx.renderScale ?? 1);
    const color = scenePass.getTextureNode('output');
    const glow = bloom(color, fx.bloom.strength, fx.bloom.radius, fx.bloom.threshold);
    glow.setResolutionScale(quality === 'low' ? 0.35 : 0.5);
    pipeline.outputNode = color.add(glow);

    const prev = active;
    active = { def, fx, pipeline, t: 0 };
    if (prev) {
      prev.pipeline.dispose();
      prev.fx.dispose();
    }
    adaptive.reset();
    ui.setActive(def, EFFECTS.indexOf(def));
    ui.setLoading(false);
    if (!benchMode) history.replaceState(null, '', `#${def.id}`);
  }

  const ui: UI = buildUI({
    effects: EFFECTS,
    backend: webgpu ? 'WebGPU' : 'WebGL 2 (fallback)',
    quality,
    onSelect: (i) => void activate(i),
    onQuality: (q) => {
      quality = q;
      if (active) void activate(EFFECTS.indexOf(active.def));
    },
    onPause: () => {
      paused = !paused;
      return paused;
    },
    onSpeed: (s) => {
      speed = s;
    },
    hidden: params.get('ui') === '0' || benchMode,
  });

  addEventListener('resize', applySize);
  applySize();

  const startId = location.hash.slice(1) || params.get('fx') || EFFECTS[0].id;
  const startIndex = Math.max(0, EFFECTS.findIndex((e) => e.id === startId));
  await activate(startIndex);

  // ---------------------------------------------------------------------------------------------
  // Benchmark harness (?bench=<seconds per effect>). Results land on window.__bench.
  // ---------------------------------------------------------------------------------------------
  const bench = benchMode ? createBench(benchSeconds, webgpu, renderer, activate) : null;

  renderer.setAnimationLoop(() => {
    if (!active) return;
    const now = performance.now();
    const rawDt = (now - lastNow) / 1000;
    lastNow = now;
    const dt = Math.min(rawDt, 0.1);

    if (adaptive.sample(rawDt * 1000)) applySize();

    if (!paused) {
      active.t += dt * speed;
      active.fx.update(active.t, dt * speed);
    }
    active.pipeline.render();
    ui.tick(rawDt * 1000, adaptive.dpr);
    bench?.frame(rawDt * 1000);
  });

  (window as unknown as { __app: unknown }).__app = {
    renderer,
    webgpu,
    effects: EFFECTS.map((e) => e.id),
    select: (id: string) => activate(EFFECTS.findIndex((e) => e.id === id)),
    get dpr() {
      return adaptive.dpr;
    },
  };
  document.documentElement.dataset.ready = '1';
}

function createBench(
  seconds: number,
  webgpu: boolean,
  renderer: THREE.WebGPURenderer,
  activate: (i: number) => Promise<void>,
) {
  type Row = {
    id: string; frames: number; meanMs: number; p50Ms: number; p95Ms: number; p99Ms: number; fps: number; hitches: number;
  };
  const results: Row[] = [];
  let index = 0;
  let phase: 'warm' | 'sample' | 'switching' = 'switching';
  let phaseStart = performance.now();
  let samples: number[] = [];

  const pct = (arr: number[], p: number) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
  };

  const begin = () => {
    phase = 'switching';
    void activate(index).then(() => {
      phase = 'warm';
      phaseStart = performance.now();
    });
  };
  begin();

  return {
    frame(ms: number) {
      const now = performance.now();
      // The first effect also absorbs browser start-up work, so it gets a longer warm-up.
      if (phase === 'warm' && now - phaseStart > (index === 0 ? 6000 : 2000)) {
        phase = 'sample';
        phaseStart = now;
        samples = [];
      } else if (phase === 'sample') {
        samples.push(ms);
        if (now - phaseStart > seconds * 1000) {
          const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
          results.push({
            id: EFFECTS[index].id,
            frames: samples.length,
            meanMs: +mean.toFixed(2),
            p50Ms: +pct(samples, 50).toFixed(2),
            p95Ms: +pct(samples, 95).toFixed(2),
            p99Ms: +pct(samples, 99).toFixed(2),
            fps: +(1000 / mean).toFixed(1),
            hitches: samples.filter((x) => x > 33.4).length,
          });
          index++;
          if (index < EFFECTS.length) begin();
          else {
            phase = 'switching';
            (window as unknown as { __bench: unknown }).__bench = {
              backend: webgpu ? 'webgpu' : 'webgl2',
              width: renderer.domElement.width,
              height: renderer.domElement.height,
              results,
            };
            document.documentElement.dataset.bench = 'done';
          }
        }
      }
    },
  };
}

void main();
