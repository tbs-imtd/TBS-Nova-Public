import { Brain, Sparkles } from 'lucide-react';
import { Button } from '@librechat/client';
import { useSetRecoilState } from 'recoil';
import { useLocalize } from '~/hooks';
import store from '~/store';

interface MemoryEmptyStateProps {
  isFiltered?: boolean;
  hasCreateAccess: boolean;
}

/**
 * Empty state displayed when user has no memories.
 * Includes a "Get Started" button to launch the onboarding wizard.
 */
export default function MemoryEmptyState({
  isFiltered = false,
  hasCreateAccess,
}: MemoryEmptyStateProps) {
  const localize = useLocalize();
  const setShowMemoryWizard = useSetRecoilState<boolean>(store.memoryWizardState.show);

  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-border-light bg-transparent p-6 text-center">
      <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-surface-tertiary">
        <Brain className="size-5 text-text-secondary" aria-hidden="true" />
      </div>
      {isFiltered ? (
        <p className="text-sm text-text-secondary">{localize('com_ui_no_memories_match')}</p>
      ) : (
        <>
          <p className="text-sm font-medium text-text-primary">
            {localize('com_ui_no_memories_title')}
          </p>
          <p className="mt-0.5 text-xs text-text-secondary">{localize('com_ui_no_memories')}</p>

          {/* Get Started button to launch onboarding wizard (only when user can create memories). */}
          {hasCreateAccess && (
            <Button
              variant="submit"
              onClick={() => setShowMemoryWizard(true)}
              className="mt-4 gap-2 text-white"
              aria-label={localize('com_ui_memory_onboarding_get_started')}
            >
              <Sparkles className="size-4" aria-hidden="true" />
              {localize('com_ui_memory_onboarding_get_started')}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
