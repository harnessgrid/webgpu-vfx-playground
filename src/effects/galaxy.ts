import * as THREE from 'three/webgpu';
import { Fn, clamp, cos, exp, float, floor, hash, instanceIndex, length, mix, pow, sin, smoothstep, uniform, uv, vec3, vec4 } from 'three/tsl';
import { disposeTree, perspective, resizePerspective } from './shared';
import type { EffectDef } from './types';

const TAU = Math.PI * 2;

export const galaxy: EffectDef = {
  id: 'spiral-galaxy',
  name: 'Spiral Galaxy',
  blurb: 'Every star is placed and orbited by the vertex shader from its index alone, with differential rotation winding the arms.',
  tech: 'Procedural instancing from instanceIndex · Keplerian rotation · additive sprites',
  create(ctx) {
    const N = Math.round(160000 * ctx.quality.particles);
    const uTime = uniform(0);
    const i = instanceIndex.toFloat();
    const h1 = hash(i);
    const h2 = hash(i.add(911));
    const h3 = hash(i.add(1777));
    const h4 = hash(i.add(2903));
    const h5 = hash(i.add(4111));
    const ARMS = 4;
    const arm = floor(h1.mul(ARMS));
    const r = pow(h2, 1.6).mul(7).add(0.15);
    // Gaussian-ish scatter around the arm, wider at large radius.
    const scatter = h3.add(h4).sub(1).mul(r.mul(0.06).add(0.16));
    const orbit = uTime.mul(0.9).div(pow(r.add(0.5), 1.5));
    const theta = arm.mul(TAU / ARMS).add(r.mul(0.85)).add(scatter).add(orbit);
    const y = h5.sub(0.5).mul(exp(r.mul(-0.35)).mul(0.9).add(0.06));

    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    m.positionNode = vec3(cos(theta).mul(r), y, sin(theta).mul(r));
    const bright = hash(i.add(5101)).greaterThan(0.997).select(3.5, 1);
    m.scaleNode = mix(0.035, 0.012, smoothstep(0, 6, r)).mul(bright.sqrt());
    m.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      const fall = clamp(float(1).sub(d), 0, 1).pow(2);
      const core = vec3(2.2, 1.6, 0.9);
      const arms = vec3(0.45, 0.6, 1.6);
      const pink = vec3(2.0, 0.4, 0.9);
      const tint = mix(core, arms, smoothstep(0.4, 3.5, r));
      const c = mix(tint, pink, hash(i.add(77)).greaterThan(0.985).select(1, 0)).mul(bright);
      return vec4(c.mul(fall).mul(0.9), fall);
    })();
    const stars = new THREE.Sprite(m);
    stars.count = N;
    stars.frustumCulled = false;

    // Central bulge glow.
    const bulgeMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    bulgeMat.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      return vec4(vec3(1.8, 1.2, 0.7).mul(exp(d.mul(-7))).mul(0.8), 1);
    })();
    const bulge = new THREE.Sprite(bulgeMat);
    bulge.scale.setScalar(5);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x010104);
    scene.add(stars, bulge);
    const camera = perspective(50);
    return {
      scene,
      camera,
      bloom: { strength: 0.6, radius: 0.6, threshold: 0.4 },
      update(t) {
        uTime.value = t;
        const a = t * 0.05;
        camera.position.set(Math.sin(a) * 8.5, 5 + Math.sin(t * 0.07) * 1.5, Math.cos(a) * 8.5);
        camera.lookAt(0, 0, 0);
      },
      resize: (w, h) => resizePerspective(camera, w, h),
      dispose: () => disposeTree(scene),
    };
  },
};
