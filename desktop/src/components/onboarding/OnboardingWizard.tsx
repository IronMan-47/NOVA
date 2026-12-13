import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  User,
  XCircle,
} from 'lucide-react';
import { NovaOrb3D } from '../orb/NovaOrb3D';
import {
  DEFAULT_EMPTY_PROFILE,
  EXPLANATION_DEPTH_OPTIONS,
  LEARNING_STYLE_OPTIONS,
  PREFERRED_LANGUAGE_OPTIONS,
  RESPONSE_STYLE_OPTIONS,
  SKILL_SUGGESTIONS,
  TECHNICAL_INTEREST_SUGGESTIONS,
  type ExplanationDepthPreference,
  type PreferredLanguageCode,
  type ResponseStylePreference,
  type UserPersonalProfile,
} from '../../types/personalContext';
import type {
  ModelPullProgressEvent,
  OllamaReadinessReport,
  OnboardingStateSnapshot,
} from '../../types/onboarding';
import { VoiceService } from '../../services/voice/voiceService';
import './OnboardingWizard.css';

export interface OnboardingWizardProps {
  initialState?: OnboardingStateSnapshot | null;
  onComplete: (result: {
    snapshot: OnboardingStateSnapshot;
    readiness: OllamaReadinessReport | null;
  }) => void;
  onCancelReopen?: () => void;
  isReopened?: boolean;
}

const STEP_LABELS = [
  'Welcome',
  'Profile',
  'Ollama',
  'Models',
  'Preferences',
  'Complete',
];

function formatModelSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return 'Size unavailable';
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb.toFixed(1)} GB`;
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  initialState,
  onComplete,
  onCancelReopen,
  isReopened = false,
}) => {
  const [step, setStep] = useState<number>(1);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Registration & profile state (starts cleanly empty on fresh installs)
  const [name, setName] = useState(initialState?.profile?.name || '');
  const [role, setRole] = useState(initialState?.profile?.role || '');
  const [institution, setInstitution] = useState(initialState?.profile?.institution || '');
  const [technicalInterests, setTechnicalInterests] = useState<string[]>(
    initialState?.profile?.technicalInterests || []
  );
  const [customInterest, setCustomInterest] = useState('');
  const [skills, setSkills] = useState<string[]>(initialState?.profile?.skills || []);
  const [customSkill, setCustomSkill] = useState('');
  const [learningPreferences, setLearningPreferences] = useState<string[]>(
    initialState?.profile?.learningPreferences || []
  );
  const [explanationDepth, setExplanationDepth] = useState<ExplanationDepthPreference>(
    initialState?.profile?.explanationDepth || 'balanced'
  );
  const [responseStyle, setResponseStyle] = useState<ResponseStylePreference>(
    initialState?.profile?.responseStyle || 'conversational'
  );
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguageCode>(
    initialState?.preferredLanguage || initialState?.profile?.preferredLanguage || 'en'
  );
  const [autoSpokenResponses, setAutoSpokenResponses] = useState<boolean>(
    initialState?.autoSpokenResponses ?? false
  );
  const [personalizationEnabled, setPersonalizationEnabled] = useState<boolean>(
    initialState?.hasExistingProfile
      ? Boolean(initialState.profile.personalizationEnabled)
      : true
  );

  // Ollama & model readiness state
  const [readiness, setReadiness] = useState<OllamaReadinessReport | null>(null);
  const [isCheckingOllama, setIsCheckingOllama] = useState(false);
  const [copiedCmdModel, setCopiedCmdModel] = useState<string | null>(null);
  const [confirmDownloadModel, setConfirmDownloadModel] = useState<string | null>(null);
  const [pullProgress, setPullProgress] = useState<ModelPullProgressEvent | null>(null);
  const [isPulling, setIsPulling] = useState(false);
  const [pullError, setPullError] = useState<string | null>(null);

  const checkOllamaEnvironment = async () => {
    setIsCheckingOllama(true);
    try {
      if (typeof window !== 'undefined' && window.electronAPI?.modelCheckReadiness) {
        const report = await window.electronAPI.modelCheckReadiness();
        setReadiness(report);
      } else {
        setReadiness({
          checkedAt: Date.now(),
          endpoint: 'http://127.0.0.1:11434',
          installState: 'not_detected',
          reachable: false,
          executableDetected: false,
          statusDetail: 'Electron desktop bridge unavailable in browser preview mode.',
          readinessLevel: 'ollama_unavailable',
          chatReady: false,
          visionReady: false,
          fullyReady: false,
          requiredModels: [],
          installedModelNames: [],
          downloadUrl: 'https://ollama.com/download/windows',
        });
      }
    } finally {
      setIsCheckingOllama(false);
    }
  };

  useEffect(() => {
    if (step === 3 && !readiness) {
      checkOllamaEnvironment();
    }
  }, [step]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronAPI?.onModelPullProgress) return;
    return window.electronAPI.onModelPullProgress((evt) => {
      setPullProgress(evt);
    });
  }, []);

  const toggleSelection = (list: string[], value: string, setter: (next: string[]) => void) => {
    if (list.includes(value)) {
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  };

  const addCustomTag = (
    raw: string,
    list: string[],
    setter: (next: string[]) => void,
    clearInput: () => void
  ) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!list.includes(trimmed)) {
      setter([...list, trimmed]);
    }
    clearInput();
  };

  const handleCopyCommand = async (modelName: string, command: string) => {
    try {
      await navigator.clipboard?.writeText(command);
      setCopiedCmdModel(modelName);
      setTimeout(() => setCopiedCmdModel(null), 2000);
    } catch {}
  };

  const handleConfirmedDownload = async (modelName: string) => {
    if (!window.electronAPI?.modelPullRequired) return;
    setConfirmDownloadModel(null);
    setPullError(null);
    setIsPulling(true);
    setPullProgress({ modelName, status: 'starting', percent: 0 });
    try {
      const res = await window.electronAPI.modelPullRequired({
        modelName,
        confirmed: true,
      });
      if (res.readiness) {
        setReadiness(res.readiness);
      } else {
        await checkOllamaEnvironment();
      }
      if (!res.ok && !res.alreadyInstalled) {
        setPullError(res.error || `Failed to download ${modelName}.`);
      }
    } catch (err: any) {
      setPullError(err?.message || 'Model download failed.');
    } finally {
      setIsPulling(false);
    }
  };

  const handleCancelDownload = async () => {
    if (!pullProgress?.modelName || !window.electronAPI?.modelCancelPull) return;
    await window.electronAPI.modelCancelPull(pullProgress.modelName);
  };

  const handleNext = () => {
    setValidationError(null);
    if (step === 2 && !name.trim()) {
      setValidationError('Please enter your preferred name / display name before continuing.');
      return;
    }
    setStep((s) => Math.min(6, s + 1));
  };

  const handleFinish = async () => {
    setSubmitError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setStep(2);
      setValidationError('Preferred name / Display name is required.');
      return;
    }

    const builtProfile: UserPersonalProfile = {
      ...DEFAULT_EMPTY_PROFILE,
      ...(initialState?.profile || {}),
      name: trimmedName,
      role: role.trim(),
      institution: institution.trim(),
      technicalInterests,
      skills,
      learningPreferences,
      explanationDepth,
      responseStyle,
      preferredLanguage,
      personalizationEnabled,
      lastUpdated: Date.now(),
    };

    setIsSubmitting(true);
    try {
      VoiceService.getInstance().setSttLanguage(preferredLanguage);

      if (window.electronAPI?.onboardingComplete) {
        const res = await window.electronAPI.onboardingComplete({
          profile: builtProfile,
          preferredLanguage,
          autoSpokenResponses,
        });
        if (!res.ok || !res.snapshot) {
          setSubmitError(res.error || 'Could not complete onboarding setup.');
          return;
        }
        onComplete({ snapshot: res.snapshot, readiness });
      } else {
        onComplete({
          snapshot: {
            needsOnboarding: false,
            onboardingCompleted: true,
            hasExistingProfile: true,
            isMigratedFromAura: false,
            profile: builtProfile,
            preferredLanguage,
            autoSpokenResponses,
          },
          readiness,
        });
      }
    } catch (err: any) {
      setSubmitError(err?.message || 'Unexpected error saving local setup.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const orbState = isCheckingOllama || isPulling
    ? 'thinking'
    : step === 3 && readiness && !readiness.reachable
      ? 'error'
      : 'idle';

  return (
    <div className="nova-onboarding-overlay" data-testid="nova-onboarding-wizard">
      <div className="nova-onboarding-card">
        {/* Top Bar & Step Indicator */}
        <div className="onboarding-header">
          <div className="onboarding-brand">
            <NovaOrb3D size="mini" state={orbState} interactive={false} />
            <div>
              <span className="onboarding-brand-title">NOVA SETUP</span>
              <span className="onboarding-brand-sub">
                Neural Orchestration and Virtual Assistant
              </span>
            </div>
          </div>

          <div className="onboarding-step-pills" aria-label="Onboarding steps">
            {STEP_LABELS.map((label, idx) => {
              const stepNum = idx + 1;
              const isActive = step === stepNum;
              const isDone = step > stepNum;
              return (
                <span
                  key={label}
                  className={`onboarding-step-pill ${isActive ? 'active' : ''} ${
                    isDone ? 'completed' : ''
                  }`}
                >
                  {isDone ? <Check size={10} /> : <span>{stepNum}.</span>}
                  <span>{label}</span>
                </span>
              );
            })}
          </div>
        </div>

        {/* Step Content */}
        <div className="onboarding-body">
          {step === 1 && (
            <div className="onboarding-hero">
              <NovaOrb3D size="medium" state="idle" interactive={false} />
              <h1 className="onboarding-title">Welcome to NOVA</h1>
              <p className="onboarding-subtitle">
                Neural Orchestration and Virtual Assistant runs privately on your Windows PC using local AI models. Let us set up your local profile and verify your Ollama environment in a few quick steps.
              </p>

              <div className="onboarding-notice-banner">
                <ShieldCheck size={18} />
                <div>
                  <strong>100% Local-First Setup:</strong> Your profile stays strictly on this Windows user account. No online account, email, password, or cloud sync is required.
                </div>
              </div>

              {initialState?.isMigratedFromAura && (
                <div className="onboarding-notice-banner success">
                  <CheckCircle2 size={18} />
                  <div>
                    <strong>Legacy AURA Data Detected:</strong> Your existing AURA settings and conversations are preserved safely without overwriting your data.
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <>
              <div>
                <h2 className="onboarding-title">Create Your Local Profile</h2>
                <p className="onboarding-subtitle">
                  Tell NOVA who is using this workstation. Only your display name is required; all other fields are optional and editable later in Profile.
                </p>
              </div>

              <div className="onboarding-form-grid">
                <div className="onboarding-field">
                  <label className="onboarding-label" htmlFor="nova-reg-name">
                    <User size={13} /> Preferred Name / Display Name <span className="required-star">*</span>
                  </label>
                  <input
                    id="nova-reg-name"
                    type="text"
                    className="onboarding-input"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    placeholder="Enter how NOVA should address you"
                  />
                  {validationError && (
                    <span className="onboarding-validation-error" role="alert">
                      {validationError}
                    </span>
                  )}
                </div>

                <div className="onboarding-field">
                  <label className="onboarding-label" htmlFor="nova-reg-role">
                    Role or Occupation (Optional)
                  </label>
                  <input
                    id="nova-reg-role"
                    type="text"
                    className="onboarding-input"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="e.g. Developer, Student, Researcher"
                  />
                </div>

                <div className="onboarding-field full-width">
                  <label className="onboarding-label" htmlFor="nova-reg-org">
                    College, University, or Organization (Optional)
                  </label>
                  <input
                    id="nova-reg-org"
                    type="text"
                    className="onboarding-input"
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="e.g. Acme Engineering or University name"
                  />
                </div>

                <div className="onboarding-field full-width">
                  <label className="onboarding-label">Technical Interests (Optional)</label>
                  <div className="onboarding-chips-wrap">
                    {Array.from(new Set([...TECHNICAL_INTEREST_SUGGESTIONS, ...technicalInterests])).map(
                      (item) => (
                        <button
                          key={item}
                          type="button"
                          className={`onboarding-chip ${
                            technicalInterests.includes(item) ? 'selected' : ''
                          }`}
                          onClick={() =>
                            toggleSelection(technicalInterests, item, setTechnicalInterests)
                          }
                        >
                          {item}
                        </button>
                      )
                    )}
                  </div>
                  <div className="onboarding-add-row">
                    <input
                      type="text"
                      className="onboarding-input"
                      value={customInterest}
                      onChange={(e) => setCustomInterest(e.target.value)}
                      placeholder="Add another technical interest..."
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomTag(
                            customInterest,
                            technicalInterests,
                            setTechnicalInterests,
                            () => setCustomInterest('')
                          );
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="onboarding-btn secondary"
                      onClick={() =>
                        addCustomTag(
                          customInterest,
                          technicalInterests,
                          setTechnicalInterests,
                          () => setCustomInterest('')
                        )
                      }
                    >
                      Add
                    </button>
                  </div>
                </div>

                <div className="onboarding-field full-width">
                  <label className="onboarding-label">Skills &amp; Areas of Expertise (Optional)</label>
                  <div className="onboarding-chips-wrap">
                    {Array.from(new Set([...SKILL_SUGGESTIONS, ...skills])).map((item) => (
                      <button
                        key={item}
                        type="button"
                        className={`onboarding-chip ${skills.includes(item) ? 'selected' : ''}`}
                        onClick={() => toggleSelection(skills, item, setSkills)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                  <div className="onboarding-add-row">
                    <input
                      type="text"
                      className="onboarding-input"
                      value={customSkill}
                      onChange={(e) => setCustomSkill(e.target.value)}
                      placeholder="Add another skill..."
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomTag(customSkill, skills, setSkills, () => setCustomSkill(''));
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="onboarding-btn secondary"
                      onClick={() =>
                        addCustomTag(customSkill, skills, setSkills, () => setCustomSkill(''))
                      }
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div>
                <h2 className="onboarding-title">Verify Local Ollama Service</h2>
                <p className="onboarding-subtitle">
                  NOVA inspects your loopback Ollama runtime (`http://127.0.0.1:11434/api/version`) so AI stays private on this machine.
                </p>
              </div>

              <div className="onboarding-panel-card">
                <div className="model-card-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Cpu size={16} />
                    <strong>Local Ollama Daemon</strong>
                  </div>
                  {isCheckingOllama ? (
                    <span className="model-status-badge missing">
                      <Loader2 size={11} className="spinning" /> Checking...
                    </span>
                  ) : readiness?.reachable ? (
                    <span className="model-status-badge installed">
                      Available • v{readiness.ollamaVersion || 'Detected'}
                    </span>
                  ) : readiness?.installState === 'service_not_running' ? (
                    <span className="model-status-badge missing">
                      Installed — Service Not Running
                    </span>
                  ) : (
                    <span className="model-status-badge missing">API Not Responding</span>
                  )}
                </div>

                {readiness && (
                  <div
                    className={`onboarding-notice-banner ${
                      readiness.reachable ? 'success' : 'warning'
                    }`}
                  >
                    {readiness.reachable ? (
                      <CheckCircle2 size={18} />
                    ) : (
                      <AlertTriangle size={18} />
                    )}
                    <div>{readiness.statusDetail}</div>
                  </div>
                )}

                {!readiness?.reachable && (
                  <div className="onboarding-panel-card" style={{ background: 'rgba(6, 12, 24, 0.7)' }}>
                    <strong>Setup Instructions:</strong>
                    <ol style={{ margin: '4px 0 0 18px', fontSize: '12.5px', lineHeight: 1.6, color: '#cbd5e1' }}>
                      {readiness?.installState === 'service_not_running' ? (
                        <li>Launch Ollama from your Windows Start Menu or run <code>ollama serve</code> in a terminal.</li>
                      ) : (
                        <li>Download and install Ollama for Windows if not already installed in a custom directory.</li>
                      )}
                      <li>Ensure Ollama is listening on <code>http://127.0.0.1:11434</code>.</li>
                      <li>Click <strong>Retry Connection</strong> below once started.</li>
                    </ol>
                  </div>
                )}

                <div className="model-actions-row">
                  <button
                    type="button"
                    className="onboarding-btn secondary"
                    onClick={checkOllamaEnvironment}
                    disabled={isCheckingOllama}
                  >
                    <RefreshCw size={13} className={isCheckingOllama ? 'spinning' : ''} /> Retry Connection
                  </button>
                  <button
                    type="button"
                    className="onboarding-btn secondary"
                    onClick={() =>
                      window.electronAPI?.openExternal?.('https://ollama.com/download/windows')
                    }
                  >
                    <ExternalLink size={13} /> Download Ollama for Windows
                  </button>
                </div>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h2 className="onboarding-title">Local Model Readiness</h2>
                  <p className="onboarding-subtitle">
                    Exact model check against your live Ollama inventory (`GET /api/tags`).
                  </p>
                </div>
                <button
                  type="button"
                  className="onboarding-btn secondary"
                  onClick={checkOllamaEnvironment}
                  disabled={isCheckingOllama}
                >
                  <RefreshCw size={13} className={isCheckingOllama ? 'spinning' : ''} /> Recheck Models
                </button>
              </div>

              {readiness && (
                <div
                  className={`onboarding-notice-banner ${
                    readiness.fullyReady
                      ? 'success'
                      : readiness.chatReady
                        ? 'warning'
                        : 'error'
                  }`}
                >
                  {readiness.fullyReady ? (
                    <CheckCircle2 size={18} />
                  ) : (
                    <AlertTriangle size={18} />
                  )}
                  <div>
                    {readiness.fullyReady && (
                      <span>
                        <strong>All Required Models Ready:</strong> Local chat and desktop vision analysis are both operational.
                      </span>
                    )}
                    {!readiness.fullyReady && readiness.chatReady && (
                      <span>
                        <strong>Chat Ready (Vision Unavailable):</strong> Normal local chat is ready. Desktop vision analysis remains unavailable until the vision model is installed.
                      </span>
                    )}
                    {!readiness.chatReady && (
                      <span>
                        <strong>Local Chat Not Ready:</strong> The required default text model is missing (or Ollama is offline). Pull the missing model below, then click Recheck Models.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {pullError && (
                <div className="onboarding-notice-banner error">
                  <XCircle size={18} />
                  <div>{pullError}</div>
                </div>
              )}

              {(readiness?.requiredModels || []).map((model) => {
                const isThisPulling = isPulling && pullProgress?.modelName === model.name;
                return (
                  <div key={model.name} className="onboarding-panel-card">
                    <div className="model-card-header">
                      <div>
                        <strong style={{ fontSize: 14 }}>{model.name}</strong>{' '}
                        <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
                          • {model.role} ({model.required ? 'Required for Chat' : 'Optional Vision Capability'})
                        </span>
                      </div>
                      <span
                        className={`model-status-badge ${model.installed ? 'installed' : 'missing'}`}
                      >
                        {model.installed
                          ? `Installed (${formatModelSize(model.sizeBytes)})`
                          : 'Missing'}
                      </span>
                    </div>

                    <div style={{ fontSize: 12, color: '#94a3b8' }}>{model.description}</div>

                    {!model.installed && (
                      <>
                        <div className="model-cmd-bar">
                          <code>{model.pullCommand}</code>
                          <button
                            type="button"
                            className="onboarding-btn secondary"
                            style={{ padding: '4px 10px', fontSize: 11 }}
                            onClick={() => handleCopyCommand(model.name, model.pullCommand)}
                          >
                            {copiedCmdModel === model.name ? (
                              <>
                                <Check size={11} /> Copied
                              </>
                            ) : (
                              <>
                                <Copy size={11} /> Copy Command
                              </>
                            )}
                          </button>
                        </div>

                        {readiness?.reachable && !isThisPulling && (
                          <div className="model-actions-row">
                            {confirmDownloadModel === model.name ? (
                              <div className="onboarding-notice-banner warning" style={{ width: '100%' }}>
                                <div style={{ flex: 1 }}>
                                  Confirm downloading <strong>{model.name}</strong> locally via Ollama (`{model.pullCommand}`)? This may transfer several gigabytes over your connection.
                                </div>
                                <div className="model-actions-row">
                                  <button
                                    type="button"
                                    className="onboarding-btn primary"
                                    style={{ padding: '5px 12px', fontSize: 11.5 }}
                                    onClick={() => handleConfirmedDownload(model.name)}
                                  >
                                    Confirm Download
                                  </button>
                                  <button
                                    type="button"
                                    className="onboarding-btn secondary"
                                    style={{ padding: '5px 10px', fontSize: 11.5 }}
                                    onClick={() => setConfirmDownloadModel(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="onboarding-btn secondary"
                                style={{ padding: '6px 12px', fontSize: 12 }}
                                disabled={isPulling}
                                onClick={() => setConfirmDownloadModel(model.name)}
                              >
                                <Download size={12} /> Download Model Inside NOVA
                              </button>
                            )}
                          </div>
                        )}

                        {isThisPulling && pullProgress && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                              <span>
                                {pullProgress.status}
                                {pullProgress.percent !== undefined ? ` (${pullProgress.percent}%)` : ''}
                              </span>
                              <button
                                type="button"
                                className="onboarding-btn secondary"
                                style={{ padding: '2px 8px', fontSize: 11 }}
                                onClick={handleCancelDownload}
                              >
                                Cancel
                              </button>
                            </div>
                            <div className="onboarding-progress-track">
                              <div
                                className="onboarding-progress-fill"
                                style={{ width: `${pullProgress.percent ?? 15}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {step === 5 && (
            <>
              <div>
                <h2 className="onboarding-title">Assistant Preferences</h2>
                <p className="onboarding-subtitle">
                  Customize how NOVA explains concepts, structures answers, and handles language.
                </p>
              </div>

              <div className="onboarding-field">
                <label className="onboarding-label">Preferred Learning Style (Optional)</label>
                <div className="onboarding-chips-wrap">
                  {LEARNING_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`onboarding-chip ${
                        learningPreferences.includes(opt) ? 'selected' : ''
                      }`}
                      onClick={() =>
                        toggleSelection(learningPreferences, opt, setLearningPreferences)
                      }
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="onboarding-field">
                <label className="onboarding-label">Preferred Explanation Depth</label>
                <div className="onboarding-option-cards">
                  {EXPLANATION_DEPTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`onboarding-option-card ${
                        explanationDepth === opt.id ? 'selected' : ''
                      }`}
                      onClick={() => setExplanationDepth(opt.id)}
                    >
                      <span className="onboarding-option-title">{opt.label}</span>
                      <span className="onboarding-option-desc">{opt.description}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="onboarding-field">
                <label className="onboarding-label">Preferred Response Style</label>
                <div className="onboarding-option-cards">
                  {RESPONSE_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`onboarding-option-card ${
                        responseStyle === opt.id ? 'selected' : ''
                      }`}
                      onClick={() => setResponseStyle(opt.id)}
                    >
                      <span className="onboarding-option-title">{opt.label}</span>
                      <span className="onboarding-option-desc">{opt.description}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="onboarding-form-grid">
                <div className="onboarding-field">
                  <label className="onboarding-label" htmlFor="nova-pref-lang">
                    Preferred Language
                  </label>
                  <select
                    id="nova-pref-lang"
                    className="onboarding-select"
                    value={preferredLanguage}
                    onChange={(e) => setPreferredLanguage(e.target.value as PreferredLanguageCode)}
                  >
                    {PREFERRED_LANGUAGE_OPTIONS.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="onboarding-field" style={{ justifyContent: 'center' }}>
                  <label className="onboarding-label" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={personalizationEnabled}
                      onChange={(e) => setPersonalizationEnabled(e.target.checked)}
                    />
                    <span>Enable local profile personalization</span>
                  </label>
                  <label className="onboarding-label" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={autoSpokenResponses}
                      onChange={(e) => setAutoSpokenResponses(e.target.checked)}
                    />
                    <span>Auto-play concise Piper TTS spoken summaries</span>
                  </label>
                </div>
              </div>
            </>
          )}

          {step === 6 && (
            <>
              <div className="onboarding-hero" style={{ paddingBottom: 0 }}>
                <Sparkles size={26} className="text-accent" />
                <h2 className="onboarding-title">Setup Ready to Complete</h2>
                <p className="onboarding-subtitle">
                  Review your local NOVA profile and readiness status. You can modify your profile or recheck Ollama models anytime from Profile and Settings.
                </p>
              </div>

              <div className="onboarding-panel-card">
                <div><strong>Display Name:</strong> {name.trim()}</div>
                {role.trim() && <div><strong>Role:</strong> {role.trim()}</div>}
                {institution.trim() && <div><strong>Organization:</strong> {institution.trim()}</div>}
                <div>
                  <strong>Style &amp; Depth:</strong> {responseStyle} • {explanationDepth} • Language: {preferredLanguage.toUpperCase()}
                </div>
                <div>
                  <strong>Model Readiness:</strong>{' '}
                  {readiness?.fullyReady
                    ? 'Fully Ready (Chat + Vision)'
                    : readiness?.chatReady
                      ? 'Chat Ready (Vision model missing)'
                      : readiness?.reachable
                        ? 'Default chat model missing — pull required before chat'
                        : 'Ollama service unavailable — start Ollama when ready'}
                </div>
              </div>

              {submitError && (
                <div className="onboarding-notice-banner error">
                  <XCircle size={18} />
                  <div>{submitError}</div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Controls */}
        <div className="onboarding-footer">
          <div>
            {step > 1 ? (
              <button
                type="button"
                className="onboarding-btn secondary"
                onClick={() => {
                  setValidationError(null);
                  setStep((s) => Math.max(1, s - 1));
                }}
              >
                <ArrowLeft size={14} /> Back
              </button>
            ) : isReopened && onCancelReopen ? (
              <button
                type="button"
                className="onboarding-btn secondary"
                onClick={onCancelReopen}
              >
                Return to Assistant
              </button>
            ) : (
              <span style={{ fontSize: 11.5, color: '#64748b' }}>
                Local Windows storage • Zero telemetry
              </span>
            )}
          </div>

          <div>
            {step < 6 ? (
              <button
                type="button"
                className="onboarding-btn primary"
                onClick={handleNext}
              >
                <span>Continue</span>
                <ArrowRight size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="onboarding-btn primary"
                onClick={handleFinish}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={14} className="spinning" /> Saving Local Setup...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={14} /> Complete Setup &amp; Launch NOVA
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
