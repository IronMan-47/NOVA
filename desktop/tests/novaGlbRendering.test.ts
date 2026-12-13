import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import fs from 'fs';
import path from 'path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  acquireNovaGlbInstance,
  clearNovaGlbCacheForTests,
  getNovaOrbDiagnosticState,
  reportNovaOrbFallbackActive,
} from '../src/components/orb/novaGlbLoader';
import {
  NovaOrb3D,
  NOVA_ORB_GLB_ASSET,
  mapAssistantStateToNovaOrbState,
} from '../src/components/orb/NovaOrb3D';
import { FloatingWidget } from '../src/components/widget/FloatingWidget';
import { FullscreenAssistant } from '../src/components/fullscreen/FullscreenAssistant';
import { CompactAssistant } from '../src/components/compact/CompactAssistant';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const ACTUAL_GLB_PATH = path.join(ROOT_DIR, 'src', 'assets', 'nova-orb.glb');

describe('NOVA M3.6 Critical Fix — Real GLB Loading, Scene Attachment, Animation, Cleanup & Fallback', () => {
  const originalWindow = (globalThis as any).window;
  const originalSelf = (globalThis as any).self;
  const originalCreateImageBitmap = (globalThis as any).createImageBitmap;

  beforeEach(() => {
    clearNovaGlbCacheForTests();
    (globalThis as any).window = {
      location: { protocol: 'http:' },
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
        clear: () => {},
      },
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  });

  afterEach(() => {
    clearNovaGlbCacheForTests();
    (globalThis as any).window = originalWindow;
    (globalThis as any).self = originalSelf;
    (globalThis as any).createImageBitmap = originalCreateImageBitmap;
    vi.restoreAllMocks();
  });

  it('parses the actual supplied binary src/assets/nova-orb.glb via Three.js GLTFLoader with animations & meshes intact', async () => {
    const rawBuffer = fs.readFileSync(ACTUAL_GLB_PATH);
    const arrayBuf = rawBuffer.buffer.slice(
      rawBuffer.byteOffset,
      rawBuffer.byteOffset + rawBuffer.byteLength
    );

    // Provide minimal headless image decoder stub so Three GLTFLoader parses embedded textures cleanly in Node
    (globalThis as any).self = globalThis;
    (globalThis as any).createImageBitmap = async () => ({
      width: 64,
      height: 64,
      close: () => {},
    });

    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(arrayBuf, '');

    expect(gltf.scene).toBeTruthy();
    let meshCount = 0;
    let materialCount = 0;
    gltf.scene.traverse((obj: any) => {
      if (obj.isMesh) {
        meshCount += 1;
        if (obj.material) materialCount += 1;
      }
    });

    expect(meshCount).toBeGreaterThanOrEqual(50);
    expect(materialCount).toBeGreaterThanOrEqual(50);
    expect(gltf.animations.length).toBeGreaterThanOrEqual(1);
    expect(gltf.animations[0].name).toBe('NOVA_OrbitalCycle');
  });

  it('invokes GLTFLoader with the actual NOVA GLB URL, attaches the loaded scene, plays animations, and tracks glb_rendered diagnostics', async () => {
    const loadedScene = new THREE.Group();
    loadedScene.name = 'NOVA_Orb_Root';
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0x00d2ff, emissive: 0x00a8ff })
    );
    loadedScene.add(mesh);
    const clip = new THREE.AnimationClip('NOVA_OrbitalCycle', 4, []);

    const loadAsyncSpy = vi.fn().mockResolvedValue({
      scene: loadedScene,
      animations: [clip],
    });
    const parseAsyncSpy = vi.fn();

    const scene = new THREE.Scene();
    const instance = await acquireNovaGlbInstance(NOVA_ORB_GLB_ASSET, {
      loaderFactory: () => ({ loadAsync: loadAsyncSpy, parseAsync: parseAsyncSpy }),
    });

    expect(loadAsyncSpy).toHaveBeenCalledTimes(1);
    expect(loadAsyncSpy.mock.calls[0][0]).toBe(NOVA_ORB_GLB_ASSET);

    scene.add(instance.root);
    expect(scene.children).toContain(instance.root);
    expect(instance.modelScene.name).toBe('NOVA_Orb_Root');
    expect(instance.animations.length).toBe(1);
    expect(instance.mixer).toBeTruthy();
    expect(instance.action).toBeTruthy();
    expect(instance.action?.isRunning()).toBe(true);

    // Advance mixer safely without throwing
    instance.mixer?.update(0.016);

    const diag = getNovaOrbDiagnosticState();
    expect(diag.rendererStatus).toBe('glb_rendered');
    expect(diag.glbLoaded).toBe(true);
    expect(diag.animationNames).toContain('NOVA_OrbitalCycle');
    expect(diag.activeInstanceCount).toBe(1);

    instance.dispose();
    expect(getNovaOrbDiagnosticState().activeInstanceCount).toBe(0);
  });

  it('activates explicit fallback diagnostic state when GLTFLoader fails without silently hiding the failure', async () => {
    const loadAsyncSpy = vi.fn().mockRejectedValue(new Error('Simulated GLB fetch failure'));
    const parseAsyncSpy = vi.fn();

    await expect(
      acquireNovaGlbInstance(NOVA_ORB_GLB_ASSET, {
        loaderFactory: () => ({ loadAsync: loadAsyncSpy, parseAsync: parseAsyncSpy }),
      })
    ).rejects.toThrow('Simulated GLB fetch failure');

    expect(getNovaOrbDiagnosticState().rendererStatus).toBe('load_failed');
    expect(getNovaOrbDiagnosticState().glbLoaded).toBe(false);
    expect(getNovaOrbDiagnosticState().lastError).toContain('Simulated GLB fetch failure');

    reportNovaOrbFallbackActive('Simulated GLB fetch failure');
    expect(getNovaOrbDiagnosticState().rendererStatus).toBe('fallback_active');
  });

  it('shares a single cached GLB load across multiple instances (widget + compact + assistant) and preserves independence on dispose', async () => {
    const loadedScene = new THREE.Group();
    loadedScene.name = 'NOVA_Orb_Root';
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x00d2ff, emissive: 0x00a8ff });
    loadedScene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), baseMat));
    const clip = new THREE.AnimationClip('NOVA_OrbitalCycle', 4, []);

    const loadAsyncSpy = vi.fn().mockResolvedValue({
      scene: loadedScene,
      animations: [clip],
    });

    const loaderFactory = () => ({ loadAsync: loadAsyncSpy, parseAsync: vi.fn() });

    const [widgetInstance, assistantInstance, compactInstance] = await Promise.all([
      acquireNovaGlbInstance(NOVA_ORB_GLB_ASSET, { loaderFactory }),
      acquireNovaGlbInstance(NOVA_ORB_GLB_ASSET, { loaderFactory }),
      acquireNovaGlbInstance(NOVA_ORB_GLB_ASSET, { loaderFactory }),
    ]);

    // Loaded & parsed ONCE across 3 separate visual contexts
    expect(loadAsyncSpy).toHaveBeenCalledTimes(1);
    expect(getNovaOrbDiagnosticState().activeInstanceCount).toBe(3);

    // Distinct per-instance cloned materials (error tinting in one does not corrupt another)
    widgetInstance.materials[0].material.emissive.set('#ef4444');
    expect(assistantInstance.materials[0].material.emissive.getHexString()).not.toBe('ef4444');

    // Disposing floating widget leaves assistant + compact instances functional & tracked
    widgetInstance.dispose();
    expect(getNovaOrbDiagnosticState().activeInstanceCount).toBe(2);
    assistantInstance.mixer?.update(0.016);

    assistantInstance.dispose();
    compactInstance.dispose();
    expect(getNovaOrbDiagnosticState().activeInstanceCount).toBe(0);
  });

  it('renders NovaOrb3D consistently across Main Assistant, FloatingWidget (normal & compact), CompactAssistant, and exposes diagnostic state', () => {
    // Verify NovaOrb3D uses novaGlbLoader / GLTFLoader pipeline instead of NovaOrb on normal path
    const src = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'components', 'orb', 'NovaOrb3D.tsx'),
      'utf8'
    );
    expect(src).toContain('acquireNovaGlbInstance');
    expect(src).toContain('NOVA_ORB_GLB_ASSET');
    expect(src).toContain('glb_rendered');
    expect(src).toContain('fallback_active');
    expect(src).toContain('load_failed');

    expect(mapAssistantStateToNovaOrbState('vision')).toBe('THINKING');
    expect(mapAssistantStateToNovaOrbState('executing')).toBe('ACTING');
    expect(mapAssistantStateToNovaOrbState('speaking')).toBe('ACTING');
    expect(mapAssistantStateToNovaOrbState('listening')).toBe('LISTENING');
    expect(mapAssistantStateToNovaOrbState('error')).toBe('ERROR');

    const orbHtml = renderToStaticMarkup(
      React.createElement(NovaOrb3D, { size: 'large', state: 'vision' })
    );
    expect(orbHtml).toContain(`data-glb-asset="${NOVA_ORB_GLB_ASSET}"`);
    expect(orbHtml).toContain('data-renderer-status="loading_glb"');

    const widgetHtml = renderToStaticMarkup(
      React.createElement(FloatingWidget, {
        state: 'synthesizing',
        onExpand: () => {},
        onExpandFullscreen: () => {},
      })
    );
    expect(widgetHtml).toContain(`data-glb-asset="${NOVA_ORB_GLB_ASSET}"`);
    expect(widgetHtml).toContain('Responding');

    const compactHtml = renderToStaticMarkup(
      React.createElement(CompactAssistant, {
        messages: [],
        state: 'thinking',
        orbState: 'research',
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        onSendMessage: () => {},
        onStopGeneration: () => {},
        onMinimize: () => {},
        onExpandFullscreen: () => {},
        onClose: () => {},
      })
    );
    expect(compactHtml).toContain(`data-glb-asset="${NOVA_ORB_GLB_ASSET}"`);
    expect(compactHtml).toContain('data-nova-state="THINKING"');

    const fullHtml = renderToStaticMarkup(
      React.createElement(FullscreenAssistant, {
        messages: [],
        state: 'idle',
        orbState: 'idle',
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        availableModels: [],
        ollamaVersion: '0.40.18',
        onSendMessage: () => {},
        onStopGeneration: () => {},
        onSelectModel: () => {},
        onRefreshModels: async () => {},
        onRefreshConnection: async () => {},
        onCollapseCompact: () => {},
        onCollapseWidget: () => {},
        onClose: () => {},
      })
    );
    expect(fullHtml).toContain(`data-glb-asset="${NOVA_ORB_GLB_ASSET}"`);
  });
});
