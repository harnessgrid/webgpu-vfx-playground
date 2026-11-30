import * as THREE from 'three/webgpu';
import {
  Fn, abs, cameraPosition, clamp, exp, float, fract, fwidth, length, max, min, mix, mx_fractal_noise_float, normalize,
  positionLocal, positionWorld, pow, smoothstep, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { disposeTree, perspective, resizePerspective } from './shared';
import type { EffectDef } from './types';

const SPEED = 6;

export const neonHorizon: EffectDef = {
  id: 'neon-horizon',
  name: 'Neon Horizon',
  blurb: 'An endless wireframe valley scrolls toward a striped sunset, with anti-aliased grid lines computed from screen-space derivatives.',
  tech: 'Scrolling vertex terrain · fwidth() anti-aliased grid · distance fog',
  create(ctx) {
    const uTime = uniform(0);
    const seg = Math.round(200 * ctx.quality.detail);
    const geo = new THREE.PlaneGeometry(120, 160, seg, Math.round(seg * 1.3));
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -60);

    const m = new THREE.MeshBasicNodeMaterial();
    const x = positionLocal.x;
    const z = positionLocal.z;
    const scroll = uTime.mul(SPEED);
    const zs = z.sub(scroll);
    const valley = smoothstep(2.5, 14, abs(x));
    const h = mx_fractal_noise_float(vec3(x.mul(0.07), 0, zs.mul(0.07)), 4, 2, 0.5).mul(0.5).add(0.5).mul(valley).mul(abs(x).mul(0.22).add(2));
    m.positionNode = vec3(x, h, z);
    const vGrid = varying(vec2(x, zs), 'vNeonGrid');
    const vH = varying(h, 'vNeonH');
    m.colorNode = Fn(() => {
      const g = vGrid;
      const fw = max(fwidth(g), vec2(0.0001));
      const cell = abs(fract(g.sub(0.5)).sub(0.5)).div(fw);
      const lineMask = float(1).sub(clamp(min(cell.x, cell.y), 0, 1));
      const dist = length(positionWorld.sub(cameraPosition));
      const fade = exp(dist.mul(-0.022));
      const magenta = vec3(2.4, 0.25, 1.6);
      const cyan = vec3(0.2, 1.6, 2.4);
      const lineCol = mix(magenta, cyan, smoothstep(0, 6, vH));
      const fill = vec3(0.03, 0.0, 0.06).add(vec3(0.15, 0.02, 0.2).mul(vH.mul(0.1)));
      const horizon = vec3(0.9, 0.12, 0.45);
      const c = mix(horizon.mul(0.6), fill.add(lineCol.mul(lineMask)), fade);
      return vec4(c, 1);
    })();
    const terrain = new THREE.Mesh(geo, m);
    terrain.frustumCulled = false;

    // Sky: gradient sphere.
    const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    skyMat.colorNode = Fn(() => {
      const d = normalize(positionWorld.sub(cameraPosition));
      const y = clamp(d.y, 0, 1);
      const c = mix(vec3(0.9, 0.12, 0.45), vec3(0.02, 0.0, 0.08), pow(y, 0.35));
      return vec4(c, 1);
    })();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(250, 32, 16), skyMat);
    sky.renderOrder = -2;

    // Striped sun disc.
    const sunMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    sunMat.colorNode = Fn(() => {
      const q = uv();
      const c = mix(vec3(3.0, 0.3, 0.6), vec3(3.2, 2.4, 0.4), q.y);
      return vec4(c, 1);
    })();
    sunMat.opacityNode = Fn(() => {
      const q = uv();
      const r = length(q.sub(0.5)).mul(2);
      const disc = smoothstep(1.0, 0.985, r);
      // Gaps grow toward the bottom and drift downward.
      const yy = q.y;
      const band = fract(yy.mul(14).add(uTime.mul(0.35)));
      const gap = smoothstep(0.55, 0.0, yy).mul(0.55);
      const stripes = smoothstep(gap.sub(0.02), gap.add(0.02), band).max(smoothstep(0.5, 0.55, yy));
      const glow = exp(max(r.sub(1), 0).mul(-6)).mul(0.25);
      return clamp(disc.mul(stripes).add(glow.mul(smoothstep(0.9, 1.0, r))), 0, 1);
    })();
    sunMat.blending = THREE.AdditiveBlending;
    const sun = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), sunMat);
    sun.position.set(0, 18, -200);
    sun.renderOrder = -1;

    const scene = new THREE.Scene();
    scene.add(sky, sun, terrain);
    const camera = perspective(60, 0.1, 600);
    return {
      scene,
      camera,
      bloom: { strength: 0.7, radius: 0.5, threshold: 0.45 },
      update(t) {
        uTime.value = t;
        camera.position.set(Math.sin(t * 0.3) * 0.8, 2.4 + Math.sin(t * 0.7) * 0.15, 6);
        camera.rotation.set(0.02, 0, Math.sin(t * 0.3) * -0.03);
      },
      resize: (w, h) => resizePerspective(camera, w, h),
      dispose: () => disposeTree(scene),
    };
  },
};
