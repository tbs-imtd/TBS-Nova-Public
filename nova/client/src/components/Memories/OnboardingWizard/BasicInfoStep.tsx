import { Button, Label, Input } from '@librechat/client';
import { useLocalize } from '~/hooks';
import PrivacyNotice from './PrivacyNotice';
import type { OnboardingData } from './types';

interface BasicInfoStepProps {
  data: OnboardingData;
  onDataChange: (updates: Partial<OnboardingData>) => void;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
}

/**
 * Years of experience options for the dropdown
 */
const YEARS_OPTIONS = [
  { value: '', labelKey: 'com_ui_memory_onboarding_select_option' },
  { value: 'less_than_1', labelKey: 'com_ui_memory_onboarding_years_less_1' },
  { value: '1_to_3', labelKey: 'com_ui_memory_onboarding_years_1_3' },
  { value: '3_to_5', labelKey: 'com_ui_memory_onboarding_years_3_5' },
  { value: '5_to_10', labelKey: 'com_ui_memory_onboarding_years_5_10' },
  { value: 'more_than_10', labelKey: 'com_ui_memory_onboarding_years_10_plus' },
];

/**
 * Basic Information step - collects name, role, team, and years of experience.
 */
export default function BasicInfoStep({
  data,
  onDataChange,
  onNext,
  onBack,
  onSkip,
}: BasicInfoStepProps) {
  const localize = useLocalize();

  return (
    <div className="flex flex-col gap-5">
      {/* Step description */}
      <p className="text-sm text-text-secondary">
        {localize('com_ui_memory_onboarding_basic_info_description')}
      </p>

      {/* Form fields */}
      <div className="space-y-4">
        {/* Preferred Name */}
        <div className="space-y-2">
          <Label htmlFor="preferred-name" className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_preferred_name')}
          </Label>
          <Input
            id="preferred-name"
            value={data.preferredName}
            onChange={(e) => onDataChange({ preferredName: e.target.value })}
            placeholder={localize('com_ui_memory_onboarding_preferred_name_placeholder')}
            className="w-full"
            aria-describedby="preferred-name-hint"
          />
          <p id="preferred-name-hint" className="text-xs text-text-secondary">
            {localize('com_ui_memory_onboarding_preferred_name_hint')}
          </p>
        </div>

        {/* Job Role */}
        <div className="space-y-2">
          <Label htmlFor="job-role" className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_job_role')}
          </Label>
          <Input
            id="job-role"
            value={data.jobRole}
            onChange={(e) => onDataChange({ jobRole: e.target.value })}
            placeholder={localize('com_ui_memory_onboarding_job_role_placeholder')}
            className="w-full"
          />
        </div>

        {/* Team/Branch */}
        <div className="space-y-2">
          <Label htmlFor="team-branch" className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_team_branch')}
          </Label>
          <Input
            id="team-branch"
            value={data.teamBranch}
            onChange={(e) => onDataChange({ teamBranch: e.target.value })}
            placeholder={localize('com_ui_memory_onboarding_team_branch_placeholder')}
            className="w-full"
          />
        </div>

        {/* Classification Level */}
        <div className="space-y-2">
          <Label htmlFor="classification-level" className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_classification')}
          </Label>
          <Input
            id="classification-level"
            value={data.classificationLevel}
            onChange={(e) => onDataChange({ classificationLevel: e.target.value })}
            placeholder={localize('com_ui_memory_onboarding_classification_placeholder')}
            className="w-full"
          />
          <p className="text-xs text-text-secondary">
            {localize('com_ui_memory_onboarding_classification_hint')}
          </p>
        </div>

        {/* Years of Experience */}
        <div className="space-y-2">
          <Label htmlFor="years-experience" className="text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_years_experience')}
          </Label>
          <select
            id="years-experience"
            value={data.yearsExperience}
            onChange={(e) => onDataChange({ yearsExperience: e.target.value })}
            className="w-full rounded-lg border border-border-light bg-transparent px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-heavy"
          >
            {YEARS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {localize(option.labelKey)}
              </option>
            ))}
          </select>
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
          aria-label={localize('com_ui_next')}
        >
          {localize('com_ui_next')}
        </Button>
      </div>
    </div>
  );
}
