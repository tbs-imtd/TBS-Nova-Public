import { useCallback, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import * as Ariakit from '@ariakit/react';

import type { MutableRefObject, ReactNode } from 'react';
import {
  getComposerCommandCoachmarkKey,
  getComposerCommandTourId,
  isComposerCommandCharacter,
} from '~/components/Tour/registry/composerCommands';
import { useOnboardingTour } from '~/components/Tour';
import { useLocalize } from '~/hooks';

interface ComposerCommandMenuProps {
  command: string;
  title: string;
  description: string;
  textAreaRef: MutableRefObject<HTMLTextAreaElement | null>;
  children: ReactNode;
}

/** Shared composer-anchored surface for `/`, `@`, and `$` command menus. */
export default function ComposerCommandMenu({
  command,
  title,
  description,
  textAreaRef,
  children,
}: ComposerCommandMenuProps) {
  const localize = useLocalize();
  const { acknowledgeCoachmark, activeCoachmarkId } = useOnboardingTour();
  const popover = Ariakit.usePopoverStore({ open: true, placement: 'bottom-start' });
  const tourId = isComposerCommandCharacter(command) ? getComposerCommandTourId(command) : null;
  const coachmarkKey = isComposerCommandCharacter(command)
    ? getComposerCommandCoachmarkKey(command)
    : null;
  const showCoachmark = tourId != null && activeCoachmarkId === tourId;
  const showCoachmarkRef = useRef(showCoachmark);
  const outcomeHandledRef = useRef(false);
  const acknowledgeCoachmarkRef = useRef(acknowledgeCoachmark);
  showCoachmarkRef.current = showCoachmark;
  acknowledgeCoachmarkRef.current = acknowledgeCoachmark;

  useEffect(() => {
    outcomeHandledRef.current = false;

    return () => {
      if (!tourId || !showCoachmarkRef.current || outcomeHandledRef.current) {
        return;
      }

      outcomeHandledRef.current = true;
      acknowledgeCoachmarkRef.current(tourId, 'dismissed');
    };
  }, [tourId]);

  const getComposerAnchorRect = useCallback(() => {
    const anchor = textAreaRef.current?.closest('[data-composer-anchor]');
    const rect = anchor?.getBoundingClientRect();
    return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
  }, [textAreaRef]);
  const handleCoachmarkOutcome = useCallback(
    (outcome: 'completed' | 'dismissed') => {
      if (!tourId) {
        return;
      }

      outcomeHandledRef.current = true;
      acknowledgeCoachmark(tourId, outcome);
    },
    [acknowledgeCoachmark, tourId],
  );

  return (
    <Ariakit.Popover
      store={popover}
      portal
      modal
      sameWidth
      flip
      gutter={10}
      getAnchorRect={getComposerAnchorRect}
      autoFocusOnShow={false}
      className="popover-ui z-50 max-h-[min(24rem,calc(100vh-6rem))] overflow-hidden p-0"
      aria-label={`${title}: ${description}`}
      data-composer-command-menu={command}
    >
      <div className="flex min-h-14 items-center gap-3 border-b border-border-medium px-3 py-2.5">
        <kbd className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gc-navy/10 font-sans text-base font-semibold text-gc-navy dark:bg-gc-navy-light/15 dark:text-gc-navy-light">
          {command}
        </kbd>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-text-primary">{title}</div>
          <div className="truncate text-xs text-text-secondary">{description}</div>
        </div>
      </div>
      {showCoachmark && coachmarkKey && (
        <div
          role="note"
          aria-live="polite"
          data-tour-coachmark={tourId}
          className="flex items-start gap-2 border-b border-border-light bg-surface-secondary px-3 py-2 text-xs leading-5 text-text-secondary"
        >
          <p className="min-w-0 flex-1">{localize(coachmarkKey)}</p>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => handleCoachmarkOutcome('completed')}
            className="shrink-0 rounded-md px-2 py-0.5 font-medium text-gc-navy hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary dark:text-gc-navy-light"
          >
            {localize('com_ui_tour_composer_got_it')}
          </button>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => handleCoachmarkOutcome('dismissed')}
            className="shrink-0 rounded-md p-1 text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            aria-label={localize('com_ui_close')}
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="min-h-0 p-2">{children}</div>
    </Ariakit.Popover>
  );
}
