import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { NovaOrb, type NovaOrbAgentState } from './nova/NovaOrb.js';
import {
  acquireNovaGlbInstance,
  reportNovaOrbFallbackActive,
  type GlbLoaderFactory,
  type NovaGlbInstanceHandle,
  type NovaOrbRendererStatus,
} from './novaGlbLoader';
import type { AssistantState } from '../../services/chat/types';
import { useTheme, type CursorReactivityMode } from '../../services/theme/useTheme';
import novaOrbGlbUrl from '../../assets/nova-orb.glb?url';
import './NovaOrb3D.css';

export type OrbSize = 'mini' | 'small' | 'widget' | 'medium' | 'large';
export type CursorReactivity = CursorReactivityMode;
export type OrbExtendedState =
  | AssistantState
  | 'hover'
  | 'planning'
  | 'vision'
  | 'research'
  | 'executing'
  | 'synthesizing'
  | 'tool_processing'
  | 'acting'
  | 'success'
  | 'warning'
  | 'error'
  | 'offline';

export const NOVA_ORB_GLB_ASSET = novaOrbGlbUrl;

export interface NovaOrb3DProps {
  size?: OrbSize | number;
  fillContainer?: boolean;
  state?: OrbExtendedState;
  cursorMode?: CursorReactivity;
  interactive?: boolean;
  onClick?: () => void;
  className?: string;
  /** Optional loader override for deterministic automated testing without changing production GLB flow. */
  loaderFactory?: GlbLoaderFactory;
  /** Optional diagnostic callback receiving renderer lifecycle transitions (`loading_glb`, `glb_rendered`, `fallback_active`, `load_failed`). */
  onRendererStatusChange?: (status: NovaOrbRendererStatus, error?: string) => void;
}

/**
 * Pure deterministic mapping from NOVA backend / UI states into the NOVA 3D state machine.
 */
export function mapAssistantStateToNovaOrbState(state: OrbExtendedState): NovaOrbAgentState {
  switch (state) {
    case 'listening':
      return 'LISTENING';
    case 'transcribing':
    case 'summarizing':
    case 'planning':
    case 'tool_processing':
      return 'PROCESSING';
    case 'thinking':
    case 'vision':
    case 'research':
      return 'THINKING';
    case 'responding':
    case 'speaking':
    case 'executing':
    case 'synthesizing':
    case 'acting':
      return 'ACTING';
    case 'error':
    case 'offline':
    case 'warning':
      return 'ERROR';
    case 'idle':
    case 'hover':
    case 'success':
    default:
      return 'IDLE';
  }
}

export function getNovaOrbStateLabel(state: OrbExtendedState): string {
  switch (state) {
    case 'listening':
      return 'Listening';
    case 'transcribing':
      return 'Processing Speech';
    case 'summarizing':
      return 'Synthesizing Voice';
    case 'planning':
      return 'Planning';
    case 'thinking':
      return 'Thinking';
    case 'vision':
      return 'Analyzing Screen';
    case 'research':
      return 'Researching';
    case 'executing':
    case 'tool_processing':
    case 'acting':
      return 'Executing';
    case 'synthesizing':
    case 'responding':
      return 'Responding';
    case 'speaking':
      return 'Speaking';
    case 'error':
    case 'offline':
      return 'Offline / Error';
    case 'warning':
      return 'Attention';
    case 'idle':
    case 'hover':
    case 'success':
    default:
      return 'Standby';
  }
}

interface GlbStateMotionProfile {
  timeScale: number;
  emissiveMult: number;
  pulseFreq: number;
  pulseAmp: number;
  tintMix: number;
  overrideHex?: string;
}

function getGlbStateMotionProfile(orbState: NovaOrbAgentState): GlbStateMotionProfile {
  switch (orbState) {
    case 'LISTENING':
      return { timeScale: 1.35, emissiveMult: 1.25, pulseFreq: 2.6, pulseAmp: 0.035, tintMix: 0.45 };
    case 'PROCESSING':
      return { timeScale: 1.85, emissiveMult: 1.35, pulseFreq: 3.4, pulseAmp: 0.03, tintMix: 0.5 };
    case 'THINKING':
      return { timeScale: 2.25, emissiveMult: 1.45, pulseFreq: 4.2, pulseAmp: 0.04, tintMix: 0.55 };
    case 'ACTING':
      return { timeScale: 2.6, emissiveMult: 1.6, pulseFreq: 5.0, pulseAmp: 0.045, tintMix: 0.6 };
    case 'ERROR':
      return {
        timeScale: 0.55,
        emissiveMult: 1.5,
        pulseFreq: 6.0,
        pulseAmp: 0.05,
        tintMix: 0.85,
        overrideHex: '#ef4444',
      };
    case 'IDLE':
    default:
      return { timeScale: 1.0, emissiveMult: 1.0, pulseFreq: 1.1, pulseAmp: 0.015, tintMix: 0.35 };
  }
}

function resolveOrbPixelSize(size: OrbSize | number): number {
  if (typeof size === 'number' && Number.isFinite(size)) {
    return Math.max(20, size);
  }
  switch (size) {
    case 'mini':
      return 34;
    case 'small':
      return 92;
    case 'widget':
      return 108;
    case 'large':
      return 320;
    case 'medium':
    default:
      return 184;
  }
}

export const NovaOrb3D: React.FC<NovaOrb3DProps> = ({
  size = 'medium',
  fillContainer = false,
  state = 'idle',
  cursorMode,
  interactive = true,
  onClick,
  className = '',
  loaderFactory,
  onRendererStatusChange,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const glbHandleRef = useRef<NovaGlbInstanceHandle | null>(null);
  const fallbackOrbRef = useRef<NovaOrb | null>(null);

  const [hovered, setHovered] = useState(false);
  const [rendererStatus, setRendererStatus] = useState<NovaOrbRendererStatus>('loading_glb');
  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [svgFallbackActive, setSvgFallbackActive] = useState(false);

  const { theme, cursorMode: savedCursorMode } = useTheme();
  const effectiveCursorMode: CursorReactivity = cursorMode ?? savedCursorMode ?? 'reactive';

  const pixelSize = useMemo(() => resolveOrbPixelSize(size), [size]);
  const orbState = useMemo(() => mapAssistantStateToNovaOrbState(state), [state]);

  const pointerRef = useRef({
    targetX: 0,
    targetY: 0,
    currentX: 0,
    currentY: 0,
    active: false,
  });

  const liveSettingsRef = useRef({
    orbState,
    cursorMode: effectiveCursorMode,
    hovered: false,
    pixelSize,
    primaryColor: theme.primaryColor || '#00d2ff',
    secondaryColor: theme.secondaryColor || '#38bdf8',
  });

  useEffect(() => {
    liveSettingsRef.current = {
      orbState,
      cursorMode: effectiveCursorMode,
      hovered,
      pixelSize,
      primaryColor: theme.primaryColor || '#00d2ff',
      secondaryColor: theme.secondaryColor || '#38bdf8',
    };
  }, [orbState, effectiveCursorMode, hovered, pixelSize, theme.primaryColor, theme.secondaryColor]);

  const updateStatus = (nextStatus: NovaOrbRendererStatus, errMsg?: string) => {
    setRendererStatus(nextStatus);
    if (errMsg) setFallbackReason(errMsg);
    onRendererStatusChange?.(nextStatus, errMsg);
  };

  // Mount WebGLRenderer + load actual supplied `nova-orb.glb` via GLTFLoader
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let glbHandle: NovaGlbInstanceHandle | null = null;
    let proceduralFallbackOrb: NovaOrb | null = null;
    let frameId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let disposed = false;

    const activateProceduralWebGLFallback = (
      scene: THREE.Scene,
      reason: string
    ) => {
      if (disposed || proceduralFallbackOrb) return;
      updateStatus('load_failed', reason);
      reportNovaOrbFallbackActive(reason);
      const current = liveSettingsRef.current;
      proceduralFallbackOrb = new NovaOrb({
        radius: 1.0,
        initialState: current.orbState,
        initialColor: current.primaryColor,
        fragmentCount: current.pixelSize < 48 ? 10 : 22,
        glow: 0.92,
        intensity: 1.0,
      });
      proceduralFallbackOrb.setColor(current.primaryColor, current.secondaryColor);
      fallbackOrbRef.current = proceduralFallbackOrb;
      scene.add(proceduralFallbackOrb.object3D);
      updateStatus('fallback_active', reason);
    };

    try {
      const initialWidth = Math.max(24, container.clientWidth || pixelSize);
      const initialHeight = Math.max(24, container.clientHeight || pixelSize);

      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
        premultipliedAlpha: true,
      });

      const gl = renderer.getContext();
      if (!gl) {
        const msg = 'WebGL context unavailable on this display device.';
        renderer.dispose();
        reportNovaOrbFallbackActive(msg);
        setSvgFallbackActive(true);
        updateStatus('fallback_active', msg);
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(initialWidth, initialHeight, false);
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.domElement.className = 'nova-orb-3d-canvas';

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, initialWidth / initialHeight, 0.1, 100);
      camera.position.set(0, 0.34, 4.35);
      camera.lookAt(0, 0, 0);

      const ambientLight = new THREE.AmbientLight(0x284366, 1.45);
      scene.add(ambientLight);

      const keyLight = new THREE.DirectionalLight(0x9beaff, 2.2);
      keyLight.position.set(4, 5, 6);
      scene.add(keyLight);

      const rimLight = new THREE.PointLight(0x00d2ff, 1.85, 20);
      rimLight.position.set(-4, -2.5, -3);
      scene.add(rimLight);

      const fillLight = new THREE.DirectionalLight(0xffffff, 0.8);
      fillLight.position.set(-3, 2, 4);
      scene.add(fillLight);

      updateStatus('loading_glb');
      setSvgFallbackActive(false);

      acquireNovaGlbInstance(NOVA_ORB_GLB_ASSET, {
        loaderFactory,
        onProgress: (pct) => {
          if (!disposed) setLoadProgress(pct);
        },
      })
        .then((handle) => {
          if (disposed) {
            handle.dispose();
            return;
          }
          glbHandle = handle;
          glbHandleRef.current = handle;
          scene.add(handle.root);
          updateStatus('glb_rendered');
        })
        .catch((err) => {
          const reason = err instanceof Error ? err.message : String(err);
          activateProceduralWebGLFallback(scene, reason);
        });

      const onContextLost = (ev: Event) => {
        ev.preventDefault();
        if (!disposed) {
          const reason = 'WebGL context lost during rendering.';
          reportNovaOrbFallbackActive(reason);
          setSvgFallbackActive(true);
          updateStatus('fallback_active', reason);
        }
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver((entries) => {
          if (!renderer || disposed) return;
          const entry = entries[0];
          const w = Math.max(24, Math.round(entry?.contentRect?.width || pixelSize));
          const h = Math.max(24, Math.round(entry?.contentRect?.height || pixelSize));
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        });
        resizeObserver.observe(container);
      }

      const handleVisibilityChange = () => {
        if (proceduralFallbackOrb) {
          if (document.hidden) proceduralFallbackOrb.pause();
          else proceduralFallbackOrb.resume();
        }
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);

      let lastTime = performance.now();
      let accumulator = 0;
      let elapsed = 0;
      const smoothPrimary = new THREE.Color(liveSettingsRef.current.primaryColor);
      const smoothSecondary = new THREE.Color(liveSettingsRef.current.secondaryColor);
      const targetColor = new THREE.Color();
      const targetSecondary = new THREE.Color();

      const tick = (now: number) => {
        if (disposed || !renderer) return;
        frameId = window.requestAnimationFrame(tick);

        if (document.hidden) {
          lastTime = now;
          return;
        }

        const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const current = liveSettingsRef.current;
        const isIdle = current.orbState === 'IDLE' && !current.hovered && !pointerRef.current.active;
        // Integrated GPU friendly throttling (~28fps when idle, 60fps when active)
        if (isIdle) {
          accumulator += rawDt;
          if (accumulator < 1 / 28) {
            return;
          }
        }
        const dt = isIdle ? Math.min(0.05, accumulator || rawDt) : rawDt;
        accumulator = 0;
        elapsed += dt;

        // Cursor reactivity / magnetic drift
        const ptr = pointerRef.current;
        ptr.currentX += (ptr.targetX - ptr.currentX) * 0.1;
        ptr.currentY += (ptr.targetY - ptr.currentY) * 0.1;

        const activeRoot: THREE.Object3D | null =
          glbHandle?.root || proceduralFallbackOrb?.object3D || null;

        if (activeRoot) {
          if (current.cursorMode === 'off') {
            activeRoot.position.lerp(new THREE.Vector3(0, 0, 0), 0.1);
            activeRoot.rotation.x += (0 - activeRoot.rotation.x) * 0.08;
            activeRoot.rotation.z += (0 - activeRoot.rotation.z) * 0.08;
          } else if (current.cursorMode === 'magnetic') {
            activeRoot.position.x += (ptr.currentX * 0.24 - activeRoot.position.x) * 0.12;
            activeRoot.position.y += (ptr.currentY * 0.24 - activeRoot.position.y) * 0.12;
            activeRoot.rotation.x += (-ptr.currentY * 0.28 - activeRoot.rotation.x) * 0.12;
            activeRoot.rotation.z += (-ptr.currentX * 0.18 - activeRoot.rotation.z) * 0.12;
          } else {
            activeRoot.position.lerp(new THREE.Vector3(0, 0, 0), 0.1);
            activeRoot.rotation.x += (-ptr.currentY * 0.22 - activeRoot.rotation.x) * 0.1;
            activeRoot.rotation.z += (-ptr.currentX * 0.14 - activeRoot.rotation.z) * 0.1;
          }

          const profile = getGlbStateMotionProfile(current.orbState);
          const pulse = 1 + Math.sin(elapsed * profile.pulseFreq) * profile.pulseAmp;
          const hoverBoost = current.hovered ? 1.045 : 1.0;
          const targetScale = hoverBoost * (glbHandle ? pulse : 1.0);
          activeRoot.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.14);
        }

        if (glbHandle) {
          const profile = getGlbStateMotionProfile(current.orbState);

          // Advance real embedded glTF AnimationClip (`NOVA_OrbitalCycle`) or gentle rotation if unclipped
          if (glbHandle.mixer && glbHandle.action) {
            glbHandle.action.timeScale += (profile.timeScale - glbHandle.action.timeScale) * 0.1;
            glbHandle.mixer.update(dt);
          } else {
            glbHandle.modelScene.rotation.y += dt * 0.45 * profile.timeScale;
          }

          // Smooth theme + state color modulation on cloned GLB PBR materials
          targetColor.set(profile.overrideHex || current.primaryColor);
          targetSecondary.set(profile.overrideHex || current.secondaryColor);
          smoothPrimary.lerp(targetColor, Math.min(1, dt * 6));
          smoothSecondary.lerp(targetSecondary, Math.min(1, dt * 6));

          const emissiveBreath = 1 + Math.sin(elapsed * profile.pulseFreq) * (profile.pulseAmp * 3.5);
          for (const entry of glbHandle.materials) {
            entry.material.emissive.copy(entry.baseEmissive).lerp(smoothPrimary, profile.tintMix);
            entry.material.color.copy(entry.baseColor).lerp(smoothSecondary, profile.tintMix * 0.45);
            entry.material.emissiveIntensity =
              entry.baseEmissiveIntensity * profile.emissiveMult * emissiveBreath;
          }

          keyLight.color.copy(smoothPrimary).lerp(new THREE.Color(0xffffff), 0.45);
          rimLight.color.copy(smoothSecondary).lerp(smoothPrimary, 0.35);
        } else if (proceduralFallbackOrb) {
          proceduralFallbackOrb.update(dt);
          keyLight.color
            .copy(proceduralFallbackOrb.colorController.currentPrimary)
            .lerp(new THREE.Color(0xffffff), 0.45);
          rimLight.color
            .copy(proceduralFallbackOrb.colorController.currentSecondary)
            .lerp(proceduralFallbackOrb.colorController.currentPrimary, 0.35);
        }

        renderer.render(scene, camera);
      };

      frameId = window.requestAnimationFrame(tick);

      return () => {
        disposed = true;
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        renderer?.domElement.removeEventListener('webglcontextlost', onContextLost);
        if (frameId !== null) window.cancelAnimationFrame(frameId);
        resizeObserver?.disconnect();
        glbHandle?.dispose();
        glbHandleRef.current = null;
        proceduralFallbackOrb?.dispose();
        fallbackOrbRef.current = null;
        renderer?.dispose();
        if (renderer?.domElement?.parentElement === container) {
          container.removeChild(renderer.domElement);
        }
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      reportNovaOrbFallbackActive(reason);
      setSvgFallbackActive(true);
      updateStatus('fallback_active', reason);
      try {
        glbHandleRef.current?.dispose();
        glbHandleRef.current = null;
        fallbackOrbRef.current?.dispose();
        fallbackOrbRef.current = null;
        renderer?.dispose();
      } catch {}
    }
  }, []);

  // Sync live operational state into procedural fallback if active (GLB reads liveSettingsRef every frame)
  useEffect(() => {
    const fallback = fallbackOrbRef.current;
    if (!fallback) return;
    const isError = orbState === 'ERROR';
    fallback.setState(orbState, { preserveCustomColor: !isError });
    if (!isError) {
      fallback.setColor(theme.primaryColor || '#00d2ff', theme.secondaryColor || '#38bdf8');
    }
  }, [orbState, theme.primaryColor, theme.secondaryColor, rendererStatus]);

  // Pointer parallax tracking (global only in reactive/magnetic modes for non-mini orbs)
  useEffect(() => {
    if (effectiveCursorMode === 'off' || pixelSize < 48) {
      pointerRef.current.targetX = 0;
      pointerRef.current.targetY = 0;
      pointerRef.current.active = false;
      return;
    }

    const handleWindowPointerMove = (e: MouseEvent) => {
      const el = hostRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxSpan = Math.max(window.innerWidth * 0.45, 240);
      pointerRef.current.targetX = Math.max(-1, Math.min(1, (e.clientX - cx) / maxSpan));
      pointerRef.current.targetY = Math.max(-1, Math.min(1, -(e.clientY - cy) / maxSpan));
      pointerRef.current.active = true;
    };

    const handleWindowLeave = () => {
      pointerRef.current.targetX = 0;
      pointerRef.current.targetY = 0;
      pointerRef.current.active = false;
    };

    window.addEventListener('mousemove', handleWindowPointerMove, { passive: true });
    window.addEventListener('mouseleave', handleWindowLeave);
    return () => {
      window.removeEventListener('mousemove', handleWindowPointerMove);
      window.removeEventListener('mouseleave', handleWindowLeave);
    };
  }, [effectiveCursorMode, pixelSize]);

  return (
    <div
      className={`nova-orb-3d-root state-${state} nova-state-${orbState.toLowerCase()} ${
        hovered ? 'hovered' : ''
      } ${className}`}
      data-nova-state={orbState}
      data-glb-asset={NOVA_ORB_GLB_ASSET}
      data-renderer-status={rendererStatus}
      data-load-progress={loadProgress}
      data-fallback-reason={fallbackReason || undefined}
      style={
        {
          width: fillContainer ? '100%' : pixelSize,
          height: fillContainer ? '100%' : pixelSize,
          cursor: interactive ? 'pointer' : 'default',
          '--orb-primary': theme.primaryColor,
          '--orb-secondary': theme.secondaryColor,
        } as React.CSSProperties
      }
      onMouseEnter={() => interactive && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={interactive ? onClick : undefined}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
    >
      <div className="nova-orb-3d-ambient-glow" />
      <div ref={hostRef} className="nova-orb-3d-canvas-wrap">
        {svgFallbackActive && (
          <div
            className="nova-orb-fallback"
            data-orb-fallback="svg"
            aria-label={`NOVA Orb (${getNovaOrbStateLabel(state)})`}
          >
            <div className="nova-orb-fallback-ring" />
            <div className="nova-orb-fallback-core" />
          </div>
        )}
      </div>
    </div>
  );
};
