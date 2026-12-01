import { Button, Label } from '@librechat/client';
import { useLocalize } from '~/hooks';
import PrivacyNotice from './PrivacyNotice';
import type { OnboardingData, LanguagePreference, ResponseStyle } from './types';

interface WorkPreferencesStepProps {
  data: OnboardingData;
  onDataChange: (updates: Partial<OnboardingData>) => void;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
}

/**
 * Language preference options
 */
const LANGUAGE_OPTIONS: { value: LanguagePreference; labelKey: string }[] = [
  { value: 'english', labelKey: 'com_ui_memory_onboarding_lang_english' },
  { value: 'french', labelKey: 'com_ui_memory_onboarding_lang_french' },
  { value: 'bilingual_english', labelKey: 'com_ui_memory_onboarding_lang_bilingual_en' },
  { value: 'bilingual_french', labelKey: 'com_ui_memory_onboarding_lang_bilingual_fr' },
];

/**
 * Response style options
 */
const RESPONSE_STYLE_OPTIONS: { value: ResponseStyle; labelKey: string; descKey: string }[] = [
  {
    value: 'detailed',
    labelKey: 'com_ui_memory_onboarding_style_detailed',
    descKey: 'com_ui_memory_onboarding_style_detailed_desc',
  },
  {
    value: 'concise',
    labelKey: 'com_ui_memory_onboarding_style_concise',
    descKey: 'com_ui_memory_onboarding_style_concise_desc',
  },
  {
    value: 'adaptive',
    labelKey: 'com_ui_memory_onboarding_style_adaptive',
    descKey: 'com_ui_memory_onboarding_style_adaptive_desc',
  },
];

/**
 * Work Preferences step - collects expertise, language, response style, and common tasks.
 */
export default function WorkPreferencesStep({
  data,
  onDataChange,
  onNext,
  onBack,
  onSkip,
}: WorkPreferencesStepProps) {
  const localize = useLocalize();

  return (
    <div className="flex flex-col gap-5">
      {/* Step description */}
      <p className="text-sm text-text-secondary">
        {localize('com_ui_memory_onboarding_work_prefs_description')}
      </p>

      {/* Form fields */}
      <div className="space-y-5">
        {/* Areas of Expertise */}
        <div className="space-y-2">
          <Label htmlFor="expertise-areas" className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_expertise_areas')}
          </Label>
          <textarea
            id="expertise-areas"
            value={data.expertiseAreas}
            onChange={(e) => onDataChange({ expertiseAreas: e.target.value })}
            placeholder={localize('com_ui_memory_onboarding_expertise_placeholder')}
            className="min-h-[80px] w-full resize-none rounded-lg border border-border-light bg-transparent px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-heavy"
            rows={3}
          />
        </div>

        {/* Preferred Language */}
        <div className="space-y-2">
          <Label className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_language_pref')}
          </Label>
          <div className="grid grid-cols-2 gap-2">
            {LANGUAGE_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 transition-colors ${
                  data.languagePreference === option.value
                    ? 'bg-surface-submit/10 border-surface-submit'
                    : 'border-border-light hover:bg-surface-secondary'
                }`}
              >
                <input
                  type="radio"
                  name="language-preference"
                  value={option.value}
                  checked={data.languagePreference === option.value}
                  onChange={(e) =>
                    onDataChange({ languagePreference: e.target.value as LanguagePreference })
                  }
                  className="sr-only"
                />
                <div
                  className={`size-4 rounded-full border-2 ${
                    data.languagePreference === option.value
                      ? 'border-surface-submit bg-surface-submit'
                      : 'border-border-medium'
                  }`}
                >
                  {data.languagePreference === option.value && (
                    <div className="m-0.5 size-2 rounded-full bg-white" />
                  )}
                </div>
                <span className="text-sm text-text-primary">{localize(option.labelKey)}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Response Style */}
        <div className="space-y-2">
          <Label className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_response_style')}
          </Label>
          <div className="space-y-2">
            {RESPONSE_STYLE_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                  data.responseStyle === option.value
                    ? 'bg-surface-submit/10 border-surface-submit'
                    : 'border-border-light hover:bg-surface-secondary'
                }`}
              >
                <input
                  type="radio"
                  name="response-style"
                  value={option.value}
                  checked={data.responseStyle === option.value}
                  onChange={(e) => onDataChange({ responseStyle: e.target.value as ResponseStyle })}
                  className="sr-only"
                />
                <div
                  className={`mt-0.5 size-4 flex-shrink-0 rounded-full border-2 ${
                    data.responseStyle === option.value
                      ? 'border-surface-submit bg-surface-submit'
                      : 'border-border-medium'
                  }`}
                >
                  {data.responseStyle === option.value && (
                    <div className="m-0.5 size-2 rounded-full bg-white" />
                  )}
                </div>
                <div>
                  <span className="text-sm font-medium text-text-primary">
                    {localize(option.labelKey)}
                  </span>
                  <p className="text-xs text-text-secondary">{localize(option.descKey)}</p>
                </div>
              </label>
            ))}
          </div>
        </div>

        {/* Common Tasks */}
        <div className="space-y-2">
          <Label htmlFor="common-tasks" className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_common_tasks')}
            <span className="ml-1 text-xs font-normal text-text-secondary">
              ({localize('com_ui_optional')})
            </span>
          </Label>
          <textarea
            id="common-tasks"
            value={data.commonTasks}
            onChange={(e) => onDataChange({ commonTasks: e.target.value })}
            placeholder={localize('com_ui_memory_onboarding_common_tasks_placeholder')}
            className="min-h-[80px] w-full resize-none rounded-lg border border-border-light bg-transparent px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-heavy"
            rows={3}
          />
        </div>
      </div>

      {/* Privacy footer */}
      <PrivacyNotice variant="compact" className="mt-2" />

      {/* Navigation buttons */}
      <div className="flex items-center justify-between pt-2">
        <Button variant="outline" onClick={onBack} aria-label={localize('com_ui_back')}>
          {localize('com_ui_back')}
        </Button>

        <button
          type="button"
          onClick={onSkip}
          className="text-sm text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
          aria-label={localize('com_ui_memory_onboarding_skip')}
        >
          {localize('com_ui_memory_onboarding_skip')}
        </button>

        <Button
          variant="submit"
          onClick={onNext}
          className="text-white"
          aria-label={localize('com_ui_memory_onboarding_finish')}
        >
          {localize('com_ui_memory_onboarding_finish')}
        </Button>
      </div>
    </div>
  );
}
