import { memo, useCallback, useEffect, useId, useMemo, useRef } from 'react';
import { Timer } from 'lucide-react';
import { useRecoilValue } from 'recoil';
import * as Ariakit from '@ariakit/react';
import { useTranslation } from 'react-i18next';
import { parseProcessingTiming } from 'librechat-data-provider';
import type { FocusEvent, MouseEvent, PointerEvent } from 'react';
import type { ProcessingTiming } from 'librechat-data-provider';
import { getProcessingTimeLabel, formatProcessingDuration } from './format';
import ProcessingTimeline from './ProcessingTimeline';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import store from '~/store';

/** Delays keep the popover from flickering and give the pointer time to reach it (WCAG 1.4.13). */
const SHOW_DELAY_MS = 150;
const HIDE_DELAY_MS = 300;

type OpenReason = 'hover' | 'focus' | 'click';

function ProcessingTimeDetails({
  timing,
  locale,
  headingId,
}: {
  timing: ProcessingTiming;
  locale: string;
  headingId: string;
}) {
  const localize = useLocalize();
  // Calls with no recorded end, calls beyond the cap, and uninstrumented work all leave gaps.
  const unavailable =
    !timing.complete ||
    timing.droppedSpans > 0 ||
    timing.spans.some((span) => span.durationMs === undefined);

  return (
    // The call list shrinks first; if the viewport is still too short (for example at high zoom),
    // the details scroll as a whole rather than spilling outside the popover.
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto text-sm text-text-primary">
      <div className="shrink-0">
        <h2 id={headingId} className="text-base font-semibold">
          {localize('com_ui_processing_time_report')}
        </h2>
        <p data-testid="processing-time-total" className="font-medium tabular-nums">
          {localize('com_ui_processing_time_total', {
            0: formatProcessingDuration(timing.totalMs, locale, localize),
          })}
        </p>
        {timing.mode === 'continuation' && (
          <p className="text-xs text-text-secondary">
            {localize('com_ui_processing_time_continuation_only')}
          </p>
        )}
      </div>
      {timing.spans.length === 0 ? (
        <p className="text-xs text-text-secondary">{localize('com_ui_processing_time_no_calls')}</p>
      ) : (
        <ProcessingTimeline timing={timing} locale={locale} />
      )}
      {unavailable && (
        <p className="shrink-0 text-xs text-text-secondary">
          {localize('com_ui_processing_time_unavailable_note')}
        </p>
      )}
    </div>
  );
}

/** The measured wall-clock total is shown as-is; call-detail gaps are noted only in the report. */
function TotalContent({ label }: { label: string }) {
  return (
    <>
      <Timer className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </>
  );
}

/**
 * The processing report: the total opens a popover with the per-call waterfall. Hover or
 * keyboard focus opens the report without moving focus; click, tap, Enter, or Space toggles
 * it (a click on a hover-opened popover pins it open). Tab moves into the report, Escape
 * closes it and returns focus to the trigger, and focus or clicks elsewhere close it. The
 * report persists while the pointer is over either element or keyboard focus is within it.
 */
function ProcessingReport({
  timing,
  label,
  locale,
}: {
  timing: ProcessingTiming;
  label: string;
  locale: string;
}) {
  const popoverId = useId();
  const headingId = `${popoverId}-title`;
  const popover = Ariakit.usePopoverStore({ placement: 'top-start' });
  const open = Ariakit.useStoreState(popover, 'open');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const reasonRef = useRef<OpenReason | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const pointerDownRef = useRef(false);
  const dismissedAtRef = useRef(0);
  const focusInsideRef = useRef(false);
  const triggerKeyboardFocusRef = useRef(false);

  const clearTimer = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);
  useEffect(() => {
    if (!open) {
      reasonRef.current = null;
    }
  }, [open]);

  const show = useCallback(
    (reason: OpenReason) => {
      clearTimer();
      if (!popover.getState().open) {
        reasonRef.current = reason;
        // Closed details hold no focus; unmounting on Escape can skip the popover's blur event.
        focusInsideRef.current = false;
        popover.show();
      }
    },
    [clearTimer, popover],
  );

  const scheduleHoverHide = useCallback(() => {
    clearTimer();
    // Pointer movement never hides details the user opened or is reading with the keyboard.
    // Pointer-initiated trigger focus does not count, so a clicked trigger can still hover-close.
    if (
      reasonRef.current !== 'hover' ||
      focusInsideRef.current ||
      triggerKeyboardFocusRef.current
    ) {
      return;
    }
    timerRef.current = setTimeout(() => popover.hide(), HIDE_DELAY_MS);
  }, [clearTimer, popover]);

  const onPointerEnter = useCallback(
    (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') {
        return;
      }
      clearTimer();
      if (!popover.getState().open) {
        timerRef.current = setTimeout(() => show('hover'), SHOW_DELAY_MS);
      }
    },
    [clearTimer, popover, show],
  );

  const onPointerLeave = useCallback(
    (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') {
        return;
      }
      if (!popover.getState().open) {
        clearTimer();
        return;
      }
      scheduleHoverHide();
    },
    [clearTimer, popover, scheduleHoverHide],
  );

  const onClick = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      pointerDownRef.current = false;
      clearTimer();
      if (popover.getState().open && reasonRef.current !== 'hover') {
        popover.hide();
        return;
      }
      // Pin a hover-opened popover instead of closing it under the pointer. Details opened by
      // focus or an earlier click toggle closed, so Enter/Space on a focused trigger collapses
      // them and a second press reopens them.
      reasonRef.current = 'click';
      popover.show();
    },
    [clearTimer, popover],
  );

  const onFocus = useCallback(
    (event: FocusEvent) => {
      const fromPointer = pointerDownRef.current;
      pointerDownRef.current = false;
      // Focus on the trigger is outside the details, even if the popover never saw a blur.
      focusInsideRef.current = false;
      const fromPopover = popoverRef.current?.contains(event.relatedTarget as Node | null);
      const afterDismiss = Date.now() - dismissedAtRef.current < 100;
      // Keyboard focus holds the details open against pointer exits until the user dismisses
      // them; focus returned by that dismissal does not.
      triggerKeyboardFocusRef.current = !fromPointer && !afterDismiss;
      if (triggerKeyboardFocusRef.current) {
        // Cancels a pending hover hide or delayed hover open.
        clearTimer();
      }
      // Focus returning after Escape or an outside click must not reopen the details.
      if (fromPointer || fromPopover || afterDismiss) {
        return;
      }
      show('focus');
    },
    [clearTimer, show],
  );

  const markDismissed = useCallback(() => {
    dismissedAtRef.current = Date.now();
    triggerKeyboardFocusRef.current = false;
    return true;
  }, []);

  return (
    <>
      <Ariakit.PopoverDisclosure
        ref={triggerRef}
        store={popover}
        type="button"
        toggleOnClick={false}
        onClick={onClick}
        onFocus={onFocus}
        onBlur={() => {
          triggerKeyboardFocusRef.current = false;
        }}
        onPointerDown={() => {
          pointerDownRef.current = true;
        }}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        aria-controls={popoverId}
        data-testid="processing-time"
        className={cn(
          'inline-flex min-h-6 items-center gap-1 self-center rounded-md px-1 text-xs text-text-secondary',
          'hover:bg-surface-hover hover:text-text-primary',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        )}
      >
        <TotalContent label={label} />
      </Ariakit.PopoverDisclosure>
      <Ariakit.Popover
        ref={popoverRef}
        id={popoverId}
        store={popover}
        gutter={6}
        portal
        preserveTabOrder
        unmountOnHide
        modal={false}
        autoFocusOnShow={false}
        finalFocus={triggerRef}
        // Return focus only when it was inside the details, never after a hover-only open.
        autoFocusOnHide={() => focusInsideRef.current}
        onFocus={() => {
          // Focus entering the details (for example the scrollable call list) keeps them open.
          focusInsideRef.current = true;
          clearTimer();
        }}
        hideOnEscape={markDismissed}
        hideOnInteractOutside={markDismissed}
        aria-labelledby={headingId}
        onPointerEnter={(event) => event.pointerType === 'mouse' && clearTimer()}
        onPointerLeave={onPointerLeave}
        onBlur={(event) => {
          if (!popoverRef.current?.contains(event.relatedTarget as Node | null)) {
            focusInsideRef.current = false;
          }
        }}
        // Fit the viewport so the details never extend off-screen; the call list shrinks first.
        fitViewport
        className="z-[200] flex max-h-[var(--popover-available-height)] w-[min(26rem,calc(100vw-2rem))] flex-col rounded-xl border border-border-medium bg-surface-secondary p-3 shadow-lg focus:outline-none"
      >
        <ProcessingTimeDetails timing={timing} locale={locale} headingId={headingId} />
      </Ariakit.Popover>
    </>
  );
}

/**
 * Server processing time for an assistant response. Everyone sees the total; the detailed
 * report is an opt-in display preference ("Show processing details", off by default), not an
 * access control. While it is off, the total is plain text with no popover or interaction.
 * The preference is read here, so already rendered (memoized) messages update when it changes,
 * and switching it off unmounts an open report immediately.
 */
function ProcessingTime({ processingTiming }: { processingTiming?: unknown }) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const locale = i18n.language;
  const showDetails = useRecoilValue(store.showProcessingDetails);
  const timing = useMemo(() => parseProcessingTiming(processingTiming), [processingTiming]);

  if (!timing) {
    return null;
  }

  const label = getProcessingTimeLabel(timing, locale, localize);

  if (!showDetails) {
    return (
      <span
        data-testid="processing-time"
        className="inline-flex min-h-6 items-center gap-1 self-center px-1 text-xs text-text-secondary"
      >
        <TotalContent label={label} />
      </span>
    );
  }

  return <ProcessingReport timing={timing} label={label} locale={locale} />;
}

export default memo(ProcessingTime);
