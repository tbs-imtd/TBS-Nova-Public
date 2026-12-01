import type { LearningCapabilityState } from '../learningCapabilities';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * The one canonical availability badge. "Unavailable" is a neutral
 * configuration fact, not an error, so it stays gray rather than red.
 */
export const availabilityStyles: Record<LearningCapabilityState, string> = {
  available: 'bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-200',
  conditional: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
  unavailable: 'bg-surface-tertiary text-text-secondary',
};

export const availabilityLabelKeys = {
  available: 'com_ui_learning_available',
  conditional: 'com_ui_learning_conditional',
  unavailable: 'com_ui_learning_unavailable',
} as const;

export default function AvailabilityBadge({
  state,
  className,
}: {
  state: LearningCapabilityState;
  className?: string;
}) {
  const localize = useLocalize();
  return (
    <span
      className={cn(
        'inline-flex rounded-md px-2 py-1 text-xs font-semibold',
        availabilityStyles[state],
        className,
      )}
    >
      {localize(availabilityLabelKeys[state])}
    </span>
  );
}
