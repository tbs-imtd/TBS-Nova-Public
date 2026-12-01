import { Lock, ShieldCheck } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface PrivacyNoticeProps {
  /** Display as full notice (welcome screen) or compact footer */
  variant?: 'full' | 'compact';
  /** Additional CSS classes */
  className?: string;
}

/**
 * Privacy notice component displayed during onboarding to reassure users
 * that their personal information is secure and never shared.
 *
 * - Full variant: Displayed prominently on the welcome screen
 * - Compact variant: Subtle footer on form steps
 */
export default function PrivacyNotice({ variant = 'full', className }: PrivacyNoticeProps) {
  const localize = useLocalize();

  if (variant === 'compact') {
    return (
      <div className={cn('flex items-center gap-2 text-xs text-text-secondary', className)}>
        <Lock className="size-3 flex-shrink-0" aria-hidden="true" />
        <span>{localize('com_ui_memory_onboarding_privacy_short')}</span>
      </div>
    );
  }

  // Full variant - prominent display
  return (
    <div
      className={cn(
        'border-surface-submit/30 bg-surface-submit/5 rounded-lg border p-3',
        className,
      )}
    >
      <div className="flex gap-3">
        <div className="flex-shrink-0">
          <ShieldCheck className="size-5 text-surface-submit" aria-hidden="true" />
        </div>
        <div className="flex-1">
          <h4 className="mb-1 text-sm font-medium text-text-primary">
            {localize('com_ui_memory_onboarding_privacy_title')}
          </h4>
          <p className="text-sm text-text-secondary">
            {localize('com_ui_memory_onboarding_privacy_description')}
          </p>
        </div>
      </div>
    </div>
  );
}
