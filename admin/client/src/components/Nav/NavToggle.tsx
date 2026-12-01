import { TooltipAnchor } from '@librechat/client';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export default function NavToggle({
  onToggle,
  navVisible,
  isHovering,
  setIsHovering,
  side = 'left',
  className = '',
  translateX = true,
  isCollapsed = false,
  panelLabel,
}: {
  onToggle: () => void;
  navVisible: boolean;
  isHovering: boolean;
  setIsHovering: (isHovering: boolean) => void;
  side?: 'left' | 'right';
  className?: string;
  translateX?: boolean;
  /** Whether the sidebar is in collapsed mode (desktop only) */
  isCollapsed?: boolean;
  /** Optional explicit panel label for tooltip/ARIA copy (e.g., "Chat History"). */
  panelLabel?: string;
}) {
  const localize = useLocalize();
  // Keep left and right panel state handling explicit so icon direction matches the next action.
  const isPanelExpanded = side === 'left' ? !isCollapsed : navVisible;
  const shouldExpand = !isPanelExpanded;
  const chevronPointsRight = side === 'left' ? shouldExpand : !shouldExpand;
  const ChevronIcon = chevronPointsRight ? ChevronRight : ChevronLeft;

  // Compose side-specific labels from existing localized strings (no locale key migration required).
  const defaultPanelLabel =
    side === 'left' ? localize('com_ui_chat_history') : localize('com_ui_controls');
  const resolvedPanelLabel =
    panelLabel != null && panelLabel.trim().length > 0 ? panelLabel : defaultPanelLabel;
  const actionLabel = shouldExpand
    ? localize('com_nav_open_sidebar')
    : localize('com_nav_close_sidebar');
  const ariaDescription = `${actionLabel}: ${resolvedPanelLabel}`;

  // Calculate translate-x based on sidebar state:
  // - Collapsed: 64px (sidebar width)
  // - Expanded: 260px (sidebar width)
  // - Hidden (mobile): 0px
  const getTranslateX = () => {
    if (!navVisible) {
      return 'translate-x-0';
    }
    if (translateX) {
      return isCollapsed ? 'translate-x-[64px]' : 'translate-x-[260px]';
    }
    return 'translate-x-0';
  };

  return (
    <div
      className={cn(
        className,
        '-translate-y-1/2 transition-transform duration-300',
        getTranslateX(),
      )}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      {/* Tour anchor: controls panel toggle (right sidebar). */}
      <TooltipAnchor
        side={side === 'right' ? 'left' : 'right'}
        aria-label={ariaDescription}
        aria-expanded={isPanelExpanded}
        aria-controls={side === 'left' ? 'chat-history-nav' : 'controls-nav'}
        id={`toggle-${side}-nav`}
        data-tour={side === 'right' ? 'controls-panel' : undefined}
        onClick={onToggle}
        role="button"
        description={ariaDescription}
        // Keep the interactive target comfortably above minimum touch target guidance.
        className="flex min-h-[72px] min-w-[40px] items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
        tabIndex={0}
      >
        <span data-state="closed">
          <div
            className={cn(
              'flex h-[72px] w-10 items-center justify-center transition-opacity duration-200',
              isHovering ? 'opacity-100' : 'opacity-60',
            )}
          >
            {/* Chevron direction reflects the action users will trigger (expand vs collapse). */}
            <div
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-full border border-border-light bg-surface-secondary text-text-primary shadow-sm transition-transform duration-200',
                isHovering ? 'scale-105' : 'scale-100',
              )}
            >
              <ChevronIcon className="h-5 w-5" aria-hidden="true" focusable="false" />
            </div>
          </div>
        </span>
      </TooltipAnchor>
    </div>
  );
}
