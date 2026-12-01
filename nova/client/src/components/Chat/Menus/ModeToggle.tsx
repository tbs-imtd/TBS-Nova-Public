import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { useLiveAnnouncer } from '~/Providers/AnnouncerContext';
import ProtectedBCaveatsBadge from './ProtectedBCaveatsBadge';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface ModeToggleProps {
  value: 'unclassified' | 'protected_b';
  onChange: (value: 'unclassified' | 'protected_b') => void;
  className?: string;
  disabled?: boolean;
  disableUnclassifiedOption?: boolean;
  disableProtectedBOption?: boolean;
  /** Admin-controlled Cabinet Confidence caveat label under the Protected B option. */
  showProtectedBCaveats?: boolean;
}

const baseSegment =
  'flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-semibold outline-none transition-all duration-200 focus:outline-none focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light';

const activeUnclassified =
  'bg-[linear-gradient(135deg,var(--gc-navy-light)_0%,var(--gc-navy)_100%)] text-white shadow-sm';

const activeProtectedB = 'bg-[#8f0f14] text-white shadow-sm';

const inactiveSegment = 'bg-surface-primary text-text-primary shadow-sm hover:bg-surface-hover';

const disabledSegment = 'cursor-not-allowed text-text-tertiary';

export default function ModeToggle({
  value,
  onChange,
  className,
  disabled = false,
  disableUnclassifiedOption = false,
  disableProtectedBOption = false,
  showProtectedBCaveats = false,
}: ModeToggleProps) {
  const localize = useLocalize();
  const { announcePolite } = useLiveAnnouncer();

  const unclassifiedLabel = localize('com_ui_classification_unclassified') || 'Unclassified';
  const protectedBLabel = localize('com_ui_classification_protected_b') || 'Protected B';
  const protectedBDisabledDescription =
    localize('com_ui_protected_b_disabled_by_admin') ||
    'Protected B is currently disabled by an administrator.';
  const lockedDescription =
    localize('com_ui_protected_b_locked_for_chat') || 'This conversation is locked to Protected B.';

  const isUnclassifiedActive = value === 'unclassified';
  const isProtectedBActive = value === 'protected_b';
  const isUnclassifiedDisabled = disabled || disableUnclassifiedOption;
  const isProtectedBDisabled = disabled || disableProtectedBOption;
  const resolveProtectedBTooltip = () => {
    if (disabled) {
      return lockedDescription;
    }
    if (disableProtectedBOption) {
      return protectedBDisabledDescription;
    }
    return protectedBLabel;
  };
  const unclassifiedTooltip = disabled ? lockedDescription : unclassifiedLabel;
  const protectedBTooltip = resolveProtectedBTooltip();

  const getSegmentStyle = (
    isActive: boolean,
    isOptionDisabled: boolean,
    activeStyle: string,
  ): string => {
    if (isOptionDisabled) {
      return isActive ? activeStyle : disabledSegment;
    }
    return isActive ? activeStyle : inactiveSegment;
  };

  return (
    <div
      className={cn(
        'flex h-9 items-center gap-0.5 rounded-lg border border-border-light bg-surface-secondary p-1',
        className,
      )}
      role="group"
      aria-label={localize('com_ui_classification_label') || 'Classification'}
    >
      <TooltipAnchor
        description={unclassifiedTooltip}
        render={
          <button
            type="button"
            disabled={isUnclassifiedDisabled}
            aria-disabled={isUnclassifiedDisabled}
            aria-pressed={isUnclassifiedActive}
            onClick={() => {
              if (isUnclassifiedDisabled) {
                return;
              }
              onChange('unclassified');
              announcePolite({ message: unclassifiedLabel });
            }}
            className={cn(
              baseSegment,
              getSegmentStyle(isUnclassifiedActive, isUnclassifiedDisabled, activeUnclassified),
            )}
            aria-label={unclassifiedLabel}
          >
            {/* Both indicators retain their layout space so switching modes cannot move the tab. */}
            <ShieldCheck
              className={cn('h-3.5 w-3.5 flex-shrink-0', !isUnclassifiedActive && 'invisible')}
              strokeWidth={2.2}
              aria-hidden
            />
            {unclassifiedLabel}
          </button>
        }
      />
      <span className="relative inline-flex">
        <TooltipAnchor
          description={protectedBTooltip}
          render={
            <span className="inline-flex">
              <button
                type="button"
                disabled={isProtectedBDisabled}
                aria-disabled={isProtectedBDisabled}
                aria-pressed={isProtectedBActive}
                onClick={() => {
                  if (isProtectedBDisabled) {
                    return;
                  }
                  onChange('protected_b');
                  announcePolite({ message: protectedBLabel });
                }}
                className={cn(
                  baseSegment,
                  getSegmentStyle(isProtectedBActive, isProtectedBDisabled, activeProtectedB),
                )}
                aria-label={protectedBLabel}
              >
                <ShieldCheck
                  className={cn('h-3.5 w-3.5 flex-shrink-0', !isProtectedBActive && 'invisible')}
                  strokeWidth={2.2}
                  aria-hidden
                />
                {protectedBLabel}
              </button>
            </span>
          }
        />
        {showProtectedBCaveats && (!isProtectedBDisabled || isProtectedBActive) && (
          <ProtectedBCaveatsBadge isActive={isProtectedBActive} />
        )}
      </span>
    </div>
  );
}
