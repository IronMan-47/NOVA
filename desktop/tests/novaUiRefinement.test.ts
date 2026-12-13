import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import fs from 'fs';
import path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('electron', () => ({
  app: {
    getPath: () => './test-temp-data',
  },
  screen: {
    getPrimaryDisplay: () => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    }),
    getDisplayNearestPoint: () => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    }),
  },
  BrowserWindow: vi.fn(),
}));

import { WindowManager } from '../electron/windowManager';
import { FloatingWidget } from '../src/components/widget/FloatingWidget';
import { FullscreenAssistant } from '../src/components/fullscreen/FullscreenAssistant';
import { SystemHealthView } from '../src/components/fullscreen/SystemHealthView';
import { IntegrationsView } from '../src/components/fullscreen/IntegrationsView';
import { SettingsView } from '../src/components/fullscreen/SettingsView';
import { PersonalContextView } from '../src/components/fullscreen/PersonalContextView';
import { ConversationsView } from '../src/components/fullscreen/ConversationsView';
import { NOVA_ORB_GLB_ASSET } from '../src/components/orb/NovaOrb3D';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

function makeStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('NOVA M3.6 UI/UX Refinement — Circular Widget, Hero Balance, Diagnostics & Cross-Page Layout', () => {
  const originalWindow = (globalThis as any).window;

  beforeEach(() => {
    (globalThis as any).window = {
      localStorage: makeStorageMock(),
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  });

  afterEach(() => {
    (globalThis as any).window = originalWindow;
    vi.restoreAllMocks();
  });

  it('compact FloatingWidget uses circular orb silhouette with supplied GLB asset and no square card', () => {
    const html = renderToStaticMarkup(
      React.createElement(FloatingWidget, {
        state: 'idle',
        assistantState: 'idle',
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        onSendMessage: () => {},
        onExpand: () => {},
        onExpandFullscreen: () => {},
      })
    );

    expect(html).toContain('data-widget-mode="compact"');
    expect(html).toContain('floating-orb-companion');
    expect(html).toContain('floating-orb-ambient-ring');
    expect(html).toContain(NOVA_ORB_GLB_ASSET);
    expect(html).toContain('Standby');
    expect(html).not.toContain('floating-widget-surface');

    const widgetCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/widget/FloatingWidget.css'),
      'utf8'
    );
    expect(widgetCss).toContain('.floating-orb-ambient-ring');
    expect(widgetCss).toContain('border-radius: 50%');
    expect(widgetCss).toContain('.floating-expanded-panel');
    expect(widgetCss).toContain('border-radius: 28px');
  });

  it('FloatingWidget supports expanded floating companion mode with quick input and mic control', () => {
    const widgetSource = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/widget/FloatingWidget.tsx'),
      'utf8'
    );
    expect(widgetSource).toContain('EXPANDED_WIDGET_WIDTH = 336');
    expect(widgetSource).toContain('EXPANDED_WIDGET_HEIGHT = 198');
    expect(widgetSource).toContain('COMPACT_WIDGET_WIDTH = 176');
    expect(widgetSource).toContain('COMPACT_WIDGET_HEIGHT = 188');
    expect(widgetSource).toContain('floating-expanded-panel');
    expect(widgetSource).toContain('expanded-quick-input');
    expect(widgetSource).toContain('Toggle local voice dictation');
    expect(widgetSource).toContain('VoiceService.getInstance()');
    expect(widgetSource).toContain('snapWidgetCorner');
  });

  it('WindowManager clamps compact and expanded widget dimensions within workArea', () => {
    const mockWin: any = {
      isDestroyed: vi.fn(() => false),
      setAlwaysOnTop: vi.fn(),
      setResizable: vi.fn(),
      setBounds: vi.fn(),
      setPosition: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      setIgnoreMouseEvents: vi.fn(),
      getBounds: vi.fn(() => ({ x: 1850, y: 950, width: 176, height: 188 })),
      webContents: { send: vi.fn() },
    };

    const wm = new WindowManager(mockWin, 'widget');
    wm.setWidgetSize(336, 198);
    expect(mockWin.setBounds).toHaveBeenCalledWith(
      expect.objectContaining({
        width: 336,
        height: 198,
      })
    );

    const expandedCall = mockWin.setBounds.mock.calls.at(-1)[0];
    expect(expandedCall.x).toBeLessThanOrEqual(1920);
    expect(expandedCall.y).toBeLessThanOrEqual(1040);

    const docked = wm.snapWidgetToCorner('top-left');
    expect(docked).toEqual({ x: 20, y: 20 });
  });

  it('FullscreenAssistant hero balances responsive 3D GLB orb without duplicated quick directives', () => {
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

    expect(fullHtml).toContain('hero-orb-wrap');
    expect(fullHtml).toContain(NOVA_ORB_GLB_ASSET);
    // Home hero shows directives cleanly once inside hero-directives-grid (not duplicated in ChatInput)
    const openSpotifyMatches = fullHtml.match(/Open Spotify/g) || [];
    expect(openSpotifyMatches.length).toBe(1);

    const fullCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/fullscreen/FullscreenAssistant.css'),
      'utf8'
    );
    expect(fullCss).toContain('clamp(220px, 36vmin, 370px)');
    expect(fullCss).toContain('@media (max-width: 860px)');
    expect(fullCss).toContain('@media (max-height: 700px)');
  });

  it('Diagnostics SystemHealthView reports honest offline/unavailable states without fake defaults', () => {
    const offlineDiagHtml = renderToStaticMarkup(
      React.createElement(SystemHealthView, {
        backendStatus: 'DISCONNECTED',
        selectedModel: '',
        availableModels: [],
        ollamaVersion: '',
        onRefreshAll: async () => {},
      })
    );

    expect(offlineDiagHtml).toContain('Unavailable');
    expect(offlineDiagHtml).toContain('Not selected');
    expect(offlineDiagHtml).toContain('NO APPS INDEXED');
    expect(offlineDiagHtml).toContain('OFFLINE');
    expect(offlineDiagHtml).toContain('STANDBY');
    // Must never invent fake fallback version/parameter telemetry when offline
    expect(offlineDiagHtml).not.toContain('v0.40.13');
    expect(offlineDiagHtml).not.toContain('>4.2B<');
    expect(offlineDiagHtml).not.toContain('>Q4_K_M<');

    const diagCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/fullscreen/SystemHealthView.css'),
      'utf8'
    );
    expect(diagCss).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(diagCss).toContain('overflow-wrap: anywhere');
    expect(diagCss).toContain('@media (max-width: 820px)');
  });

  it('Integrations, Settings, Profile, and Sessions share aligned responsive container styling', () => {
    const views = [
      {
        name: 'IntegrationsView',
        html: renderToStaticMarkup(React.createElement(IntegrationsView)),
        cssPath: 'src/components/fullscreen/IntegrationsView.css',
        expectedMaxWidth: 'max-width: 860px',
      },
      {
        name: 'SettingsView',
        html: renderToStaticMarkup(
          React.createElement(SettingsView, {
            backendStatus: 'CONNECTED',
            selectedModel: 'qwen3.5:4b',
            availableModels: [],
            ollamaVersion: '0.40.18',
            onSelectModel: () => {},
            onRefreshModels: async () => {},
            onRefreshConnection: async () => {},
          })
        ),
        cssPath: 'src/components/fullscreen/SettingsView.css',
        expectedMaxWidth: 'max-width: 1040px',
      },
      {
        name: 'PersonalContextView',
        html: renderToStaticMarkup(React.createElement(PersonalContextView)),
        cssPath: 'src/components/fullscreen/PersonalContextView.css',
        expectedMaxWidth: 'max-width: 1040px',
      },
      {
        name: 'ConversationsView',
        html: renderToStaticMarkup(React.createElement(ConversationsView)),
        cssPath: 'src/components/fullscreen/ConversationsView.css',
        expectedMaxWidth: 'max-width: 1040px',
      },
    ];

    for (const view of views) {
      expect(view.html.length).toBeGreaterThan(200);
      expect(view.html).not.toContain('Adit Prasad');
      const css = fs.readFileSync(path.join(ROOT_DIR, view.cssPath), 'utf8');
      expect(css).toContain(view.expectedMaxWidth);
      expect(css).toContain('min-height: 0');
    }
  });

  it('Integrations page preserves compact structured cards, honest state, purple theme variables, and excludes diagnostics', () => {
    const html = renderToStaticMarkup(React.createElement(IntegrationsView));

    expect(html).toContain('integrations-view-shell');
    expect(html).toContain('integrations-top-banner');
    expect(html).toContain('NOVA External Integrations &amp; MCP Protocol');
    expect(html).toContain('Google Gmail MCP');
    expect(html).toContain('search_threads');
    expect(html).toContain('get_thread');
    expect(html).toContain('list_labels');
    expect(html).toContain('list_drafts');
    expect(html).toContain('create_draft');
    expect(html).toContain('HUMAN CONFIRMATION');
    expect(html).toContain('Open-Meteo Weather Intelligence');
    expect(html).toContain('Change Default Location');
    expect(html).toContain('Google Live Intelligence &amp; Web Search');
    expect(html).toContain('Configure API Keys');
    expect(html).toContain('Get Gemini API Key');
    expect(html).toContain('Get Groq Key');

    // Must not hardcode fake weather city or mix host diagnostics into Integrations
    expect(html).not.toContain('New Delhi');
    expect(html).not.toContain('Packaged Application Diagnostics');

    const integrationsCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/fullscreen/IntegrationsView.css'),
      'utf8'
    );
    expect(integrationsCss).toContain('var(--accent-primary');
    expect(integrationsCss).not.toContain('#06b6d4');

    const diagHtml = renderToStaticMarkup(
      React.createElement(SystemHealthView, {
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        availableModels: [],
        ollamaVersion: '0.40.18',
        onRefreshAll: async () => {},
      })
    );
    expect(diagHtml).toContain('HOST &amp; RUNTIME ENVIRONMENT');
  });
});
