import { useCallback, useEffect, useMemo } from 'react';
import { EVENTS, STATUS, useJoyride } from 'react-joyride';

import type { EventHandler } from 'react-joyride';
import type { TOnboardingTourOutcome } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import TourTooltip from './TourTooltip';
import type { GuidedTourDefinition } from './registry';
import { novaPrimaryTour } from './registry/novaPrimary';

interface OnboardingTourProps {
  compactHeight: boolean;
  definition?: GuidedTourDefinition;
  onAbort: () => void;
  onComposerMenuOpenChange: (open: boolean) => void;
  onFinish: (outcome: TOnboardingTourOutcome) => void;
  prefersReducedMotion: boolean;
  veryShortHeight: boolean;
}

export default function OnboardingTour({
  compactHeight,
  definition = novaPrimaryTour,
  onAbort,
  onComposerMenuOpenChange,
  onFinish,
  prefersReducedMotion,
  veryShortHeight,
}: OnboardingTourProps) {
  const localize = useLocalize();
  const steps = useMemo(
    () =>
      definition.createSteps({
        compactHeight,
        localize,
        surfaces: {
          setComposerMenuOpen: onComposerMenuOpenChange,
        },
        veryShortHeight,
      }),
    [compactHeight, definition, localize, onComposerMenuOpenChange, veryShortHeight],
  );

  const handleEvent = useCallback<EventHandler>(
    (event) => {
      if (event.type === EVENTS.ERROR || event.type === EVENTS.TARGET_NOT_FOUND) {
        onAbort();
        return;
      }

      if (event.type !== EVENTS.TOUR_END) {
        return;
      }

      onFinish(event.status === STATUS.FINISHED ? 'completed' : 'dismissed');
    },
    [onAbort, onFinish],
  );

  const { controls, Tour } = useJoyride({
    continuous: true,
    onEvent: handleEvent,
    run: true,
    steps,
    tooltipComponent: TourTooltip,
    locale: {
      back: localize('com_ui_back'),
      close: localize('com_ui_close'),
      last: localize('com_ui_done'),
      next: localize('com_ui_next'),
      skip: localize('com_ui_skip'),
    },
    options: {
      arrowColor: 'var(--surface-primary)',
      backgroundColor: 'var(--surface-primary)',
      blockTargetInteraction: true,
      buttons: ['back', 'close', 'primary', 'skip'],
      closeButtonAction: 'skip',
      dismissKeyAction: false,
      offset: compactHeight ? 8 : 12,
      overlayClickAction: false,
      overlayColor: 'rgba(15, 23, 42, 0.58)',
      primaryColor: 'var(--surface-submit)',
      scrollDuration: prefersReducedMotion || veryShortHeight ? 0 : 240,
      scrollOffset: compactHeight ? 12 : 24,
      showProgress: false,
      skipBeacon: true,
      skipScroll: veryShortHeight,
      spotlightPadding: compactHeight ? 6 : 10,
      spotlightRadius: 12,
      targetWaitTimeout: 1500,
      textColor: 'var(--text-primary)',
      width: compactHeight ? 360 : 400,
      zIndex: 10000,
    },
    floatingOptions: {
      flipOptions: { padding: 16 },
      shiftOptions: { crossAxis: true, padding: 16 },
    },
    styles: {
      floater: {
        filter: 'none',
      },
      overlay: {
        backgroundColor: 'rgba(15, 23, 42, 0.58)',
      },
      spotlight: {
        stroke: 'var(--border-medium)',
        strokeWidth: 1,
      },
      tooltip: {
        backgroundColor: 'transparent',
        boxShadow: 'none',
        padding: 0,
      },
    },
  });

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      controls.skip();
    };

    document.addEventListener('keydown', handleEscape, true);
    return () => document.removeEventListener('keydown', handleEscape, true);
  }, [controls]);

  useEffect(
    () => () => {
      onComposerMenuOpenChange(false);
    },
    [onComposerMenuOpenChange],
  );

  return Tour;
}
