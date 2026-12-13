import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type NovaOrbRendererStatus =
  | 'loading_glb'
  | 'glb_rendered'
  | 'fallback_active'
  | 'load_failed';

export interface NovaOrbDiagnosticSnapshot {
  rendererStatus: NovaOrbRendererStatus;
  activeInstanceCount: number;
  glbLoaded: boolean;
  animationClipCount: number;
  animationNames: string[];
  lastError: string | null;
}

export interface LoadedNovaGlbBlueprint {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  boundingRadius: number;
  centerOffset: THREE.Vector3;
  baseScale: number;
}

export interface NovaGlbInstanceHandle {
  root: THREE.Group;
  modelScene: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  action: THREE.AnimationAction | null;
  animations: THREE.AnimationClip[];
  materials: Array<{
    material: THREE.MeshStandardMaterial;
    baseColor: THREE.Color;
    baseEmissive: THREE.Color;
    baseEmissiveIntensity: number;
    baseOpacity: number;
  }>;
  dispose: () => void;
}

export type GlbLoaderFactory = () => Pick<GLTFLoader, 'loadAsync' | 'parseAsync'>;

const blueprintCache = new Map<string, Promise<LoadedNovaGlbBlueprint>>();
const resolvedBlueprints = new Map<string, LoadedNovaGlbBlueprint>();
let activeConsumers = 0;
let diagnosticState: NovaOrbDiagnosticSnapshot = {
  rendererStatus: 'loading_glb',
  activeInstanceCount: 0,
  glbLoaded: false,
  animationClipCount: 0,
  animationNames: [],
  lastError: null,
};
const diagnosticListeners = new Set<(snap: NovaOrbDiagnosticSnapshot) => void>();

function notifyDiagnostics(): void {
  const snap = getNovaOrbDiagnosticState();
  for (const fn of diagnosticListeners) {
    try {
      fn(snap);
    } catch {}
  }
}

export function getNovaOrbDiagnosticState(): NovaOrbDiagnosticSnapshot {
  return {
    ...diagnosticState,
    activeInstanceCount: activeConsumers,
    animationNames: [...diagnosticState.animationNames],
  };
}

export function subscribeNovaOrbDiagnostics(
  listener: (snap: NovaOrbDiagnosticSnapshot) => void
): () => void {
  diagnosticListeners.add(listener);
  return () => diagnosticListeners.delete(listener);
}

function updateDiagnostics(partial: Partial<NovaOrbDiagnosticSnapshot>): void {
  diagnosticState = {
    ...diagnosticState,
    ...partial,
    activeInstanceCount: activeConsumers,
  };
  notifyDiagnostics();
}

function loadBinaryViaXhr(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    if (typeof XMLHttpRequest === 'undefined') {
      reject(new Error('XMLHttpRequest unavailable to read GLB asset.'));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => {
      if ((xhr.status === 200 || xhr.status === 0) && xhr.response instanceof ArrayBuffer) {
        resolve(xhr.response);
      } else {
        reject(new Error(`Failed to read GLB via XHR (status ${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error('XHR network error reading GLB asset.'));
    xhr.send();
  });
}

function normalizeLoadedBlueprint(gltf: GLTF): LoadedNovaGlbBlueprint {
  const rawScene = gltf.scene || new THREE.Group();

  // Compute true geometric bounds so the model is centered and scaled cleanly into the viewport
  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawScene);
  const sphere = new THREE.Sphere();
  if (!box.isEmpty()) {
    box.getBoundingSphere(sphere);
  } else {
    sphere.center.set(0, 0, 0);
    sphere.radius = 1;
  }

  const safeRadius = Math.max(0.2, sphere.radius || 1);
  // Target radius ~1.45 fits NOVA planet + outer telemetry rings cleanly in camera(0, 0.34, 4.35, fov 42)
  const baseScale = 1.45 / safeRadius;
  const centerOffset = sphere.center.clone();

  return {
    scene: rawScene,
    animations: Array.isArray(gltf.animations) ? [...gltf.animations] : [],
    boundingRadius: safeRadius,
    centerOffset,
    baseScale,
  };
}

async function fetchOrLoadGlb(
  url: string,
  createLoader: GlbLoaderFactory,
  onProgress?: (percent: number) => void
): Promise<LoadedNovaGlbBlueprint> {
  const loader = createLoader();
  const isFileProtocol =
    (typeof window !== 'undefined' && window.location?.protocol === 'file:') ||
    url.startsWith('file://');

  let gltf: GLTF;
  if (!isFileProtocol) {
    try {
      gltf = await loader.loadAsync(url, (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          onProgress?.(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
        }
      });
    } catch (err) {
      if (typeof XMLHttpRequest !== 'undefined' && url.startsWith('file:')) {
        const buffer = await loadBinaryViaXhr(url);
        gltf = await loader.parseAsync(buffer, '');
      } else {
        throw err;
      }
    }
  } else {
    const buffer = await loadBinaryViaXhr(url);
    gltf = await loader.parseAsync(buffer, '');
  }

  onProgress?.(100);
  return normalizeLoadedBlueprint(gltf);
}

/**
 * Loads and caches the supplied NOVA GLB blueprint once, then clones independent
 * per-mount instances with isolated materials & AnimationMixer while sharing GPU
 * geometries/textures safely across active components.
 */
export async function acquireNovaGlbInstance(
  url: string,
  options?: {
    loaderFactory?: GlbLoaderFactory;
    onProgress?: (percent: number) => void;
  }
): Promise<NovaGlbInstanceHandle> {
  const createLoader: GlbLoaderFactory =
    options?.loaderFactory || (() => new GLTFLoader());

  let blueprintPromise = blueprintCache.get(url);
  if (!blueprintPromise) {
    updateDiagnostics({ rendererStatus: 'loading_glb', lastError: null });
    blueprintPromise = fetchOrLoadGlb(url, createLoader, options?.onProgress).then(
      (bp) => {
        resolvedBlueprints.set(url, bp);
        updateDiagnostics({
          glbLoaded: true,
          animationClipCount: bp.animations.length,
          animationNames: bp.animations.map((a) => a.name || 'unnamed'),
          lastError: null,
        });
        return bp;
      },
      (err) => {
        blueprintCache.delete(url);
        const msg = err instanceof Error ? err.message : String(err);
        updateDiagnostics({
          rendererStatus: 'load_failed',
          glbLoaded: false,
          lastError: msg,
        });
        throw err;
      }
    );
    blueprintCache.set(url, blueprintPromise);
  }

  const blueprint = await blueprintPromise;

  const instanceScene = blueprint.scene.clone(true);
  instanceScene.position.set(
    -blueprint.centerOffset.x * blueprint.baseScale,
    -blueprint.centerOffset.y * blueprint.baseScale,
    -blueprint.centerOffset.z * blueprint.baseScale
  );
  instanceScene.scale.setScalar(blueprint.baseScale);

  const root = new THREE.Group();
  root.name = 'NovaGlbInstanceRoot';
  root.add(instanceScene);

  // Clone materials per mounted instance so state/theme modulation never mutates shared blueprints
  const trackedMaterials: NovaGlbInstanceHandle['materials'] = [];
  const clonedMaterialMap = new Map<THREE.Material, THREE.Material>();

  instanceScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.material) return;

    const handleSingleMaterial = (mat: THREE.Material): THREE.Material => {
      const existing = clonedMaterialMap.get(mat);
      if (existing) return existing;
      const cloned = mat.clone();
      clonedMaterialMap.set(mat, cloned);
      if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const std = cloned as THREE.MeshStandardMaterial;
        trackedMaterials.push({
          material: std,
          baseColor: std.color ? std.color.clone() : new THREE.Color(0xffffff),
          baseEmissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x00d2ff),
          baseEmissiveIntensity:
            typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 1.0,
          baseOpacity: typeof std.opacity === 'number' ? std.opacity : 1.0,
        });
      }
      return cloned;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(handleSingleMaterial);
    } else {
      mesh.material = handleSingleMaterial(mesh.material);
    }
  });

  // Wire AnimationMixer to any embedded glTF animations (e.g. NOVA_OrbitalCycle)
  let mixer: THREE.AnimationMixer | null = null;
  let action: THREE.AnimationAction | null = null;
  if (blueprint.animations.length > 0) {
    mixer = new THREE.AnimationMixer(instanceScene);
    const clip = blueprint.animations[0];
    action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.play();
  }

  activeConsumers += 1;
  updateDiagnostics({ rendererStatus: 'glb_rendered' });

  let isDisposed = false;
  return {
    root,
    modelScene: instanceScene,
    mixer,
    action,
    animations: blueprint.animations,
    materials: trackedMaterials,
    dispose: () => {
      if (isDisposed) return;
      isDisposed = true;
      activeConsumers = Math.max(0, activeConsumers - 1);
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(instanceScene);
      }
      for (const mat of clonedMaterialMap.values()) {
        mat.dispose();
      }
      clonedMaterialMap.clear();
      notifyDiagnostics();
    },
  };
}

export function reportNovaOrbFallbackActive(reason: string): void {
  updateDiagnostics({
    rendererStatus: 'fallback_active',
    lastError: reason,
  });
}

/**
 * Releases cached shared GLTF geometries and textures (intended for shutdown or tests).
 */
export function clearNovaGlbCacheForTests(): void {
  for (const bp of resolvedBlueprints.values()) {
    bp.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) {
        mesh.geometry.dispose();
      }
      const disposeMat = (m: THREE.Material) => {
        const anyMat = m as any;
        anyMat.map?.dispose?.();
        anyMat.emissiveMap?.dispose?.();
        anyMat.alphaMap?.dispose?.();
        anyMat.normalMap?.dispose?.();
        m.dispose();
      };
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach(disposeMat);
      } else if (mesh.material) {
        disposeMat(mesh.material);
      }
    });
  }
  resolvedBlueprints.clear();
  blueprintCache.clear();
  activeConsumers = 0;
  diagnosticState = {
    rendererStatus: 'loading_glb',
    activeInstanceCount: 0,
    glbLoaded: false,
    animationClipCount: 0,
    animationNames: [],
    lastError: null,
  };
}
