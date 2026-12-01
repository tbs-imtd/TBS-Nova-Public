import React, { forwardRef } from 'react';
import { TooltipAnchor } from '@librechat/client';
import { cn } from '~/utils';

/**
 * Props for the `CollapsedSidebarItem` component.
 *
 * This component is used in the **collapsed sidebar** UI where we display
 * icon-only navigation/actions with a tooltip for context.
 */
interface CollapsedSidebarItemProps {
  /** The icon element to display in the center */
  icon: React.ReactNode;
  /** Tooltip label shown on hover (also used for aria-label) */
  label: string;
  /** Click handler for the button */
  onClick?: () => void;
  /** Whether this item is currently active/selected */
  isActive?: boolean;
  /** Additional CSS classes for the button wrapper */
  className?: string;
  /** Side on which the tooltip should appear */
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right';
  /** Test ID for the interactive element */
  testId?: string;
  /** Whether the item should have an icon wrapper with background */
  showIconWrapper?: boolean;
  /** Optional href for link behavior (renders as anchor if provided) */
  href?: string;
}

/**
 * CollapsedSidebarItem
 *
 * - Renders a 48x48 icon-only item (see `.collapsed-sidebar-item` CSS).
 * - Provides a tooltip for discoverability.
 * - Uses a real `<button>`/`<a>` for proper keyboard and accessibility support.
 */
const CollapsedSidebarItem = forwardRef<HTMLButtonElement, CollapsedSidebarItemProps>(
  function CollapsedSidebarItem(
    {
      icon,
      label,
      onClick,
      isActive = false,
      className,
      tooltipSide = 'right',
      testId,
      showIconWrapper = true,
      href,
    },
    ref,
  ) {
    // Common classes shared by both <button> and <a> variants.
    const itemClasses = cn(
      'collapsed-sidebar-item',
      'group',
      isActive && 'bg-surface-hover',
      className,
    );

    // Icon wrapper adds a subtle border and hover state (see CSS).
    const iconContent = showIconWrapper ? (
      <div
        className={cn(
          'collapsed-icon-wrapper',
          'border border-border-medium',
          isActive && 'border-gc-navy bg-surface-active dark:border-gc-navy-light',
        )}
      >
        {icon}
      </div>
    ) : (
      icon
    );

    if (href) {
      return (
        <TooltipAnchor
          description={label}
          side={tooltipSide}
          render={
            <a
              href={href}
              className={itemClasses}
              aria-label={label}
              data-testid={testId}
              onClick={(e) => {
                // If a custom click handler is provided, prevent default navigation.
                if (onClick) {
                  e.preventDefault();
                  onClick();
                }
              }}
            >
              {iconContent}
            </a>
          }
        />
      );
    }

    return (
      <TooltipAnchor
        description={label}
        side={tooltipSide}
        render={
          <button
            ref={ref}
            type="button"
            className={itemClasses}
            aria-label={label}
            data-testid={testId}
            onClick={onClick}
          >
            {iconContent}
          </button>
        }
      />
    );
  },
);

export default CollapsedSidebarItem;
