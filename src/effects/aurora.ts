import * as THREE from 'three/webgpu';
import {
  Fn, abs, clamp, exp, float, hash, instanceIndex, length, mix, mx_fractal_noise_float, mx_noise_float, positionLocal,
  positionWorld, sin, smoothstep, uniform, uv, varying, vec2, vec3, vec4, cameraPosition, normalize,
} from 'three/tsl';
import { disposeTree, perspective, resizePerspective } from './shared';
import type { EffectDef } from './types';

export const aurora: EffectDef = {
  id: 'aurora',
  name: 'Aurora Veil',
  blurb: 'Curtains of light ripple across a polar sky, mirrored in a still lake under a procedural starfield.',
  tech: 'Vertex-displaced ribbons · ray-streak fragment noise · fake planar reflection',
  create(ctx) {
    const uTime = uniform(0);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x01030a);

    const segs = Math.round(320 * ctx.quality.detail);
    const curtains: THREE.Mesh[] = [];
    const LAYERS = 4;
    for (let k = 0; k < LAYERS; k++) {
      const geo = new THREE.PlaneGeometry(90, 14, segs, 1);
      geo.translate(0, 7, 0); // bottom edge at y = 0
      const m = new THREE.MeshBasicNodeMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const seed = k * 13.7;
      const x = positionLocal.x;
      const sway = mx_fractal_noise_float(vec3(x.mul(0.035), uTime.mul(0.05), seed), 3, 2, 0.5).mul(9);
      const fold = sin(x.mul(0.22).add(uTime.mul(0.4)).add(seed)).mul(1.2);
      m.positionNode = vec3(x, positionLocal.y, positionLocal.z.add(sway).add(fold));
      const vX = varying(x, `vAuroraX${k}`);
      m.colorNode = Fn(() => {
        const q = uv();
        const rays = mx_noise_float(vec2(vX.mul(0.9).add(uTime.mul(0.35)), float(seed))).mul(0.5).add(0.5);
        const fine = mx_noise_float(vec2(vX.mul(4).sub(uTime.mul(0.8)), float(seed + 3))).mul(0.5).add(0.5);
        const streak = rays.mul(0.7).add(fine.mul(0.5)).pow(2.2);
        const bottom = smoothstep(0.0, 0.06, q.y).mul(exp(q.y.mul(-2.6)));
        const pulse = mx_noise_float(vec2(vX.mul(0.05).add(uTime.mul(0.12)), float(seed + 9))).mul(0.5).add(0.6);
        const green = vec3(0.15, 1.6, 0.6);
        const violet = vec3(0.9, 0.2, 1.3);
        const c = mix(green, violet, smoothstep(0.25, 0.85, q.y)).mul(streak).mul(bottom).mul(pulse).mul(1.6);
        const edgeFade = smoothstep(0, 0.12, q.x).mul(smoothstep(1, 0.88, q.x));
        return vec4(c.mul(edgeFade).mul(float(1).sub(k * 0.15)), 1);
      })();
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(k * 2 - 4, 9 + k * 1.5, -40 - k * 9);
      mesh.rotation.y = (k - 1.5) * 0.12;
      mesh.frustumCulled = false;
      scene.add(mesh);
      curtains.push(mesh);
    }

    // Starfield on a distant sphere, generated from instanceIndex.
    const starMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const si = instanceIndex.toFloat();
    const az = hash(si).mul(Math.PI * 2);
    const el = hash(si.add(51)).pow(0.7).mul(1.45).add(0.04);
    starMat.positionNode = vec3(az.cos().mul(el.cos()), el.sin(), az.sin().mul(el.cos())).mul(180);
    starMat.scaleNode = hash(si.add(7)).pow(8).mul(0.9).add(0.2);
    starMat.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2);
      const tw = sin(uTime.mul(hash(si.add(3)).mul(3).add(1)).add(si)).mul(0.3).add(0.7);
      const f = clamp(float(1).sub(d), 0, 1).pow(3).mul(tw);
      return vec4(vec3(1.0, 1.0, 1.2).mul(f), f);
    })();
    const stars = new THREE.Sprite(starMat);
    stars.count = Math.round(5000 * ctx.quality.particles);
    stars.frustumCulled = false;
    scene.add(stars);

    // Lake: dark water that reflects the sky colour with ripple noise.
    const lakeMat = new THREE.MeshBasicNodeMaterial();
    lakeMat.colorNode = Fn(() => {
      const wp = positionWorld;
      const view = normalize(wp.sub(cameraPosition));
      const ripple = mx_noise_float(vec3(wp.x.mul(0.6), wp.z.mul(2.4), uTime.mul(0.3))).mul(0.08);
      const fres = clamp(float(1).sub(abs(view.y)).add(ripple), 0, 1).pow(4);
      const shimmer = mx_noise_float(vec2(wp.x.mul(0.08).add(uTime.mul(0.05)), wp.z.mul(0.5))).mul(0.5).add(0.5);
      const glow = vec3(0.05, 0.6, 0.3).mul(fres).mul(shimmer).mul(smoothstep(-5, -60, wp.z));
      return vec4(vec3(0.005, 0.01, 0.025).add(glow), 1);
    })();
    const lake = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), lakeMat);
    lake.rotation.x = -Math.PI / 2;
    scene.add(lake);

    // Mountain silhouette ring.
    const ridgeMat = new THREE.MeshBasicNodeMaterial({ transparent: true });
    ridgeMat.colorNode = vec3(0.004, 0.006, 0.014);
    ridgeMat.opacityNode = Fn(() => {
      const q = uv();
      const h = mx_fractal_noise_float(vec3(q.x.mul(14), 0, 0), 4, 2, 0.5).mul(0.25).add(0.3);
      return smoothstep(h.add(0.004), h, q.y);
    })();
    const ridge = new THREE.Mesh(new THREE.CylinderGeometry(150, 150, 40, 128, 1, true), ridgeMat);
    ridge.material.side = THREE.BackSide;
    ridge.position.y = 18;
    scene.add(ridge);

    const camera = perspective(55, 0.1, 600);
    return {
      scene,
      camera,
      bloom: { strength: 0.55, radius: 0.7, threshold: 0.25 },
      update(t) {
        uTime.value = t;
        const a = Math.sin(t * 0.03) * 0.35;
        camera.position.set(Math.sin(a) * 4, 1.6, 6);
        camera.lookAt(Math.sin(a) * 30, 10, -40);
      },
      resize: (w, h) => resizePerspective(camera, w, h),
      dispose: () => disposeTree(scene),
    };
  },
};
