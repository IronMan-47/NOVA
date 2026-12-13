import React, { useState, useEffect } from 'react';
import {
  PersonalContextService,
} from '../../services/personal/personalContextService';
import {
  UserPersonalProfile,
  EXPLANATION_DEPTH_OPTIONS,
  RESPONSE_STYLE_OPTIONS,
  PREFERRED_LANGUAGE_OPTIONS,
  type ExplanationDepthPreference,
  type ResponseStylePreference,
  type PreferredLanguageCode,
} from '../../types/personalContext';
import {
  User,
  Shield,
  BookOpen,
  Briefcase,
  Terminal,
  Plus,
  Trash2,
  RotateCcw,
  Check,
  ToggleLeft,
  ToggleRight,
  Sparkles,
} from 'lucide-react';
import './PersonalContextView.css';

interface PersonalContextViewProps {
  onReopenOnboarding?: () => void;
}

export const PersonalContextView: React.FC<PersonalContextViewProps> = ({
  onReopenOnboarding,
}) => {
  const [profile, setProfile] = useState<UserPersonalProfile>(
    PersonalContextService.getInstance().getProfile()
  );
  const [savedNotice, setSavedNotice] = useState(false);

  // New tag inputs
  const [newInterest, setNewInterest] = useState('');
  const [newSkill, setNewSkill] = useState('');
  const [newLearningPref, setNewLearningPref] = useState('');
  const [newWorkingPref, setNewWorkingPref] = useState('');
  const [newProject, setNewProject] = useState('');

  useEffect(() => {
    const unsub = PersonalContextService.getInstance().subscribe((p) => {
      setProfile(p);
    });
    return unsub;
  }, []);

  const handleUpdate = (updates: Partial<UserPersonalProfile>) => {
    const updated = PersonalContextService.getInstance().saveProfile(updates);
    setProfile(updated);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleToggleEnabled = () => {
    handleUpdate({ personalizationEnabled: !profile.personalizationEnabled });
  };

  const handleAddItem = (
    field:
      | 'technicalInterests'
      | 'skills'
      | 'learningPreferences'
      | 'workingPreferences'
      | 'currentProjects',
    val: string,
    clearInput: () => void
  ) => {
    if (!val.trim()) return;
    const current = profile[field] || [];
    if (!current.includes(val.trim())) {
      handleUpdate({ [field]: [...current, val.trim()] });
    }
    clearInput();
  };

  const handleRemoveItem = (
    field:
      | 'technicalInterests'
      | 'skills'
      | 'learningPreferences'
      | 'workingPreferences'
      | 'currentProjects',
    index: number
  ) => {
    const current = [...(profile[field] || [])];
    current.splice(index, 1);
    handleUpdate({ [field]: current });
  };

  const handleRestoreDefaults = () => {
    const restored = PersonalContextService.getInstance().restoreSeedDefaults();
    setProfile(restored);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleClear = () => {
    const cleared = PersonalContextService.getInstance().clearProfile();
    setProfile(cleared);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <div className="personal-context-view-shell">
      {/* Top Banner with Toggle */}
      <div className="personal-top-banner">
        <div className="personal-header-cluster">
          <User size={18} className="text-accent" />
          <div>
            <h2 className="personal-title">NOVA PERSONAL CONTEXT PROFILE</h2>
            <p className="personal-subtitle">
              Calibrates NOVA's explanations and collaboration style to your academic and technical background.
            </p>
          </div>
        </div>

        <div className="personal-toggle-box">
          <button
            className={`toggle-switch-btn ${profile.personalizationEnabled ? 'active' : ''}`}
            onClick={handleToggleEnabled}
          >
            {profile.personalizationEnabled ? (
              <>
                <ToggleRight size={22} className="text-accent" />
                <span>Personalization Active</span>
              </>
            ) : (
              <>
                <ToggleLeft size={22} className="text-muted" />
                <span>Disabled (Generic Mode)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="profile-saved-banner">
          <Check size={13} /> Profile updated and synchronized with local assistant prompt.
        </div>
      )}

      {/* Identity Card */}
      <div className="profile-section-card">
        <div className="section-header">
          <Terminal size={14} className="text-accent" />
          <span>OPERATOR IDENTITY</span>
        </div>
        <div className="identity-fields-grid">
          <div className="profile-input-group">
            <label>Name</label>
            <input
              type="text"
              value={profile.name}
              onChange={(e) => handleUpdate({ name: e.target.value })}
              className="cyber-field"
              placeholder="Operator name"
            />
          </div>
          <div className="profile-input-group">
            <label>Role or Occupation</label>
            <input
              type="text"
              value={profile.role}
              onChange={(e) => handleUpdate({ role: e.target.value })}
              className="cyber-field"
              placeholder="e.g. Software Developer, Student, Researcher"
            />
          </div>
          <div className="profile-input-group full-width">
            <label>College, University, or Organization</label>
            <input
              type="text"
              value={profile.institution}
              onChange={(e) => handleUpdate({ institution: e.target.value })}
              className="cyber-field"
              placeholder="e.g. Organization or University name"
            />
          </div>
          <div className="profile-input-group">
            <label>Preferred Explanation Depth</label>
            <select
              className="cyber-field"
              value={profile.explanationDepth || 'balanced'}
              onChange={(e) =>
                handleUpdate({ explanationDepth: e.target.value as ExplanationDepthPreference })
              }
            >
              {EXPLANATION_DEPTH_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="profile-input-group">
            <label>Preferred Response Style</label>
            <select
              className="cyber-field"
              value={profile.responseStyle || 'conversational'}
              onChange={(e) =>
                handleUpdate({ responseStyle: e.target.value as ResponseStylePreference })
              }
            >
              {RESPONSE_STYLE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="profile-input-group">
            <label>Preferred Language</label>
            <select
              className="cyber-field"
              value={profile.preferredLanguage || 'en'}
              onChange={(e) =>
                handleUpdate({ preferredLanguage: e.target.value as PreferredLanguageCode })
              }
            >
              {PREFERRED_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Technical Interests */}
      <div className="profile-section-card">
        <div className="section-header">
          <Terminal size={14} className="text-accent" />
          <span>TECHNICAL DOMAINS & INTERESTS</span>
        </div>
        <div className="tags-cloud">
          {profile.technicalInterests.map((item, idx) => (
            <div key={idx} className="profile-tag">
              <span>{item}</span>
              <button
                className="tag-remove-btn"
                onClick={() => handleRemoveItem('technicalInterests', idx)}
              >
                <Trash2 size={10} />
              </button>
            </div>
          ))}
        </div>
        <div className="add-tag-bar">
          <input
            type="text"
            className="add-tag-input"
            placeholder="Add technical interest (e.g. Distributed Systems)..."
            value={newInterest}
            onChange={(e) => setNewInterest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleAddItem('technicalInterests', newInterest, () => setNewInterest(''));
              }
            }}
          />
          <button
            className="add-item-btn"
            onClick={() => handleAddItem('technicalInterests', newInterest, () => setNewInterest(''))}
          >
            <Plus size={12} /> Add
          </button>
        </div>
      </div>

      {/* Skills & Areas of Expertise */}
      <div className="profile-section-card">
        <div className="section-header">
          <Terminal size={14} className="text-accent" />
          <span>SKILLS &amp; AREAS OF EXPERTISE</span>
        </div>
        <div className="tags-cloud">
          {(profile.skills || []).map((item, idx) => (
            <div key={idx} className="profile-tag">
              <span>{item}</span>
              <button
                className="tag-remove-btn"
                onClick={() => handleRemoveItem('skills', idx)}
              >
                <Trash2 size={10} />
              </button>
            </div>
          ))}
        </div>
        <div className="add-tag-bar">
          <input
            type="text"
            className="add-tag-input"
            placeholder="Add a skill (e.g. Python, TypeScript, SQL)..."
            value={newSkill}
            onChange={(e) => setNewSkill(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleAddItem('skills', newSkill, () => setNewSkill(''));
              }
            }}
          />
          <button
            className="add-item-btn"
            onClick={() => handleAddItem('skills', newSkill, () => setNewSkill(''))}
          >
            <Plus size={12} /> Add
          </button>
        </div>
      </div>

      {/* Learning Preferences */}
      <div className="profile-section-card">
        <div className="section-header">
          <BookOpen size={14} className="text-accent" />
          <span>LEARNING PREFERENCES</span>
        </div>
        <div className="items-list">
          {profile.learningPreferences.map((item, idx) => (
            <div key={idx} className="list-item-row">
              <span className="item-bullet">•</span>
              <span className="item-text">{item}</span>
              <button
                className="item-remove-btn"
                onClick={() => handleRemoveItem('learningPreferences', idx)}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
        <div className="add-tag-bar">
          <input
            type="text"
            className="add-tag-input"
            placeholder="Add learning style (e.g. Conceptual depth with mental models)..."
            value={newLearningPref}
            onChange={(e) => setNewLearningPref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleAddItem('learningPreferences', newLearningPref, () => setNewLearningPref(''));
              }
            }}
          />
          <button
            className="add-item-btn"
            onClick={() => handleAddItem('learningPreferences', newLearningPref, () => setNewLearningPref(''))}
          >
            <Plus size={12} /> Add
          </button>
        </div>
      </div>

      {/* Working Preferences */}
      <div className="profile-section-card">
        <div className="section-header">
          <Briefcase size={14} className="text-accent" />
          <span>WORKING STYLE & PRINCIPLES</span>
        </div>
        <div className="items-list">
          {profile.workingPreferences.map((item, idx) => (
            <div key={idx} className="list-item-row">
              <span className="item-bullet">•</span>
              <span className="item-text">{item}</span>
              <button
                className="item-remove-btn"
                onClick={() => handleRemoveItem('workingPreferences', idx)}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
        <div className="add-tag-bar">
          <input
            type="text"
            className="add-tag-input"
            placeholder="Add working principle (e.g. Understand architecture before changes)..."
            value={newWorkingPref}
            onChange={(e) => setNewWorkingPref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleAddItem('workingPreferences', newWorkingPref, () => setNewWorkingPref(''));
              }
            }}
          />
          <button
            className="add-item-btn"
            onClick={() => handleAddItem('workingPreferences', newWorkingPref, () => setNewWorkingPref(''))}
          >
            <Plus size={12} /> Add
          </button>
        </div>
      </div>

      {/* Active Projects */}
      <div className="profile-section-card">
        <div className="section-header">
          <Briefcase size={14} className="text-accent" />
          <span>CURRENT PROJECTS</span>
        </div>
        <div className="tags-cloud">
          {profile.currentProjects.map((item, idx) => (
            <div key={idx} className="profile-tag">
              <span>{item}</span>
              <button
                className="tag-remove-btn"
                onClick={() => handleRemoveItem('currentProjects', idx)}
              >
                <Trash2 size={10} />
              </button>
            </div>
          ))}
        </div>
        <div className="add-tag-bar">
          <input
            type="text"
            className="add-tag-input"
            placeholder="Add project (e.g. NOVA)..."
            value={newProject}
            onChange={(e) => setNewProject(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleAddItem('currentProjects', newProject, () => setNewProject(''));
              }
            }}
          />
          <button
            className="add-item-btn"
            onClick={() => handleAddItem('currentProjects', newProject, () => setNewProject(''))}
          >
            <Plus size={12} /> Add
          </button>
        </div>
      </div>

      {/* Privacy Guarantee & Controls */}
      <div className="privacy-card">
        <div className="privacy-header">
          <Shield size={14} className="text-emerald-400" />
          <span>LOCAL PRIVACY GUARANTEE</span>
        </div>
        <p className="privacy-body">
          Your personal context is stored locally on this machine and is strictly partitioned inside
          a &lt;USER_CONTEXT&gt; block in local Ollama prompts. It is <strong>never</strong> transmitted
          to external MCP servers, Gmail, or cloud systems. Sensitive data (passwords, financials, health)
          are strictly excluded and redacted.
        </p>
        <div className="profile-reset-actions">
          {onReopenOnboarding && (
            <button className="reset-btn restore" onClick={onReopenOnboarding}>
              <Sparkles size={12} /> Reopen Setup &amp; Ollama Check
            </button>
          )}
          <button className="reset-btn restore" onClick={handleRestoreDefaults}>
            <RotateCcw size={12} /> Reset Optional Preferences
          </button>
          <button className="reset-btn clear" onClick={handleClear}>
            <Trash2 size={12} /> Clear Profile
          </button>
        </div>
      </div>
    </div>
  );
};
