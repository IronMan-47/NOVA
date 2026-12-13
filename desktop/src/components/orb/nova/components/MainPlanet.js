import * as THREE from 'three';
import { createSeededRandom } from '../ProceduralTextures.js';

const CORE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vViewDir;

  void main() {
    vLocalPos = position;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uTurbulence;
  uniform float uGlow;
  uniform float uOpacity;
  uniform vec3 uPrimaryColor;
  uniform vec3 uSecondaryColor;

  varying vec3 vNormal;
  varying vec3 vLocalPos;
  varying vec3 vViewDir;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
        mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x),
        f.y
      ),
      mix(
        mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
        mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.03 + vec3(1.7, 9.2, 4.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewDir);
    float fresnel = pow(1.0 - abs(dot(n, v)), 2.2);

    vec3 p = normalize(vLocalPos) * (2.6 + uTurbulence * 1.4);
    float t = uTime * (0.35 + uTurbulence * 0.55);

    float q = fbm3(p + vec3(t * 0.4, -t * 0.25, t * 0.3));
    float r = fbm3(p * 1.4 + vec3(q * 2.1) - vec3(0.0, t * 0.5, 0.0));
    float filament = pow(1.0 - abs(r * 2.0 - 1.0), 5.0);

    vec3 col = mix(uSecondaryColor, uPrimaryColor, clamp(r * 1.05 + fresnel * 0.6, 0.0, 1.0));
    col += uPrimaryColor * filament * (0.9 + uTurbulence * 0.75);

    float energyAlpha = clamp((0.05 + filament * 0.55 + fresnel * 0.42) * uOpacity, 0.0, 0.85);
    gl_FragColor = vec4(col * (0.42 + uGlow * 0.58), energyAlpha);
  }
`;

const ENVELOPE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uTurbulence;
  uniform float uGlow;
  uniform float uOpacity;
  uniform vec3 uPrimaryColor;
  uniform vec3 uSecondaryColor;

  varying vec3 vNormal;
  varying vec3 vLocalPos;
  varying vec3 vViewDir;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewDir);
    float ndotv = abs(dot(n, v));
    float rim = pow(1.0 - ndotv, 2.8);
    float innerRim = pow(1.0 - ndotv, 1.4) * 0.16;

    // Subtle organic wave sweeping across the holographic envelope
    float wave = sin(vLocalPos.y * 8.0 - uTime * 1.6 + sin(vLocalPos.x * 5.0) * 1.5) * 0.5 + 0.5;
    float shimmer = mix(0.78, 1.18, wave * (0.4 + uTurbulence * 0.6));

    vec3 col = mix(uSecondaryColor, uPrimaryColor, clamp(rim * 1.2 + 0.3, 0.0, 1.0));
    float alpha = clamp((rim * 0.85 + innerRim) * shimmer * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * (0.65 + uGlow * 0.95), alpha);
  }
`;

/**
 * Builds an organic 3D neural pathway web + synaptic node points inside the planet.
 */
function buildInnerNeuralWeb(radius, rng) {
  const nodes = [];
  const nodeCount = 95;
  for (let i = 0; i < nodeCount; i++) {
    // Organic non-uniform distribution using radial bias
    const u = rng();
    const v = rng();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = radius * (0.36 + Math.pow(rng(), 0.7) * 0.48);

    nodes.push(
      new THREE.Vector3(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(theta)
      )
    );
  }

  const linePositions = [];
  const maxDist = radius * 0.42;

  for (let i = 0; i < nodes.length; i++) {
    let connections = 0;
    for (let j = i + 1; j < nodes.length; j++) {
      const dist = nodes[i].distanceTo(nodes[j]);
      if (dist < maxDist && connections < 4 && rng() < 0.65) {
        // Curved organic 3-segment neural filament
        const mid = nodes[i].clone().add(nodes[j]).multiplyScalar(0.5);
        const jitter = new THREE.Vector3(
          (rng() - 0.5) * radius * 0.09,
          (rng() - 0.5) * radius * 0.09,
          (rng() - 0.5) * radius * 0.09
        );
        mid.add(jitter);

        linePositions.push(nodes[i].x, nodes[i].y, nodes[i].z);
        linePositions.push(mid.x, mid.y, mid.z);
        linePositions.push(mid.x, mid.y, mid.z);
        linePositions.push(nodes[j].x, nodes[j].y, nodes[j].z);
        connections++;
      }
    }
  }

  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));

  const pointPositions = new Float32Array(nodes.length * 3);
  nodes.forEach((n, idx) => {
    pointPositions[idx * 3] = n.x;
    pointPositions[idx * 3 + 1] = n.y;
    pointPositions[idx * 3 + 2] = n.z;
  });
  const pointGeom = new THREE.BufferGeometry();
  pointGeom.setAttribute('position', new THREE.BufferAttribute(pointPositions, 3));

  return { lineGeom, pointGeom };
}

/**
 * Builds true 3D raised circuit traces and curved holographic data arcs around the planetary shell.
 */
function buildSurfaceCircuitArcs(radius, rng) {
  const positions = [];
  const arcCount = 72;

  for (let i = 0; i < arcCount; i++) {
    const lat = (rng() - 0.5) * Math.PI * 0.88;
    const lonStart = rng() * Math.PI * 2;
    const span = (0.14 + rng() * 0.42) * (rng() < 0.5 ? 1 : -1);
    const r = radius * (0.955 + rng() * 0.075);
    const steps = 10;

    // Subtle plane tilt for organic non-grid appearance
    const tiltX = (rng() - 0.5) * 0.35;
    const tiltZ = (rng() - 0.5) * 0.35;
    const rot = new THREE.Euler(tiltX, 0, tiltZ);

    let prev = null;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const lon = lonStart + span * t;
      // Occasional micro-stepped circuit jog
      const latOffset = s > 3 && s < 7 && rng() < 0.15 ? (rng() - 0.5) * 0.06 : 0;
      const phi = lat + latOffset;
      const pt = new THREE.Vector3(
        r * Math.cos(phi) * Math.cos(lon),
        r * Math.sin(phi),
        r * Math.cos(phi) * Math.sin(lon)
      ).applyEuler(rot);

      if (prev) {
        positions.push(prev.x, prev.y, prev.z, pt.x, pt.y, pt.z);
      }
      prev = pt;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

/**
 * Builds swirling volumetric digital mist & fine luminous particle field.
 */
function buildMistParticles(radius, count, rng) {
  const positions = new Float32Array(count * 3);
  const metadata = [];

  for (let i = 0; i < count; i++) {
    const isOuter = i > count * 0.6;
    const r = isOuter
      ? radius * (0.98 + rng() * 0.16)
      : radius * (0.38 + rng() * 0.54);
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);

    const x = r * Math.sin(phi) * Math.cos(theta);
    const y = r * Math.cos(phi);
    const z = r * Math.sin(phi) * Math.sin(theta);

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    metadata.push({
      radius: r,
      theta,
      phi,
      speed: (0.12 + rng() * 0.34) * (rng() < 0.25 ? -1 : 1),
      bobAmp: 0.015 + rng() * 0.03,
      bobPhase: rng() * Math.PI * 2,
    });
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return { geom, metadata };
}

/**
 * MainPlanet component — NOVA's living holographic planetary core.
 * Supports axial tilt, configurable spin velocity, state-based turbulence,
 * and smooth runtime colour/glow/transparency updates.
 */
export class MainPlanet {
  /**
   * @param {Object} params
   * @param {number} params.radius
   * @param {number} params.axialTiltDeg
   * @param {number} params.rotationSpeed
   * @param {THREE.Texture} params.holoTexture
   * @param {THREE.Texture} params.glowTexture
   */
  constructor({ radius, axialTiltDeg, rotationSpeed, holoTexture, glowTexture }) {
    this.radius = radius;
    this.baseRotationSpeed = rotationSpeed;
    this.axialTiltDeg = axialTiltDeg;

    const rng = createSeededRandom(44019);

    this.group = new THREE.Group();
    this.group.name = 'MainPlanet';

    // Axial tilt wrapper
    this.tiltGroup = new THREE.Group();
    this.tiltGroup.name = 'PlanetAxialTilt';
    this.setAxialTilt(axialTiltDeg);
    this.group.add(this.tiltGroup);

    // Continuously spinning planetary body
    this.spinGroup = new THREE.Group();
    this.spinGroup.name = 'PlanetSpinGroup';
    this.tiltGroup.add(this.spinGroup);

    // 1. Inner Turbulent Plasma Core
    this.coreUniforms = {
      uTime: { value: 0 },
      uTurbulence: { value: 0.45 },
      uGlow: { value: 0.9 },
      uOpacity: { value: 0.85 },
      uPrimaryColor: { value: new THREE.Color('#00D9FF') },
      uSecondaryColor: { value: new THREE.Color('#0055FF') },
    };

    this.innerCoreMat = new THREE.ShaderMaterial({
      uniforms: this.coreUniforms,
      vertexShader: CORE_VERTEX_SHADER,
      fragmentShader: CORE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    });
    this.innerCoreMat.userData.exportFallback = {
      type: 'standard',
      opacity: 0.72,
      emissiveIntensity: 1.6,
    };

    const innerCoreGeom = new THREE.SphereGeometry(radius * 0.44, 48, 48);
    this.innerCoreMesh = new THREE.Mesh(innerCoreGeom, this.innerCoreMat);
    this.innerCoreMesh.name = 'InnerEnergyCore';
    this.spinGroup.add(this.innerCoreMesh);

    // Subtle solid micro-singularity heart at the dead center (seen in Image 1)
    this.coreSeedMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#E0FAFF'),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
    });
    this.coreSeedMesh = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.035, 16, 16), this.coreSeedMat);
    this.coreSeedMesh.name = 'CoreSingularitySeed';
    this.spinGroup.add(this.coreSeedMesh);

    // 2. Inner 3D Neural Filament Web & Synaptic Nodes
    const { lineGeom, pointGeom } = buildInnerNeuralWeb(radius, rng);
    this.neuralLineMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#00D9FF'),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.neuralLines = new THREE.LineSegments(lineGeom, this.neuralLineMat);
    this.neuralLines.name = 'InnerNeuralWeb';
    this.spinGroup.add(this.neuralLines);

    this.neuralNodeMat = new THREE.PointsMaterial({
      color: new THREE.Color('#FFFFFF'),
      map: glowTexture,
      size: radius * 0.055,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.neuralNodes = new THREE.Points(pointGeom, this.neuralNodeMat);
    this.neuralNodes.name = 'NeuralSynapseNodes';
    this.spinGroup.add(this.neuralNodes);

    // 3. Mid Counter-Drifting Holographic Layer
    this.midHoloMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#00D9FF'),
      emissive: new THREE.Color('#00D9FF'),
      emissiveIntensity: 1.1,
      map: holoTexture,
      emissiveMap: holoTexture,
      alphaMap: holoTexture,
      transparent: true,
      opacity: 0.42,
      roughness: 0.25,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.midHoloMesh = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.72, 48, 36), this.midHoloMat);
    this.midHoloMesh.name = 'MidHolographicLayer';
    this.spinGroup.add(this.midHoloMesh);

    // 4. Outer Holographic Planetary Shell (Textured Neural/Circuit Surface)
    this.outerHoloMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#00D9FF'),
      emissive: new THREE.Color('#00D9FF'),
      emissiveIntensity: 1.35,
      map: holoTexture,
      emissiveMap: holoTexture,
      alphaMap: holoTexture,
      transparent: true,
      opacity: 0.68,
      roughness: 0.18,
      metalness: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.outerHoloMesh = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.96, 64, 48), this.outerHoloMat);
    this.outerHoloMesh.name = 'PlanetaryHoloShell';
    this.spinGroup.add(this.outerHoloMesh);

    // 5. Outer Fresnel Glass Envelope (Crisp glowing edge silhouette)
    this.envelopeUniforms = {
      uTime: { value: 0 },
      uTurbulence: { value: 0.45 },
      uGlow: { value: 0.9 },
      uOpacity: { value: 0.6 },
      uPrimaryColor: { value: new THREE.Color('#00D9FF') },
      uSecondaryColor: { value: new THREE.Color('#0066FF') },
    };
    this.envelopeMat = new THREE.ShaderMaterial({
      uniforms: this.envelopeUniforms,
      vertexShader: CORE_VERTEX_SHADER,
      fragmentShader: ENVELOPE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    });
    this.envelopeMat.userData.exportFallback = {
      type: 'standard',
      opacity: 0.22,
      emissiveIntensity: 0.85,
    };
    this.envelopeMesh = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.995, 56, 40), this.envelopeMat);
    this.envelopeMesh.name = 'PlanetaryFresnelEnvelope';
    this.spinGroup.add(this.envelopeMesh);

    // 6. Raised 3D Surface Circuit Traces & Data Arcs
    const arcGeom = buildSurfaceCircuitArcs(radius, rng);
    this.surfaceArcMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#7CEEFF'),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.surfaceArcs = new THREE.LineSegments(arcGeom, this.surfaceArcMat);
    this.surfaceArcs.name = 'SurfaceCircuitArcs';
    this.spinGroup.add(this.surfaceArcs);

    // 7. Volumetric Digital Mist & Fine Luminous Particles
    const { geom: mistGeom, metadata: mistMeta } = buildMistParticles(radius, 380, rng);
    this.mistMeta = mistMeta;
    this.mistGeom = mistGeom;
    this.mistMat = new THREE.PointsMaterial({
      color: new THREE.Color('#00D9FF'),
      map: glowTexture,
      size: radius * 0.048,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.mistPoints = new THREE.Points(this.mistGeom, this.mistMat);
    this.mistPoints.name = 'DigitalMistField';
    this.spinGroup.add(this.mistPoints);

    this.holoTexture = holoTexture;
  }

  /**
   * Sets the planetary axial tilt in degrees.
   * @param {number} degrees
   */
  setAxialTilt(degrees) {
    this.axialTiltDeg = degrees;
    this.tiltGroup.rotation.z = THREE.MathUtils.degToRad(degrees);
    this.tiltGroup.rotation.x = THREE.MathUtils.degToRad(degrees * 0.22);
  }

  /**
   * Sets the base rotation speed multiplier.
   * @param {number} speed
   */
  setRotationSpeed(speed) {
    this.baseRotationSpeed = speed;
  }

  /**
   * Updates planetary rotation, mist circulation, shaders, and visual parameters.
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

    // 1. Continuous smooth planetary rotation (rad/s: ~30°/s default at speed=1.0)
    const angularVel = THREE.MathUtils.degToRad(28) * this.baseRotationSpeed * behavior.coreSpeedMultiplier;
    this.spinGroup.rotation.y += angularVel * dt;

    // Subtle counter-drift on mid layer for organic internal parallax
    this.midHoloMesh.rotation.y -= angularVel * 0.42 * dt;
    this.midHoloMesh.rotation.x = Math.sin(elapsed * 0.22) * 0.12;
    this.innerCoreMesh.rotation.y += angularVel * 0.35 * dt;

    // Subtle breathing expansion of the holographic field
    const fieldScale = 1.0 + behavior.expansion * Math.sin(elapsed * behavior.pulseSpeed * 0.8) * 0.5 + (pulseFactor - 1.0) * 0.45;
    this.envelopeMesh.scale.setScalar(fieldScale);
    this.innerCoreMesh.scale.setScalar(1.0 + (pulseFactor - 1.0) * 1.1);

    // 2. Circulate volumetric digital mist particles
    const posAttr = this.mistGeom.getAttribute('position');
    const arr = posAttr.array;
    const mistDriftSpeed = (0.4 + behavior.turbulence * 0.65) * Math.max(0.2, Math.abs(this.baseRotationSpeed));
    for (let i = 0; i < this.mistMeta.length; i++) {
      const m = this.mistMeta[i];
      m.theta += m.speed * mistDriftSpeed * dt * 0.45;
      const r = m.radius * (1.0 + Math.sin(elapsed * 1.3 + m.bobPhase) * m.bobAmp);
      const phi = m.phi + Math.cos(elapsed * 0.8 + m.bobPhase) * 0.025;
      arr[i * 3] = r * Math.sin(phi) * Math.cos(m.theta);
      arr[i * 3 + 1] = r * Math.cos(phi);
      arr[i * 3 + 2] = r * Math.sin(phi) * Math.sin(m.theta);
    }
    posAttr.needsUpdate = true;

    // 3. Update colours, glow, transparency, and intensity
    const opacityFactor = THREE.MathUtils.clamp(1.0 - transparency * 0.68, 0.15, 1.0);
    const effectiveGlow = glow * behavior.glowMultiplier * intensity * pulseFactor;

    this.coreUniforms.uTime.value = elapsed;
    this.coreUniforms.uTurbulence.value = behavior.turbulence;
    this.coreUniforms.uGlow.value = effectiveGlow;
    this.coreUniforms.uOpacity.value = opacityFactor * 1.05;
    this.coreUniforms.uPrimaryColor.value.copy(primary);
    this.coreUniforms.uSecondaryColor.value.copy(secondary);

    this.envelopeUniforms.uTime.value = elapsed;
    this.envelopeUniforms.uTurbulence.value = behavior.turbulence;
    this.envelopeUniforms.uGlow.value = effectiveGlow;
    this.envelopeUniforms.uOpacity.value = opacityFactor * 0.85;
    this.envelopeUniforms.uPrimaryColor.value.copy(primary);
    this.envelopeUniforms.uSecondaryColor.value.copy(secondary);

    this.outerHoloMat.color.copy(primary);
    this.outerHoloMat.emissive.copy(primary);
    this.outerHoloMat.emissiveIntensity = 0.75 + effectiveGlow * 1.15;
    this.outerHoloMat.opacity = opacityFactor * 0.72;

    this.midHoloMat.color.copy(secondary).lerp(primary, 0.5);
    this.midHoloMat.emissive.copy(this.midHoloMat.color);
    this.midHoloMat.emissiveIntensity = 0.65 + effectiveGlow * 0.9;
    this.midHoloMat.opacity = opacityFactor * 0.45;

    this.neuralLineMat.color.copy(primary);
    this.neuralLineMat.opacity = THREE.MathUtils.clamp(0.32 + effectiveGlow * 0.32, 0.12, 0.95) * opacityFactor;

    this.neuralNodeMat.color.copy(primary).lerp(new THREE.Color('#FFFFFF'), 0.45);
    this.neuralNodeMat.opacity = THREE.MathUtils.clamp(0.5 + effectiveGlow * 0.4, 0.2, 1.0) * opacityFactor;

    this.surfaceArcMat.color.copy(primary).lerp(new THREE.Color('#FFFFFF'), 0.25);
    this.surfaceArcMat.opacity = THREE.MathUtils.clamp(0.3 + effectiveGlow * 0.35, 0.12, 0.92) * opacityFactor;

    this.mistMat.color.copy(primary).lerp(secondary, 0.25);
    this.mistMat.opacity = THREE.MathUtils.clamp(0.35 + effectiveGlow * 0.3, 0.12, 0.88) * opacityFactor;

    this.coreSeedMat.color.copy(primary).lerp(new THREE.Color('#FFFFFF'), 0.72);
    this.coreSeedMat.opacity = THREE.MathUtils.clamp(0.6 + effectiveGlow * 0.35, 0.2, 1.0);
  }
}
