import * as THREE from 'three';
import { createSeededRandom } from '../ProceduralTextures.js';

/**
 * Builds a chamfered glass-like ring profile using LatheGeometry.
 * @param {number} innerR
 * @param {number} outerR
 * @param {number} halfHeight
 * @param {number} radialSegments
 */
function createBeveledRingGeometry(innerR, outerR, halfHeight, radialSegments = 128) {
  const bevel = Math.min((outerR - innerR) * 0.22, halfHeight * 0.65);
  const pts = [
    new THREE.Vector2(innerR, -halfHeight * 0.6),
    new THREE.Vector2(innerR + bevel, -halfHeight),
    new THREE.Vector2(outerR - bevel, -halfHeight),
    new THREE.Vector2(outerR, -halfHeight * 0.6),
    new THREE.Vector2(outerR, halfHeight * 0.6),
    new THREE.Vector2(outerR - bevel, halfHeight),
    new THREE.Vector2(innerR + bevel, halfHeight),
    new THREE.Vector2(innerR, halfHeight * 0.6),
    new THREE.Vector2(innerR, -halfHeight * 0.6),
  ];
  const geom = new THREE.LatheGeometry(pts, radialSegments);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds an array of partial glowing arc segments around a ring.
 */
function createIlluminatedArcSegments(ringRadius, tubeRadius, segmentsConfig, material) {
  const group = new THREE.Group();
  for (const seg of segmentsConfig) {
    const arcGeom = new THREE.TorusGeometry(ringRadius, tubeRadius, 8, 48, seg.arcLength);
    arcGeom.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(arcGeom, material);
    mesh.rotation.y = seg.startAngle;
    group.add(mesh);
  }
  return group;
}

/**
 * Builds a circular hairline border loop in the XZ plane.
 */
function createCircleLine(radius, segments, material) {
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  return new THREE.LineLoop(geom, material);
}

/**
 * Builds broken holographic arc slivers at outer halo radii.
 */
function createBrokenArcBand(radius, arcConfigs, material) {
  const group = new THREE.Group();
  for (const cfg of arcConfigs) {
    const geom = new THREE.RingGeometry(
      radius + cfg.radialOffset,
      radius + cfg.radialOffset + cfg.width,
      Math.max(12, Math.floor(cfg.arcLength * 24)),
      1,
      cfg.startAngle,
      cfg.arcLength
    );
    geom.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geom, material);
    mesh.position.y = cfg.yOffset;
    group.add(mesh);
  }
  return group;
}

/**
 * Independent orbital ring assembly:
 * - PrimaryOrbitalRing (beveled translucent glass ring + segmented markings + glowing sections)
 * - SecondaryOrbitalStructure (thinner steeply-inclined elliptical ring)
 * - OuterTelemetryArcs (subtle broken holographic slivers framing the planet)
 */
export class OrbitalRings {
  /**
   * @param {Object} params
   * @param {number} params.radius
   * @param {number} params.ringSpeed
   * @param {THREE.Texture} params.ringTelemetryTexture
   */
  constructor({ radius, ringSpeed, ringTelemetryTexture }) {
    this.radius = radius;
    this.baseRingSpeed = ringSpeed;
    const rng = createSeededRandom(73391);

    this.group = new THREE.Group();
    this.group.name = 'OrbitalRingsSystem';

    // === Shared / Coordinated Materials ===
    this.primaryGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#00D9FF'),
      emissive: new THREE.Color('#0088CC'),
      emissiveIntensity: 0.48,
      roughness: 0.14,
      metalness: 0.12,
      transmission: 0.38,
      thickness: 0.18,
      ior: 1.45,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.primaryTelemetryMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#00D9FF'),
      emissive: new THREE.Color('#00D9FF'),
      emissiveIntensity: 1.35,
      map: ringTelemetryTexture,
      emissiveMap: ringTelemetryTexture,
      alphaMap: ringTelemetryTexture,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.primaryHighlightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#B8F5FF'),
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.primaryRailMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#70E8FF'),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // === 1. Primary Orbital Ring ===
    this.primaryTiltGroup = new THREE.Group();
    this.primaryTiltGroup.name = 'PrimaryRingTilt';
    this.primaryTiltGroup.rotation.set(
      THREE.MathUtils.degToRad(6.5),
      0,
      THREE.MathUtils.degToRad(-7.5)
    );
    this.group.add(this.primaryTiltGroup);

    this.primarySpinGroup = new THREE.Group();
    this.primarySpinGroup.name = 'PrimaryOrbitalRing';
    this.primaryTiltGroup.add(this.primarySpinGroup);

    const pInner = radius * 1.35;
    const pOuter = radius * 1.48;
    const pMid = (pInner + pOuter) * 0.5;

    const glassRingMesh = new THREE.Mesh(
      createBeveledRingGeometry(pInner, pOuter, radius * 0.026, 128),
      this.primaryGlassMat
    );
    glassRingMesh.name = 'PrimaryGlassBand';
    this.primarySpinGroup.add(glassRingMesh);

    // Segmented holographic cylinder strip inside the glass ring
    const innerBandGeom = new THREE.CylinderGeometry(pMid, pMid, radius * 0.036, 128, 1, true);
    const innerBandMesh = new THREE.Mesh(innerBandGeom, this.primaryTelemetryMat);
    innerBandMesh.name = 'PrimaryTelemetryCylinder';
    this.primarySpinGroup.add(innerBandMesh);

    // Flat top/bottom holographic markings ring
    const flatTelemetryGeom = new THREE.RingGeometry(pInner * 1.008, pOuter * 0.992, 128, 1);
    flatTelemetryGeom.rotateX(-Math.PI / 2);
    const flatTelemetryMesh = new THREE.Mesh(flatTelemetryGeom, this.primaryTelemetryMat);
    flatTelemetryMesh.name = 'PrimaryTelemetryPlane';
    this.primarySpinGroup.add(flatTelemetryMesh);

    // Illuminated travelling energy sections on Primary Ring
    this.primaryHighlights = createIlluminatedArcSegments(
      pMid,
      radius * 0.0085,
      [
        { startAngle: 0.25, arcLength: 0.42 },
        { startAngle: 2.3, arcLength: 0.28 },
        { startAngle: 4.5, arcLength: 0.52 },
      ],
      this.primaryHighlightMat
    );
    this.primaryHighlights.name = 'PrimaryIlluminatedSegments';
    this.primarySpinGroup.add(this.primaryHighlights);

    // Crisp outer/inner hairline rails
    this.primarySpinGroup.add(createCircleLine(pOuter * 1.004, 128, this.primaryRailMat));
    this.primarySpinGroup.add(createCircleLine(pInner * 0.996, 128, this.primaryRailMat));

    // === 2. Secondary Orbital Structure (Thinner, steeply-inclined elliptical ring) ===
    this.secondaryGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#00D9FF'),
      emissive: new THREE.Color('#0066CC'),
      emissiveIntensity: 0.55,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.secondaryTelemetryMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#00D9FF'),
      emissive: new THREE.Color('#00D9FF'),
      emissiveIntensity: 1.45,
      map: ringTelemetryTexture,
      emissiveMap: ringTelemetryTexture,
      alphaMap: ringTelemetryTexture,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.secondaryTiltGroup = new THREE.Group();
    this.secondaryTiltGroup.name = 'SecondaryRingTilt';
    this.secondaryTiltGroup.rotation.set(
      THREE.MathUtils.degToRad(18),
      THREE.MathUtils.degToRad(-24),
      THREE.MathUtils.degToRad(51)
    );
    // Subtle elliptical eccentricity so it differs clearly from a circular ring
    this.secondaryTiltGroup.scale.set(1.04, 1.0, 0.95);
    this.group.add(this.secondaryTiltGroup);

    this.secondarySpinGroup = new THREE.Group();
    this.secondarySpinGroup.name = 'SecondaryOrbitalStructure';
    this.secondaryTiltGroup.add(this.secondarySpinGroup);

    const sInner = radius * 1.19;
    const sOuter = radius * 1.245;
    const sMid = (sInner + sOuter) * 0.5;

    const secGlassMesh = new THREE.Mesh(
      createBeveledRingGeometry(sInner, sOuter, radius * 0.014, 128),
      this.secondaryGlassMat
    );
    secGlassMesh.name = 'SecondaryGlassBand';
    this.secondarySpinGroup.add(secGlassMesh);

    const secBandGeom = new THREE.CylinderGeometry(sMid, sMid, radius * 0.02, 128, 1, true);
    const secBandMesh = new THREE.Mesh(secBandGeom, this.secondaryTelemetryMat);
    secBandMesh.name = 'SecondaryTelemetryBand';
    this.secondarySpinGroup.add(secBandMesh);

    this.secondaryHighlights = createIlluminatedArcSegments(
      sMid,
      radius * 0.0055,
      [
        { startAngle: 0.8, arcLength: 0.55 },
        { startAngle: 3.9, arcLength: 0.36 },
      ],
      this.primaryHighlightMat
    );
    this.secondaryHighlights.name = 'SecondaryIlluminatedSegments';
    this.secondarySpinGroup.add(this.secondaryHighlights);

    this.secondarySpinGroup.add(createCircleLine(sOuter * 1.003, 128, this.primaryRailMat));

    // === 3. Outer Broken Telemetry Arcs (Delicate holographic slivers around sphere) ===
    this.outerArcMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#00D9FF'),
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.outerArcGroupA = new THREE.Group();
    this.outerArcGroupA.name = 'OuterTelemetryArcsA';
    this.outerArcGroupA.rotation.set(
      THREE.MathUtils.degToRad(78),
      THREE.MathUtils.degToRad(14),
      THREE.MathUtils.degToRad(-18)
    );
    this.group.add(this.outerArcGroupA);

    const arcsA = [];
    for (let i = 0; i < 14; i++) {
      arcsA.push({
        startAngle: rng() * Math.PI * 2,
        arcLength: 0.16 + rng() * 0.45,
        radialOffset: (rng() - 0.5) * radius * 0.06,
        width: radius * (0.007 + rng() * 0.012),
        yOffset: (rng() - 0.5) * radius * 0.05,
      });
    }
    this.outerArcGroupA.add(createBrokenArcBand(radius * 1.11, arcsA, this.outerArcMat));

    this.outerArcGroupB = new THREE.Group();
    this.outerArcGroupB.name = 'OuterTelemetryArcsB';
    this.outerArcGroupB.rotation.set(
      THREE.MathUtils.degToRad(-32),
      THREE.MathUtils.degToRad(40),
      THREE.MathUtils.degToRad(62)
    );
    this.group.add(this.outerArcGroupB);

    const arcsB = [];
    for (let i = 0; i < 12; i++) {
      arcsB.push({
        startAngle: rng() * Math.PI * 2,
        arcLength: 0.12 + rng() * 0.36,
        radialOffset: (rng() - 0.5) * radius * 0.05,
        width: radius * (0.005 + rng() * 0.01),
        yOffset: (rng() - 0.5) * radius * 0.04,
      });
    }
    this.outerArcGroupB.add(createBrokenArcBand(radius * 1.07, arcsB, this.outerArcMat));
  }

  /**
   * Sets the base ring speed multiplier.
   * @param {number} speed
   */
  setRingSpeed(speed) {
    this.baseRingSpeed = speed;
  }

  /**
   * Sets independent inclination for the primary orbital ring (degrees).
   * @param {number} xDeg
   * @param {number} zDeg
   */
  setPrimaryInclination(xDeg, zDeg) {
    this.primaryTiltGroup.rotation.x = THREE.MathUtils.degToRad(xDeg);
    this.primaryTiltGroup.rotation.z = THREE.MathUtils.degToRad(zDeg);
  }

  /**
   * Sets independent inclination for the secondary orbital structure (degrees).
   * @param {number} xDeg
   * @param {number} yDeg
   * @param {number} zDeg
   */
  setSecondaryInclination(xDeg, yDeg, zDeg) {
    this.secondaryTiltGroup.rotation.set(
      THREE.MathUtils.degToRad(xDeg),
      THREE.MathUtils.degToRad(yDeg),
      THREE.MathUtils.degToRad(zDeg)
    );
  }

  /**
   * Updates independent orbital rotations, subtle precession, and runtime materials.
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

    const speedFactor = this.baseRingSpeed * behavior.ringSpeedMultiplier;

    // Independent velocities & axes
    const primaryVel = THREE.MathUtils.degToRad(18) * speedFactor;
    const secondaryVel = THREE.MathUtils.degToRad(-26) * speedFactor;

    this.primarySpinGroup.rotation.y += primaryVel * dt;
    this.primaryHighlights.rotation.y += primaryVel * 0.45 * dt;

    this.secondarySpinGroup.rotation.y += secondaryVel * dt;
    this.secondaryHighlights.rotation.y += secondaryVel * 0.65 * dt;

    // Gentle orbital precession so the rings feel dynamically balanced in space
    this.primaryTiltGroup.rotation.x =
      THREE.MathUtils.degToRad(6.5) + Math.sin(elapsed * 0.28) * 0.035;
    this.secondaryTiltGroup.rotation.x =
      THREE.MathUtils.degToRad(18) + Math.cos(elapsed * 0.21) * 0.045;

    // Outer broken telemetry arcs counter-rotate slowly
    this.outerArcGroupA.rotation.y += THREE.MathUtils.degToRad(9.5) * speedFactor * dt;
    this.outerArcGroupB.rotation.y -= THREE.MathUtils.degToRad(12.0) * speedFactor * dt;

    // Update materials
    const opacityFactor = THREE.MathUtils.clamp(1.0 - transparency * 0.65, 0.16, 1.0);
    const effectiveGlow = glow * behavior.glowMultiplier * intensity * pulseFactor;

    this.primaryGlassMat.color.copy(primary);
    this.primaryGlassMat.emissive.copy(secondary).lerp(primary, 0.45);
    this.primaryGlassMat.emissiveIntensity = 0.28 + effectiveGlow * 0.42;
    this.primaryGlassMat.opacity = 0.34 * opacityFactor;

    this.primaryTelemetryMat.color.copy(primary);
    this.primaryTelemetryMat.emissive.copy(primary);
    this.primaryTelemetryMat.emissiveIntensity = 0.8 + effectiveGlow * 1.1;
    this.primaryTelemetryMat.opacity = 0.86 * opacityFactor;

    this.primaryHighlightMat.color.copy(primary).lerp(new THREE.Color('#FFFFFF'), 0.58);
    this.primaryHighlightMat.opacity = THREE.MathUtils.clamp(0.55 + effectiveGlow * 0.38, 0.2, 1.0) * opacityFactor;

    this.primaryRailMat.color.copy(primary).lerp(new THREE.Color('#FFFFFF'), 0.28);
    this.primaryRailMat.opacity = 0.5 * opacityFactor;

    this.secondaryGlassMat.color.copy(primary);
    this.secondaryGlassMat.emissive.copy(secondary).lerp(primary, 0.6);
    this.secondaryGlassMat.emissiveIntensity = 0.32 + effectiveGlow * 0.48;
    this.secondaryGlassMat.opacity = 0.36 * opacityFactor;

    this.secondaryTelemetryMat.color.copy(primary).lerp(new THREE.Color('#FFFFFF'), 0.15);
    this.secondaryTelemetryMat.emissive.copy(this.secondaryTelemetryMat.color);
    this.secondaryTelemetryMat.emissiveIntensity = 0.85 + effectiveGlow * 1.25;
    this.secondaryTelemetryMat.opacity = 0.8 * opacityFactor;

    this.outerArcMat.color.copy(primary);
    this.outerArcMat.opacity = THREE.MathUtils.clamp(0.28 + effectiveGlow * 0.25, 0.1, 0.72) * opacityFactor;
  }
}
