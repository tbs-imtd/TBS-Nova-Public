import { memo, useMemo } from 'react';
import { useMediaQuery } from '@librechat/client';
import { useOutletContext } from 'react-router-dom';
import { getConfigDefaults } from 'librechat-data-provider';
import type { ContextType } from '~/common';
import {
  getConversationClassificationTarget,
  hasProtectedBPolicyConfig,
  hasProtectedBAttachedFile,
  isClassificationEnabled,
  isConversationClassificationSelectionLocked,
  cn,
} from '~/utils';
import useClassificationToggleHandler from '~/hooks/Conversations/useClassificationToggleHandler';
import { useInteractionModeSelection, useLocalize } from '~/hooks';
import InteractionModeToggle from './Menus/InteractionModeToggle';
import { NotificationsBell } from '~/components/Notifications';
import { getInteractionMode } from '~/common/interaction';
import { useGetStartupConfig } from '~/data-provider';
import { LanguageToggle } from '~/components/ui';
import BookmarkMenu from './Menus/BookmarkMenu';
import { useChatContext } from '~/Providers';
import ModeToggle from './Menus/ModeToggle';
import HelpButton from './HelpButton';

const defaultInterface = getConfigDefaults().interface;

function Header() {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const { navVisible } = useOutletContext<ContextType>();
  const { conversation, files, index, isSubmitting, setConversation } = useChatContext();
  const isSmallScreen = useMediaQuery('(max-width: 768px)');

  const handleClassificationToggle = useClassificationToggleHandler({
    startupConfig,
    conversation,
    index,
    setConversation,
  });
  const handleInteractionModeChange = useInteractionModeSelection({
    conversation,
    index,
    setConversation,
  });
  const interfaceConfig = useMemo(
    () => ({ ...defaultInterface, ...(startupConfig?.interface ?? {}) }),
    [startupConfig],
  );
  const classificationValue = useMemo(
    () => getConversationClassificationTarget({ startupConfig, conversation }),
    [conversation, startupConfig],
  );
  const interactionMode = getInteractionMode(conversation);
  const protectedBEnabled = isClassificationEnabled(startupConfig, 'protected_b');
  const hasLoadedProtectedBPolicy = hasProtectedBPolicyConfig(startupConfig);
  const showProtectedBCaveats = startupConfig?.protectedB?.cabinetConfidenceCaveatEnabled === true;
  const isClassificationLocked = isConversationClassificationSelectionLocked(conversation);
  const hasProtectedFile = useMemo(() => hasProtectedBAttachedFile(files.values()), [files]);
  const hasPendingFiles = files.size > 0;
  const disableUnclassifiedOption = isClassificationLocked || hasProtectedFile;
  const disableProtectedBOption =
    isClassificationLocked || (hasLoadedProtectedBPolicy && protectedBEnabled !== true);
  const hidePrimaryControls = navVisible && isSmallScreen;

  const handleClassificationChange = (classification: 'unclassified' | 'protected_b') => {
    if (!conversation || classification === classificationValue) {
      return;
    }
    if (classification === 'unclassified' && disableUnclassifiedOption) {
      return;
    }
    if (classification === 'protected_b' && disableProtectedBOption) {
      return;
    }
    handleClassificationToggle(classification);
  };

  return (
    <header
      className={cn(
        'sticky top-0 z-10 min-h-14 w-full bg-transparent px-2 pt-2 font-semibold text-text-primary',
        // Room for the hanging caveats tab is reserved only while it can be shown.
        showProtectedBCaveats ? 'pb-6 [@media(pointer:coarse)]:pb-12' : 'pb-2',
      )}
    >
      <div
        data-header-controls
        data-tour-anchor="mode-controls"
        className={cn(
          'grid min-h-9 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 max-md:grid-cols-1',
          showProtectedBCaveats ? 'gap-y-6 [@media(pointer:coarse)]:gap-y-12' : 'gap-y-2',
        )}
      >
        <div className="flex min-w-0 shrink-0 items-center justify-start gap-2">
          {!hidePrimaryControls && interfaceConfig.modelSelect && (
            <ModeToggle
              className="shrink-0"
              value={classificationValue}
              onChange={handleClassificationChange}
              disabled={isClassificationLocked}
              disableUnclassifiedOption={disableUnclassifiedOption}
              disableProtectedBOption={disableProtectedBOption}
              showProtectedBCaveats={showProtectedBCaveats}
            />
          )}
          {!hidePrimaryControls && <BookmarkMenu />}
        </div>

        {!hidePrimaryControls && (
          <InteractionModeToggle
            value={interactionMode}
            onChange={handleInteractionModeChange}
            disabled={isSubmitting || hasPendingFiles}
            disabledReason={
              hasPendingFiles ? localize('com_ui_interaction_mode_files_pending') : undefined
            }
            isProtectedB={classificationValue === 'protected_b'}
            className="justify-self-center"
          />
        )}

        <div className="flex shrink-0 items-center justify-end gap-2 max-md:absolute max-md:right-2 max-md:top-2">
          {/* Nova intentionally keeps Temporary Chat hidden even when upstream permissions enable it. */}
          <HelpButton />
          <NotificationsBell />
          <LanguageToggle className="shrink-0 px-2 text-xs sm:px-3 sm:text-sm" />
        </div>
      </div>
    </header>
  );
}

const MemoizedHeader = memo(Header);
MemoizedHeader.displayName = 'Header';

export default MemoizedHeader;
