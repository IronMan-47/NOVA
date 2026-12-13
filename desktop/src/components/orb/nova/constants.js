/**
 * Agent operational states supported by NOVA.
 * @readonly
 * @enum {string}
 */
export const AGENT_STATES = Object.freeze({
  LISTENING: 'LISTENING',
  PROCESSING: 'PROCESSING',
  THINKING: 'THINKING',
  ACTING: 'ACTING',
  ERROR: 'ERROR',
  IDLE: 'IDLE',
});

/**
 * Default visual and behavioural profile for each NOVA agent state.
 * Colours and parameters are fully overridable at runtime.
 */
export const DEFAULT_STATE_CONFIGS = {
  [AGENT_STATES.LISTENING]: {
    label: 'Listening',
    color: '#00D9FF',
    secondaryColor: '#0077FF',
    glowMultiplier: 1.0,
    coreSpeedMultiplier: 1.0,
    ringSpeedMultiplier: 1.05,
    fragmentSpeedMultiplier: 1.0,
    turbulence: 0.45,
    pulseSpeed: 2.2,
    pulseAmplitude: 0.032,
    expansion: 0.035,
  },
  [AGENT_STATES.PROCESSING]: {
    label: 'Processing',
    color: '#FFB020',
    secondaryColor: '#FF6B00',
    glowMultiplier: 1.15,
    coreSpeedMultiplier: 1.45,
    ringSpeedMultiplier: 1.75,
    fragmentSpeedMultiplier: 1.55,
    turbulence: 0.72,
    pulseSpeed: 3.4,
    pulseAmplitude: 0.025,
    expansion: 0.015,
  },
  [AGENT_STATES.THINKING]: {
    label: 'Thinking',
    color: '#A855F7',
    secondaryColor: '#6366F1',
    glowMultiplier: 1.1,
    coreSpeedMultiplier: 1.15,
    ringSpeedMultiplier: 1.25,
    fragmentSpeedMultiplier: 1.18,
    turbulence: 1.0,
    pulseSpeed: 1.75,
    pulseAmplitude: 0.028,
    expansion: 0.02,
  },
  [AGENT_STATES.ACTING]: {
    label: 'Acting',
    color: '#10E88A',
    secondaryColor: '#00B8D4',
    glowMultiplier: 1.32,
    coreSpeedMultiplier: 1.65,
    ringSpeedMultiplier: 1.9,
    fragmentSpeedMultiplier: 1.7,
    turbulence: 0.8,
    pulseSpeed: 4.1,
    pulseAmplitude: 0.038,
    expansion: 0.045,
  },
  [AGENT_STATES.ERROR]: {
    label: 'Error',
    color: '#FF3B4E',
    secondaryColor: '#FF7A00',
    glowMultiplier: 1.35,
    coreSpeedMultiplier: 0.75,
    ringSpeedMultiplier: 1.3,
    fragmentSpeedMultiplier: 1.35,
    turbulence: 0.95,
    pulseSpeed: 6.5,
    pulseAmplitude: 0.055,
    expansion: 0.025,
  },
  [AGENT_STATES.IDLE]: {
    label: 'Idle',
    color: '#4F8CFF',
    secondaryColor: '#1E40AF',
    glowMultiplier: 0.78,
    coreSpeedMultiplier: 0.55,
    ringSpeedMultiplier: 0.5,
    fragmentSpeedMultiplier: 0.55,
    turbulence: 0.25,
    pulseSpeed: 1.1,
    pulseAmplitude: 0.015,
    expansion: 0.0,
  },
};

/**
 * Default physical & animation configuration for NovaOrb.
 */
export const DEFAULT_ORB_OPTIONS = {
  radius: 1.0,
  initialState: AGENT_STATES.LISTENING,
  initialColor: null,
  glow: 0.9,
  intensity: 0.85,
  transparency: 0.4,
  rotationSpeed: 1.0,
  ringSpeed: 1.0,
  fragmentSpeed: 1.0,
  axialTiltDeg: 23.5,
  fragmentCount: 22,
  colorTransitionSpeed: 4.5,
};
