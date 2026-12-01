import { CheckCircle, Settings } from 'lucide-react';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';
import type { OnboardingData } from './types';

interface CompletionStepProps {
  data: OnboardingData;
  onDone: () => void;
  savedCount: number;
  /** How many non-empty values we attempted to save (used for partial success messaging) */
  attemptedCount?: number;
  /** Fields that were successfully saved (for accurate completion summary) */
  savedFields?: Array<keyof OnboardingData>;
  isSkipped?: boolean;
}

/**
 * Human-readable labels for memory keys
 */
const FIELD_LABELS: Record<keyof OnboardingData, string> = {
  preferredName: 'com_ui_memory_onboarding_preferred_name',
  jobRole: 'com_ui_memory_onboarding_job_role',
  teamBranch: 'com_ui_memory_onboarding_team_branch',
  classificationLevel: 'com_ui_memory_onboarding_classification',
  yearsExperience: 'com_ui_memory_onboarding_years_experience',
  expertiseAreas: 'com_ui_memory_onboarding_expertise_areas',
  languagePreference: 'com_ui_memory_onboarding_language_pref',
  responseStyle: 'com_ui_memory_onboarding_response_style',
  commonTasks: 'com_ui_memory_onboarding_common_tasks',
};

/**
 * Completion step - shows success message and summary of saved memories.
 */
export default function CompletionStep({
  data,
  onDone,
  savedCount,
  attemptedCount,
  savedFields,
  isSkipped = false,
}: CompletionStepProps) {
  const localize = useLocalize();

  // Get list of fields that were provided (non-empty values).
  // Used as a fallback when we don't have exact save results.
  const providedFields = Object.entries(data)
    .filter(([_, value]) => value && value.trim() !== '')
    .map(([key]) => key as keyof OnboardingData);

  const fieldsToDisplay = savedFields ?? providedFields;
  const totalAttempted = attemptedCount ?? savedCount;

  return (
    <div className="flex flex-col items-center gap-6 text-center">
      {/* Success icon */}
      <div className="bg-surface-submit/10 flex size-16 items-center justify-center rounded-full">
        <CheckCircle className="size-8 text-surface-submit" aria-hidden="true" />
      </div>

      {/* Title and description */}
      <div>
        <h2 className="text-xl font-semibold text-text-primary">
          {isSkipped
            ? localize('com_ui_memory_onboarding_skipped_title')
            : localize('com_ui_memory_onboarding_complete_title')}
        </h2>
        <p className="mt-2 text-sm text-text-secondary">
          {isSkipped
            ? localize('com_ui_memory_onboarding_skipped_description')
            : localize('com_ui_memory_onboarding_complete_description', {
                saved: savedCount,
                total: totalAttempted,
              })}
        </p>
      </div>

      {/* Summary of saved memories (only if not skipped and has saved fields) */}
      {!isSkipped && fieldsToDisplay.length > 0 && (
        <div className="w-full rounded-lg border border-border-light bg-surface-secondary p-4 text-left">
          <h3 className="mb-3 text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_saved_summary')}
          </h3>
          <ul className="space-y-1.5">
            {fieldsToDisplay.map((field) => (
              <li key={field} className="flex items-center gap-2 text-sm text-text-secondary">
                <CheckCircle className="size-3.5 text-surface-submit" aria-hidden="true" />
                {localize(FIELD_LABELS[field])}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Settings hint */}
      <div className="flex items-center gap-2 text-xs text-text-secondary">
        <Settings className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_memory_onboarding_settings_hint')}</span>
      </div>

      {/* Done button */}
      <Button
        variant="submit"
        onClick={onDone}
        className="w-full text-white"
        aria-label={localize('com_ui_done')}
      >
        {localize('com_ui_done')}
      </Button>
    </div>
  );
}
