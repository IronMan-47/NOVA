export type ExplanationDepthPreference = 'concise' | 'balanced' | 'deep';
export type ResponseStylePreference = 'direct' | 'conversational' | 'technical' | 'step_by_step';
export type PreferredLanguageCode = 'en' | 'hi' | 'auto';

export interface UserPersonalProfile {
  name: string;
  role: string;
  institution: string;
  technicalInterests: string[];
  skills?: string[];
  learningPreferences: string[];
  workingPreferences: string[];
  currentProjects: string[];
  explanationDepth?: ExplanationDepthPreference;
  responseStyle?: ResponseStylePreference;
  preferredLanguage?: PreferredLanguageCode;
  customNotes?: string;
  personalizationEnabled: boolean;
  lastUpdated: number;
}

export const TECHNICAL_INTEREST_SUGGESTIONS: string[] = [
  'Software Engineering',
  'AI & Machine Learning',
  'Web Development',
  'Systems & Architecture',
  'Data Science',
  'Cloud & DevOps',
  'UI/UX Design',
  'Cybersecurity',
  'Mobile Development',
  'Research & Writing',
];

export const SKILL_SUGGESTIONS: string[] = [
  'TypeScript / JavaScript',
  'Python',
  'React',
  'Node.js',
  'C / C++',
  'SQL & Databases',
  'Docker & Linux',
  'Git & Testing',
];

export const LEARNING_STYLE_OPTIONS: string[] = [
  'Conceptual understanding with mental models',
  'Concrete code examples and walkthroughs',
  'Step-by-step guided explanations',
  'Concise summaries with key takeaways',
];

export const EXPLANATION_DEPTH_OPTIONS: Array<{
  id: ExplanationDepthPreference;
  label: string;
  description: string;
}> = [
  { id: 'concise', label: 'Concise', description: 'Short, direct explanations focused on the answer.' },
  { id: 'balanced', label: 'Balanced', description: 'Clear reasoning with practical examples when helpful.' },
  { id: 'deep', label: 'Deep & Thorough', description: 'Detailed first-principles explanations and trade-offs.' },
];

export const RESPONSE_STYLE_OPTIONS: Array<{
  id: ResponseStylePreference;
  label: string;
  description: string;
}> = [
  { id: 'direct', label: 'Direct & Crisp', description: 'Minimal filler, straight to actionable output.' },
  { id: 'conversational', label: 'Conversational', description: 'Natural, supportive, collaborative tone.' },
  { id: 'technical', label: 'Technical & Rigorous', description: 'Precise terminology, internals, and edge cases.' },
  { id: 'step_by_step', label: 'Step-by-Step', description: 'Structured numbered guidance and verification steps.' },
];

export const PREFERRED_LANGUAGE_OPTIONS: Array<{
  id: PreferredLanguageCode;
  label: string;
}> = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi / Hinglish' },
  { id: 'auto', label: 'Auto-detect (Multilingual)' },
];

/**
 * Clean blank default profile for every fresh NOVA installation.
 * Contains zero developer-specific personal information.
 */
export const DEFAULT_EMPTY_PROFILE: UserPersonalProfile = {
  name: '',
  role: '',
  institution: '',
  technicalInterests: [],
  skills: [],
  learningPreferences: [],
  workingPreferences: [],
  currentProjects: [],
  explanationDepth: 'balanced',
  responseStyle: 'conversational',
  preferredLanguage: 'en',
  customNotes: '',
  personalizationEnabled: false,
  lastUpdated: 0,
};

/**
 * @deprecated Legacy export alias kept for compatibility; contains clean blank defaults.
 */
export const SEED_PERSONAL_PROFILE: UserPersonalProfile = DEFAULT_EMPTY_PROFILE;
