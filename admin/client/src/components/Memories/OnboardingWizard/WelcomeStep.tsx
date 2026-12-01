import { Brain, Sparkles } from 'lucide-react';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';
import PrivacyNotice from './PrivacyNotice';

interface WelcomeStepProps {
  onNext: () => void;
  onSkip: () => void;
}

/**
 * Welcome step of the onboarding wizard.
 * Introduces the memory feature and displays the privacy notice.
 */
export default function WelcomeStep({ onNext, onSkip }: WelcomeStepProps) {
  const localize = useLocalize();

  return (
    <div className="flex flex-col gap-4">
      {/* Header with icon */}
      <div className="flex flex-col items-center text-center">
        <div className="bg-surface-submit/10 mb-3 flex size-12 items-center justify-center rounded-full">
          <Brain className="size-6 text-surface-submit" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold text-text-primary">
          {localize('com_ui_memory_onboarding_welcome_title')}
        </h2>
        <p className="mt-1 max-w-md text-sm text-text-secondary">
          {localize('com_ui_memory_onboarding_welcome_description')}
        </p>
      </div>

      {/* Benefits list */}
      <div className="rounded-lg border border-border-light bg-surface-secondary p-3">
        <h3 className="mb-2 flex items-center gap-2 text-sm font-medium text-text-primary">
          <Sparkles className="size-4 text-yellow-500" aria-hidden="true" />
          {localize('com_ui_memory_onboarding_benefits_title')}
        </h3>
        <ul className="space-y-2 text-sm text-text-secondary">
          <li className="flex items-start gap-2">
            <span
              className="mt-1 block size-1.5 flex-shrink-0 rounded-full bg-surface-submit"
              aria-hidden="true"
            />
            {localize('com_ui_memory_onboarding_benefit_1')}
          </li>
          <li className="flex items-start gap-2">
            <span
              className="mt-1 block size-1.5 flex-shrink-0 rounded-full bg-surface-submit"
              aria-hidden="true"
            />
            {localize('com_ui_memory_onboarding_benefit_2')}
          </li>
          <li className="flex items-start gap-2">
            <span
              className="mt-1 block size-1.5 flex-shrink-0 rounded-full bg-surface-submit"
              aria-hidden="true"
            />
            {localize('com_ui_memory_onboarding_benefit_3')}
          </li>
        </ul>
      </div>

      {/* Privacy notice */}
      <PrivacyNotice variant="full" />

      {/* Action buttons */}
      <div className="flex flex-col gap-2">
        <Button
          variant="submit"
          onClick={onNext}
          className="w-full text-white"
          aria-label={localize('com_ui_memory_onboarding_get_started')}
        >
          {localize('com_ui_memory_onboarding_get_started')}
        </Button>
        <button
          type="button"
          onClick={onSkip}
          className="text-sm text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
          aria-label={localize('com_ui_memory_onboarding_skip')}
        >
          {localize('com_ui_memory_onboarding_skip')}
        </button>
      </div>
    </div>
  );
}
