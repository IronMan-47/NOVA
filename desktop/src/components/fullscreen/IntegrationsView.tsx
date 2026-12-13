import React, { useState, useEffect } from 'react';
import {
  McpServerConfig,
  GmailAuthConfig,
} from '../../../electron/mcp/types';
import {
  Layers,
  Mail,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Key,
  Lock,
  Unplug,
  Info,
  CloudSun,
  Globe,
  Trash2,
} from 'lucide-react';
import './IntegrationsView.css';

interface ApprovedMcpTool {
  name: string;
  permission: 'READ ONLY' | 'HUMAN CONFIRMATION';
}

const APPROVED_GMAIL_TOOLS: ApprovedMcpTool[] = [
  { name: 'search_threads', permission: 'READ ONLY' },
  { name: 'get_thread', permission: 'READ ONLY' },
  { name: 'list_labels', permission: 'READ ONLY' },
  { name: 'list_drafts', permission: 'READ ONLY' },
  { name: 'create_draft', permission: 'HUMAN CONFIRMATION' },
];

export const IntegrationsView: React.FC = () => {
  const [servers, setServers] = useState<McpServerConfig[]>([]);
  const [gmailAuth, setGmailAuth] = useState<GmailAuthConfig>({
    clientId: '',
    clientSecret: '',
    userEmail: '',
  });
  const [isEditingGmail, setIsEditingGmail] = useState(false);
  const [inputClientId, setInputClientId] = useState('');
  const [inputClientSecret, setInputClientSecret] = useState('');
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  // Open-Meteo Weather State (populated from persisted Electron settings)
  const [defaultLocation, setDefaultLocation] = useState<string>('');
  const [weatherLoaded, setWeatherLoaded] = useState<boolean>(false);
  const [isEditingLocation, setIsEditingLocation] = useState(false);
  const [inputLocation, setInputLocation] = useState<string>('');
  const [weatherStatusMsg, setWeatherStatusMsg] = useState<string | null>(null);

  // Google Live Intelligence & Search State
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [groqConfigured, setGroqConfigured] = useState(false);
  const [maskedGeminiKey, setMaskedGeminiKey] = useState('');
  const [maskedGroqKey, setMaskedGroqKey] = useState('');
  const [providerMode, setProviderMode] = useState<
    'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only'
  >('gemini_only');
  const [isEditingSearchKey, setIsEditingSearchKey] = useState(false);
  const [inputGeminiKey, setInputGeminiKey] = useState('');
  const [inputGroqKey, setInputGroqKey] = useState('');
  const [searchStatusMsg, setSearchStatusMsg] = useState<string | null>(null);

  const fetchIntegrations = async () => {
    if (typeof window !== 'undefined' && window.electronAPI?.mcpListServers) {
      try {
        const s = await window.electronAPI.mcpListServers();
        setServers(s);
      } catch (err) {
        console.warn('Failed to list MCP servers:', err);
      }
    }

    if (typeof window !== 'undefined' && window.electronAPI?.mcpGmailGetAuth) {
      try {
        const auth = await window.electronAPI.mcpGmailGetAuth();
        setGmailAuth(auth);
        setInputClientId(auth.clientId || '');
      } catch (err) {
        console.warn('Failed to load Gmail auth:', err);
      }
    }

    if (typeof window !== 'undefined' && window.electronAPI?.weatherGetDefaultLocation) {
      try {
        const loc = await window.electronAPI.weatherGetDefaultLocation();
        setDefaultLocation(loc || '');
        setInputLocation(loc || '');
      } catch {
        setDefaultLocation('');
      } finally {
        setWeatherLoaded(true);
      }
    } else {
      setWeatherLoaded(true);
    }

    if (typeof window !== 'undefined' && window.electronAPI?.searchGetStatus) {
      try {
        const st = await window.electronAPI.searchGetStatus();
        setGeminiConfigured(Boolean(st.geminiConfigured));
        setGroqConfigured(Boolean(st.groqConfigured));
        setMaskedGeminiKey(st.maskedGeminiKey || '');
        setMaskedGroqKey(st.maskedGroqKey || '');
        if (st.providerMode) {
          setProviderMode(st.providerMode);
        }
      } catch {}
    }
  };

  useEffect(() => {
    fetchIntegrations();
  }, []);

  const gmailServer = servers.find((s) => s.id === 'gmail') || {
    id: 'gmail',
    name: 'Google Gmail MCP',
    description:
      'Search email threads, inspect message contents, and compose drafts with explicit human confirmation.',
    transport: 'http',
    endpointOrCommand: 'https://gmailmcp.googleapis.com/mcp/v1',
    status: 'SETUP_REQUIRED',
    statusMessage: 'OAuth 2.0 configuration required.',
    isOfficial: true,
    enabled: false,
    authRequired: true,
  };

  const isGmailConnected =
    gmailServer.status === 'CONNECTED' && Boolean(gmailAuth.userEmail || gmailAuth.clientId);

  const handleSaveGmailConfig = async () => {
    if (!inputClientId.trim() || !inputClientSecret.trim()) {
      setSaveStatus('Please enter both Client ID and Client Secret.');
      return;
    }

    if (window.electronAPI?.mcpGmailSaveConfig) {
      const res = await window.electronAPI.mcpGmailSaveConfig({
        clientId: inputClientId.trim(),
        clientSecret: inputClientSecret.trim(),
      });
      setSaveStatus(res.message);
      setIsEditingGmail(false);
      fetchIntegrations();
    }
  };

  const handleStartOAuth = async () => {
    setIsAuthorizing(true);
    setOauthError(null);
    try {
      if (window.electronAPI?.mcpGmailStartOAuth) {
        const res = await window.electronAPI.mcpGmailStartOAuth();
        if (!res.success) {
          setOauthError(res.error || 'Failed to start OAuth');
        } else {
          setOauthError('Authorization page opened in browser. Please sign in to approve.');
        }
      }
    } catch (err: any) {
      setOauthError(err?.message || String(err));
    } finally {
      setIsAuthorizing(false);
    }
  };

  const handleDisconnectGmail = async () => {
    if (window.electronAPI?.mcpGmailDisconnect) {
      await window.electronAPI.mcpGmailDisconnect();
      fetchIntegrations();
    }
  };

  const handleSaveLocation = async () => {
    const trimmed = inputLocation.trim();
    if (!trimmed) {
      setWeatherStatusMsg('Location cannot be empty.');
      return;
    }
    if (window.electronAPI?.weatherSetDefaultLocation) {
      const res = await window.electronAPI.weatherSetDefaultLocation(trimmed);
      if (res.success) {
        setDefaultLocation(res.location);
        setIsEditingLocation(false);
        setWeatherStatusMsg(`Default location updated to "${res.location}".`);
        setTimeout(() => setWeatherStatusMsg(null), 4000);
      }
    }
  };

  const handleSaveSearchKeys = async () => {
    if (!inputGeminiKey.trim() && !inputGroqKey.trim() && !geminiConfigured && !groqConfigured) {
      setSearchStatusMsg('Please enter a Gemini or Groq API key.');
      return;
    }
    if (window.electronAPI?.searchSaveKeys) {
      const payload: { geminiApiKey?: string; groqApiKey?: string } = {};
      if (inputGeminiKey.trim()) payload.geminiApiKey = inputGeminiKey.trim();
      if (inputGroqKey.trim()) payload.groqApiKey = inputGroqKey.trim();

      const res = await window.electronAPI.searchSaveKeys(payload);
      if (res.success) {
        setIsEditingSearchKey(false);
        setInputGeminiKey('');
        setInputGroqKey('');
        setSearchStatusMsg('Search credentials saved securely via safeStorage.');
        setTimeout(() => setSearchStatusMsg(null), 4000);
        fetchIntegrations();
      } else {
        setSearchStatusMsg(res.message || 'Failed to save credentials.');
      }
    }
  };

  const handleProviderModeChange = async (
    mode: 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only'
  ) => {
    setProviderMode(mode);
    if (window.electronAPI?.searchSetProviderMode) {
      await window.electronAPI.searchSetProviderMode(mode);
      fetchIntegrations();
    }
  };

  const handleRemoveSearchKeys = async () => {
    if (window.electronAPI?.searchRemoveKeys) {
      await window.electronAPI.searchRemoveKeys();
      setSearchStatusMsg('Search API keys removed.');
      setTimeout(() => setSearchStatusMsg(null), 4000);
      fetchIntegrations();
    } else if (window.electronAPI?.searchRemoveApiKey) {
      await window.electronAPI.searchRemoveApiKey();
      setSearchStatusMsg('Search API keys removed.');
      setTimeout(() => setSearchStatusMsg(null), 4000);
      fetchIntegrations();
    }
  };

  const openExternalSafe = (url: string) => {
    if (typeof window !== 'undefined' && window.electronAPI?.openExternal) {
      window.electronAPI.openExternal(url);
    } else {
      window.open(url, '_blank');
    }
  };

  const weatherActive = weatherLoaded && Boolean(defaultLocation.trim());
  const weatherPillClass = weatherActive ? 'status-connected' : 'status-setup_required';
  const searchActive = geminiConfigured || groqConfigured;
  const searchBadgeLabel = searchActive
    ? `Connected (${geminiConfigured ? 'Gemini' : ''}${
        geminiConfigured && groqConfigured ? ' + ' : ''
      }${groqConfigured ? 'Groq' : ''})`
    : 'Setup Required';

  return (
    <div className="integrations-view-shell">
      {/* Page Heading Banner */}
      <div className="integrations-top-banner">
        <div className="banner-cluster">
          <div className="banner-icon-chip">
            <Layers className="integrations-accent-icon" size={18} />
          </div>
          <div>
            <h2 className="integrations-title">NOVA External Integrations &amp; MCP Protocol</h2>
            <p className="integrations-subtitle">
              Manage specialized model context protocol servers, live intelligence feeds, and external APIs.
            </p>
          </div>
        </div>
      </div>

      {/* Centered Card Stack */}
      <div className="integrations-cards-grid">
        {/* Card 1: Official Google Gmail MCP */}
        <section className="integration-card" aria-label="Google Gmail MCP">
          <div className="integration-card-header">
            <div className="integration-service-brand">
              <div className="service-icon-box gmail">
                <Mail className="integrations-accent-icon" size={18} />
              </div>
              <div className="service-heading-meta">
                <div className="service-name-row">
                  <h3 className="service-name">{gmailServer.name}</h3>
                  {gmailServer.isOfficial && <span className="official-badge">OFFICIAL</span>}
                  <span className="preview-badge">DEVELOPER PREVIEW</span>
                </div>
                <span className="service-endpoint">{gmailServer.endpointOrCommand}</span>
              </div>
            </div>

            <div
              className={`mcp-status-pill ${
                isGmailConnected ? 'status-connected' : 'status-setup_required'
              }`}
            >
              <span
                className={`status-dot ${
                  isGmailConnected ? 'status-connected' : 'status-setup_required'
                }`}
              />
              <span>{isGmailConnected ? 'CONNECTED' : 'SETUP REQUIRED'}</span>
            </div>
          </div>

          <p className="integration-description">
            Search message threads, inspect email contents, and compose drafts with explicit human confirmation. Direct email sending and message deletion remain disabled.
          </p>

          <div className="auth-status-box">
            <div className="auth-status-line">
              <ShieldCheck size={13} className="integrations-accent-icon shrink-0" />
              <span>
                Read-only queries by default · Draft creation requires human confirmation · No direct sending or deletion
              </span>
            </div>
            <div className="auth-status-line">
              <Lock size={13} className="integrations-accent-icon shrink-0" />
              <span>OAuth 2.0 Desktop Flow · Encrypted Token Persistence via Electron safeStorage</span>
            </div>
            {gmailAuth.userEmail && (
              <div className="auth-email-line">
                <span className="account-label">Authorized Account:</span>
                <span className="account-email">{gmailAuth.userEmail}</span>
              </div>
            )}
          </div>

          <div className="tools-roster-box">
            <div className="roster-header">
              <ShieldCheck size={13} />
              <span>APPROVED MCP TOOLS (READ &amp; DRAFT ONLY)</span>
            </div>
            <div className="tools-grid">
              {APPROVED_GMAIL_TOOLS.map((tool) => (
                <div key={tool.name} className="tool-tag">
                  <span className="tool-name">{tool.name}</span>
                  <span
                    className={`perm-tag ${tool.permission === 'READ ONLY' ? 'read' : 'draft'}`}
                  >
                    {tool.permission}
                  </span>
                </div>
              ))}
            </div>
            <div className="send-blocked-note">
              <Info size={12} className="shrink-0" />
              <span>No outbound send or message deletion tools are exposed.</span>
            </div>
          </div>

          <div className="integration-actions-row">
            {isGmailConnected ? (
              <button className="disconnect-btn" onClick={handleDisconnectGmail}>
                <Unplug size={12} /> Disconnect Account
              </button>
            ) : (
              <div className="setup-actions">
                <button
                  className="configure-creds-btn"
                  onClick={() => setIsEditingGmail(!isEditingGmail)}
                >
                  <Key size={12} />{' '}
                  {isEditingGmail ? 'Close Setup' : 'Configure Google Credentials'}
                </button>
                {gmailAuth.clientId && (
                  <button
                    className="authorize-action-btn"
                    onClick={handleStartOAuth}
                    disabled={isAuthorizing}
                  >
                    <ExternalLink size={12} />
                    {isAuthorizing ? 'Authorizing in Browser...' : 'Sign In with Google'}
                  </button>
                )}
              </div>
            )}
          </div>

          {isEditingGmail && (
            <div className="oauth-config-drawer">
              <h4 className="drawer-title">Google Cloud OAuth 2.0 Setup</h4>
              <p className="drawer-instructions">
                Create an OAuth 2.0 Client ID (Desktop Application) in Google Cloud Console, enable the Gmail API, and paste your credentials below.
              </p>
              <div className="input-field">
                <label>Client ID</label>
                <input
                  type="text"
                  className="cyber-text-field"
                  placeholder="e.g. 123456789-abc.apps.googleusercontent.com"
                  value={inputClientId}
                  onChange={(e) => setInputClientId(e.target.value)}
                />
              </div>
              <div className="input-field">
                <label>Client Secret</label>
                <input
                  type="password"
                  className="cyber-text-field"
                  placeholder="Enter client secret"
                  value={inputClientSecret}
                  onChange={(e) => setInputClientSecret(e.target.value)}
                />
              </div>
              <div className="drawer-actions">
                <button className="save-creds-btn" onClick={handleSaveGmailConfig}>
                  Save Credentials Securely
                </button>
              </div>
            </div>
          )}

          {saveStatus && <div className="save-status-banner">{saveStatus}</div>}
          {oauthError && <div className="oauth-error-banner">{oauthError}</div>}
        </section>

        {/* Card 2: Open-Meteo Weather Intelligence */}
        <section className="integration-card" aria-label="Open-Meteo Weather Intelligence">
          <div className="integration-card-header">
            <div className="integration-service-brand">
              <div className="service-icon-box">
                <CloudSun className="integrations-accent-icon" size={18} />
              </div>
              <div className="service-heading-meta">
                <h3 className="service-name">Open-Meteo Weather Intelligence</h3>
                <span className="service-transport-tag">
                  Protocol: REST Geocoding &amp; High-Resolution Forecast
                </span>
              </div>
            </div>

            <div className={`mcp-status-pill ${weatherPillClass}`}>
              <span className={`status-dot ${weatherPillClass}`} />
              <span>
                {!weatherLoaded
                  ? 'CHECKING...'
                  : weatherActive
                  ? 'ACTIVE'
                  : 'UNAVAILABLE'}
              </span>
            </div>
          </div>

          <p className="integration-description">
            Retrieves real-time atmospheric observations, precipitation metrics, wind speeds, and multi-day forecasts in Celsius with no external API key required.
          </p>

          <div className="integration-account-info">
            <span className="account-label">Default Weather Location:</span>
            <span className="account-email">
              {weatherLoaded ? defaultLocation || 'Not configured' : 'Loading saved preference...'}
            </span>
          </div>

          <div className="integration-actions-row">
            <button
              className="configure-creds-btn"
              onClick={() => setIsEditingLocation(!isEditingLocation)}
            >
              <Key size={12} />{' '}
              {isEditingLocation ? 'Close Location Editor' : 'Change Default Location'}
            </button>
          </div>

          {isEditingLocation && (
            <div className="oauth-config-drawer">
              <h4 className="drawer-title">Default Weather Location</h4>
              <p className="drawer-instructions">
                Specify your primary city (e.g., London, Tokyo, San Francisco). NOVA uses this persisted location when asking for weather without specifying a city.
              </p>
              <div className="input-field">
                <label>City or Region Name</label>
                <input
                  type="text"
                  className="cyber-text-field"
                  placeholder="Enter city or region name..."
                  value={inputLocation}
                  onChange={(e) => setInputLocation(e.target.value)}
                />
              </div>
              <div className="drawer-actions">
                <button className="save-creds-btn" onClick={handleSaveLocation}>
                  Update Default Location
                </button>
              </div>
            </div>
          )}

          {weatherStatusMsg && <div className="save-status-banner">{weatherStatusMsg}</div>}
        </section>

        {/* Card 3: Google Live Intelligence & Web Search */}
        <section className="integration-card" aria-label="Google Live Intelligence and Web Search">
          <div className="integration-card-header">
            <div className="integration-service-brand">
              <div className="service-icon-box">
                <Globe className="integrations-accent-icon" size={18} />
              </div>
              <div className="service-heading-meta">
                <h3 className="service-name">Google Live Intelligence &amp; Web Search</h3>
                <span className="service-transport-tag">
                  Protocol: Gemini API + Google Search Grounding &amp; Groq Fallback
                </span>
              </div>
            </div>

            <div
              className={`mcp-status-pill ${
                searchActive ? 'status-connected' : 'status-setup_required'
              }`}
            >
              <span
                className={`status-dot ${
                  searchActive ? 'status-connected' : 'status-setup_required'
                }`}
              />
              <span>{searchBadgeLabel.toUpperCase()}</span>
            </div>
          </div>

          <p className="integration-description">
            Provides live Google Search grounding powered by Gemini 2.5 Flash with verifiable citations and optional Groq fallback routing.
          </p>

          <div className="auth-status-box">
            <div className="auth-status-line">
              <Lock size={13} className="integrations-accent-icon shrink-0" />
              <span>
                API keys are encrypted locally on this device via Windows DPAPI Electron safeStorage.
              </span>
            </div>
          </div>

          {searchActive && (
            <div className="integration-account-info search-credentials-summary">
              <div className="search-cred-row">
                <span className="account-label">Gemini API Key:</span>
                <span className="account-email">{maskedGeminiKey || 'Not configured'}</span>
              </div>
              <div className="search-cred-row">
                <span className="account-label">Groq API Key:</span>
                <span className="account-email">{maskedGroqKey || 'Not configured'}</span>
              </div>
              <div className="search-cred-row">
                <label className="account-label" htmlFor="search-provider-mode">
                  Provider Mode:
                </label>
                <select
                  id="search-provider-mode"
                  className="cyber-select-field"
                  value={providerMode}
                  onChange={(e) => handleProviderModeChange(e.target.value as any)}
                >
                  <option value="gemini_only">Gemini Only (Google Grounding)</option>
                  <option value="gemini_with_groq_fallback">
                    Gemini with Groq Fallback (Recommended)
                  </option>
                  <option value="groq_only">Groq Only (gpt-oss-20b)</option>
                </select>
              </div>
            </div>
          )}

          <div className="integration-actions-row">
            <button
              className="configure-creds-btn"
              onClick={() => setIsEditingSearchKey(!isEditingSearchKey)}
            >
              <Key size={12} />{' '}
              {isEditingSearchKey
                ? 'Close Setup'
                : searchActive
                ? 'Update API Keys'
                : 'Configure API Keys'}
            </button>
            {searchActive && (
              <button className="disconnect-btn" onClick={handleRemoveSearchKeys}>
                <Trash2 size={12} /> Remove Keys
              </button>
            )}
            <button
              className="authorize-action-btn"
              onClick={() => openExternalSafe('https://aistudio.google.com/app/apikey')}
            >
              <ExternalLink size={12} /> Get Gemini API Key
            </button>
            <button
              className="configure-creds-btn"
              onClick={() => openExternalSafe('https://console.groq.com/keys')}
            >
              <ExternalLink size={12} /> Get Groq Key
            </button>
          </div>

          {isEditingSearchKey && (
            <div className="oauth-config-drawer">
              <h4 className="drawer-title">Live Intelligence Credentials Configuration</h4>
              <p className="drawer-instructions">
                Enter your Google Gemini API key and/or Groq API key below. Keys are encrypted locally via Windows DPAPI safeStorage.
              </p>
              <div className="input-field">
                <label>Google Gemini API Key (Primary Grounded Search)</label>
                <input
                  type="password"
                  className="cyber-text-field"
                  placeholder={
                    geminiConfigured ? '•••••••• (leave blank to keep current)' : 'e.g. AIzaSy...'
                  }
                  value={inputGeminiKey}
                  onChange={(e) => setInputGeminiKey(e.target.value)}
                />
              </div>
              <div className="input-field">
                <label>Groq API Key (Secondary Fallback)</label>
                <input
                  type="password"
                  className="cyber-text-field"
                  placeholder={
                    groqConfigured ? '•••••••• (leave blank to keep current)' : 'e.g. gsk_...'
                  }
                  value={inputGroqKey}
                  onChange={(e) => setInputGroqKey(e.target.value)}
                />
              </div>
              <div className="drawer-actions">
                <button className="save-creds-btn" onClick={handleSaveSearchKeys}>
                  Save Credentials Securely
                </button>
              </div>
            </div>
          )}

          {searchStatusMsg && <div className="save-status-banner">{searchStatusMsg}</div>}
        </section>
      </div>
    </div>
  );
};
