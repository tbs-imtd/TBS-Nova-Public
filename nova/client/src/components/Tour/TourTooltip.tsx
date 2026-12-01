import React from 'react';
import { X } from 'lucide-react';

import type { TooltipRenderProps } from 'react-joyride';
import { useLocalize } from '~/hooks';

export default function TourTooltip({
  backProps,
  closeProps,
  index,
  isLastStep,
  primaryProps,
  size,
  skipProps,
  step,
  tooltipProps,
}: TooltipRenderProps) {
  const localize = useLocalize();
  const showsBack = step.buttons.includes('back') && index > 0;
  const showsClose = step.buttons.includes('close');
  const showsPrimary = step.buttons.includes('primary');
  const showsSkip = step.buttons.includes('skip') && !isLastStep;

  return (
    <div
      {...tooltipProps}
      aria-describedby="nova-tour-tooltip-content"
      aria-labelledby="nova-tour-tooltip-title"
      className="relative flex max-h-[calc(100dvh-2rem)] w-[min(22.5rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border-light bg-surface-primary text-text-primary shadow-2xl"
      data-testid="nova-tour-tooltip"
    >
      {showsClose && (
        <button
          type="button"
          {...closeProps}
          className="absolute right-3 top-3 z-10 inline-flex size-9 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
          <span className="sr-only">{closeProps.title}</span>
        </button>
      )}

      <div className="min-h-0 overflow-y-auto px-5 pb-4 pt-5">
        <p className="mb-2 pr-10 text-xs font-semibold uppercase tracking-wide text-text-secondary">
          {localize('com_ui_tour_step_progress', {
            current: index + 1,
            total: size,
          })}
        </p>
        <h2 id="nova-tour-tooltip-title" className="pr-8 text-lg font-semibold leading-6">
          {step.title}
        </h2>
        <div id="nova-tour-tooltip-content" className="mt-2 text-sm leading-6 text-text-secondary">
          {step.content}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-border-light bg-surface-primary px-5 py-3">
        <div className="min-w-0 flex-1">
          {showsSkip && (
            <button
              type="button"
              {...skipProps}
              aria-live="off"
              className="min-h-9 rounded-lg px-2 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {skipProps.title}
            </button>
          )}
        </div>
        {showsBack && (
          <button
            type="button"
            {...backProps}
            className="min-h-9 rounded-lg border border-border-medium px-3 text-sm font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {backProps.title}
          </button>
        )}
        {showsPrimary && (
          <button
            type="button"
            {...primaryProps}
            className="min-h-9 rounded-lg bg-surface-submit px-4 text-sm font-semibold text-white transition-colors hover:bg-surface-submit-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {primaryProps.title}
          </button>
        )}
      </div>
    </div>
  );
}
