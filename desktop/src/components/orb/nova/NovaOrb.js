import * as THREE from 'three';
import { AGENT_STATES, DEFAULT_ORB_OPTIONS } from './constants.js';
import { ColorController } from './ColorController.js';
import {
  createGlowSpriteTexture,
  createPlanetaryHoloTexture,
  createRingTelemetryTexture,
} from './ProceduralTextures.js';
import { MainPlanet } from './components/MainPlanet.js';
import { OrbitalRings } from './components/OrbitalRings.js';
import { CelestialFragments } from './components/CelestialFragments.js';
import { exportNovaToGLTF } from './export/NovaExporter.js';

/**
 * NovaOrb — Production-ready, real-time interactive 3D asset for NOVA.
 *
 * Encapsulates an independently animated holographic planetary core,
 * multi-axis orbital rings, broken outer telemetry arcs, and a constellation
 * of independently controlled disoriented celestial fragments.
 */
export class NovaOrb {
  /**
   * @param {Object} [options]
   * @param {number} [options.radius=1.0]
   * @param {string} [options.initialState='LISTENING']
   * @param {string|number|THREE.Color|null} [options.initialColor=null]
   * @param {number} [options.glow=0.9]
   * @param {number} [options.intensity=0.85]
   * @param {number} [options.transparency=0.4]
   * @param {number} [options.rotationSpeed=1.0]
   * @param {number} [options.ringSpeed=1.0]
   * @param {number} [options.fragmentSpeed=1.0]
   * @param {number} [options.axialTiltDeg=23.5]
   * @param {number} [options.fragmentCount=22]
   * @param {number} [options.colorTransitionSpeed=4.5]
   */
  constructor(options = {}) {
    const cfg = { ...DEFAULT_ORB_OPTIONS, ...options };
    this.options = cfg;

    this.root = new THREE.Group();
    this.root.name = 'NOVA_Orb_Root';
    /** Convenience alias for Three.js scene integration */
    this.object3D = this.root;

    this._glow = cfg.glow;
    this._intensity = cfg.intensity;
    this._transparency = cfg.transparency;
    this._paused = false;
    this._elapsed = 0;

    // Shared procedural textures
    this._textures = {
      holo: createPlanetaryHoloTexture(),
      ring: createRingTelemetryTexture(),
      glow: createGlowSpriteTexture(),
    };

    // Central colour & state transition controller
    this.colorController = new ColorController({
      initialState: cfg.initialState,
      initialColor: cfg.initialColor,
      transitionSpeed: cfg.colorTransitionSpeed,
    });

    // 1. Main Planet (rotates on its own configurable tilted axis)
    this.mainPlanet = new MainPlanet({
      radius: cfg.radius,
      axialTiltDeg: cfg.axialTiltDeg,
      rotationSpeed: cfg.rotationSpeed,
      holoTexture: this._textures.holo,
      glowTexture: this._textures.glow,
    });
    this.root.add(this.mainPlanet.group);

    // 2. Independent Primary & Secondary Orbital Rings + Outer Telemetry Arcs
    this.orbitalRings = new OrbitalRings({
      radius: cfg.radius,
      ringSpeed: cfg.ringSpeed,
      ringTelemetryTexture: this._textures.ring,
    });
    this.root.add(this.orbitalRings.group);

    // 3. Disoriented Celestial Fragments (every fragment has independent motion)
    this.celestialFragments = new CelestialFragments({
      radius: cfg.radius,
      count: cfg.fragmentCount,
      fragmentSpeed: cfg.fragmentSpeed,
      axialTiltDeg: cfg.axialTiltDeg,
      glowTexture: this._textures.glow,
    });
    this.root.add(this.celestialFragments.group);

    // Perform an initial zero-dt update so materials & fragment positions start valid
    this.update(0.016);
  }

  /**
   * Transitions NOVA to an operational agent state:
   * 'LISTENING' | 'PROCESSING' | 'THINKING' | 'ACTING' | 'ERROR' | 'IDLE'
   * @param {string} state
   * @param {{ preserveCustomColor?: boolean }} [options]
   */
  setState(state, options = {}) {
    this.colorController.setState(state, options);
    return this;
  }

  /** Alias for setState() */
  setAgentState(state, options = {}) {
    return this.setState(state, options);
  }

  /**
   * Smoothly transitions the entire orb ecosystem to a custom colour (HEX, RGB, number, or THREE.Color).
   * @param {string|number|THREE.Color} color
   * @param {string|number|THREE.Color|null} [secondaryColor=null]
   */
  setColor(color, secondaryColor = null) {
    this.colorController.setColor(color, secondaryColor);
    return this;
  }

  /** Alias for setColor() */
  setOrbColor(color, secondaryColor = null) {
    return this.setColor(color, secondaryColor);
  }

  /**
   * Overrides or customises the palette/behaviour for a given agent state.
   * @param {string} state
   * @param {Object} partialConfig
   */
  configureState(state, partialConfig) {
    this.colorController.configureState(state, partialConfig);
    return this;
  }

  /**
   * Sets glow intensity multiplier (recommended range: 0.0 - 1.6, default 0.9).
   * @param {number} value
   */
  setGlow(value) {
    this._glow = THREE.MathUtils.clamp(Number(value) || 0, 0, 2.5);
    return this;
  }

  /**
   * Sets overall luminous intensity multiplier (0.0 - 1.5, default 0.85).
   * @param {number} value
   */
  setIntensity(value) {
    this._intensity = THREE.MathUtils.clamp(Number(value) || 0, 0.05, 2.0);
    return this;
  }

  /**
   * Sets planetary core rotation speed multiplier (default 1.0).
   * @param {number} speed
   */
  setRotationSpeed(speed) {
    this.mainPlanet.setRotationSpeed(Number(speed) || 0);
    return this;
  }

  /**
   * Sets orbital rings angular speed multiplier (default 1.0).
   * @param {number} speed
   */
  setRingSpeed(speed) {
    this.orbitalRings.setRingSpeed(Number(speed) || 0);
    return this;
  }

  /**
   * Sets celestial fragments orbital speed multiplier (default 1.0).
   * @param {number} speed
   */
  setFragmentSpeed(speed) {
    this.celestialFragments.setFragmentSpeed(Number(speed) || 0);
    return this;
  }

  /**
   * Sets planetary axial tilt in degrees (default 23.5).
   * @param {number} degrees
   */
  setAxialTilt(degrees) {
    this.mainPlanet.setAxialTilt(Number(degrees) || 0);
    return this;
  }

  /**
   * Sets holographic transparency level (0.0 = opaque/dense, 1.0 = gossamer/translucent).
   * @param {number} value
   */
  setTransparency(value) {
    this._transparency = THREE.MathUtils.clamp(Number(value) || 0, 0, 0.95);
    return this;
  }

  /**
   * Pauses planetary, orbital, and fragment animation.
   */
  pause() {
    this._paused = true;
    return this;
  }

  /**
   * Resumes animation.
   */
  resume() {
    this._paused = false;
    return this;
  }

  /**
   * Returns whether animation is currently paused.
   * @returns {boolean}
   */
  isPaused() {
    return this._paused;
  }

  /**
   * Returns current agent state name.
   * @returns {string}
   */
  getState() {
    return this.colorController.currentState;
  }

  /**
   * Returns current target colour hex string.
   * @returns {string}
   */
  getColor() {
    return this.colorController.getTargetHex();
  }

  /**
   * Returns individual fragment motion controllers for fine-grained per-fragment customization.
   */
  getFragmentControllers() {
    return this.celestialFragments.getFragmentControllers();
  }

  /**
   * Returns direct references to all independent 3D sub-assemblies.
   */
  getComponents() {
    return {
      root: this.root,
      mainPlanet: this.mainPlanet,
      orbitalRings: this.orbitalRings,
      celestialFragments: this.celestialFragments,
    };
  }

  /**
   * Advances NOVA's real-time simulation and visual interpolation by deltaTime seconds.
   * Call once per animation frame.
   * @param {number} deltaTime Seconds since last frame.
   */
  update(deltaTime) {
    const dt = Math.min(0.05, Math.max(0, deltaTime || 0));
    const simDt = this._paused ? 0 : dt;
    this._elapsed += simDt;

    // Colour transitions still run smoothly even when motion is paused!
    const colorUpdate = this.colorController.update(dt, this._elapsed);

    const visualState = {
      ...colorUpdate,
      glow: this._glow,
      intensity: this._intensity,
      transparency: this._transparency,
    };

    this.mainPlanet.update(simDt, this._elapsed, visualState);
    this.orbitalRings.update(simDt, this._elapsed, visualState);
    this.celestialFragments.update(simDt, this._elapsed, visualState);
  }

  /**
   * Exports the NOVA 3D asset (planet, rings, and all fragments) as a binary GLB ArrayBuffer.
   * @param {{ includeAnimations?: boolean }} [options]
   * @returns {Promise<ArrayBuffer>}
   */
  async exportGLB(options = {}) {
    return exportNovaToGLTF(this.root, this.colorController.currentPrimary, {
      binary: true,
      includeAnimations: options.includeAnimations ?? true,
      fragmentControllers: this.getFragmentControllers(),
    });
  }

  /**
   * Disposes all GPU geometries, materials, and procedural textures.
   */
  dispose() {
    this.root.traverse((obj) => {
      if (obj.geometry) {
        obj.geometry.dispose();
      }
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
    Object.values(this._textures).forEach((tex) => tex.dispose());
  }
}

export { AGENT_STATES };
