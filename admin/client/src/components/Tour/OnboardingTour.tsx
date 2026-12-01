import React, { useEffect, useMemo, useState, useCallback } from 'react';
import Joyride, { CallBackProps, EVENTS, Locale, STATUS, Step } from 'react-joyride';
import { Sparkles } from 'lucide-react';
import { useRecoilState, useSetRecoilState } from 'recoil';
import { Button } from '@librechat/client';
import store from '~/store';
import { useLocalize } from '~/hooks';

// Track whether a user has initiated the tour (useful for future gating).
const HAS_SEEN_TOUR_KEY = 'hasSeenNovaOnboardingTour';

// Stable selector used for the tour's memories step.
// Keeping this as a constant avoids scattering the selector string.
const MEMORIES_STEP_TARGET = '[data-tour="memories-panel"]';

/**
 * Custom content component for the memories panel step.
 * Includes descriptive text and a button to launch the profile wizard.
 */
const MemoriesStepContent: React.FC<{
  onSetupProfile: () => void;
}> = ({ onSetupProfile }) => {
  const localize = useLocalize();

  return (
    <div className="space-y-3">
      <p>{localize('com_ui_tour_memories_panel')}</p>
      <Button variant="submit" onClick={onSetupProfile} className="mt-2 w-full gap-2 text-white">
        <Sparkles className="size-4" aria-hidden="true" />
        {localize('com_ui_tour_setup_profile')}
      </Button>
    </div>
  );
};

// Tour steps are keyed to stable data-tour anchors in the UI.
// Note: The memories step (last) uses a custom component, set at runtime.
const TOUR_STEPS: Step[] = [
  {
    target: '[data-tour="new-chat"]',
    content: 'com_ui_tour_new_chat',
    disableBeacon: true,
  },
  {
    target: '[data-tour="conversations"]',
    content: 'com_ui_tour_conversations_list',
  },
  {
    target: '[data-tour="agent-marketplace"]',
    content: 'com_ui_tour_agent_marketplace',
  },
  {
    target: '[data-tour="model-selector"]',
    content: 'com_ui_tour_select_model',
  },
  {
    target: '[data-tour="attach-files"]',
    content: 'com_ui_tour_file_attachment',
  },
  {
    target: '[data-tour="message-input"]',
    content: 'com_ui_tour_chat_input',
  },
  {
    target: '[data-tour="account-menu"]',
    content: 'com_ui_tour_account_menu',
  },
  {
    target: '[data-tour="controls-panel"]',
    content: 'com_ui_tour_controls_panel',
  },
  {
    target: '[data-tour="knowledgebases-panel"]',
    content: 'com_ui_tour_knowledge_bases',
  },
  {
    target: MEMORIES_STEP_TARGET,
    // Content is set dynamically in localizedSteps to include the button.
    content: '',
  },
];

const OnboardingTour: React.FC = () => {
  const localize = useLocalize();
  const [runTour, setRunTour] = useRecoilState<boolean>(store.tourState.run);
  const [showTour, setShowTour] = useRecoilState<boolean>(store.tourState.show);
  const setShowMemoryWizard = useSetRecoilState<boolean>(store.memoryWizardState.show);
  const [stepIndex, setStepIndex] = useState(0);

  /**
   * Handle the "Set Up Profile" button click from the memories step.
   * Closes the tour and opens the memory onboarding wizard.
   */
  const handleSetupProfile = useCallback(() => {
    // End the tour
    setRunTour(false);
    setShowTour(false);
    setStepIndex(0);
    // Open the memory wizard
    setShowMemoryWizard(true);
  }, [setRunTour, setShowTour, setShowMemoryWizard]);

  // Start the tour whenever the UI requests it (first login or replay).
  useEffect(() => {
    if (!showTour) {
      return;
    }
    setStepIndex(0);
    setRunTour(true);
    localStorage.setItem(HAS_SEEN_TOUR_KEY, 'true');
  }, [showTour, setRunTour]);

  // Localize step content at render time for the current language.
  // The memories step (last) uses a custom component with a setup button.
  const localizedSteps = useMemo(
    () =>
      TOUR_STEPS.map((step) => {
        // Use custom component for the memories step (matches by stable target selector).
        if (step.target === MEMORIES_STEP_TARGET) {
          return {
            ...step,
            content: <MemoriesStepContent onSetupProfile={handleSetupProfile} />,
          };
        }
        return {
          ...step,
          content: localize(step.content as any) || step.content,
        };
      }),
    [localize, handleSetupProfile],
  );

  // Localize navigation labels for the tour controls.
  const joyrideLocale: Partial<Locale> = useMemo(
    () => ({
      last: localize('com_ui_tour_start_chatting'),
      next: localize('com_ui_next'),
      skip: localize('com_ui_skip'),
      back: localize('com_ui_back'),
    }),
    [localize],
  );

  const handleJoyrideCallback = (data: CallBackProps) => {
    const { status, type, index, action } = data;
    const finishedStatuses: string[] = [STATUS.FINISHED, STATUS.SKIPPED];

    if (finishedStatuses.includes(status)) {
      // Reset state after completion or skip.
      setRunTour(false);
      setShowTour(false);
      setStepIndex(0);
      return;
    }

    if (type === EVENTS.STEP_AFTER || type === EVENTS.TARGET_NOT_FOUND) {
      // Skip missing targets (e.g., disabled features or responsive layouts).
      const delta = action === 'prev' ? -1 : 1;
      const nextIndex = index + delta;
      if (nextIndex >= TOUR_STEPS.length) {
        setRunTour(false);
        setShowTour(false);
        setStepIndex(0);
        return;
      }
      setStepIndex(Math.max(0, nextIndex));
    }
  };

  return (
    <Joyride
      steps={localizedSteps}
      run={runTour}
      stepIndex={stepIndex}
      continuous
      showSkipButton
      showProgress={false}
      callback={handleJoyrideCallback}
      locale={{
        ...joyrideLocale,
        next: `${localize('com_ui_next')} (${stepIndex + 1}/${TOUR_STEPS.length})`,
      }}
      floaterProps={{
        // Keep the tour snappy by avoiding animation jitter.
        disableAnimation: true,
      }}
      styles={{
        options: {
          zIndex: 10000,
          primaryColor: '#1f2937',
          backgroundColor: 'var(--surface-secondary)',
          textColor: 'var(--text-primary)',
          arrowColor: 'var(--surface-secondary)',
        },
        tooltip: {
          backgroundColor: 'var(--surface-secondary)',
          borderRadius: '12px',
          padding: '20px',
          boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
          border: '1px solid var(--border-light)',
          maxWidth: '380px',
          minWidth: '260px',
        },
        tooltipContent: {
          color: 'var(--text-primary)',
          fontSize: '15px',
          lineHeight: '1.6',
          fontWeight: '500',
          backgroundColor: 'var(--surface-primary)',
          padding: '12px',
          borderRadius: '8px',
        },
        buttonNext: {
          backgroundColor: '#1f2937',
          color: '#ffffff',
          border: 'none',
          borderRadius: '8px',
          padding: '10px 16px',
          fontSize: '14px',
          fontWeight: '600',
          cursor: 'pointer',
          minHeight: '40px',
        },
        buttonBack: {
          backgroundColor: 'transparent',
          color: 'var(--text-secondary)',
          border: '1px solid var(--border-medium)',
          borderRadius: '8px',
          padding: '10px 16px',
          fontSize: '14px',
          fontWeight: '500',
          cursor: 'pointer',
          minHeight: '40px',
        },
        buttonSkip: {
          backgroundColor: 'transparent',
          color: 'var(--text-secondary)',
          border: 'none',
          fontSize: '14px',
          fontWeight: '500',
          cursor: 'pointer',
          textDecoration: 'underline',
          padding: '10px 12px',
          minHeight: '40px',
        },
        overlay: {
          backgroundColor: 'rgba(0, 0, 0, 0.4)',
        },
        spotlight: {
          borderRadius: '6px',
        },
      }}
    />
  );
};

export default OnboardingTour;
