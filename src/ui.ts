import type { EffectDef, QualityLevel } from './effects/types';

export interface UI {
  setActive(def: EffectDef, index: number): void;
  setLoading(on: boolean): void;
  tick(frameMs: number, dpr: number): void;
}

interface UIOptions {
  effects: EffectDef[];
  backend: string;
  quality: QualityLevel;
  hidden: boolean;
  onSelect(index: number): void;
  onQuality(q: QualityLevel): void;
  onPause(): boolean;
  onSpeed(s: number): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export function buildUI(o: UIOptions): UI {
  const root = document.getElementById('ui')!;
  if (o.hidden) root.hidden = true;

  // Header: title, effect info.
  const head = el('header', 'panel head');
  const title = el('h1', '', 'VFX Playground');
  const badge = el('span', `badge ${o.backend.startsWith('WebGPU') ? 'ok' : 'warn'}`, o.backend);
  badge.title = o.backend.startsWith('WebGPU')
    ? 'Running on the WebGPU backend.'
    : 'WebGPU is unavailable here, so the same node shaders were compiled to GLSL for WebGL 2.';
  title.append(badge);
  const name = el('h2');
  const blurb = el('p', 'blurb');
  const tech = el('p', 'tech');
  head.append(title, name, blurb, tech);

  // Stats + controls.
  const side = el('div', 'panel side');
  const stats = el('div', 'stats');
  stats.setAttribute('aria-live', 'off');
  const fpsEl = el('span', 'fps', '–');
  const msEl = el('span', 'ms', '');
  const resEl = el('span', 'res', '');
  stats.append(fpsEl, msEl, resEl);

  const qLabel = el('label', 'ctl');
  qLabel.append('Quality ');
  const qSel = el('select');
  for (const q of ['low', 'medium', 'high'] as const) {
    const opt = el('option', '', q[0].toUpperCase() + q.slice(1));
    opt.value = q;
    if (q === o.quality) opt.selected = true;
    qSel.append(opt);
  }
  qSel.addEventListener('change', () => o.onQuality(qSel.value as QualityLevel));
  qLabel.append(qSel);

  const sLabel = el('label', 'ctl');
  sLabel.append('Speed ');
  const sIn = el('input');
  sIn.type = 'range';
  sIn.min = '0.25';
  sIn.max = '2';
  sIn.step = '0.25';
  sIn.value = '1';
  sIn.addEventListener('input', () => o.onSpeed(Number(sIn.value)));
  sLabel.append(sIn);

  const pauseBtn = el('button', 'btn', 'Pause');
  pauseBtn.setAttribute('aria-pressed', 'false');
  const togglePause = () => {
    const p = o.onPause();
    pauseBtn.textContent = p ? 'Play' : 'Pause';
    pauseBtn.setAttribute('aria-pressed', String(p));
  };
  pauseBtn.addEventListener('click', togglePause);
  const hideBtn = el('button', 'btn', 'Hide UI');
  hideBtn.title = 'Hide the interface (H)';
  hideBtn.addEventListener('click', () => toggleUI());
  const fsBtn = el('button', 'btn', 'Fullscreen');
  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  });
  const src = el('a', 'btn link', 'Source');
  src.href = __REPO_URL__;
  src.target = '_blank';
  src.rel = 'noopener';
  const row = el('div', 'row');
  row.append(pauseBtn, hideBtn, fsBtn, src);
  side.append(stats, qLabel, sLabel, row);

  // Effect strip.
  const nav = el('nav', 'panel strip');
  nav.setAttribute('aria-label', 'Effects');
  const buttons = o.effects.map((fx, i) => {
    const b = el('button', 'chip');
    const key = el('kbd', '', String((i + 1) % 10));
    b.append(key, ' ', fx.name);
    b.addEventListener('click', () => o.onSelect(i));
    nav.append(b);
    return b;
  });

  const loading = el('div', 'loading', 'Compiling shaders…');
  loading.hidden = true;
  const hint = el('div', 'hint', 'Press H to show the interface');
  hint.hidden = true;

  root.append(head, side, nav, loading);
  document.body.append(hint);

  let current = 0;
  const toggleUI = () => {
    root.hidden = !root.hidden;
    hint.hidden = !root.hidden || o.hidden;
    if (!hint.hidden) setTimeout(() => (hint.hidden = true), 2500);
  };

  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^[0-9]$/.test(e.key)) {
      const n = e.key === '0' ? 9 : Number(e.key) - 1;
      if (n < o.effects.length) o.onSelect(n);
    } else if (e.key === 'ArrowRight') o.onSelect((current + 1) % o.effects.length);
    else if (e.key === 'ArrowLeft') o.onSelect((current - 1 + o.effects.length) % o.effects.length);
    else if (e.key === ' ') {
      e.preventDefault();
      togglePause();
    } else if (e.key === 'h' || e.key === 'H') toggleUI();
  });

  // Rolling stats over ~0.5 s.
  let acc = 0;
  let frames = 0;
  return {
    setActive(def, index) {
      current = index;
      name.textContent = def.name;
      blurb.textContent = def.blurb;
      tech.textContent = def.tech;
      buttons.forEach((b, i) => b.setAttribute('aria-current', i === index ? 'true' : 'false'));
      buttons[index].scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      document.title = `${def.name} · VFX Playground`;
    },
    setLoading(on) {
      loading.hidden = !on;
    },
    tick(ms, dpr) {
      acc += ms;
      frames++;
      if (acc >= 500) {
        const mean = acc / frames;
        fpsEl.textContent = `${Math.round(1000 / mean)} fps`;
        msEl.textContent = `${mean.toFixed(1)} ms`;
        resEl.textContent = `${Math.round(innerWidth * dpr)}×${Math.round(innerHeight * dpr)}`;
        acc = 0;
        frames = 0;
      }
    },
  };
}

export function showFatal(message: string): void {
  const box = document.getElementById('fatal')!;
  box.hidden = false;
  box.querySelector('p')!.textContent = message;
  document.getElementById('ui')!.hidden = true;
}
