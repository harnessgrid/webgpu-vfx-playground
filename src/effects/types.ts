import type * as THREE from 'three/webgpu';

export type QualityLevel = 'low' | 'medium' | 'high';

export interface QualitySettings {
  level: QualityLevel;
  /** Multiplier for particle counts (1 = medium). */
  particles: number;
  /** Multiplier for mesh tessellation (1 = medium). */
  detail: number;
  /** Ray-march step budget multiplier (1 = medium). */
  steps: number;
}

export const QUALITY: Record<QualityLevel, QualitySettings> = {
  low: { level: 'low', particles: 0.5, detail: 0.6, steps: 0.7 },
  medium: { level: 'medium', particles: 1, detail: 1, steps: 1 },
  high: { level: 'high', particles: 2, detail: 1.4, steps: 1.3 },
};

export interface EffectContext {
  renderer: THREE.WebGPURenderer;
  quality: QualitySettings;
  /** True when the WebGPU backend is active, false on the WebGL 2 fallback backend. */
  webgpu: boolean;
}

export interface BloomSettings {
  strength: number;
  radius: number;
  threshold: number;
}

export interface EffectInstance {
  scene: THREE.Scene;
  camera: THREE.Camera;
  bloom: BloomSettings;
  /**
   * Internal render resolution relative to the canvas (default 1). Smooth, per-pixel-heavy
   * effects render below native resolution and are upscaled by the bloom/composite pass.
   */
  renderScale?: number;
  /** Advance the effect. `t` is effect-local seconds, `dt` the clamped frame delta. */
  update(t: number, dt: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface EffectDef {
  id: string;
  name: string;
  blurb: string;
  /** Primary GPU technique, shown in the info panel. */
  tech: string;
  create(ctx: EffectContext): EffectInstance;
}
