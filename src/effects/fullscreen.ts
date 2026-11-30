import type { Node } from 'three/webgpu';
import {
  Fn, Loop, If, Break, abs, atan, clamp, cos, cross, dot, exp, float, length, max, mix, mx_fractal_noise_float,
  mx_noise_float, normalize, pow, sin, smoothstep, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { centeredCoords, fullscreenEffect } from './shared';
import type { EffectDef } from './types';

/** Cosine palette (Inigo Quilez). */
const palette = (t: Node<'float'>, a: Node<'vec3'>, b: Node<'vec3'>, c: Node<'vec3'>, d: Node<'vec3'>) =>
  a.add(b.mul(cos(c.mul(t).add(d).mul(Math.PI * 2))));

// ---------------------------------------------------------------------------------------------
export const warpTunnel: EffectDef = {
  id: 'warp-tunnel',
  name: 'Warp Tunnel',
  blurb: 'Polar-remapped 3D noise stretched along depth: an endless hyperspace corridor in a single fragment shader.',
  tech: 'Fullscreen fragment shader · polar inversion · seamless angular noise',
  create() {
    const uTime = uniform(0);
    const color = Fn(() => {
      const p = centeredCoords();
      const r = max(length(p), 0.001);
      const a = atan(p.y, p.x);
      const z = float(0.35).div(r).add(uTime.mul(1.6));
      const ca = cos(a);
      const sa = sin(a);
      const streak = mx_noise_float(vec3(ca.mul(11), sa.mul(11), z.mul(0.4)));
      const lines = smoothstep(0.1, 0.7, streak).pow(2.0);
      const hue = mx_noise_float(vec3(ca.mul(1.5), sa.mul(1.5), z.mul(0.08))).mul(0.5).add(0.5);
      const col = palette(hue.add(uTime.mul(0.03)), vec3(0.5), vec3(0.5), vec3(1, 1, 1), vec3(0.55, 0.2, 0.75));
      const rings = pow(sin(z.mul(3.0)).mul(0.5).add(0.5), 12).mul(0.35);
      const depthFade = smoothstep(0.02, 0.5, r);
      const core = exp(r.mul(-10)).mul(2.5);
      const c = col.mul(lines.mul(1.8).add(rings)).mul(depthFade).add(vec3(0.8, 0.9, 1.4).mul(core));
      return vec4(c, 1);
    })();
    return fullscreenEffect(color, { strength: 0.6, radius: 0.4, threshold: 0.45 }, (t) => {
      uTime.value = t;
    }, 0.75);
  },
};

// ---------------------------------------------------------------------------------------------
export const nebula: EffectDef = {
  id: 'nebula-drift',
  name: 'Nebula Drift',
  blurb: 'Three levels of domain-warped fractal noise fold into a slowly evolving cosmic cloud with twinkling stars.',
  tech: 'Fullscreen fragment shader · nested domain warping · 5× fBm per pixel',
  create(ctx) {
    const uTime = uniform(0);
    const oct = ctx.quality.level === 'low' ? 2 : ctx.quality.level === 'high' ? 4 : 3;
    const fbm = (p: Node<'vec3'>) => mx_fractal_noise_float(p, oct, 2.0, 0.5);
    const color = Fn(() => {
      const p = centeredCoords().mul(0.55);
      const t = uTime.mul(0.04);
      const q = vec2(fbm(vec3(p, t)), fbm(vec3(p.add(vec2(5.2, 1.3)), t)));
      const r = vec2(fbm(vec3(p.add(q.mul(1.8)).add(vec2(1.7, 9.2)), t.mul(1.6))), fbm(vec3(p.add(q.mul(1.8)).add(vec2(8.3, 2.8)), t.mul(1.6))));
      const f = fbm(vec3(p.add(r.mul(1.6)), t.mul(0.7))).mul(0.5).add(0.5);
      const deep = vec3(0.02, 0.01, 0.06);
      const violet = vec3(0.35, 0.08, 0.6);
      const teal = vec3(0.05, 0.55, 0.65);
      const rose = vec3(1.4, 0.4, 0.45);
      // Gas density: most of the frame stays deep space, with filaments where the warp converges.
      const density = smoothstep(0.48, 1.05, f).pow(1.5);
      const dust = mix(violet, teal, clamp(length(q).mul(1.2), 0, 1));
      const gas = mix(dust, rose, smoothstep(0.2, 0.9, r.x.add(0.3)));
      const c = mix(deep, gas.mul(1.2), density).mul(density.mul(1.4).add(0.18));
      // Stars: sparse peaks of high-frequency noise with twinkle.
      const s = mx_noise_float(vec3(p.mul(230), 0));
      const tw = sin(uTime.mul(2).add(s.mul(50))).mul(0.4).add(0.6);
      const stars = smoothstep(0.72, 0.9, s).mul(tw).mul(2.5);
      return vec4(c.add(vec3(stars)), 1);
    })();
    return fullscreenEffect(color, { strength: 0.5, radius: 0.6, threshold: 0.55 }, (t) => {
      uTime.value = t;
    }, ctx.quality.level === 'high' ? 0.75 : 0.5);
  },
};

// ---------------------------------------------------------------------------------------------
export const blackHole: EffectDef = {
  id: 'black-hole',
  name: 'Event Horizon',
  blurb: 'Per-pixel ray marching with gravitational light bending: the accretion disk is lensed over and under the shadow.',
  tech: 'Fullscreen ray marcher · bent light paths · Doppler-beamed disk',
  create(ctx) {
    const uTime = uniform(0);
    const uCamAngle = uniform(0);
    const STEPS = Math.round(72 * ctx.quality.steps);
    const H = 22 / STEPS;
    const color = Fn(() => {
      const p = centeredCoords();
      const ang = uCamAngle;
      const ro = vec3(sin(ang).mul(10), float(1.1), cos(ang).mul(10)).toVar();
      const fwd = normalize(ro.negate());
      const right = normalize(cross(fwd, vec3(0, 1, 0)));
      const up = cross(right, fwd);
      const dir = normalize(fwd.mul(1.6).add(right.mul(p.x)).add(up.mul(p.y))).toVar();
      const pos = ro.toVar();
      const acc = vec3(0).toVar();
      const alpha = float(0).toVar();
      const captured = float(0).toVar();

      Loop(STEPS, () => {
        const r = length(pos);
        If(r.lessThan(1.0), () => {
          captured.assign(1);
          Break();
        });
        // Bend toward the centre (pseudo-Newtonian, tuned for a visible photon ring).
        const bend = pos.mul(float(-1.6).div(r.mul(r).mul(r)));
        dir.assign(normalize(dir.add(bend.mul(H))));
        const prev = pos.toVar();
        pos.addAssign(dir.mul(H));
        // Disk crossing (y = 0 plane).
        If(prev.y.mul(pos.y).lessThan(0), () => {
          const f = prev.y.div(prev.y.sub(pos.y));
          const hit = mix(prev, pos, f);
          const hr = length(hit.xz);
          const inDisk = smoothstep(2.0, 2.4, hr).mul(smoothstep(7.5, 5.0, hr));
          const spin = atan(hit.z, hit.x).add(uTime.mul(2.2).div(pow(hr, 1.5)));
          const tex = mx_noise_float(vec3(cos(spin).mul(hr).mul(1.4), sin(spin).mul(hr).mul(1.4), hr.mul(2.5))).mul(0.5).add(0.5);
          const bands = sin(hr.mul(9).add(tex.mul(4))).mul(0.25).add(0.75);
          const temp = pow(float(2.3).div(hr), 1.6);
          const base = mix(vec3(1.6, 0.35, 0.06), vec3(2.4, 2.0, 1.6), clamp(temp, 0, 1));
          const vdir = normalize(vec3(hit.z.negate(), 0, hit.x));
          const doppler = float(1).add(dot(vdir, dir).mul(-0.7));
          const em = base.mul(tex.mul(bands)).mul(doppler).mul(temp.mul(2.2)).mul(inDisk);
          const k = inDisk.mul(0.85).mul(float(1).sub(alpha));
          acc.addAssign(em.mul(k));
          alpha.addAssign(k);
        });
      });

      // Background: starfield + faint galaxy band seen along the final (bent) ray.
      const d = dir;
      const stars = smoothstep(0.78, 0.95, mx_noise_float(d.mul(140))).mul(1.6);
      const band = exp(abs(d.y.add(d.x.mul(0.3))).mul(-5)).mul(mx_fractal_noise_float(d.mul(4), 3, 2, 0.5).mul(0.5).add(0.5)).mul(0.25);
      const bg = vec3(stars).add(vec3(0.35, 0.3, 0.5).mul(band)).mul(float(1).sub(captured));
      const c = acc.add(bg.mul(float(1).sub(alpha)));
      return vec4(c, 1);
    })();
    return fullscreenEffect(color, { strength: 0.75, radius: 0.5, threshold: 0.6 }, (t) => {
      uTime.value = t;
      uCamAngle.value = 0.35 + Math.sin(t * 0.05) * 0.6;
    }, ctx.quality.level === 'high' ? 0.85 : 0.6);
  },
};

