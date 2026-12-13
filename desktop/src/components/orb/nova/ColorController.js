import * as THREE from 'three';
import { AGENT_STATES, DEFAULT_STATE_CONFIGS } from './constants.js';

/**
 * Parses a colour input (hex string, CSS rgb string, number, or THREE.Color) into a THREE.Color.
 * @param {string|number|THREE.Color} input
 * @returns {THREE.Color}
 */
export function parseColor(input) {
  if (input instanceof THREE.Color) {
    return input.clone();
  }
  return new THREE.Color(input);
}

/**
 * Derives a harmonised deeper accent colour from a primary colour by shifting HSL.
 * @param {THREE.Color} primary
 * @returns {THREE.Color}
 */
function deriveSecondaryColor(primary) {
  const hsl = { h: 0, s: 0, l: 0 };
  primary.getHSL(hsl);
  const shiftedHue = (hsl.h + 0.065) % 1.0;
  const shiftedSat = Math.min(1.0, hsl.s * 1.05);
  const shiftedLight = Math.max(0.18, hsl.l * 0.62);
  return new THREE.Color().setHSL(shiftedHue, shiftedSat, shiftedLight);
}

/**
 * Central colour and state transition controller for NOVA.
 * Smoothly interpolates primary/secondary emissive colours, glow, turbulence,
 * and behavioural multipliers without ever rebuilding geometry or materials.
 */
export class ColorController {
  /**
   * @param {Object} [options]
   * @param {string} [options.initialState='LISTENING']
   * @param {string|number|THREE.Color|null} [options.initialColor=null]
   * @param {number} [options.transitionSpeed=4.5]
   */
  constructor(options = {}) {
    /** @type {Record<string, any>} */
    this.stateConfigs = {};
    for (const [key, cfg] of Object.entries(DEFAULT_STATE_CONFIGS)) {
      this.stateConfigs[key] = { ...cfg };
    }

    this.transitionSpeed = options.transitionSpeed ?? 4.5;
    this.currentState = AGENT_STATES.LISTENING;
    this.isCustomColorLocked = false;

    const initState = options.initialState && this.stateConfigs[options.initialState]
      ? options.initialState
      : AGENT_STATES.LISTENING;
    this.currentState = initState;

    const baseCfg = this.stateConfigs[initState];
    const startPrimary = options.initialColor ? parseColor(options.initialColor) : parseColor(baseCfg.color);
    const startSecondary = options.initialColor
      ? deriveSecondaryColor(startPrimary)
      : parseColor(baseCfg.secondaryColor);

    if (options.initialColor) {
      this.isCustomColorLocked = true;
    }

    this.currentPrimary = startPrimary.clone();
    this.targetPrimary = startPrimary.clone();

    this.currentSecondary = startSecondary.clone();
    this.targetSecondary = startSecondary.clone();

    // Smoothly interpolated scalar parameters
    this.currentBehavior = {
      glowMultiplier: baseCfg.glowMultiplier,
      coreSpeedMultiplier: baseCfg.coreSpeedMultiplier,
      ringSpeedMultiplier: baseCfg.ringSpeedMultiplier,
      fragmentSpeedMultiplier: baseCfg.fragmentSpeedMultiplier,
      turbulence: baseCfg.turbulence,
      pulseSpeed: baseCfg.pulseSpeed,
      pulseAmplitude: baseCfg.pulseAmplitude,
      expansion: baseCfg.expansion,
    };

    this.targetBehavior = { ...this.currentBehavior };

    // Transient warning pulse envelope triggered when entering ERROR state
    this.errorPulseTimer = 0;
    this.errorPulseDuration = 1.6;
  }

  /**
   * Allows overriding default configuration for any agent state at runtime.
   * @param {string} state
   * @param {Object} partialConfig
   */
  configureState(state, partialConfig) {
    const key = String(state).toUpperCase();
    if (!this.stateConfigs[key]) {
      this.stateConfigs[key] = { ...this.stateConfigs[AGENT_STATES.IDLE] };
    }
    Object.assign(this.stateConfigs[key], partialConfig);
    if (this.currentState === key && !this.isCustomColorLocked) {
      this.setState(key);
    }
  }

  /**
   * Transitions NOVA to one of the named agent states.
   * Clears any temporary custom colour lock unless preserveCustomColor is true.
   * @param {string} state
   * @param {{ preserveCustomColor?: boolean }} [options]
   */
  setState(state, options = {}) {
    const key = String(state).toUpperCase();
    const cfg = this.stateConfigs[key];
    if (!cfg) {
      throw new Error(`Unknown NOVA agent state "${state}". Expected one of: ${Object.keys(this.stateConfigs).join(', ')}`);
    }

    this.currentState = key;
    if (!options.preserveCustomColor) {
      this.isCustomColorLocked = false;
      this.targetPrimary.copy(parseColor(cfg.color));
      this.targetSecondary.copy(parseColor(cfg.secondaryColor));
    }

    this.targetBehavior = {
      glowMultiplier: cfg.glowMultiplier,
      coreSpeedMultiplier: cfg.coreSpeedMultiplier,
      ringSpeedMultiplier: cfg.ringSpeedMultiplier,
      fragmentSpeedMultiplier: cfg.fragmentSpeedMultiplier,
      turbulence: cfg.turbulence,
      pulseSpeed: cfg.pulseSpeed,
      pulseAmplitude: cfg.pulseAmplitude,
      expansion: cfg.expansion,
    };

    if (key === AGENT_STATES.ERROR) {
      this.errorPulseTimer = this.errorPulseDuration;
    }
  }

  /**
   * Sets a custom colour at runtime (HEX, RGB string, number, or THREE.Color).
   * @param {string|number|THREE.Color} colorInput
   * @param {string|number|THREE.Color|null} [secondaryInput=null]
   */
  setColor(colorInput, secondaryInput = null) {
    const primary = parseColor(colorInput);
    const secondary = secondaryInput ? parseColor(secondaryInput) : deriveSecondaryColor(primary);
    this.targetPrimary.copy(primary);
    this.targetSecondary.copy(secondary);
    this.isCustomColorLocked = true;
  }

  /**
   * Returns the current hex colour string of the target primary colour.
   * @returns {string}
   */
  getTargetHex() {
    return `#${this.targetPrimary.getHexString().toUpperCase()}`;
  }

  /**
   * Advances colour & behaviour interpolation by dt seconds.
   * @param {number} dt
   * @param {number} elapsed
   */
  update(dt, elapsed) {
    const alpha = 1 - Math.exp(-this.transitionSpeed * dt);

    this.currentPrimary.lerp(this.targetPrimary, alpha);
    this.currentSecondary.lerp(this.targetSecondary, alpha);

    for (const key of Object.keys(this.currentBehavior)) {
      this.currentBehavior[key] += (this.targetBehavior[key] - this.currentBehavior[key]) * alpha;
    }

    let warningSpike = 0;
    if (this.errorPulseTimer > 0) {
      this.errorPulseTimer = Math.max(0, this.errorPulseTimer - dt);
      const norm = this.errorPulseTimer / this.errorPulseDuration;
      // Double-beat alert pulse that decays smoothly
      warningSpike = Math.pow(Math.sin(norm * Math.PI * 3.0), 2) * norm * 0.45;
    }

    const pulseWave = Math.sin(elapsed * this.currentBehavior.pulseSpeed) * 0.5 + 0.5;
    const pulseFactor = 1.0 + (pulseWave - 0.5) * 2.0 * this.currentBehavior.pulseAmplitude + warningSpike;

    return {
      primary: this.currentPrimary,
      secondary: this.currentSecondary,
      behavior: this.currentBehavior,
      pulseWave,
      pulseFactor,
      warningSpike,
    };
  }
}
