/**
 * Dynamic resolution: holds a 60 fps floor by scaling the renderer pixel ratio between
 * `minScale * maxDpr` and `maxDpr`.
 *
 * - Down-steps quickly (after ~0.5 s with the median frame over ~18 ms) so a slow GPU recovers fast.
 * - Up-steps slowly (after ~3 s with the median frame under ~13 ms) to avoid oscillation.
 * - The target is a fixed 60 fps floor rather than the panel refresh: on a 120 Hz laptop a steady
 *   90 fps is smooth and should keep full resolution.
 */
export class AdaptiveResolution {
  private readonly maxDpr: number;
  private readonly enabled: boolean;
  private readonly minScale = 0.5;
  private scale = 1;
  private window: number[] = [];
  private readonly downMs = (1000 / 60) * 1.1;
  private readonly upMs = (1000 / 60) * 0.8;
  private overTime = 0;
  private underTime = 0;
  private cooldown = 0;

  constructor(opts: { maxDpr: number; enabled: boolean }) {
    this.maxDpr = opts.maxDpr;
    this.enabled = opts.enabled;
  }

  get dpr(): number {
    return +(this.maxDpr * this.scale).toFixed(3);
  }

  /** Called after an effect switch so a heavy compile frame does not trigger a downscale. */
  reset(): void {
    this.window = [];
    this.overTime = 0;
    this.underTime = 0;
    this.cooldown = 750;
  }

  /** Feed one frame interval in ms. Returns true when the pixel ratio changed. */
  sample(ms: number): boolean {
    if (!this.enabled || ms <= 0 || ms > 250) return false;
    if (this.cooldown > 0) {
      this.cooldown -= ms;
      return false;
    }
    this.window.push(ms);
    if (this.window.length > 30) this.window.shift();
    if (this.window.length < 30) return false;

    const sorted = [...this.window].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];

    if (median > this.downMs) {
      this.overTime += ms;
      this.underTime = 0;
    } else if (median < this.upMs) {
      this.underTime += ms;
      this.overTime = 0;
    } else {
      this.overTime = 0;
      this.underTime = 0;
    }

    let next = this.scale;
    if (this.overTime > 500) next = Math.max(this.minScale, this.scale * 0.85);
    else if (this.underTime > 3000) next = Math.min(1, this.scale * 1.1);
    if (next !== this.scale) {
      this.scale = next;
      this.reset();
      return true;
    }
    return false;
  }
}
