import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  Fn, If, clamp, cos, float, fract, hash, instanceIndex, instancedArray, length, mix, mx_noise_vec3, sin, smoothstep,
  uniform, uv, vec3, vec4, max,
} from 'three/tsl';
import { disposeTree, perspective, resizePerspective } from './shared';
import type { EffectDef } from './types';

const TOP = 9;

export const vortex: EffectDef = {
  id: 'fire-vortex',
  name: 'Fire Vortex',
  blurb: 'A quarter-million particles integrated on the GPU every frame, drawn into a burning funnel by swirl, lift and 3D noise turbulence.',
  tech: 'GPU compute (storage buffers) · velocity integration · noise turbulence',
  create(ctx) {
    const N = Math.round(131072 * ctx.quality.particles);
    const uTime = uniform(0);
    const uDt = uniform(1 / 60);

    const material = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    let pos: Node<'vec3'>;
    let speed: Node<'float'>;
    let step: (() => void) | null = null;
    const disposers: Array<() => void> = [];

    if (ctx.webgpu) {
      // --- WebGPU: true simulation, state lives in GPU storage buffers. ---
      const positions = instancedArray(N, 'vec3');
      const velocities = instancedArray(N, 'vec3');

      const spawn = (seed: Node<'float'>) => {
        const a = hash(seed).mul(Math.PI * 2);
        const r = hash(seed.add(17)).mul(3.5).add(0.3);
        return vec3(cos(a).mul(r), hash(seed.add(31)).mul(0.4), sin(a).mul(r));
      };

      const init = Fn(() => {
        const i = instanceIndex.toFloat();
        const p = spawn(i);
        positions.element(instanceIndex).assign(vec3(p.x, hash(i.add(77)).mul(TOP), p.z));
        velocities.element(instanceIndex).assign(vec3(0));
      })().compute(N);

      const update = Fn(() => {
        const p = positions.element(instanceIndex);
        const v = velocities.element(instanceIndex);
        const r = max(length(p.xz), 0.05);
        const h = clamp(p.y.div(TOP), 0, 1);
        const tangent = vec3(p.z.negate(), 0, p.x).div(r);
        const inward = vec3(p.x, 0, p.z).div(r);
        const funnelR = mix(0.35, 2.8, h.pow(1.3));
        const swirl = tangent.mul(float(5.5).div(r.add(0.4)));
        const pull = inward.mul(funnelR.sub(r)).mul(2.2);
        const lift = vec3(0, mix(2.2, 0.9, h), 0);
        const turb = mx_noise_vec3(p.mul(0.7).add(vec3(0, uTime.mul(-1.2), 0))).mul(2.4);
        const target = swirl.add(pull).add(lift).add(turb);
        v.assign(mix(v, target, clamp(uDt.mul(2.5), 0, 1)));
        p.addAssign(v.mul(uDt));
        If(p.y.greaterThan(TOP).or(r.greaterThan(7)), () => {
          p.assign(spawn(instanceIndex.toFloat().add(uTime.mul(97.13))));
          v.assign(vec3(0));
        });
      })().compute(N);

      ctx.renderer.compute(init);
      step = () => ctx.renderer.compute(update);
      disposers.push(() => init.dispose(), () => update.dispose());
      pos = positions.element(instanceIndex) as unknown as Node<'vec3'>;
      speed = length(velocities.element(instanceIndex));
    } else {
      // --- WebGL 2 fallback: no storage buffers in the vertex stage, so each particle's
      // path is evaluated analytically from its index and time (same look, no persistent state). ---
      const i = instanceIndex.toFloat();
      const life = fract(uTime.mul(mix(0.08, 0.14, hash(i))).add(hash(i.add(5))));
      const hh = life.pow(1.15);
      const funnelR = mix(0.35, 2.8, hh.pow(1.3)).mul(hash(i.add(9)).mul(0.5).add(0.75));
      const ang = hash(i.add(13)).mul(Math.PI * 2).add(uTime.mul(1.6)).add(life.mul(14).div(funnelR.add(0.3)));
      const base = vec3(cos(ang).mul(funnelR), hh.mul(TOP), sin(ang).mul(funnelR));
      pos = base.add(mx_noise_vec3(base.mul(0.6).add(vec3(0, uTime.mul(-1.2), 0))).mul(0.35));
      speed = float(5.5).div(funnelR.add(0.4)).add(1.5);
    }

    material.positionNode = pos;
    const h = clamp(pos.y.div(TOP), 0, 1);
    material.scaleNode = mix(0.05, 0.018, h).mul(hash(instanceIndex).mul(0.6).add(0.7));
    material.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      const fall = clamp(float(1).sub(d), 0, 1).pow(2.2);
      const heat = clamp(speed.div(9), 0, 1);
      const ember = vec3(1.6, 0.22, 0.03);
      const flame = vec3(2.4, 1.0, 0.2);
      const white = vec3(2.6, 2.3, 1.8);
      const c = mix(mix(ember, flame, heat), white, smoothstep(0.75, 1, heat)).mul(float(1).sub(h.mul(0.75)));
      return vec4(c.mul(fall).mul(0.4), fall);
    })();
    const sprites = new THREE.Sprite(material);
    sprites.count = N;
    sprites.frustumCulled = false;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050203);
    scene.add(sprites);

    // Scorched ground glow disc.
    const groundMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    groundMat.colorNode = Fn(() => {
      const r = length(uv().sub(0.5)).mul(2);
      return vec4(vec3(0.9, 0.18, 0.03).mul(smoothstep(1, 0, r).pow(3)).mul(0.6), 1);
    })();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), groundMat);
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const camera = perspective(50);
    return {
      scene,
      camera,
      bloom: { strength: 0.7, radius: 0.5, threshold: 0.4 },
      update(t, dt) {
        uTime.value = t;
        uDt.value = dt;
        step?.();
        const a = t * 0.1;
        camera.position.set(Math.sin(a) * 13, 3.5, Math.cos(a) * 13);
        camera.lookAt(0, 4.3, 0);
      },
      resize: (w, h2) => resizePerspective(camera, w, h2),
      dispose: () => {
        disposeTree(scene);
        disposers.forEach((d) => d());
      },
    };
  },
};
