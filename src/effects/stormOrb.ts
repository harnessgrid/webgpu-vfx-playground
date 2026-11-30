import * as THREE from 'three/webgpu';
import {
  Fn, abs, cameraPosition, clamp, cos, exp, float, floor, fract, hash, instanceIndex, length, mix, mx_fractal_noise_float,
  mx_noise_float, normalLocal, normalWorld, normalize, positionLocal, positionWorld, pow, sin, smoothstep, uniform, uv,
  vec3, vec4,
} from 'three/tsl';
import { disposeTree, perspective, resizePerspective } from './shared';
import type { EffectDef } from './types';

export const stormOrb: EffectDef = {
  id: 'storm-orb',
  name: 'Storm Orb',
  blurb: 'A churning plasma sphere wrapped in a crackling shell of ridged-noise lightning that strikes in bursts.',
  tech: 'Noise-displaced sphere · ridged-noise lightning shell · Fresnel rim · orbiting sparks',
  create(ctx) {
    const uTime = uniform(0);
    const uFlash = uniform(0);
    const detail = Math.round(48 * ctx.quality.detail);

    // Core: displaced, swirling plasma.
    const coreMat = new THREE.MeshBasicNodeMaterial();
    const disp = mx_fractal_noise_float(positionLocal.mul(1.6).add(vec3(0, uTime.mul(0.5), 0)), 3, 2, 0.5).mul(0.12);
    coreMat.positionNode = positionLocal.add(normalLocal.mul(disp));
    coreMat.colorNode = Fn(() => {
      const V = normalize(cameraPosition.sub(positionWorld));
      const fres = pow(float(1).sub(clamp(normalWorld.dot(V), 0, 1)), 2.5);
      const flow = mx_fractal_noise_float(positionLocal.mul(2.2).add(vec3(uTime.mul(0.3), uTime.mul(-0.2), 0)), 4, 2, 0.55).mul(0.5).add(0.5);
      const veins = float(1).sub(smoothstep(0.0, 0.08, abs(mx_noise_float(positionLocal.mul(3.5).add(uTime.mul(0.4))))));
      const inner = mix(vec3(0.04, 0.02, 0.25), vec3(0.3, 0.15, 1.4), flow);
      return vec4(inner.add(vec3(0.6, 0.9, 2.4).mul(veins).mul(0.8)).add(vec3(0.5, 1.2, 3.0).mul(fres).mul(1.6)), 1);
    })();
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.2, detail), coreMat);

    // Lightning shell: zero-crossings of 3D noise form branching bolt-like filaments.
    const shellMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    shellMat.colorNode = Fn(() => {
      const p = positionLocal;
      const step = floor(uTime.mul(9));
      const jitter = vec3(hash(step), hash(step.add(1)), hash(step.add(2))).mul(10);
      const n1 = mx_noise_float(p.mul(2.2).add(jitter));
      const n2 = mx_noise_float(p.mul(6.0).add(jitter.mul(1.7)));
      const warped = n1.add(n2.mul(0.18));
      const bolt = float(1).sub(smoothstep(0.0, 0.035, abs(warped)));
      const glow = exp(abs(warped).mul(-22)).mul(0.5);
      const gate = smoothstep(0.15, 0.55, mx_noise_float(p.mul(0.9).add(jitter.mul(0.3))));
      const strength = gate.mul(float(0.35).add(uFlash.mul(1.6)));
      const c = vec3(1.2, 1.6, 3.6).mul(bolt.add(glow)).mul(strength);
      return vec4(c, 1);
    })();
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55, Math.round(detail * 0.75)), shellMat);

    // Outer halo.
    const haloMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    haloMat.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      return vec4(vec3(0.25, 0.45, 1.6).mul(exp(d.mul(-3.5))).mul(float(0.6).add(uFlash.mul(0.8))), 1);
    })();
    const halo = new THREE.Sprite(haloMat);
    halo.scale.setScalar(9);

    // Sparks orbiting on tilted rings.
    const sparkMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const i = instanceIndex.toFloat();
    const ring = floor(hash(i).mul(5));
    const ang = hash(i.add(9)).mul(Math.PI * 2).add(uTime.mul(hash(ring.add(3)).mul(1.5).add(0.4)));
    const rad = hash(ring.add(5)).mul(1.2).add(2.0).add(hash(i.add(41)).sub(0.5).mul(0.25));
    const tilt = hash(ring.add(11)).mul(2.2).sub(1.1);
    const local = vec3(cos(ang).mul(rad), hash(i.add(23)).sub(0.5).mul(0.08), sin(ang).mul(rad));
    sparkMat.positionNode = vec3(local.x, local.y.mul(cos(tilt)).sub(local.z.mul(sin(tilt))), local.y.mul(sin(tilt)).add(local.z.mul(cos(tilt))));
    sparkMat.scaleNode = hash(i.add(61)).mul(0.03).add(0.015).mul(fract(uTime.mul(0.7).add(hash(i.add(83)))).oneMinus().add(0.4));
    sparkMat.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      const f = clamp(float(1).sub(d), 0, 1).pow(2);
      return vec4(vec3(1.4, 2.0, 3.2).mul(f), f);
    })();
    const sparks = new THREE.Sprite(sparkMat);
    sparks.count = Math.round(3000 * ctx.quality.particles);
    sparks.frustumCulled = false;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020309);
    scene.add(halo, core, shell, sparks);
    const camera = perspective(45);

    let nextStrike = 0.8;
    let flash = 0;
    return {
      scene,
      camera,
      bloom: { strength: 0.9, radius: 0.5, threshold: 0.35 },
      update(t, dt) {
        uTime.value = t;
        if (t >= nextStrike) {
          flash = 1;
          nextStrike = t + 0.4 + Math.random() * 1.8;
        }
        flash = Math.max(0, flash - dt * 3.5);
        uFlash.value = flash * flash;
        shell.rotation.y = t * 0.2;
        const a = t * 0.15;
        camera.position.set(Math.sin(a) * 6.5, Math.sin(t * 0.21) * 1.5, Math.cos(a) * 6.5);
        camera.lookAt(0, 0, 0);
      },
      resize: (w, h) => resizePerspective(camera, w, h),
      dispose: () => disposeTree(scene),
    };
  },
};
