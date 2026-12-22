import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { assetUrl } from './assets';

export interface HarmonizeOptions {
  /** Minimum roughness for non-metallic meshes to keep a soft matte diorama look. */
  minRoughness?: number;
  /** Maximum roughness to avoid chalky washed-out surfaces. */
  maxRoughness?: number;
  /** Blend factor [0..1] toward luminance on `mat.color` tint only (does not alter `mat.map` pixels). */
  desaturate?: number;
  /** Whether meshes cast shadows. */
  castShadow?: boolean;
  /** Whether meshes receive shadows. */
  receiveShadow?: boolean;
}

const DEFAULT_OPTS: Required<HarmonizeOptions> = {
  minRoughness: 0.78,
  maxRoughness: 0.96,
  desaturate: 0.14,
  castShadow: true,
  receiveShadow: true,
};

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

function softenColor(color: THREE.Color, amount: number): void {
  if (amount <= 0) return;
  const lum = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  color.setRGB(
    THREE.MathUtils.lerp(color.r, lum, amount),
    THREE.MathUtils.lerp(color.g, lum, amount),
    THREE.MathUtils.lerp(color.b, lum, amount),
  );
}

/**
 * Harmonize an imported GLB/GLTF subtree (e.g. Quaternius CC0 assets) so its
 * shading, roughness, and saturation match Drift Diary's soft coastal meadow aesthetic.
 */
export function harmonizeModel(root: THREE.Object3D, opts: HarmonizeOptions = {}): THREE.Object3D {
  const cfg = { ...DEFAULT_OPTS, ...opts };
  const matCache = new Map<THREE.Material, THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = cfg.castShadow;
    mesh.receiveShadow = cfg.receiveShadow;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const cloned = mats.map((raw) => {
      if (!(raw instanceof THREE.MeshStandardMaterial)) return raw;
      const existing = matCache.get(raw);
      if (existing) return existing;
      const mat = raw.clone();
      if (mat.metalness < 0.35) {
        mat.roughness = THREE.MathUtils.clamp(mat.roughness, cfg.minRoughness, cfg.maxRoughness);
      }
      if (cfg.desaturate > 0) {
        softenColor(mat.color, cfg.desaturate);
      }
      mat.envMapIntensity = Math.min(mat.envMapIntensity, 0.75);
      matCache.set(raw, mat);
      return mat;
    });
    mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
  });
  return root;
}

/** Clone a loaded model hierarchy while preserving `SkinnedMesh` skeleton bindings. */
export function cloneCozyModel(template: THREE.Object3D, opts: HarmonizeOptions = {}): THREE.Object3D {
  const instance = cloneSkeleton(template);
  return harmonizeModel(instance, opts);
}

/**
 * Load and cache a GLB/GLTF model from `public/` (e.g. `./models/oak.glb`),
 * returning a freshly cloned, palette-harmonized `THREE.Group`.
 */
export async function loadCozyModel(
  relativePath: string,
  opts: HarmonizeOptions = {},
): Promise<THREE.Group> {
  const url = assetUrl(relativePath);
  let pending = cache.get(url);
  if (!pending) {
    pending = loader.loadAsync(url).catch((err) => {
      cache.delete(url);
      throw err;
    });
    cache.set(url, pending);
  }
  const gltf = await pending;
  return cloneCozyModel(gltf.scene, opts) as THREE.Group;
}

/** Clear cached GLTF promises (e.g. during scene teardown/tests). */
export function clearModelCache(): void {
  cache.clear();
}
