import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  Fn, clamp, cross, dot, exp, float, length, max, mix, mx_noise_float, normalize, positionLocal, positionWorld,
  cameraPosition, pow, reflect, sin, smoothstep, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { disposeTree, perspective, resizePerspective } from './shared';
import type { EffectDef } from './types';

/** Directional wave train: [dirX, dirZ, wavelength, amplitude, speed]. */
const WAVES: [number, number, number, number, number][] = [
  [1.0, 0.2, 24, 0.9, 1.0],
  [0.7, 0.7, 13, 0.45, 1.15],
  [-0.3, 1.0, 8, 0.25, 1.3],
  [0.95, -0.35, 4.5, 0.12, 1.6],
  [0.2, -1.0, 2.6, 0.06, 1.9],
];

const SUN = new THREE.Vector3(-0.35, 0.12, -1).normalize();

function skyColor(dir: Node<'vec3'>): Node<'vec3'> {
  const y = clamp(dir.y, -0.2, 1);
  const horizon = vec3(0.95, 0.32, 0.16);
  const zenith = vec3(0.08, 0.1, 0.32);
  const base = mix(horizon, zenith, pow(clamp(y.add(0.02), 0, 1), 0.45));
  const sd = max(dot(dir, vec3(SUN.x, SUN.y, SUN.z)), 0);
  const sun = pow(sd, 900).mul(25).add(pow(sd, 24).mul(0.45));
  return base.add(vec3(1.8, 0.9, 0.4).mul(sun));
}

export const ocean: EffectDef = {
  id: 'sunset-ocean',
  name: 'Sunset Ocean',
  blurb: 'A Gerstner-style swell of five wave trains, with per-vertex normals, Fresnel sky reflection and a sun glitter path.',
  tech: 'Vertex-stage wave synthesis · analytic normals · Fresnel + specular shading',
  create(ctx) {
    const uTime = uniform(0);
    const seg = Math.round(256 * ctx.quality.detail);
    const geo = new THREE.PlaneGeometry(160, 160, seg, seg);
    geo.rotateX(-Math.PI / 2);

    const height = (x: Node<'float'>, z: Node<'float'>) => {
      let h: Node<'float'> = float(0);
      for (const [dx, dz, wl, amp, sp] of WAVES) {
        const n = Math.hypot(dx, dz);
        const k = (Math.PI * 2) / wl;
        const w = Math.sqrt(9.8 * k) * sp * 0.6;
        const phase = x.mul((dx / n) * k).add(z.mul((dz / n) * k)).sub(uTime.mul(w));
        // Sharpened crest: (sin + 1)^2 profile.
        const s = sin(phase).mul(0.5).add(0.5);
        h = h.add(s.mul(s).mul(amp * 2).sub(amp * 0.7));
      }
      return h;
    };

    const m = new THREE.MeshBasicNodeMaterial();
    const x = positionLocal.x;
    const z = positionLocal.z;
    const e = 0.15;
    const h0 = height(x, z);
    const hx = height(x.add(e), z);
    const hz = height(x, z.add(e));
    const n = normalize(cross(vec3(0, hz.sub(h0), e), vec3(e, hx.sub(h0), 0)));
    m.positionNode = vec3(x, h0, z);
    const vN = varying(n, 'vOceanN') as unknown as Node<'vec3'>;
    const vH = varying(h0, 'vOceanH') as unknown as Node<'float'>;

    m.colorNode = Fn(() => {
      const wp = positionWorld;
      const toEye = cameraPosition.sub(wp);
      const dist = length(toEye);
      const V = toEye.div(dist);
      // Fine detail normal perturbation from noise.
      const detail = vec3(
        mx_noise_float(vec3(wp.xz.mul(0.9), uTime.mul(0.6))),
        float(0),
        mx_noise_float(vec3(wp.xz.mul(0.9).add(31.0), uTime.mul(0.6))),
      ).mul(0.12);
      const N = normalize(vN.add(detail));
      const R = reflect(V.negate(), N);
      const fres = float(0.02).add(pow(float(1).sub(clamp(dot(N, V), 0, 1)), 5).mul(0.98));
      const refl = skyColor(R);
      const deep = vec3(0.01, 0.03, 0.06);
      const sss = vec3(0.05, 0.25, 0.25).mul(clamp(vH.mul(0.6).add(0.2), 0, 1)).mul(pow(max(dot(V, vec3(-SUN.x, 0, -SUN.z)), 0), 2).add(0.3));
      const H = normalize(V.add(vec3(SUN.x, SUN.y, SUN.z)));
      const spec = pow(max(dot(N, H), 0), 380).mul(14).add(pow(max(dot(N, H), 0), 40).mul(0.18));
      const foam = smoothstep(1.05, 1.5, vH).mul(mx_noise_float(vec3(wp.xz.mul(1.8), uTime)).mul(0.5).add(0.5)).mul(0.5);
      let c = mix(deep.add(sss), refl, fres).add(vec3(2.2, 1.3, 0.6).mul(spec)).add(vec3(foam));
      // Atmospheric fade into the horizon colour.
      const fog = float(1).sub(exp(dist.mul(-0.012)));
      c = mix(c, skyColor(normalize(vec3(V.x.negate(), 0.01, V.z.negate()))), fog);
      return vec4(c, 1);
    })();

    const water = new THREE.Mesh(geo, m);
    water.frustumCulled = false;

    const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    skyMat.colorNode = Fn(() => {
      const d = normalize(positionWorld.sub(cameraPosition));
      const clouds = smoothstep(0.1, 0.7, mx_noise_float(vec3(d.xz.div(max(d.y, 0.05)).mul(vec2(0.6, 1.4)), uTime.mul(0.01))))
        .mul(smoothstep(0.02, 0.2, d.y)).mul(0.5);
      return vec4(mix(skyColor(d), vec3(0.55, 0.2, 0.22), clouds), 1);
    })();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), skyMat);
    sky.renderOrder = -1;

    const scene = new THREE.Scene();
    scene.add(sky, water);
    const camera = perspective(55, 0.1, 800);
    return {
      scene,
      camera,
      bloom: { strength: 0.4, radius: 0.45, threshold: 1.0 },
      update(t) {
        uTime.value = t;
        const sway = Math.sin(t * 0.1) * 0.2;
        camera.position.set(Math.sin(sway) * 6, 4.2 + Math.sin(t * 0.5) * 0.25, 18);
        camera.lookAt(SUN.x * 60, 2.4, SUN.z * 60);
      },
      resize: (w, h) => resizePerspective(camera, w, h),
      dispose: () => disposeTree(scene),
    };
  },
};
