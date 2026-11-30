import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { float, screenSize, uv, vec2 } from 'three/tsl';
import type { BloomSettings, EffectInstance } from './types';

/** Disposes every geometry and material reachable from `root`. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}

/** Aspect-corrected, centred coordinates for a fullscreen quad: y in [-1, 1], x scaled by aspect. */
export function centeredCoords(): Node<'vec2'> {
  const aspect = screenSize.x.div(screenSize.y);
  return uv().sub(0.5).mul(2).mul(vec2(aspect, float(1)));
}

/**
 * A fullscreen-shader effect: a 2x2 quad seen by an orthographic camera.
 * The colour node runs once per pixel and is the whole effect.
 */
export function fullscreenEffect(
  colorNode: Node<'vec4'>,
  bloom: BloomSettings,
  update: (t: number, dt: number) => void,
  renderScale = 1,
): EffectInstance {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
  material.colorNode = colorNode;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  return {
    scene,
    camera,
    bloom,
    renderScale,
    update,
    resize: () => {},
    dispose: () => disposeTree(scene),
  };
}

export function perspective(fov: number, near = 0.1, far = 500): THREE.PerspectiveCamera {
  return new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, near, far);
}

export function resizePerspective(camera: THREE.PerspectiveCamera, w: number, h: number): void {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

/** Deterministic PRNG for CPU-side geometry generation. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
