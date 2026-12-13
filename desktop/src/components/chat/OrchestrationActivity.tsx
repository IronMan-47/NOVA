import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Clock,
  SkipForward,
  PauseCircle,
  Loader2,
  ShieldAlert,
  Ban,
  Cpu,
  Monitor,
  RotateCcw,
  X,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import type {
  OrchestrationMessageMeta,
  OrchestrationStepView,
} from '../../services/chat/types';
import type { ExecutionStatus } from '../../types/orchestrator';
import type { ScreenCaptureResult } from '../../types/screen';
import './Chat.css';

interface OrchestrationActivityProps {
  orchestration: OrchestrationMessageMeta;
  isLiveRunning: boolean;
  onRetryVisionCapture?: (
    prompt: string,
    options: { captureId: string; previewDataUrl?: string }
  ) => void;
}

const PHASE_STEPS: Array<{ key: 'planning' | 'executing' | 'synthesizing' | 'completed'; label: string }> = [
  { key: 'planning', label: '1. Planning' },
  { key: 'executing', label: '2. Execution' },
  { key: 'synthesizing', label: '3. Synthesis' },
  { key: 'completed', label: '4. Completed' },
];

function formatAgentName(agent: string): string {
  switch (agent) {
    case 'vision':
      return 'VisionAgent';
    case 'desktop_context':
      return 'DesktopContextAgent';
    case 'research':
      return 'ResearchAgent';
    case 'coding':
      return 'CodingAgent';
    case 'synthesizer':
      return 'ResponseSynthesizer';
    default:
      return agent;
  }
}

function formatStepStatusLabel(status: ExecutionStatus): string {
  switch (status) {
    case 'pending':
    case 'received':
    case 'queued':
      return 'Pending';
    case 'running':
      return 'Running';
    case 'completed':
      return 'Completed';
    case 'partially_completed':
      return 'Partial';
    case 'failed':
      return 'Failed';
    case 'timed_out':
      return 'Timed Out';
    case 'cancelled':
      return 'Cancelled';
    case 'skipped':
      return 'Skipped';
    case 'deferred':
      return 'Deferred';
    case 'requires_confirmation':
      return 'Requires Confirmation';
    default:
      return status;
  }
}

function renderStatusIcon(status: ExecutionStatus) {
  switch (status) {
    case 'completed':
    case 'partially_completed':
      return <CheckCircle2 size={12} className="orch-icon-completed" />;
    case 'running':
      return <Loader2 size={12} className="spinning orch-icon-running" />;
    case 'failed':
      return <XCircle size={12} className="orch-icon-failed" />;
    case 'timed_out':
      return <Clock size={12} className="orch-icon-timedout" />;
    case 'cancelled':
      return <Ban size={12} className="orch-icon-cancelled" />;
    case 'skipped':
      return <SkipForward size={12} className="orch-icon-skipped" />;
    case 'deferred':
      return <PauseCircle size={12} className="orch-icon-deferred" />;
    case 'requires_confirmation':
      return <ShieldAlert size={12} className="orch-icon-confirm" />;
    default:
      return <Clock size={12} className="orch-icon-pending" />;
  }
}

function getPhaseRank(phase: OrchestrationMessageMeta['phase']): number {
  switch (phase) {
    case 'planning':
      return 0;
    case 'executing':
      return 1;
    case 'synthesizing':
      return 2;
    case 'completed':
    case 'failed':
    case 'cancelled':
    case 'timed_out':
      return 3;
    default:
      return 0;
  }
}

function formatDuration(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const OrchestrationActivity: React.FC<OrchestrationActivityProps> = ({
  orchestration,
  isLiveRunning,
  onRetryVisionCapture,
}) => {
  const [expanded, setExpanded] = useState<boolean>(isLiveRunning);
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [pendingCapture, setPendingCapture] = useState<ScreenCaptureResult | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);

  useEffect(() => {
    if (isLiveRunning) {
      setExpanded(true);
    }
  }, [isLiveRunning]);

  const currentRank = getPhaseRank(orchestration.phase);
  const completedCount = orchestration.steps.filter((s) => s.status === 'completed').length;
  const totalCount = orchestration.steps.length;
  const terminalIsIssue =
    orchestration.phase === 'failed' ||
    orchestration.phase === 'cancelled' ||
    orchestration.phase === 'timed_out';

  const handleCaptureForRetry = async () => {
    setCaptureError(null);
    setIsCapturing(true);
    try {
      if (!window.electronAPI?.captureScreen) {
        throw new Error('Desktop screen capture IPC is unavailable.');
      }
      const res = await window.electronAPI.captureScreen();
      setPendingCapture(res);
      setShowConsentModal(false);
    } catch (err: any) {
      setCaptureError(err?.message || 'Screen capture failed.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleDiscardPendingCapture = () => {
    if (pendingCapture && window.electronAPI?.discardCapture) {
      window.electronAPI.discardCapture(pendingCapture.captureId);
    }
    setPendingCapture(null);
    setCaptureError(null);
  };

  const handleExecuteRetry = () => {
    if (!pendingCapture || !onRetryVisionCapture) return;
    const retryPrompt =
      orchestration.retryUserText ||
      'Describe the applications and important information visible on my screen.';
    const { captureId, previewDataUrl } = pendingCapture;
    setPendingCapture(null);
    onRetryVisionCapture(retryPrompt, { captureId, previewDataUrl });
  };

  return (
    <div className="orchestration-activity-shell">
      {/* Compact Collapsible Summary Bar */}
      <button
        type="button"
        className={`orchestration-summary-bar phase-${orchestration.phase}`}
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-label="Toggle orchestration execution details"
      >
        <div className="orch-summary-left">
          {isLiveRunning ? (
            <Loader2 size={13} className="spinning orch-icon-running" />
          ) : terminalIsIssue ? (
            renderStatusIcon(orchestration.status)
          ) : (
            <CheckCircle2 size={13} className="orch-icon-completed" />
          )}
          <span className="orch-summary-title">ORCHESTRATION</span>
          <span className="orch-stage-pill">{orchestration.stageLabel}</span>
          {totalCount > 0 && (
            <span className="orch-step-count">
              {completedCount}/{totalCount} step{totalCount === 1 ? '' : 's'}
            </span>
          )}
          {typeof orchestration.durationMs === 'number' && !isLiveRunning && (
            <span className="orch-duration-pill">{formatDuration(orchestration.durationMs)}</span>
          )}
        </div>
        <div className="orch-summary-right">
          <span className="orch-expand-hint">{expanded ? 'Hide details' : 'Details'}</span>
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </div>
      </button>

      {/* Expandable Supplementary Activity Body */}
      {expanded && (
        <div className="orchestration-details-panel">
          {/* 4-Stage Pipeline Indicator */}
          <div className="orch-phases-strip" role="list" aria-label="Orchestration phases">
            {PHASE_STEPS.map((ps, idx) => {
              const isDone = idx < currentRank || (!isLiveRunning && idx === 3 && !terminalIsIssue);
              const isActive = isLiveRunning && idx === currentRank;
              const isFailedFinal = terminalIsIssue && idx === 3;
              const cls = isFailedFinal
                ? 'phase-node issue'
                : isActive
                ? 'phase-node active'
                : isDone
                ? 'phase-node done'
                : 'phase-node pending';
              return (
                <div key={ps.key} className={cls} role="listitem">
                  <span>
                    {isFailedFinal
                      ? `4. ${formatStepStatusLabel(orchestration.status)}`
                      : ps.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Agent Plan Steps */}
          {orchestration.steps.length > 0 && (
            <div className="orch-steps-list">
              {orchestration.steps.map((step: OrchestrationStepView) => (
                <div key={step.stepId} className={`orch-step-row status-${step.status}`}>
                  <div className="orch-step-header">
                    <div className="orch-step-title-group">
                      {renderStatusIcon(step.status)}
                      <span className="orch-agent-name">{formatAgentName(step.agent)}</span>
                      <span className={`orch-status-badge status-${step.status}`}>
                        {formatStepStatusLabel(step.status)}
                      </span>
                    </div>
                    {typeof step.durationMs === 'number' && step.durationMs > 0 && (
                      <span className="orch-step-time">{formatDuration(step.durationMs)}</span>
                    )}
                  </div>
                  <div className="orch-step-desc">{step.description}</div>
                  {step.statusMessage &&
                    step.status !== 'deferred' &&
                    step.status !== 'failed' && (
                      <div className="orch-step-note">{step.statusMessage}</div>
                    )}
                  {step.status === 'deferred' && (
                    <div className="orch-step-deferred-note">
                      Deferred agent — planned safely and left unexecuted.
                    </div>
                  )}
                  {step.warning && (
                    <div className="orch-step-warning">
                      <AlertTriangle size={11} /> <span>{step.warning}</span>
                    </div>
                  )}
                  {step.error && (
                    <div className="orch-step-error">
                      <XCircle size={11} /> <span>{step.error}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Live / Recorded IPC Progress Events */}
          {orchestration.events.length > 0 && (
            <div className="orch-events-timeline">
              {orchestration.events.map((ev, i) => (
                <div key={`${ev.stage}-${i}`} className="orch-event-line">
                  <span className="orch-event-time">+{formatDuration(ev.elapsedMs) || '0ms'}</span>
                  <span className="orch-event-stage">{ev.stage}</span>
                  <span className="orch-event-msg">{ev.message}</span>
                </div>
              ))}
            </div>
          )}

          {/* Models & Warnings Footer */}
          {(orchestration.modelsUsed.length > 0 || orchestration.warnings.length > 0) && (
            <div className="orch-meta-footer">
              {orchestration.modelsUsed.length > 0 && (
                <div className="orch-models-row">
                  <Cpu size={11} />
                  <span>Models: {orchestration.modelsUsed.join(', ')}</span>
                </div>
              )}
              {orchestration.warnings.length > 0 && (
                <div className="orch-warnings-box">
                  {orchestration.warnings.map((w, idx) => (
                    <div key={idx} className="orch-warning-line">
                      <AlertTriangle size={11} /> <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Missing Vision Capture Action Guidance Card (Section 5) */}
      {orchestration.requiresVisionCapture && !isLiveRunning && (
        <div className="vision-capture-guidance-card">
          <div className="vision-guidance-header">
            <Monitor size={14} className="text-cyan" />
            <span>FRESH SCREEN CAPTURE REQUIRED</span>
          </div>

          {!pendingCapture ? (
            <div className="vision-guidance-actions">
              <button
                type="button"
                className="vision-guidance-btn primary"
                onClick={() => setShowConsentModal(true)}
                disabled={isCapturing}
              >
                <Monitor size={13} />
                <span>{isCapturing ? 'Capturing...' : 'Capture Screen to Retry'}</span>
              </button>
              {captureError && <span className="vision-guidance-error">{captureError}</span>}
            </div>
          ) : (
            <div className="vision-preview-retry-box">
              <div className="vision-preview-meta-row">
                <img
                  src={pendingCapture.previewDataUrl}
                  alt="Captured Screen Preview"
                  className="vision-retry-thumb"
                />
                <div className="vision-retry-info">
                  <div className="vision-retry-title">
                    Preview Ready ({pendingCapture.width}×{pendingCapture.height})
                  </div>
                  <div className="vision-retry-sub">
                    Single-use local capture ready. Review preview before retrying.
                  </div>
                </div>
              </div>
              <div className="vision-guidance-actions">
                <button
                  type="button"
                  className="vision-guidance-btn primary"
                  onClick={handleExecuteRetry}
                >
                  <RotateCcw size={12} />
                  <span>Analyze Captured Screen</span>
                </button>
                <button
                  type="button"
                  className="vision-guidance-btn secondary"
                  onClick={handleCaptureForRetry}
                  disabled={isCapturing}
                >
                  <span>Retake</span>
                </button>
                <button
                  type="button"
                  className="vision-guidance-btn ghost"
                  onClick={handleDiscardPendingCapture}
                >
                  <X size={12} />
                  <span>Discard</span>
                </button>
              </div>
            </div>
          )}

          {showConsentModal && (
            <div className="capture-modal-overlay" role="dialog" aria-label="Screen Capture Consent">
              <div className="capture-modal-box">
                <div className="capture-modal-header">
                  <Monitor size={16} className="text-cyan" />
                  <span>DESKTOP CONTEXT CAPTURE</span>
                </div>
                <div className="capture-modal-body">
                  <p>
                    AURA needs your explicit permission to capture your{' '}
                    <strong>Primary Display</strong> and retry the vision request locally.
                  </p>
                  <div className="capture-modal-privacy">
                    <ShieldCheck size={12} style={{ display: 'inline', marginRight: 4 }} />
                    <span>Zero telemetry: Single-use capture stays on this device.</span>
                  </div>
                  {captureError && (
                    <div style={{ color: '#f87171', fontSize: '11px', marginTop: 6 }}>
                      {captureError}
                    </div>
                  )}
                </div>
                <div className="capture-modal-actions">
                  <button
                    type="button"
                    className="modal-btn cancel"
                    onClick={() => {
                      setShowConsentModal(false);
                      setCaptureError(null);
                    }}
                    disabled={isCapturing}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="modal-btn confirm"
                    onClick={handleCaptureForRetry}
                    disabled={isCapturing}
                  >
                    {isCapturing ? 'Capturing...' : 'Capture Desktop'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
