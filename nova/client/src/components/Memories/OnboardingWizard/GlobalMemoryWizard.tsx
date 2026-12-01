import { useEffect } from 'react';
import { useRecoilState } from 'recoil';
import store from '~/store';
import OnboardingWizard from './OnboardingWizard';
import { ONBOARDING_COMPLETE_KEY } from './types';

/**
 * Global wrapper for the Memory Onboarding Wizard.
 * Listens to Recoil state to show/hide the wizard from anywhere in the app
 * (e.g., from the onboarding tour or other triggers).
 */
export default function GlobalMemoryWizard() {
  const [showWizard, setShowWizard] = useRecoilState<boolean>(store.memoryWizardState.show);

  // Clear the completion flag whenever the wizard is opened programmatically.
  // Without this, callers that directly set the Recoil flag would not run the
  // `handleOpenChange(true)` branch (because the dialog is controlled).
  useEffect(() => {
    if (!showWizard) {
      return;
    }
    localStorage.removeItem(ONBOARDING_COMPLETE_KEY);
  }, [showWizard]);

  /**
   * Handle wizard open state changes.
   * Clears the completion flag when opening to allow re-running.
   */
  const handleOpenChange = (open: boolean) => {
    if (open) {
      // Clear completion flag to allow wizard to run
      localStorage.removeItem(ONBOARDING_COMPLETE_KEY);
    }
    setShowWizard(open);
  };

  return <OnboardingWizard open={showWizard} onOpenChange={handleOpenChange} />;
}
