/**
 * TypeScript interfaces for the Memory Onboarding Wizard
 */

/**
 * Form data collected during onboarding
 */
export interface OnboardingData {
  // Step 2: Basic Information
  preferredName: string;
  jobRole: string;
  teamBranch: string;
  classificationLevel: string;
  yearsExperience: string;
  // Step 3: Work Preferences
  expertiseAreas: string;
  languagePreference: LanguagePreference;
  responseStyle: ResponseStyle;
  commonTasks: string;
}

/**
 * Preferred working language options
 */
export type LanguagePreference =
  | 'english'
  | 'french'
  | 'bilingual_english'
  | 'bilingual_french'
  | '';

/**
 * Response style preferences
 */
export type ResponseStyle = 'detailed' | 'concise' | 'adaptive' | '';

/**
 * Stepper step identifiers
 */
export type StepId = 'welcome' | 'basic-info' | 'work-preferences' | 'completion';

/**
 * Step configuration
 */
export interface StepConfig {
  id: StepId;
  title: string;
  description?: string;
}

/**
 * Props for individual step components
 */
export interface StepProps {
  data: OnboardingData;
  onDataChange: (updates: Partial<OnboardingData>) => void;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
  isFirstStep?: boolean;
  isLastStep?: boolean;
}

/**
 * Memory key mapping for saving data
 */
export const MEMORY_KEY_MAP: Record<keyof OnboardingData, string> = {
  preferredName: 'preferred_name',
  jobRole: 'job_role',
  teamBranch: 'team_branch',
  classificationLevel: 'classification_level',
  yearsExperience: 'years_experience',
  expertiseAreas: 'expertise_areas',
  languagePreference: 'language_preference',
  responseStyle: 'response_style',
  commonTasks: 'common_tasks',
};

/**
 * Human-readable values for years of experience
 * Maps the dropdown value to a descriptive string for saving
 */
export const YEARS_EXPERIENCE_LABELS: Record<string, string> = {
  less_than_1: 'Less than 1 year in federal government',
  '1_to_3': '1-3 years in federal government',
  '3_to_5': '3-5 years in federal government',
  '5_to_10': '5-10 years in federal government',
  more_than_10: 'More than 10 years in federal government',
};

/**
 * Reverse mapping for years of experience labels.
 *
 * The wizard stores some select/radio values as human-readable labels in memory.
 * When the wizard is re-run, we need to map those stored labels back to the
 * canonical form values (e.g., "1-3 years in federal government" -> "1_to_3")
 * so the UI can pre-select the correct option.
 */
export const YEARS_EXPERIENCE_VALUE_BY_LABEL: Record<string, string> = Object.fromEntries(
  Object.entries(YEARS_EXPERIENCE_LABELS).map(([value, label]) => [label, value]),
);

/**
 * Human-readable values for language preference
 */
export const LANGUAGE_PREFERENCE_LABELS: Record<string, string> = {
  english: 'English',
  french: 'French',
  bilingual_english: 'Bilingual (English primary)',
  bilingual_french: 'Bilingual (French primary)',
};

/**
 * Reverse mapping for language preference labels.
 * See `YEARS_EXPERIENCE_VALUE_BY_LABEL` for rationale.
 */
export const LANGUAGE_PREFERENCE_VALUE_BY_LABEL: Record<string, string> = Object.fromEntries(
  Object.entries(LANGUAGE_PREFERENCE_LABELS).map(([value, label]) => [label, value]),
);

/**
 * Human-readable values for response style
 */
export const RESPONSE_STYLE_LABELS: Record<string, string> = {
  detailed: 'Detailed with explanations',
  concise: 'Concise and to the point',
  adaptive: 'Adaptive based on the task',
};

/**
 * Reverse mapping for response style labels.
 * See `YEARS_EXPERIENCE_VALUE_BY_LABEL` for rationale.
 */
export const RESPONSE_STYLE_VALUE_BY_LABEL: Record<string, string> = Object.fromEntries(
  Object.entries(RESPONSE_STYLE_LABELS).map(([value, label]) => [label, value]),
);

/**
 * Initial empty form state
 */
export const INITIAL_ONBOARDING_DATA: OnboardingData = {
  preferredName: '',
  jobRole: '',
  teamBranch: '',
  classificationLevel: '',
  yearsExperience: '',
  expertiseAreas: '',
  languagePreference: '',
  responseStyle: '',
  commonTasks: '',
};

/**
 * LocalStorage key for tracking onboarding completion
 */
export const ONBOARDING_COMPLETE_KEY = 'nova_memory_onboarding_complete';
