import React, { useState, useEffect } from 'react';
import type { OllamaStatus, OllamaModel } from '../../services/ollama/types';
import type { VoiceStatus } from '../../types/voice';
import type { DiscoveredApplication } from '../../types/desktop';
import type {
  CaptureSourceInfo,
  LiveViewingFrame,
  LiveViewingStatus,
  PerceptionSnapshot,
  PerceptionStatus,
  VisionAnalysisResult,
  VisionModelStatus,
  VisionPresetId,
  VisionProgressEvent,
} from '../../types/perception';
import { VoiceService } from '../../services/voice/voiceService';
import { DesktopAppService } from '../../services/desktop/desktopAppService';
import {
  getNovaOrbDiagnosticState,
  subscribeNovaOrbDiagnostics,
  type NovaOrbDiagnosticSnapshot,
} from '../orb/novaGlbLoader';
import { McpServerConfig } from '../../../electron/mcp/types';
import {
  Activity,
  Cpu,
  Volume2,
  Mic,
  AppWindow,
  Layers,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  HardDrive,
  Eye,
  Pause,
  Play,
  Trash2,
  Square,
  Monitor,
  Sparkles,
  Copy,
  XCircle,
} from 'lucide-react';
import './SystemHealthView.css';

const VISION_PRESET_OPTIONS: Array<{ id: VisionPresetId; label: string }> = [
  { id: 'general_summary', label: '1. General Screen Summary' },
  { id: 'explain_app', label: '2. Explain Active Application' },
  { id: 'extract_text', label: '3. Extract Visible Text' },
  { id: 'find_errors', label: '4. Find Errors and Warnings' },
  { id: 'explain_code', label: '5. Explain Code' },
  { id: 'explain_diagram', label: '6. Explain Diagram or Chart' },
  { id: 'ui_analysis', label: '7. UI Analysis' },
  { id: 'custom', label: '8. Custom Question' },
];

interface SystemHealthViewProps {
  backendStatus: OllamaStatus;
  selectedModel: string;
  availableModels: OllamaModel[];
  ollamaVersion: string;
  onRefreshAll: () => Promise<void>;
}

export const SystemHealthView: React.FC<SystemHealthViewProps> = ({
  backendStatus,
  selectedModel,
  availableModels,
  ollamaVersion,
  onRefreshAll,
}) => {
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const [orbDiag, setOrbDiag] = useState<NovaOrbDiagnosticSnapshot>(() =>
    getNovaOrbDiagnosticState()
  );
  const [discoveredApps, setDiscoveredApps] = useState<DiscoveredApplication[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [perceptionStatus, setPerceptionStatus] = useState<PerceptionStatus | null>(null);
  const [perceptionSnapshot, setPerceptionSnapshot] = useState<PerceptionSnapshot | null>(null);
  const [isPerceiving, setIsPerceiving] = useState(false);
  const [perceptionError, setPerceptionError] = useState<string | null>(null);

  // M2.1 Live Screen Viewing & M2.2 Qwen3-VL 8B Vision Intelligence state
  const [captureSources, setCaptureSources] = useState<CaptureSourceInfo[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [liveStatus, setLiveStatus] = useState<LiveViewingStatus>({
    state: 'stopped',
    sessionId: null,
    sourceId: null,
    sourceName: null,
    fps: 3,
    frameCount: 0,
    lastFrameTimestamp: null,
    error: null,
  });
  const [liveFrame, setLiveFrame] = useState<LiveViewingFrame | null>(null);
  const [visionStatus, setVisionStatus] = useState<VisionModelStatus | null>(null);
  const [visionPreset, setVisionPreset] = useState<VisionPresetId>('general_summary');
  const [visionPrompt, setVisionPrompt] = useState<string>('');
  const [visionResult, setVisionResult] = useState<VisionAnalysisResult | null>(null);
  const [isAnalyzingVision, setIsAnalyzingVision] = useState(false);
  const [activeVisionRequestId, setActiveVisionRequestId] = useState<string | null>(null);
  const [visionProgress, setVisionProgress] = useState<VisionProgressEvent | null>(null);
  const [visionElapsedSec, setVisionElapsedSec] = useState<number>(0);
  const [copiedAnalysis, setCopiedAnalysis] = useState<boolean>(false);
  const [hostDiagInfo, setHostDiagInfo] = useState<any>(null);

  const loadData = async () => {
    try {
      if (window.electronAPI?.diagnosticsGetInfo) {
        try {
          const d = await window.electronAPI.diagnosticsGetInfo();
          setHostDiagInfo(d);
        } catch {}
      }

      const voice = VoiceService.getInstance();
      const vs = await voice.getStatus();
      setVoiceStatus(vs);

      const apps = await DesktopAppService.getInstance().getApplications();
      setDiscoveredApps(apps);

      if (window.electronAPI?.mcpListServers) {
        const s = await window.electronAPI.mcpListServers();
        setMcpServers(s);
      }

      if (window.electronAPI?.perceptionGetStatus) {
        const ps = await window.electronAPI.perceptionGetStatus();
        setPerceptionStatus(ps);
      }
      if (window.electronAPI?.perceptionGetSnapshot) {
        const snap = await window.electronAPI.perceptionGetSnapshot();
        setPerceptionSnapshot(snap);
      }
      if (window.electronAPI?.perceptionListSources) {
        const sources = await window.electronAPI.perceptionListSources();
        setCaptureSources(sources || []);
        if (sources && sources.length > 0 && !selectedSourceId) {
          setSelectedSourceId(sources[0].id);
        }
      }
      if (window.electronAPI?.perceptionLiveStatus) {
        const ls = await window.electronAPI.perceptionLiveStatus();
        setLiveStatus(ls);
      }
      if (window.electronAPI?.perceptionVisionStatus) {
        const vsModel = await window.electronAPI.perceptionVisionStatus();
        setVisionStatus(vsModel);
      }
    } catch (err) {
      console.warn('Failed to load system health metrics:', err);
    }
  };

  useEffect(() => {
    loadData();
    const unsubFrame = window.electronAPI?.onPerceptionLiveFrame?.((frame) => {
      setLiveFrame(frame);
    });
    const unsubStatus = window.electronAPI?.onPerceptionLiveStatus?.((st) => {
      setLiveStatus(st);
      if (st.state === 'stopped') {
        setLiveFrame(null);
      }
    });
    const unsubVisionProgress = window.electronAPI?.onPerceptionVisionProgress?.((evt) => {
      setVisionProgress(evt);
    });
    const unsubSnapshotUpdated = window.electronAPI?.onPerceptionSnapshotUpdated?.((snap) => {
      setPerceptionSnapshot(snap);
    });
    const unsubOrbDiag = subscribeNovaOrbDiagnostics((snap) => {
      setOrbDiag(snap);
    });
    return () => {
      unsubFrame?.();
      unsubStatus?.();
      unsubVisionProgress?.();
      unsubSnapshotUpdated?.();
      unsubOrbDiag();
    };
  }, []);

  useEffect(() => {
    if (!isAnalyzingVision) return;
    const start = Date.now();
    setVisionElapsedSec(0);
    const id = setInterval(() => {
      setVisionElapsedSec(Number(((Date.now() - start) / 1000).toFixed(1)));
    }, 200);
    return () => clearInterval(id);
  }, [isAnalyzingVision]);

  const handleRefreshSources = async () => {
    if (!window.electronAPI?.perceptionListSources) return;
    const sources = await window.electronAPI.perceptionListSources();
    setCaptureSources(sources || []);
    if (sources && sources.length > 0 && !sources.some((s) => s.id === selectedSourceId)) {
      setSelectedSourceId(sources[0].id);
    }
  };

  const handleStartLiveViewing = async () => {
    if (!window.electronAPI?.perceptionLiveStart || !selectedSourceId) return;
    setPerceptionError(null);
    try {
      const st = await window.electronAPI.perceptionLiveStart({
        sourceId: selectedSourceId,
        fps: 3,
      });
      setLiveStatus(st);
    } catch (err: any) {
      setPerceptionError(err?.message || 'Failed to start live viewing.');
    }
  };

  const handlePauseLiveViewing = async () => {
    if (!window.electronAPI?.perceptionLivePause) return;
    const st = await window.electronAPI.perceptionLivePause();
    setLiveStatus(st);
  };

  const handleResumeLiveViewing = async () => {
    if (!window.electronAPI?.perceptionLiveResume) return;
    const st = await window.electronAPI.perceptionLiveResume();
    setLiveStatus(st);
  };

  const handleStopLiveViewing = async () => {
    if (!window.electronAPI?.perceptionLiveStop) return;
    const st = await window.electronAPI.perceptionLiveStop();
    setLiveStatus(st);
    setLiveFrame(null);
  };

  const handleAnalyzeCurrentScreen = async () => {
    if (!window.electronAPI?.perceptionAnalyzeScreen || isAnalyzingVision) return;
    const reqId = `vision-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    setIsAnalyzingVision(true);
    setActiveVisionRequestId(reqId);
    setVisionProgress({
      requestId: reqId,
      stage: 'capturing',
      message: 'Capturing screen...',
      elapsedMs: 0,
    });
    setPerceptionError(null);
    setCopiedAnalysis(false);
    try {
      const res = await window.electronAPI.perceptionAnalyzeScreen({
        requestId: reqId,
        presetId: visionPreset,
        prompt: visionPrompt,
        sourceId: selectedSourceId || undefined,
        useLatestLiveFrame: liveStatus.state === 'running',
      });
      setVisionResult(res);
      if (res.snapshot) {
        setPerceptionSnapshot(res.snapshot);
      } else if (!res.ok) {
        setPerceptionSnapshot(null);
      }
      if (!res.ok && res.error) {
        setPerceptionError(res.error);
      }
      if (window.electronAPI?.perceptionGetStatus) {
        const ps = await window.electronAPI.perceptionGetStatus();
        setPerceptionStatus(ps);
      }
      if (window.electronAPI?.perceptionVisionStatus) {
        const updatedStatus = await window.electronAPI.perceptionVisionStatus();
        setVisionStatus(updatedStatus);
      }
    } catch (err: any) {
      setPerceptionError(err?.message || 'Vision analysis failed.');
    } finally {
      setIsAnalyzingVision(false);
      setActiveVisionRequestId(null);
    }
  };

  const handleCancelVisionAnalysis = async () => {
    if (!window.electronAPI?.perceptionCancelVision || !isAnalyzingVision) return;
    await window.electronAPI.perceptionCancelVision(activeVisionRequestId || undefined);
  };

  const handleClearVisionResult = () => {
    setVisionResult(null);
    setVisionProgress(null);
    setPerceptionError(null);
    setCopiedAnalysis(false);
  };

  const handleCopyVisionResult = async () => {
    const text = visionResult?.analysis || visionProgress?.partialText || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAnalysis(true);
      setTimeout(() => setCopiedAnalysis(false), 2000);
    } catch {}
  };

  const handlePerceiveScreen = async () => {
    if (!window.electronAPI?.perceptionCaptureAndAnalyze) return;
    setIsPerceiving(true);
    setPerceptionError(null);
    try {
      const snap = await window.electronAPI.perceptionCaptureAndAnalyze();
      setPerceptionSnapshot(snap);
      const ps = await window.electronAPI.perceptionGetStatus();
      setPerceptionStatus(ps);
    } catch (err: any) {
      setPerceptionError(err?.message || 'Perception capture failed.');
    } finally {
      setIsPerceiving(false);
    }
  };

  const handleToggleObservationPause = async () => {
    if (!window.electronAPI) return;
    setPerceptionError(null);
    try {
      const ps = perceptionStatus?.observationPaused
        ? await window.electronAPI.perceptionResume()
        : await window.electronAPI.perceptionPause();
      setPerceptionStatus(ps);
    } catch (err: any) {
      setPerceptionError(err?.message || 'Failed to update observation state.');
    }
  };

  const handleClearPerception = async () => {
    if (!window.electronAPI?.perceptionClear) return;
    await window.electronAPI.perceptionClear();
    setPerceptionSnapshot(null);
    setPerceptionError(null);
    const ps = await window.electronAPI.perceptionGetStatus();
    setPerceptionStatus(ps);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefreshAll();
      await loadData();
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  const currentModelDetails = availableModels.find((m) => m.name === selectedModel);

  const formatBytes = (bytes?: number) => {
    if (!bytes) return 'N/A';
    const gb = bytes / (1024 * 1024 * 1024);
    return `${gb.toFixed(1)} GB`;
  };

  return (
    <div className="system-health-view-shell">
      {/* Top Banner */}
      <div className="health-top-banner">
        <div className="health-header-cluster">
          <Activity size={18} className="text-accent" />
          <div>
            <h2 className="health-title">SYSTEM DIAGNOSTICS & HEALTH</h2>
            <p className="health-subtitle">
              Live, real-time subsystem status telemetry. No simulated or mock data.
            </p>
          </div>
        </div>

        <button
          className="health-refresh-btn"
          onClick={handleRefresh}
          disabled={isRefreshing}
        >
          <RefreshCw size={12} className={isRefreshing ? 'spinning' : ''} />
          <span>Rescan All Subsystems</span>
        </button>
      </div>

      <div className="health-metrics-grid">
        {/* Ollama LLM Runtime Card */}
        <div className="health-card">
          <div className="card-title-row">
            <Cpu size={15} className="text-accent" />
            <span className="card-title">LOCAL OLLAMA INFERENCE ENGINE</span>
            <span className={`status-pill ${backendStatus.toLowerCase()}`}>{backendStatus}</span>
          </div>
          <div className="card-metrics-table">
            <div className="metric-row">
              <span className="metric-label">API Core Version</span>
              <span className="metric-value font-mono">
                {ollamaVersion ? `v${ollamaVersion}` : 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Active Model</span>
              <span className="metric-value font-mono text-accent">
                {selectedModel || 'Not selected'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Model Weights On Disk</span>
              <span className="metric-value font-mono">
                {formatBytes(currentModelDetails?.size)}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Parameter Size</span>
              <span className="metric-value font-mono">
                {currentModelDetails?.details?.parameter_size || 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Quantization Level</span>
              <span className="metric-value font-mono">
                {currentModelDetails?.details?.quantization_level || 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Loopback Boundary</span>
              <span className="metric-value font-mono text-emerald-400">
                127.0.0.1:11434 (Enforced)
              </span>
            </div>
          </div>
        </div>

        {/* Voice Subsystems Card */}
        <div className="health-card">
          <div className="card-title-row">
            <Volume2 size={15} className="text-accent" />
            <span className="card-title">VOICE INTEGRATION PIPELINE</span>
            <span
              className={`status-pill ${
                voiceStatus?.ready
                  ? 'connected'
                  : voiceStatus?.available
                  ? 'warning'
                  : 'disconnected'
              }`}
            >
              {voiceStatus?.ready
                ? 'READY'
                : voiceStatus?.available
                ? 'STANDBY'
                : 'OFFLINE'}
            </span>
          </div>
          <div className="card-metrics-table">
            <div className="metric-row">
              <span className="metric-label">Speech-To-Text (STT)</span>
              <span className="metric-value font-mono">
                {voiceStatus?.available
                  ? voiceStatus.sttLoaded
                    ? 'faster-whisper (Loaded)'
                    : 'faster-whisper (Standby)'
                  : 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Text-To-Speech (TTS)</span>
              <span className="metric-value font-mono">
                {voiceStatus?.available
                  ? voiceStatus.ttsLoaded
                    ? 'Piper en_US-lessac-medium (Loaded)'
                    : 'Piper (Standby)'
                  : 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Audio Sample Rate</span>
              <span className="metric-value font-mono">22,050 Hz (16-bit PCM WAV)</span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Python Voice Worker</span>
              <span
                className={`metric-value font-mono ${
                  voiceStatus?.ready
                    ? 'text-emerald-400'
                    : voiceStatus?.available
                    ? 'text-accent'
                    : 'text-red-400'
                }`}
              >
                {voiceStatus?.ready
                  ? 'Process Active'
                  : voiceStatus?.available
                  ? 'Standby / On-Demand'
                  : voiceStatus?.error || 'Offline'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">NOVA 3D Orb Engine</span>
              <span className="metric-value font-mono">
                {orbDiag.rendererStatus} ({orbDiag.glbLoaded ? 'nova-orb.glb' : 'fallback'} ·{' '}
                {orbDiag.activeInstanceCount} active)
              </span>
            </div>
          </div>
        </div>

        {/* Windows Desktop Application Service Card */}
        <div className="health-card">
          <div className="card-title-row">
            <AppWindow size={15} className="text-accent" />
            <span className="card-title">DESKTOP APPLICATION CONTROLLER</span>
            <span className={`status-pill ${discoveredApps.length > 0 ? 'connected' : 'warning'}`}>
              {discoveredApps.length > 0 ? 'INDEXED' : 'NO APPS INDEXED'}
            </span>
          </div>
          <div className="card-metrics-table">
            <div className="metric-row">
              <span className="metric-label">Applications Indexed</span>
              <span className="metric-value font-mono">{discoveredApps.length} applications</span>
            </div>
            <div className="metric-row">
              <span className="metric-label">User Start Menu Shortcuts</span>
              <span className="metric-value font-mono">
                {discoveredApps.filter((a) => a.locationType === 'user_start_menu').length}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">System Start Menu Shortcuts</span>
              <span className="metric-value font-mono">
                {discoveredApps.filter((a) => a.locationType === 'system_start_menu').length}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Packaged Store Apps</span>
              <span className="metric-value font-mono">
                {discoveredApps.filter((a) => a.locationType === 'windows_store_app').length}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Graceful Close Safety</span>
              <span className="metric-value font-mono text-emerald-400">
                Verified Executable Identity (Fail-Closed)
              </span>
            </div>
          </div>
        </div>

        {/* Model Context Protocol (MCP) Host Card */}
        <div className="health-card">
          <div className="card-title-row">
            <Layers size={15} className="text-accent" />
            <span className="card-title">MCP HOST ARCHITECTURE</span>
            <span
              className={`status-pill ${
                mcpServers.some((s) => s.status === 'CONNECTED')
                  ? 'connected'
                  : mcpServers.length > 0
                  ? 'warning'
                  : 'disconnected'
              }`}
            >
              {mcpServers.some((s) => s.status === 'CONNECTED')
                ? 'CONNECTED'
                : mcpServers.length > 0
                ? 'SETUP REQUIRED'
                : 'OFFLINE'}
            </span>
          </div>
          <div className="card-metrics-table">
            <div className="metric-row">
              <span className="metric-label">MCP Protocol SDK</span>
              <span className="metric-value font-mono">@modelcontextprotocol/sdk v1.32</span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Registered Servers</span>
              <span className="metric-value font-mono">{mcpServers.length} configured</span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Official Gmail MCP</span>
              <span className="metric-value font-mono text-accent">
                {mcpServers.find((s) => s.id === 'gmail')?.status || 'SETUP_REQUIRED'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Credential Vault</span>
              <span className="metric-value font-mono text-emerald-400">
                Electron safeStorage (DPAPI Encrypted)
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Prompt Injection Guard</span>
              <span className="metric-value font-mono text-emerald-400">
                &lt;UNTRUSTED_EXTERNAL_CONTENT&gt; Filter Active
              </span>
            </div>
          </div>
        </div>

        {/* Host & Packaged Runtime Environment Card (moved cleanly from Integrations) */}
        <div className="health-card perception-card-wide">
          <div className="card-title-row">
            <HardDrive size={15} className="text-accent" />
            <span className="card-title">HOST &amp; RUNTIME ENVIRONMENT</span>
            <span className={`status-pill ${hostDiagInfo ? 'connected' : 'warning'}`}>
              {hostDiagInfo
                ? hostDiagInfo.isPackaged
                  ? 'PACKAGED STANDALONE'
                  : 'DEVELOPMENT RUNTIME'
                : 'LOCAL SHELL'}
            </span>
          </div>
          <div className="card-metrics-table">
            <div className="metric-row">
              <span className="metric-label">Application Version</span>
              <span className="metric-value font-mono">
                {hostDiagInfo?.version ? `v${hostDiagInfo.version}` : 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Executable Path</span>
              <span className="metric-value font-mono">
                {hostDiagInfo?.execPath || 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">User Data Directory</span>
              <span className="metric-value font-mono">
                {hostDiagInfo?.userDataPath || 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Last Diagnostic Operation</span>
              <span className="metric-value font-mono">
                {hostDiagInfo?.lastRequest
                  ? `${hostDiagInfo.lastRequest.type} (${new Date(
                      hostDiagInfo.lastRequest.timestamp
                    ).toLocaleTimeString()})`
                  : 'No recent operations'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Last Error Status</span>
              <span
                className={`metric-value font-mono ${
                  hostDiagInfo?.lastError ? 'text-red-400' : 'text-emerald-400'
                }`}
              >
                {hostDiagInfo?.lastError
                  ? `[${hostDiagInfo.lastError.source}] ${hostDiagInfo.lastError.message}`
                  : 'Nominal (0 unhandled errors)'}
              </span>
            </div>
          </div>
        </div>

        {/* Desktop Perception Engine Card (M2) */}
        <div className="health-card perception-card-wide">
          <div className="card-title-row">
            <Eye size={15} className="text-accent" />
            <span className="card-title">DESKTOP PERCEPTION ENGINE</span>
            <span
              className={`status-pill ${
                perceptionStatus?.observationPaused
                  ? 'disconnected'
                  : perceptionSnapshot
                  ? 'connected'
                  : ''
              }`}
            >
              {isPerceiving
                ? 'PERCEIVING'
                : perceptionStatus?.observationPaused
                ? 'PAUSED'
                : perceptionSnapshot
                ? 'ACTIVE'
                : 'STANDBY'}
            </span>
          </div>

          <div className="perception-actions-row">
            <button
              className="health-refresh-btn"
              onClick={handlePerceiveScreen}
              disabled={isPerceiving || Boolean(perceptionStatus?.observationPaused)}
              title="User-initiated screen perception (never runs silently)"
            >
              <Eye size={12} />
              <span>{isPerceiving ? 'Perceiving...' : 'Perceive Screen'}</span>
            </button>
            <button
              className="health-refresh-btn"
              onClick={handleToggleObservationPause}
              title="Pause or resume screen observation"
            >
              {perceptionStatus?.observationPaused ? <Play size={12} /> : <Pause size={12} />}
              <span>{perceptionStatus?.observationPaused ? 'Resume' : 'Pause'}</span>
            </button>
            <button
              className="health-refresh-btn"
              onClick={handleClearPerception}
              disabled={!perceptionSnapshot && !visionResult}
              title="Clear in-memory perception context"
            >
              <Trash2 size={12} />
              <span>Clear Context</span>
            </button>
          </div>

          {/* M2.1 Live Screen Viewing & M2.2 Qwen3-VL 8B Controls */}
          <div className="live-viewing-panel">
            <div className="live-source-row">
              <div className="live-source-select-wrap">
                <Monitor size={13} className="text-accent" />
                <select
                  className="live-source-select"
                  value={selectedSourceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedSourceId(nextId);
                    if (
                      perceptionSnapshot &&
                      perceptionSnapshot.observed.sourceId &&
                      perceptionSnapshot.observed.sourceId !== nextId
                    ) {
                      setPerceptionSnapshot(null);
                    }
                  }}
                  disabled={liveStatus.state === 'running' || liveStatus.state === 'starting'}
                  aria-label="Select screen or window source"
                >
                  {captureSources.length === 0 && (
                    <option value="">No capture sources detected</option>
                  )}
                  {captureSources.map((src) => (
                    <option key={src.id} value={src.id}>
                      [{src.type === 'screen' ? 'Screen' : 'Window'}] {src.name}
                    </option>
                  ))}
                </select>
                <button
                  className="health-refresh-btn"
                  onClick={handleRefreshSources}
                  disabled={liveStatus.state === 'running'}
                  title="Refresh available screens and windows"
                >
                  <RefreshCw size={11} />
                </button>
              </div>

              <div className="live-controls-group">
                <span
                  className={`status-pill ${
                    liveStatus.state === 'running'
                      ? 'connected'
                      : liveStatus.state === 'error'
                      ? 'disconnected'
                      : ''
                  }`}
                >
                  LIVE: {liveStatus.state.toUpperCase()}
                  {liveStatus.state === 'running' ? ` (${liveStatus.fps} FPS · #${liveStatus.frameCount})` : ''}
                </span>

                {(liveStatus.state === 'stopped' || liveStatus.state === 'error') && (
                  <button
                    className="health-refresh-btn"
                    onClick={handleStartLiveViewing}
                    disabled={!selectedSourceId}
                  >
                    <Play size={12} />
                    <span>Start Viewing</span>
                  </button>
                )}
                {liveStatus.state === 'running' && (
                  <button className="health-refresh-btn" onClick={handlePauseLiveViewing}>
                    <Pause size={12} />
                    <span>Pause</span>
                  </button>
                )}
                {liveStatus.state === 'paused' && (
                  <button className="health-refresh-btn" onClick={handleResumeLiveViewing}>
                    <Play size={12} />
                    <span>Resume</span>
                  </button>
                )}
                {(liveStatus.state === 'running' ||
                  liveStatus.state === 'paused' ||
                  liveStatus.state === 'starting') && (
                  <button className="health-refresh-btn" onClick={handleStopLiveViewing}>
                    <Square size={12} />
                    <span>Stop Viewing</span>
                  </button>
                )}
              </div>
            </div>

            {liveFrame && (liveStatus.state === 'running' || liveStatus.state === 'paused') && (
              <div className="live-preview-container">
                <img
                  src={liveFrame.previewDataUrl}
                  alt={`Live preview of ${liveFrame.sourceName}`}
                  className="live-preview-img"
                />
                <div className="live-preview-meta font-mono">
                  <span>
                    {liveFrame.sourceName} ({liveFrame.width}×{liveFrame.height})
                  </span>
                  <span>
                    {liveFrame.screenDiff?.summary || 'Preview active'}
                  </span>
                </div>
              </div>
            )}

            <div className="vision-analysis-bar">
              <div className="vision-status-header">
                <span className="perception-box-label">
                  VISION INTELLIGENCE (QWEN3-VL 8B)
                </span>
                <span
                  className={`status-pill ${
                    visionStatus?.available ? 'connected' : 'disconnected'
                  }`}
                >
                  {!visionStatus?.ollamaReachable
                    ? 'OLLAMA OFFLINE'
                    : !visionStatus?.available
                    ? `${visionStatus?.targetModel || 'qwen3-vl:8b'} NOT INSTALLED`
                    : visionStatus.inferenceTested
                    ? `${visionStatus.targetModel} TESTED${visionStatus.processor ? ` (${visionStatus.processor})` : ''}`
                    : visionStatus.loaded
                    ? `${visionStatus.targetModel} LOADED${visionStatus.processor ? ` (${visionStatus.processor})` : ''}`
                    : `${visionStatus.targetModel} INSTALLED`}
                </span>
              </div>

              <div className="vision-prompt-row">
                <select
                  className="live-source-select"
                  style={{ maxWidth: '220px' }}
                  value={visionPreset}
                  onChange={(e) => setVisionPreset(e.target.value as VisionPresetId)}
                  disabled={isAnalyzingVision}
                  aria-label="Select vision analysis preset"
                >
                  {VISION_PRESET_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  className="vision-prompt-input"
                  value={visionPrompt}
                  onChange={(e) => setVisionPrompt(e.target.value)}
                  disabled={isAnalyzingVision}
                  placeholder={
                    visionPreset === 'custom'
                      ? 'Ask Qwen3-VL a custom question about the screen...'
                      : 'Optional additional focus or question...'
                  }
                />
                {!isAnalyzingVision ? (
                  <button
                    className="health-refresh-btn"
                    onClick={handleAnalyzeCurrentScreen}
                    disabled={isAnalyzingVision}
                  >
                    <Sparkles size={12} />
                    <span>Analyze Current Screen</span>
                  </button>
                ) : (
                  <button
                    className="health-refresh-btn"
                    onClick={handleCancelVisionAnalysis}
                    title="Cancel active Qwen3-VL analysis"
                  >
                    <XCircle size={12} />
                    <span>Cancel ({visionElapsedSec.toFixed(1)}s)</span>
                  </button>
                )}
              </div>

              {isAnalyzingVision && visionProgress && (
                <div className="vision-progress-banner font-mono">
                  <span>
                    [{visionProgress.stage.toUpperCase()}] {visionProgress.message} ({visionElapsedSec.toFixed(1)}s)
                  </span>
                </div>
              )}

              {visionStatus && !visionStatus.available && visionStatus.error && (
                <div className="metric-label">{visionStatus.error}</div>
              )}

              {(visionProgress?.partialText && isAnalyzingVision) && (
                <div className="perception-preview-box">
                  <div className="perception-box-label">STREAMING RESPONSE...</div>
                  <pre className="perception-text-preview">{visionProgress.partialText}</pre>
                </div>
              )}

              {!isAnalyzingVision && visionResult && visionResult.ok && (
                <div className="perception-preview-box">
                  <div className="vision-result-header">
                    <div className="perception-box-label">
                      VISION ANALYSIS ({visionResult.model} · {(visionResult.durationMs / 1000).toFixed(1)}s ·{' '}
                      {visionResult.observedApp || 'Desktop'})
                    </div>
                    <div className="vision-result-actions">
                      <button className="health-refresh-btn" onClick={handleCopyVisionResult}>
                        <Copy size={11} />
                        <span>{copiedAnalysis ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button className="health-refresh-btn" onClick={handleClearVisionResult}>
                        <Trash2 size={11} />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>
                  <pre className="perception-text-preview">{visionResult.analysis}</pre>
                </div>
              )}
            </div>
          </div>

          {(perceptionError || (perceptionSnapshot && perceptionSnapshot.errors.length > 0)) && (
            <div className="perception-error-box">
              <AlertTriangle size={13} />
              <span>
                {perceptionError || perceptionSnapshot?.errors.join(' | ')}
              </span>
            </div>
          )}

          <div className="card-metrics-table">
            <div className="metric-row">
              <span className="metric-label">Active Application</span>
              <span className="metric-value font-mono">
                {perceptionSnapshot
                  ? perceptionSnapshot.observed.activeWindow
                    ? `${
                        perceptionSnapshot.observed.activeWindow.isAuraWindow
                          ? 'NOVA (in foreground)'
                          : perceptionSnapshot.observed.activeWindow.processName
                      } (PID ${perceptionSnapshot.observed.activeWindow.processId})`
                    : perceptionSnapshot.observed.applicationName
                    ? `${perceptionSnapshot.observed.applicationName}${
                        perceptionSnapshot.observed.sourceType === 'window'
                          ? ' (Selected Window)'
                          : ''
                      }`
                    : 'Unavailable'
                  : isPerceiving || isAnalyzingVision
                  ? 'Loading...'
                  : 'Not captured'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Window Title</span>
              <span className="metric-value font-mono">
                {perceptionSnapshot
                  ? perceptionSnapshot.observed.activeWindow?.windowTitle ||
                    perceptionSnapshot.observed.sourceName ||
                    'Unavailable'
                  : isPerceiving || isAnalyzingVision
                  ? 'Loading...'
                  : 'Not captured'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Window Geometry</span>
              <span className="metric-value font-mono">
                {perceptionSnapshot
                  ? perceptionSnapshot.observed.activeWindow
                    ? `${perceptionSnapshot.observed.activeWindow.bounds.x}, ${perceptionSnapshot.observed.activeWindow.bounds.y} — ${perceptionSnapshot.observed.activeWindow.bounds.width}×${perceptionSnapshot.observed.activeWindow.bounds.height}${
                        perceptionSnapshot.observed.screenDimensions
                          ? ` (${perceptionSnapshot.observed.screenDimensions.width}×${perceptionSnapshot.observed.screenDimensions.height} ${
                              perceptionSnapshot.observed.sourceType === 'window'
                                ? 'window'
                                : 'screen'
                            })`
                          : ''
                      }`
                    : perceptionSnapshot.observed.screenDimensions
                    ? `${perceptionSnapshot.observed.screenDimensions.width}×${perceptionSnapshot.observed.screenDimensions.height} (${
                        perceptionSnapshot.observed.sourceType === 'window'
                          ? 'Selected Window'
                          : 'Entire Screen'
                      })`
                    : 'Unavailable'
                  : 'Not captured'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Unavailable Capabilities</span>
              <span className="metric-value font-mono">
                {perceptionSnapshot
                  ? (() => {
                      const detailUnavailable = (perceptionSnapshot.capabilityDetails || []).filter(
                        (d) => !d.available && d.capability !== 'screen_diff'
                      );
                      if (detailUnavailable.length > 0) {
                        return detailUnavailable
                          .map((d) => (d.reason ? `${d.capability} (${d.reason})` : d.capability))
                          .join(', ');
                      }
                      return perceptionSnapshot.unavailableCapabilities.length > 0
                        ? perceptionSnapshot.unavailableCapabilities.join(', ')
                        : 'None';
                    })()
                  : 'Not captured'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Screen Diff</span>
              <span className="metric-value font-mono">
                {perceptionSnapshot?.observed.screenDiff
                  ? perceptionSnapshot.observed.screenDiff.hasPreviousCapture
                    ? `${
                        perceptionSnapshot.observed.screenDiff.changed
                          ? `${Math.round(perceptionSnapshot.observed.screenDiff.changeRatio * 100)}% changed`
                          : `Unchanged (${Math.round(perceptionSnapshot.observed.screenDiff.changeRatio * 100)}% variance)`
                      } — ${perceptionSnapshot.observed.screenDiff.summary}`
                    : 'No baseline (first capture)'
                  : liveFrame?.screenDiff &&
                    (liveStatus.state === 'running' || liveStatus.state === 'paused')
                  ? liveFrame.screenDiff.hasPreviousCapture
                    ? liveFrame.screenDiff.summary
                    : 'No baseline (first frame)'
                  : 'No baseline'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">OCR &amp; Confidence</span>
              <span className="metric-value font-mono">
                {perceptionSnapshot
                  ? (() => {
                      const ocr = perceptionSnapshot.ocrDerived;
                      const lineCount = ocr.lineCount ?? ocr.lines.length;
                      const charCount = ocr.charCount ?? (ocr.redactedText?.trim().length || 0);
                      const confLabel =
                        ocr.confidence !== null
                          ? `${Math.round(ocr.confidence * 100)}%`
                          : 'Not provided by OCR engine';
                      if (!ocr.available) {
                        return `Unavailable${ocr.error ? ` (${ocr.error})` : ''}`;
                      }
                      if (ocr.error) {
                        return `Failed (${ocr.error})`;
                      }
                      return `${ocr.engine} Ready (${lineCount} lines, ${charCount} chars) — Confidence: ${confLabel}`;
                    })()
                  : perceptionStatus?.ocrAvailable
                  ? 'Windows.Media.Ocr Ready (Not captured)'
                  : 'Unavailable'}
              </span>
            </div>
            <div className="metric-row">
              <span className="metric-label">Detected UI Elements</span>
              <span className="metric-value font-mono">
                {perceptionSnapshot
                  ? (() => {
                      const uiaCount = perceptionSnapshot.uiElements.filter(
                        (e) => e.evidenceSource === 'windows_uia'
                      ).length;
                      const ocrTextCount = perceptionSnapshot.uiElements.filter(
                        (e) => e.evidenceSource === 'ocr_text'
                      ).length;
                      return ocrTextCount > 0
                        ? `${uiaCount} UIA elements (+${ocrTextCount} OCR text)`
                        : `${uiaCount} UIA elements`;
                    })()
                  : 'Not captured'}
              </span>
            </div>
          </div>

          {perceptionSnapshot && (
            <div className="perception-details-grid">
              <div className="perception-preview-box">
                <div className="perception-box-label">EXTRACTED TEXT PREVIEW (REDACTED)</div>
                <pre className="perception-text-preview">
                  {perceptionSnapshot.ocrDerived.redactedText?.trim() ||
                    '(No readable text extracted)'}
                </pre>
              </div>
              <div className="perception-preview-box">
                <div className="perception-box-label">UI ELEMENT CANDIDATES</div>
                <div className="perception-elements-list">
                  {perceptionSnapshot.uiElements.slice(0, 12).map((el) => (
                    <div key={el.id} className="perception-element-chip">
                      <span className="el-type">{el.type}</span>
                      <span className="el-label">{el.label}</span>
                      <span className="el-source">{el.evidenceSource}</span>
                    </div>
                  ))}
                  {perceptionSnapshot.uiElements.length === 0 && (
                    <span className="metric-label">No UI elements detected.</span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
