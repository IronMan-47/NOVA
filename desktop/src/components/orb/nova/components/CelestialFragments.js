import * as THREE from 'three';
import { createSeededRandom } from '../ProceduralTextures.js';

/**
 * Builds a curved spherical crust shard geometry with matching edge wireframe.
 */
function createCurvedShellShardGeometry(baseRadius, rng) {
  const shardRadius = baseRadius * (0.085 + rng() * 0.065);
  const phiLen = 0.45 + rng() * 0.55;
  const thetaLen = 0.32 + rng() * 0.42;
  const geom = new THREE.SphereGeometry(
    shardRadius * 2.1,
    7,
    5,
    0,
    phiLen,
    Math.PI * 0.35,
    thetaLen
  );
  // Recenter geometry around its local centroid so it tumbles naturally
  geom.center();
  return geom;
}

/**
 * Builds an irregular faceted crystal shard geometry.
 */
function createCrystalShardGeometry(baseRadius, rng) {
  const size = baseRadius * (0.042 + rng() * 0.046);
  const geom = new THREE.IcosahedronGeometry(size, 0);
  const pos = geom.attributes.position;
  const sx = 0.65 + rng() * 0.85;
  const sy = 1.15 + rng() * 1.1;
  const sz = 0.55 + rng() * 0.75;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * sx;
    const y = pos.getY(i) * sy;
    const z = pos.getZ(i) * sz;
    pos.setXYZ(i, x, y, z);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Independent motion & orientation controller for a single celestial fragment.
 * Every fragment owns its own THREE.Group, orbital elements, drift harmonics,
 * and quaternion reorientation state.
 */
export class FragmentController {
  /**
   * @param {Object} config
   */
  constructor(config) {
    this.id = config.id;
    this.role = config.role; // 'moonlet' | 'disoriented'
    this.archetype = config.archetype;

    this.group = new THREE.Group();
    this.group.name = `CelestialFragment_${config.id}_${config.archetype}`;

    this.bodyGroup = new THREE.Group();
    this.bodyGroup.name = `FragmentBody_${config.id}`;
    this.group.add(this.bodyGroup);

    // Orbital mechanics parameters
    this.semiMajorAxis = config.semiMajorAxis;
    this.eccentricity = config.eccentricity;
    this.orbitalSpeed = config.orbitalSpeed;
    this.phase = config.phase;

    // 3D orbital plane rotation matrix (ascendingNode -> inclination -> argPeriapsis)
    this.orbitalPlaneQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(config.inclination, config.ascendingNode, config.argPeriapsis, 'YXZ')
    );

    // Subtle irregular drift / floating harmonics
    this.driftAmp = config.driftAmp;
    this.driftFreq = config.driftFreq;
    this.driftPhase = config.driftPhase;

    // Independent continuous tumble & occasional orientation shifts
    this.tumbleAxis = config.tumbleAxis.clone().normalize();
    this.tumbleSpeed = config.tumbleSpeed;
    this.tumbleQuat = new THREE.Quaternion();

    this.currentOrientQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(config.initRotX, config.initRotY, config.initRotZ)
    );
    this.targetOrientQuat = this.currentOrientQuat.clone();
    this.reorientCooldown = config.reorientInterval;
    this.reorientInterval = config.reorientInterval;
    this.rng = config.rng;

    // Reusable scratch vectors to avoid per-frame allocations
    this._localOrbitPos = new THREE.Vector3();
    this._deltaTumbleQuat = new THREE.Quaternion();
  }

  /**
   * Adds a mesh or line object to this fragment's independently rotating body.
   * @param {THREE.Object3D} obj
   */
  addVisual(obj) {
    this.bodyGroup.add(obj);
  }

  /**
   * Advances this fragment's independent orbital position, drift, tumble, and orientation.
   * @param {number} dt
   * @param {number} elapsed
   * @param {number} speedScale
   */
  update(dt, elapsed, speedScale) {
    // 1. Advance independent orbital anomaly
    this.phase += this.orbitalSpeed * speedScale * dt;

    // Elliptical radius r = a * (1 - e^2) / (1 + e * cos(theta))
    const e = this.eccentricity;
    const r = (this.semiMajorAxis * (1 - e * e)) / (1 + e * Math.cos(this.phase));

    // Irregular organic floating perturbation
    const driftR = Math.sin(elapsed * this.driftFreq + this.driftPhase) * this.driftAmp;
    const driftY = Math.cos(elapsed * this.driftFreq * 0.77 + this.driftPhase * 1.4) * this.driftAmp * 1.35;
    const driftZ = Math.sin(elapsed * this.driftFreq * 0.53 - this.driftPhase) * this.driftAmp * 0.7;

    this._localOrbitPos.set(
      (r + driftR) * Math.cos(this.phase),
      driftY,
      (r + driftR) * Math.sin(this.phase) + driftZ
    );
    this._localOrbitPos.applyQuaternion(this.orbitalPlaneQuat);
    this.group.position.copy(this._localOrbitPos);

    // 2. Continuous independent spin/tumble
    this._deltaTumbleQuat.setFromAxisAngle(
      this.tumbleAxis,
      this.tumbleSpeed * Math.max(0.45, speedScale * 0.85) * dt
    );
    this.tumbleQuat.premultiply(this._deltaTumbleQuat).normalize();

    // 3. Occasional subtle attitude / orientation shift
    this.reorientCooldown -= dt;
    if (this.reorientCooldown <= 0) {
      this.reorientCooldown = this.reorientInterval * (0.7 + this.rng() * 0.7);
      const axis = new THREE.Vector3(
        this.rng() - 0.5,
        this.rng() - 0.5,
        this.rng() - 0.5
      ).normalize();
      const angle = (0.35 + this.rng() * 0.9) * (this.rng() < 0.5 ? 1 : -1);
      const shift = new THREE.Quaternion().setFromAxisAngle(axis, angle);
      this.targetOrientQuat.premultiply(shift).normalize();
    }

    const slerpAlpha = 1 - Math.exp(-1.4 * dt);
    this.currentOrientQuat.slerp(this.targetOrientQuat, slerpAlpha);

    // Combine orientation shift + continuous tumble
    this.bodyGroup.quaternion.copy(this.currentOrientQuat).multiply(this.tumbleQuat);
  }
}

/**
 * Manages NOVA's constellation of independently orbiting disoriented celestial fragments
 * and miniature digital moons.
 */
export class CelestialFragments {
  /**
   * @param {Object} params
   * @param {number} params.radius
   * @param {number} params.count
   * @param {number} params.fragmentSpeed
   * @param {number} params.axialTiltDeg
   * @param {THREE.Texture} params.glowTexture
   */
  constructor({ radius, count = 22, fragmentSpeed = 1.0, axialTiltDeg = 23.5, glowTexture }) {
    this.radius = radius;
    this.baseFragmentSpeed = fragmentSpeed;
    this.rng = createSeededRandom(551092);

    // Container group does NOT rotate as a whole — every child FragmentController moves independently!
    this.group = new THREE.Group();
    this.group.name = 'CelestialFragments';

    /** @type {FragmentController[]} */
    this.controllers = [];

    // Shared reactive materials updated smoothly on state/colour change
    this.shardBodyMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#00D9FF'),
      emissive: new THREE.Color('#0099FF'),
      emissiveIntensity: 0.72,
      roughness: 0.16,
      metalness: 0.18,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.shardEdgeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#9BF3FF'),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.moonCoreMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FFFFFF'),
      emissive: new THREE.Color('#00D9FF'),
      emissiveIntensity: 1.65,
      roughness: 0.2,
      transparent: true,
      opacity: 0.92,
    });

    this.moonHaloMat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color('#00D9FF'),
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const tiltRad = THREE.MathUtils.degToRad(axialTiltDeg);

    for (let i = 0; i < count; i++) {
      // ~35% behave like loose planetary moons; ~65% are disoriented broken fragments
      const isMoonlet = i < Math.floor(count * 0.35);
      const role = isMoonlet ? 'moonlet' : 'disoriented';

      const archetypes = isMoonlet
        ? ['moonlet', 'curvedShellShard']
        : ['crystalPrism', 'curvedShellShard', 'dataCluster', 'crystalPrism'];
      const archetype = archetypes[i % archetypes.length];

      const semiMajorAxis = isMoonlet
        ? radius * (1.28 + this.rng() * 0.46)
        : radius * (1.16 + this.rng() * 0.88);

      const eccentricity = isMoonlet
        ? 0.04 + this.rng() * 0.09
        : 0.14 + this.rng() * 0.22;

      const inclination = isMoonlet
        ? tiltRad + (this.rng() - 0.5) * 0.42
        : (this.rng() - 0.5) * Math.PI * 1.45;

      const orbitalSpeed = isMoonlet
        ? (0.28 + this.rng() * 0.26)
        : (0.18 + this.rng() * 0.42) * (this.rng() < 0.32 ? -1 : 1);

      const controller = new FragmentController({
        id: i + 1,
        role,
        archetype,
        semiMajorAxis,
        eccentricity,
        orbitalSpeed,
        phase: this.rng() * Math.PI * 2,
        inclination,
        ascendingNode: this.rng() * Math.PI * 2,
        argPeriapsis: this.rng() * Math.PI * 2,
        driftAmp: radius * (isMoonlet ? 0.025 + this.rng() * 0.025 : 0.045 + this.rng() * 0.055),
        driftFreq: 0.45 + this.rng() * 0.85,
        driftPhase: this.rng() * Math.PI * 2,
        tumbleAxis: new THREE.Vector3(
          this.rng() - 0.5,
          this.rng() - 0.5,
          this.rng() - 0.5
        ),
        tumbleSpeed: (isMoonlet ? 0.35 : 0.65) + this.rng() * 1.25,
        initRotX: this.rng() * Math.PI * 2,
        initRotY: this.rng() * Math.PI * 2,
        initRotZ: this.rng() * Math.PI * 2,
        reorientInterval: 3.2 + this.rng() * 5.5,
        rng: this.rng,
      });

      this._populateFragmentGeometry(controller, archetype, radius);
      this.controllers.push(controller);
      this.group.add(controller.group);
    }
  }

  _populateFragmentGeometry(controller, archetype, radius) {
    const r = this.rng;
    if (archetype === 'curvedShellShard') {
      const geom = createCurvedShellShardGeometry(radius, r);
      const mesh = new THREE.Mesh(geom, this.shardBodyMat);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom, 15), this.shardEdgeMat);
      controller.addVisual(mesh);
      controller.addVisual(edges);
    } else if (archetype === 'crystalPrism') {
      const geom = createCrystalShardGeometry(radius, r);
      const mesh = new THREE.Mesh(geom, this.shardBodyMat);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom, 1), this.shardEdgeMat);
      controller.addVisual(mesh);
      controller.addVisual(edges);
    } else if (archetype === 'moonlet') {
      const moonSize = radius * (0.028 + r() * 0.022);
      const core = new THREE.Mesh(new THREE.SphereGeometry(moonSize, 16, 12), this.moonCoreMat);
      controller.addVisual(core);

      // Tiny tilted orbital ringlet around the moonlet
      const ringGeom = new THREE.TorusGeometry(moonSize * 2.1, moonSize * 0.14, 6, 28);
      ringGeom.rotateX(Math.PI * 0.38);
      const ring = new THREE.Mesh(ringGeom, this.shardBodyMat);
      controller.addVisual(ring);

      const halo = new THREE.Sprite(this.moonHaloMat);
      halo.scale.setScalar(moonSize * 6.5);
      controller.addVisual(halo);
    } else {
      // 'dataCluster': dual separated micro-shards + luminous spark
      const primaryGeom = createCrystalShardGeometry(radius * 0.85, r);
      const primaryMesh = new THREE.Mesh(primaryGeom, this.shardBodyMat);
      const primaryEdges = new THREE.LineSegments(new THREE.EdgesGeometry(primaryGeom, 1), this.shardEdgeMat);
      controller.addVisual(primaryMesh);
      controller.addVisual(primaryEdges);

      const companionGeom = new THREE.OctahedronGeometry(radius * 0.022, 0);
      const companion = new THREE.Mesh(companionGeom, this.moonCoreMat);
      companion.position.set(radius * 0.055, radius * 0.028, -radius * 0.03);
      controller.addVisual(companion);

      const halo = new THREE.Sprite(this.moonHaloMat);
      halo.scale.setScalar(radius * 0.12);
      controller.addVisual(halo);
    }
  }

  /**
   * Returns all individual FragmentController instances for per-fragment control.
   * @returns {FragmentController[]}
   */
  getFragmentControllers() {
    return this.controllers;
  }

  /**
   * Sets the global speed multiplier for all fragment orbits.
   * @param {number} speed
   */
  setFragmentSpeed(speed) {
    this.baseFragmentSpeed = speed;
  }

  /**
   * Updates every fragment independently.
   */
  update(dt, elapsed, visualState) {
    const {
      primary,
      secondary,
      behavior,
      pulseFactor,
      glow,
      intensity,
      transparency,
    } = visualState;

    const speedScale = this.baseFragmentSpeed * behavior.fragmentSpeedMultiplier;
    for (let i = 0; i < this.controllers.length; i++) {
      this.controllers[i].update(dt, elapsed, speedScale);
    }

    const opacityFactor = THREE.MathUtils.clamp(1.0 - transparency * 0.62, 0.2, 1.0);
    const effectiveGlow = glow * behavior.glowMultiplier * intensity * pulseFactor;

    this.shardBodyMat.color.copy(primary);
    this.shardBodyMat.emissive.copy(secondary).lerp(primary, 0.55);
    this.shardBodyMat.emissiveIntensity = 0.45 + effectiveGlow * 0.65;
    this.shardBodyMat.opacity = 0.48 * opacityFactor;

    this.shardEdgeMat.color.copy(primary).lerp(new THREE.Color('#FFFFFF'), 0.42);
    this.shardEdgeMat.opacity = THREE.MathUtils.clamp(0.55 + effectiveGlow * 0.35, 0.2, 1.0) * opacityFactor;

    this.moonCoreMat.emissive.copy(primary);
    this.moonCoreMat.emissiveIntensity = 0.95 + effectiveGlow * 1.1;
    this.moonCoreMat.opacity = 0.92 * opacityFactor;

    this.moonHaloMat.color.copy(primary);
    this.moonHaloMat.opacity = THREE.MathUtils.clamp(0.45 + effectiveGlow * 0.3, 0.15, 0.9) * opacityFactor;
  }
}
