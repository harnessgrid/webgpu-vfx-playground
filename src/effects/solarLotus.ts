import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  Fn, abs, atan, attribute, clamp, cos, exp, float, floor, fract, fwidth, hash, instanceIndex, length, mix,
  mx_noise_float, normalize, positionLocal, positionWorld, cameraPosition, pow, sin, smoothstep, uniform, uv, varying,
  vec2, vec3, vec4, mod,
} from 'three/tsl';
import { disposeTree, mulberry32, perspective, resizePerspective } from './shared';
import type { EffectDef } from './types';

const TAU = Math.PI * 2;

/** Anti-aliased thin line: 1 on the line (d = 0), fading over `w` plus one pixel. */
const line = (d: Node<'float'>, w: number) => {
  const aa = fwidth(d).mul(1.2);
  return float(1).sub(smoothstep(float(w), float(w).add(aa), abs(d)));
};

// ---------------------------------------------------------------------------------------------
// Magic circle: a single quad, every ring, glyph and star drawn procedurally in the fragment stage.
// ---------------------------------------------------------------------------------------------
function magicCircleMaterial(uTime: Node<'float'>, uBloom: Node<'float'>) {
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const col = Fn(() => {
    const p = uv().sub(0.5).mul(2);
    const r = length(p);
    const a = atan(p.y, p.x);

    let ink: Node<'float'> = float(0);

    // Concentric rings.
    for (const [R, w] of [[0.97, 0.006], [0.94, 0.003], [0.9, 0.004], [0.8, 0.004], [0.77, 0.002], [0.62, 0.005], [0.31, 0.004], [0.27, 0.002]] as const) {
      ink = ink.add(line(r.sub(R), w));
    }

    // Outer rune band (0.80–0.90), rotating clockwise: 36 procedural glyphs of 3x3 strokes.
    {
      const N = 36;
      const ang = a.add(uTime.mul(0.12));
      const s = ang.div(TAU).mul(N);
      const id = floor(s);
      const cx = fract(s); // 0..1 across the glyph cell
      const cy = r.sub(0.8).div(0.1); // 0..1 across the band
      const inCell = smoothstep(0.1, 0.16, cx).mul(smoothstep(0.9, 0.84, cx)).mul(smoothstep(0.12, 0.2, cy)).mul(smoothstep(0.88, 0.8, cy));
      const gx = cx.sub(0.18).div(0.64).mul(2); // 0..2
      const gy = cy.sub(0.2).div(0.6).mul(2);
      let glyph: Node<'float'> = float(0);
      for (let k = 0; k <= 2; k++) {
        const hOn = hash(id.mul(7).add(k)).greaterThan(0.45).select(1, 0);
        const vOn = hash(id.mul(13).add(k + 3)).greaterThan(0.5).select(1, 0);
        glyph = glyph.add(line(gy.sub(k), 0.09).mul(hOn));
        glyph = glyph.add(line(gx.sub(k), 0.09).mul(vOn));
      }
      ink = ink.add(clamp(glyph, 0, 1).mul(inCell).mul(1.2));
    }

    // Spokes between rings 0.62 and 0.77, rotating counter-clockwise.
    {
      const N = 24;
      const ang = a.sub(uTime.mul(0.08));
      const cell = fract(ang.div(TAU).mul(N).add(0.5)).sub(0.5).mul(TAU / N).mul(r); // arc-length distance
      const band = smoothstep(0.62, 0.64, r).mul(smoothstep(0.77, 0.75, r));
      ink = ink.add(line(cell, 0.003).mul(band).mul(0.8));
      // Small diamonds at alternating spokes.
      const dm = abs(cell).add(abs(r.sub(0.695)).mul(0.6));
      ink = ink.add(line(dm, 0.006).mul(band));
    }

    // Hexagram (two interlocked triangles) inscribed in the 0.62 ring, counter-rotating.
    {
      const R = 0.31; // inradius = circumradius * cos(60°)
      const tri = (rot: Node<'float'>) => {
        const f = mod(a.add(rot), TAU / 3).sub(Math.PI / 3);
        return line(r.mul(cos(f)).sub(R), 0.004);
      };
      const rot = uTime.mul(-0.1);
      const star = tri(rot).add(tri(rot.add(Math.PI / 3)));
      ink = ink.add(star.mul(smoothstep(0.63, 0.6, r)));
    }

    // Inner sigil band (0.27–0.31) with fast ticks.
    {
      const ang = a.add(uTime.mul(0.4));
      const tick = fract(ang.div(TAU).mul(72)).sub(0.5).abs();
      const band = smoothstep(0.272, 0.28, r).mul(smoothstep(0.308, 0.3, r));
      ink = ink.add(smoothstep(0.2, 0.05, tick).mul(band));
    }

    // Expanding pulse rings.
    const pulse = fract(uTime.mul(0.25));
    const pulseRing = line(r.sub(pulse.mul(1.1)), 0.012).mul(float(1).sub(pulse)).mul(0.9);

    const outerGlow = exp(abs(r.sub(0.94)).mul(-18)).mul(0.18);
    const innerGlow = exp(r.mul(-4)).mul(0.25);
    const mask = smoothstep(1.0, 0.97, r);

    const shimmer = mx_noise_float(vec3(p.mul(6), uTime.mul(0.6))).mul(0.25).add(0.85);
    const gold = vec3(1.0, 0.55, 0.16);
    const hot = vec3(1.0, 0.85, 0.55);
    const intensity = ink.mul(shimmer).add(pulseRing).mul(1.25).add(outerGlow).add(innerGlow).mul(mask).mul(uBloom);
    const c = mix(gold, hot, clamp(ink.mul(0.5), 0, 1)).mul(intensity);
    return vec4(c, 1);
  });

  m.colorNode = col();
  return m;
}

// ---------------------------------------------------------------------------------------------
// Lotus petals: all petals merged into one mesh. Static petal shape lives in `position`;
// the per-petal opening (tilt) and yaw are applied in the vertex stage every frame.
// ---------------------------------------------------------------------------------------------
const LAYERS = [
  { count: 6, len: 0.85, width: 0.34, closed: 0.1, open: 0.35 },
  { count: 8, len: 1.1, width: 0.4, closed: 0.16, open: 0.62 },
  { count: 10, len: 1.35, width: 0.46, closed: 0.22, open: 0.9 },
  { count: 12, len: 1.55, width: 0.5, closed: 0.3, open: 1.16 },
  { count: 14, len: 1.7, width: 0.52, closed: 0.38, open: 1.38 },
];

function buildPetalGeometry(cols: number, rows: number): THREE.BufferGeometry {
  const rand = mulberry32(7);
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const petal: number[] = [];
  const index: number[] = [];
  let base = 0;

  LAYERS.forEach((L, li) => {
    for (let k = 0; k < L.count; k++) {
      const yaw = (k / L.count) * TAU + li * 0.37;
      const seed = rand();
      for (let j = 0; j <= rows; j++) {
        const v = j / rows;
        const half = L.width * Math.pow(Math.sin(Math.PI * Math.min(v * 0.92 + 0.08, 1)), 0.7) * (1 - 0.45 * v * v);
        for (let i = 0; i <= cols; i++) {
          const u = (i / cols) * 2 - 1;
          const x = u * half;
          const y = v * L.len;
          // Cup the petal (edges toward the flower centre, -z) and bend the tip outward (+z).
          const z = -u * u * half * 0.55 * Math.sin(Math.PI * v) + 0.22 * L.len * v * v;
          pos.push(x, y, z);
          // Approximate normal of the cupped surface (pointing inward / toward viewer of the inner face).
          const nx = 2 * u * 0.55 * Math.sin(Math.PI * v);
          const n = Math.hypot(nx, 0.3, 1);
          nor.push(nx / n, -0.3 / n, -1 / n);
          uvs.push((u + 1) / 2, v);
          petal.push(yaw, li / (LAYERS.length - 1), seed, L.closed, L.open);
        }
      }
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const a = base + j * (cols + 1) + i;
          const b = a + cols + 1;
          index.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
      base += (rows + 1) * (cols + 1);
    }
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  // Pack the 5 per-petal parameters into a vec3 + vec2.
  const a3: number[] = [];
  const a2: number[] = [];
  for (let i = 0; i < petal.length; i += 5) {
    a3.push(petal[i], petal[i + 1], petal[i + 2]);
    a2.push(petal[i + 3], petal[i + 4]);
  }
  g.setAttribute('aPetal', new THREE.Float32BufferAttribute(a3, 3));
  g.setAttribute('aOpen', new THREE.Float32BufferAttribute(a2, 2));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 3);
  return g;
}

/** Rotate a vector by `tilt` about X (tipping +Y toward +Z), then by `yaw` about Y. */
const tiltYaw = (v: Node<'vec3'>, tilt: Node<'float'>, yaw: Node<'float'>) => {
  const ct = cos(tilt);
  const st = sin(tilt);
  const y1 = v.y.mul(ct).sub(v.z.mul(st));
  const z1 = v.y.mul(st).add(v.z.mul(ct));
  const cy = cos(yaw);
  const sy = sin(yaw);
  return vec3(v.x.mul(cy).add(z1.mul(sy)), y1, z1.mul(cy).sub(v.x.mul(sy)));
};

function lotusMaterial(uTime: Node<'float'>, uOpen: Node<'float'>) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: true });
  const aPetal = attribute<'vec3'>('aPetal', 'vec3');
  const aOpen = attribute<'vec2'>('aOpen', 'vec2');
  const yaw = aPetal.x;
  const layer = aPetal.y;
  const seed = aPetal.z;

  // Each layer opens slightly after the one inside it.
  const layerOpen = smoothstep(layer.mul(0.35), layer.mul(0.35).add(0.65), uOpen);
  const breath = sin(uTime.mul(1.3).add(seed.mul(TAU))).mul(0.035).mul(layerOpen);
  const tilt = mix(aOpen.x, aOpen.y, layerOpen).add(breath);
  const lift = float(1).sub(layer).mul(0.06);

  const p = tiltYaw(positionLocal, tilt, yaw).add(vec3(0, lift, 0));
  m.positionNode = p;
  const wn = varying(normalize(tiltYaw(attribute<'vec3'>('normal', 'vec3'), tilt, yaw)), 'vPetalNormal');

  m.colorNode = Fn(() => {
    const q = uv();
    const across = abs(q.x.sub(0.5)).mul(2); // 0 centre, 1 edge
    const along = q.y;
    const viewDir = normalize(cameraPosition.sub(positionWorld));
    const facing = abs(wn.dot(viewDir));
    const rim = pow(float(1).sub(facing), 2.5);

    const core = vec3(1.5, 1.05, 0.45);
    const mid = vec3(0.95, 0.3, 0.05);
    const tip = vec3(0.75, 0.1, 0.12);
    const grad = mix(mix(core, mid, smoothstep(0.0, 0.45, along)), tip, smoothstep(0.45, 1.0, along));
    const veins = sin(q.x.sub(0.5).mul(along.add(0.3).reciprocal()).mul(22)).mul(0.5).add(0.5).mul(0.25).mul(along);
    const edge = smoothstep(0.75, 1.0, across).mul(1.3);
    const flicker = mx_noise_float(vec3(q.mul(vec2(4, 6)), uTime.mul(0.8).add(seed.mul(10)))).mul(0.18).add(1);
    const glow = float(0.45).add(layerOpen.mul(0.45)).mul(flicker);
    const shade = float(0.55).add(along.mul(0.45)); // darker toward the heart for depth
    const c = grad.mul(glow).mul(shade).mul(float(1).add(veins).add(edge).add(rim.mul(1.1)));
    return vec4(c, 1);
  })();
  return m;
}

function emberMaterial(uTime: Node<'float'>) {
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const i = instanceIndex.toFloat();
  const h1 = hash(i);
  const h2 = hash(i.add(1013));
  const h3 = hash(i.add(2027));
  const h4 = hash(i.add(3041));
  const life = fract(uTime.mul(mix(0.06, 0.16, h1)).add(h2));
  const radius = mix(0.2, 4.2, pow(h3, 0.7)).mul(float(1).sub(life.mul(0.35)));
  const ang = h4.mul(TAU).add(uTime.mul(0.25)).add(life.mul(2.5));
  m.positionNode = vec3(cos(ang).mul(radius), life.mul(mix(3.5, 7, h1)).add(0.05), sin(ang).mul(radius));
  m.scaleNode = sin(life.mul(Math.PI)).mul(mix(0.025, 0.07, h2));
  m.colorNode = Fn(() => {
    const d = length(uv().sub(0.5)).mul(2);
    const fall = clamp(float(1).sub(d), 0, 1).pow(2);
    const c = mix(vec3(3.0, 0.9, 0.2), vec3(3.0, 2.2, 1.2), h3);
    return vec4(c.mul(fall), fall);
  })();
  return m;
}

function coronaMaterial(uTime: Node<'float'>, uOpen: Node<'float'>) {
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending });
  m.colorNode = Fn(() => {
    const p = uv().sub(0.5).mul(2);
    const r = length(p);
    const a = atan(p.y, p.x);
    const rays = mx_noise_float(vec3(cos(a).mul(3), sin(a).mul(3), uTime.mul(0.4))).mul(0.5).add(0.5);
    const glow = exp(r.mul(-7)).mul(1.6).add(exp(r.mul(-3.5)).mul(rays).mul(0.25));
    const fade = smoothstep(1, 0.6, r);
    const c = vec3(2.4, 1.2, 0.35).mul(glow).mul(fade).mul(float(0.4).add(uOpen.mul(0.8)));
    return vec4(c, 1);
  })();
  return m;
}

export const solarLotus: EffectDef = {
  id: 'solar-lotus',
  name: 'Solar Lotus',
  blurb: 'A lotus of light opens layer by layer over a rotating magic circle drawn entirely in the fragment shader.',
  tech: 'Vertex-stage petal animation · procedural SDF glyphs · instanced embers · bloom',
  create(ctx) {
    const uTime = uniform(0);
    const uOpen = uniform(0);
    const uCircle = uniform(1);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040208);
    const camera = perspective(42);

    const circle = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), magicCircleMaterial(uTime, uCircle));
    circle.rotation.x = -Math.PI / 2;
    circle.renderOrder = -1;
    scene.add(circle);

    // A faint second circle floating above, rotating the other way, for parallax depth.
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), magicCircleMaterial(uTime.mul(-1.6), uCircle.mul(0.35)));
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 2.9;
    scene.add(halo);

    const d = ctx.quality.detail;
    const lotus = new THREE.Mesh(buildPetalGeometry(Math.round(8 * d), Math.round(14 * d)), lotusMaterial(uTime, uOpen));
    lotus.position.y = 0.25;
    lotus.scale.setScalar(1.35);
    scene.add(lotus);

    const core = new THREE.Sprite(coronaMaterial(uTime, uOpen));
    core.scale.setScalar(2.4);
    core.position.y = 0.75;
    scene.add(core);

    const embers = new THREE.Sprite(emberMaterial(uTime));
    embers.count = Math.round(2500 * ctx.quality.particles);
    embers.frustumCulled = false;
    scene.add(embers);

    // Bloom cycle (seconds): bud 0–2, open 2–9, full bloom 9–17, close 17–22.
    const CYCLE = 22;
    const openAt = (t: number) => {
      const c = t % CYCLE;
      const ease = (x: number) => x * x * (3 - 2 * x);
      if (c < 2) return 0;
      if (c < 9) return ease((c - 2) / 7);
      if (c < 17) return 1;
      return 1 - ease((c - 17) / 5);
    };

    return {
      scene,
      camera,
      bloom: { strength: 0.7, radius: 0.55, threshold: 0.6 },
      update(t) {
        uTime.value = t;
        uOpen.value = openAt(t);
        uCircle.value = 0.75 + 0.35 * uOpen.value;
        const a = t * 0.08;
        camera.position.set(Math.sin(a) * 8.2, 3.9 + Math.sin(t * 0.13) * 0.4, Math.cos(a) * 8.2);
        camera.lookAt(0, 0.9, 0);
      },
      resize: (w, h) => resizePerspective(camera, w, h),
      dispose: () => disposeTree(scene),
    };
  },
};

