import { Check } from 'lucide-react';
import { cn } from '~/utils';

interface StepIndicatorProps {
  /** Total number of steps */
  totalSteps: number;
  /** Current active step (0-indexed) */
  currentStep: number;
  /** Optional step labels */
  labels?: string[];
}

/**
 * Visual step indicator showing progress through the onboarding wizard.
 * Displays numbered circles with connecting lines, highlighting completed
 * and current steps.
 */
export default function StepIndicator({ totalSteps, currentStep, labels }: StepIndicatorProps) {
  return (
    <div className="flex w-full items-center justify-center px-4 py-2">
      <div className="flex items-center gap-2">
        {Array.from({ length: totalSteps }, (_, index) => {
          const isCompleted = index < currentStep;
          const isCurrent = index === currentStep;
          const isLast = index === totalSteps - 1;
          const stepTitle = labels?.[index];

          // Build an aria-label that includes the step title (if provided) and status.
          // Note: We intentionally avoid nested ternaries here for readability and linting.
          let statusSuffix = '';
          if (isCompleted) {
            statusSuffix = ' (completed)';
          } else if (isCurrent) {
            statusSuffix = ' (current)';
          }
          const ariaLabel = stepTitle
            ? `Step ${index + 1}: ${stepTitle}${statusSuffix}`
            : `Step ${index + 1}${statusSuffix}`;

          return (
            <div key={index} className="flex items-center">
              {/* Step circle */}
              <div
                className={cn(
                  'flex size-8 items-center justify-center rounded-full border-2 text-sm font-medium transition-colors',
                  isCompleted && 'border-surface-submit bg-surface-submit text-white',
                  isCurrent && 'border-surface-submit bg-surface-submit text-white',
                  !isCompleted &&
                    !isCurrent &&
                    'border-border-medium bg-transparent text-text-secondary',
                )}
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={ariaLabel}
              >
                {isCompleted ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : (
                  <span>{index + 1}</span>
                )}
              </div>

              {/* Connecting line (not after last step) */}
              {!isLast && (
                <div
                  className={cn(
                    'h-0.5 w-8 transition-colors',
                    index < currentStep ? 'bg-surface-submit' : 'bg-border-medium',
                  )}
                  aria-hidden="true"
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
