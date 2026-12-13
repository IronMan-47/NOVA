import type * as THREE from 'three';

export type NovaOrbAgentState =
  | 'LISTENING'
  | 'PROCESSING'
  | 'THINKING'
  | 'ACTING'
  | 'ERROR'
  | 'IDLE';

export interface NovaOrbStateConfig {
  primaryColor: string;
  secondaryColor: string;
  rotationSpeed: number;
  ringSpeed: number;
  fragmentSpeed: number;
  glow: number;
  intensity: number;
  pulseFrequency: number;
  pulseAmplitude: number;
  turbulence: number;
}

export interface NovaOrbOptions {
  radius?: number;
  initialState?: NovaOrbAgentState;
  initialColor?: string | null;
  glow?: number;
  intensity?: number;
  transparency?: number;
  rotationSpeed?: number;
  ringSpeed?: number;
  fragmentSpeed?: number;
  axialTiltDeg?: number;
  fragmentCount?: number;
  colorTransitionSpeed?: number;
}

export declare const AGENT_STATES: {
  readonly LISTENING: 'LISTENING';
  readonly PROCESSING: 'PROCESSING';
  readonly THINKING: 'THINKING';
  readonly ACTING: 'ACTING';
  readonly ERROR: 'ERROR';
  readonly IDLE: 'IDLE';
};

export declare const DEFAULT_STATE_CONFIGS: Record<NovaOrbAgentState, NovaOrbStateConfig>;
export declare const DEFAULT_ORB_OPTIONS: Required<NovaOrbOptions>;

export declare class NovaOrb {
  readonly object3D: THREE.Group;
  readonly colorController: {
    currentPrimary: THREE.Color;
    currentSecondary: THREE.Color;
  };
  constructor(options?: NovaOrbOptions);
  setState(state: NovaOrbAgentState, options?: { preserveCustomColor?: boolean }): boolean;
  setColor(primaryHex: string, secondaryHex?: string): void;
  configureState(state: NovaOrbAgentState, config: Partial<NovaOrbStateConfig>): void;
  setGlow(value: number): this;
  setIntensity(value: number): this;
  setTransparency(value: number): this;
  setRotationSpeed(value: number): this;
  setRingSpeed(value: number): this;
  setFragmentSpeed(value: number): this;
  setAxialTilt(deg: number): this;
  pause(): this;
  resume(): this;
  isPaused(): boolean;
  update(deltaTime: number): void;
  getState(): NovaOrbAgentState;
  getColor(): string;
  getFragmentControllers(): unknown[];
  dispose(): void;
}
