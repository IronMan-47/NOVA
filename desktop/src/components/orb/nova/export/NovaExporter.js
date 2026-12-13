import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

/**
 * Creates a GLTF-export-safe clone of the NovaOrb scene graph:
 * - Converts custom ShaderMaterials into standard PBR MeshStandardMaterials
 *   so external 3D tools (Blender, model-viewer, Unity, Unreal) render them accurately.
 * - Replaces Sprites (unsupported by glTF 2.0 core) with subtle translucent glow spheres.
 * - Bakes seamless looping keyframe animations for planet, rings, outer arcs, and all fragments.
 *
 * @param {THREE.Object3D} sourceRoot
 * @param {THREE.Color} currentColor
 * @param {import('../components/CelestialFragments.js').FragmentController[]} [fragmentControllers=[]]
 * @returns {{ cloneRoot: THREE.Object3D, animations: THREE.AnimationClip[], cleanup: () => void }}
 */
function buildExportClone(sourceRoot, currentColor, fragmentControllers = []) {
  const cloneRoot = sourceRoot.clone(true);
  const createdMaterials = [];
  const createdGeometries = [];

  const toReplace = [];
  cloneRoot.traverse((obj) => {
    if (obj.isSprite) {
      toReplace.push(obj);
      return;
    }
    if (obj.material && obj.material.isShaderMaterial) {
      const fb = obj.material.userData?.exportFallback || {};
      const mat = new THREE.MeshStandardMaterial({
        color: currentColor.clone(),
        emissive: currentColor.clone(),
        emissiveIntensity: fb.emissiveIntensity ?? 1.1,
        roughness: 0.2,
        metalness: 0.1,
        transparent: true,
        opacity: fb.opacity ?? 0.45,
        depthWrite: false,
        side: obj.material.side ?? THREE.FrontSide,
      });
      obj.material = mat;
      createdMaterials.push(mat);
    } else if (obj.material && obj.material.isMeshPhysicalMaterial) {
      // Convert MeshPhysicalMaterial to standard PBR MeshStandardMaterial for clean glTF 2.0 export
      const src = obj.material;
      const stdMat = new THREE.MeshStandardMaterial({
        color: src.color.clone(),
        emissive: src.emissive.clone(),
        emissiveIntensity: src.emissiveIntensity,
        roughness: src.roughness,
        metalness: src.metalness,
        transparent: src.transparent,
        opacity: src.opacity,
        side: src.side,
        depthWrite: src.depthWrite,
        map: src.map,
        emissiveMap: src.emissiveMap,
        alphaMap: src.alphaMap,
      });
      obj.material = stdMat;
      createdMaterials.push(stdMat);
    }
  });

  for (const sprite of toReplace) {
    const parent = sprite.parent;
    if (!parent) continue;
    const r = Math.max(0.015, sprite.scale.x * 0.22);
    const geom = new THREE.SphereGeometry(r, 10, 8);
    const mat = new THREE.MeshStandardMaterial({
      color: currentColor.clone(),
      emissive: currentColor.clone(),
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const sphere = new THREE.Mesh(geom, mat);
    sphere.name = `${sprite.name || 'Halo'}_Mesh`;
    sphere.position.copy(sprite.position);
    parent.add(sphere);
    parent.remove(sprite);
    createdGeometries.push(geom);
    createdMaterials.push(mat);
  }

  // Create seamless 12-second looping glTF animation clip for planet, rings, outer arcs, and all fragments
  const duration = 12;
  const spinSteps = 9;
  const spinTimes = Array.from({ length: spinSteps }, (_, i) => (i / (spinSteps - 1)) * duration);

  const makeSpinTrack = (nodeName, axisVec, turns = 1) => {
    const targetNode = cloneRoot.getObjectByName(nodeName);
    const baseQuat = targetNode ? targetNode.quaternion.clone() : new THREE.Quaternion();
    const values = [];
    const spinQuat = new THREE.Quaternion();
    const combined = new THREE.Quaternion();
    for (let i = 0; i < spinTimes.length; i++) {
      const angle = (i / (spinTimes.length - 1)) * Math.PI * 2 * turns;
      spinQuat.setFromAxisAngle(axisVec, angle);
      combined.copy(baseQuat).multiply(spinQuat);
      values.push(combined.x, combined.y, combined.z, combined.w);
    }
    return new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, spinTimes, values);
  };

  const yAxis = new THREE.Vector3(0, 1, 0);
  const tracks = [
    makeSpinTrack('PlanetSpinGroup', yAxis, 1),
    makeSpinTrack('MidHolographicLayer', yAxis, -1),
    makeSpinTrack('PrimaryOrbitalRing', yAxis, 1),
    makeSpinTrack('SecondaryOrbitalStructure', yAxis, -1),
    makeSpinTrack('OuterTelemetryArcsA', yAxis, 1),
    makeSpinTrack('OuterTelemetryArcsB', yAxis, -1),
  ];

  // Bake independent elliptical orbit + drift + tumble tracks for every fragment
  const fragSteps = 25;
  const fragTimes = Array.from({ length: fragSteps }, (_, i) => (i / (fragSteps - 1)) * duration);
  const scratchPos = new THREE.Vector3();

  for (const ctrl of fragmentControllers) {
    const orbitTurns =
      Math.max(1, Math.round((Math.abs(ctrl.orbitalSpeed) * duration) / (Math.PI * 2))) *
      (ctrl.orbitalSpeed < 0 ? -1 : 1);
    const posValues = [];

    for (let i = 0; i < fragTimes.length; i++) {
      const u = i / (fragTimes.length - 1);
      const theta = ctrl.phase + u * Math.PI * 2 * orbitTurns;
      const e = ctrl.eccentricity;
      const r = (ctrl.semiMajorAxis * (1 - e * e)) / (1 + e * Math.cos(theta));

      const driftR = Math.sin(u * Math.PI * 2 + ctrl.driftPhase) * ctrl.driftAmp;
      const driftY = Math.cos(u * Math.PI * 2 + ctrl.driftPhase * 1.4) * ctrl.driftAmp * 1.35;
      const driftZ = Math.sin(u * Math.PI * 2 - ctrl.driftPhase) * ctrl.driftAmp * 0.7;

      scratchPos
        .set((r + driftR) * Math.cos(theta), driftY, (r + driftR) * Math.sin(theta) + driftZ)
        .applyQuaternion(ctrl.orbitalPlaneQuat);

      posValues.push(scratchPos.x, scratchPos.y, scratchPos.z);
    }

    tracks.push(
      new THREE.VectorKeyframeTrack(`${ctrl.group.name}.position`, fragTimes, posValues)
    );

    const tumbleTurns = Math.max(1, Math.round((ctrl.tumbleSpeed * duration) / (Math.PI * 2)));
    tracks.push(makeSpinTrack(ctrl.bodyGroup.name, ctrl.tumbleAxis, tumbleTurns));
  }

  const clip = new THREE.AnimationClip('NOVA_OrbitalCycle', duration, tracks);

  const cleanup = () => {
    createdMaterials.forEach((m) => m.dispose());
    createdGeometries.forEach((g) => g.dispose());
  };

  return { cloneRoot, animations: [clip], cleanup };
}

/**
 * Exports a NovaOrb root Object3D to a binary GLB ArrayBuffer (or JSON glTF object).
 * @param {THREE.Object3D} sourceRoot
 * @param {THREE.Color} currentColor
 * @param {{ binary?: boolean, includeAnimations?: boolean, fragmentControllers?: any[] }} [options]
 * @returns {Promise<ArrayBuffer|Record<string, any>>}
 */
export function exportNovaToGLTF(sourceRoot, currentColor, options = {}) {
  const binary = options.binary ?? true;
  const includeAnimations = options.includeAnimations ?? true;
  const fragmentControllers = options.fragmentControllers ?? [];

  const { cloneRoot, animations, cleanup } = buildExportClone(
    sourceRoot,
    currentColor,
    fragmentControllers
  );
  const exporter = new GLTFExporter();

  return new Promise((resolve, reject) => {
    exporter.parse(
      cloneRoot,
      (result) => {
        cleanup();
        resolve(result);
      },
      (err) => {
        cleanup();
        reject(err);
      },
      {
        binary,
        animations: includeAnimations ? animations : [],
        onlyVisible: true,
      }
    );
  });
}
