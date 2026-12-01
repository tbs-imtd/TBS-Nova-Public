import { memo, useMemo } from 'react';
import { useMediaQuery } from '@librechat/client';
import { useOutletContext } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { getConfigDefaults, PermissionTypes, Permissions, QueryKeys } from 'librechat-data-provider';
import { useQueryClient } from '@tanstack/react-query';
import type { ContextType } from '~/common';
import { PresetsMenu } from './Menus';
import ModeToggle from './Menus/ModeToggle';
import ModelSelector from './Menus/Endpoints/ModelSelector';
import { useGetStartupConfig } from '~/data-provider';
import ExportAndShareMenu from './ExportAndShareMenu';
import BookmarkMenu from './Menus/BookmarkMenu';
import { TemporaryChat } from './TemporaryChat';
import { NotificationsBell } from '~/components/Notifications';
import AddMultiConvo from './AddMultiConvo';
import { LanguageToggle } from '~/components/ui';
import { useHasAccess, useLocalize, useLogoPaths, useNewConvo } from '~/hooks';
import { useChatContext } from '~/Providers';
import useClassificationToggleHandler from '~/hooks/Conversations/useClassificationToggleHandler';
import {
  cn,
  clearMessagesCache,
  getNormalizedConversationClassification,
  hasProtectedBPolicyConfig,
  hasProtectedBAttachedFile,
  isClassificationEnabled,
  isConversationClassificationSelectionLocked,
} from '~/utils';

const defaultInterface = getConfigDefaults().interface;

function Header() {
  const { data: startupConfig } = useGetStartupConfig();
  const { navVisible } = useOutletContext<ContextType>();
  const localize = useLocalize();
  const { conversation, files, setConversation } = useChatContext();
  const queryClient = useQueryClient();
  const { newConversation } = useNewConvo();

  // Clicking the brand logo starts a fresh conversation (replaces the removed header new-chat button).
  const handleLogoClick: React.MouseEventHandler<HTMLButtonElement> = (e) => {
    if (e.button === 0 && (e.ctrlKey || e.metaKey)) {
      window.open('/c/new', '_blank');
      return;
    }
    clearMessagesCache(queryClient, conversation?.conversationId);
    queryClient.invalidateQueries([QueryKeys.messages]);
    newConversation();
  };
  const handleClassificationToggle = useClassificationToggleHandler({
    startupConfig,
    conversation,
    setConversation,
  });
  // Reuse a typed translation key for logo alt/aria labeling.
  const brandLabel = localize('com_nova_default_agent_name');
  // Use language-aware logos so branding follows the selected locale.
  const { logoNavy, logoWhite } = useLogoPaths();

  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? defaultInterface,
    [startupConfig],
  );
  // Feature flag: hide temporary chat UI when disabled in config.
  const hasTemporaryChat = interfaceConfig.temporaryChat === true;

  const hasAccessToBookmarks = useHasAccess({
    permissionType: PermissionTypes.BOOKMARKS,
    permission: Permissions.USE,
  });

  const hasAccessToMultiConvo = useHasAccess({
    permissionType: PermissionTypes.MULTI_CONVO,
    permission: Permissions.USE,
  });
  const hasAccessToTemporaryChat = useHasAccess({
    permissionType: PermissionTypes.TEMPORARY_CHAT,
    permission: Permissions.USE,
  });
  const normalizedClassification = useMemo(
    () =>
      getNormalizedConversationClassification({
        startupConfig,
        conversation,
      }),
    [conversation, startupConfig],
  );
  const classificationValue =
    normalizedClassification.classificationMode === 'protected_b' ||
    normalizedClassification.dataClassification === 'protected_b'
      ? 'protected_b'
      : 'unclassified';
  const protectedBEnabled = isClassificationEnabled(startupConfig, 'protected_b');
  const hasLoadedProtectedBPolicy = hasProtectedBPolicyConfig(startupConfig);
  const isClassificationLocked = isConversationClassificationSelectionLocked(conversation);
  const hasProtectedFile = useMemo(() => hasProtectedBAttachedFile(files.values()), [files]);
  const disableUnclassifiedOption = isClassificationLocked || hasProtectedFile;
  const disableProtectedBOption =
    isClassificationLocked || (hasLoadedProtectedBPolicy && protectedBEnabled !== true);

  const handleClassificationChange = (classification: 'unclassified' | 'protected_b') => {
    if (!conversation) {
      return;
    }
    if (classification === classificationValue) {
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

  const isSmallScreen = useMediaQuery('(max-width: 768px)');

  return (
    <div className="sticky top-0 z-10 flex min-h-14 w-full items-center justify-between bg-surface-primary p-2 font-semibold text-text-primary max-md:items-start">
      <div
        data-header-controls
        // Header controls sit inside a horizontal overflow container, so focus styles are scoped.
        className="hide-scrollbar flex w-full items-center justify-between gap-2 overflow-x-auto max-md:flex-col max-md:items-stretch max-md:justify-start max-md:overflow-x-visible"
      >
        <div className="mx-1 flex items-center max-md:mx-0 max-md:w-full max-md:flex-col max-md:items-stretch max-md:gap-2">
          <AnimatePresence initial={false}>
            {!navVisible && (
              <motion.div
                className="flex items-center gap-2"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                key="header-buttons"
              >
                {!isSmallScreen && (
                  <button
                    type="button"
                    onClick={handleLogoClick}
                    data-testid="header-logo-new-chat-button"
                    aria-label={localize('com_ui_new_chat')}
                    className="flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
                  >
                    <img src={logoNavy} alt={brandLabel} className="h-8 w-auto dark:hidden" />
                    <img
                      src={logoWhite}
                      alt={brandLabel}
                      className="hidden h-8 w-auto brightness-0 invert dark:block"
                    />
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          {!(navVisible && isSmallScreen) && (
            <>
              {isSmallScreen ? (
                <div className="flex w-full flex-col gap-2">
                  <div
                    data-testid="mobile-header-primary-controls"
                    data-header-controls
                    className="flex w-full min-w-0 flex-wrap items-center gap-2"
                  >
                    {interfaceConfig.modelSelect && (
                      <ModeToggle
                        className="max-w-full shrink-0"
                        value={classificationValue}
                        onChange={handleClassificationChange}
                        disabled={isClassificationLocked}
                        disableUnclassifiedOption={disableUnclassifiedOption}
                        disableProtectedBOption={disableProtectedBOption}
                      />
                    )}
                    <div className="min-w-[10rem] flex-1">
                      <ModelSelector startupConfig={startupConfig} />
                    </div>
                  </div>
                  <div
                    data-testid="mobile-header-utility-controls"
                    data-header-controls
                    className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2"
                  >
                    {interfaceConfig.presets === true && interfaceConfig.modelSelect && (
                      <PresetsMenu />
                    )}
                    {hasAccessToBookmarks === true && <BookmarkMenu />}
                    {hasAccessToMultiConvo === true && <AddMultiConvo />}
                    <NotificationsBell />
                    <ExportAndShareMenu
                      isSharedButtonEnabled={startupConfig?.sharedLinksEnabled ?? false}
                    />
                    {hasTemporaryChat && hasAccessToTemporaryChat === true && <TemporaryChat />}
                    <LanguageToggle className="shrink-0 px-2 text-xs sm:px-3 sm:text-sm" />
                  </div>
                </div>
              ) : (
                <div
                  data-header-controls
                  className={cn(
                    'flex items-center gap-2 transition-all duration-200 ease-in-out',
                    !navVisible ? 'pl-2' : '',
                  )}
                >
                  {interfaceConfig.modelSelect && (
                    <ModeToggle
                      value={classificationValue}
                      onChange={handleClassificationChange}
                      disabled={isClassificationLocked}
                      disableUnclassifiedOption={disableUnclassifiedOption}
                      disableProtectedBOption={disableProtectedBOption}
                    />
                  )}
                  <ModelSelector startupConfig={startupConfig} />
                  {interfaceConfig.presets === true && interfaceConfig.modelSelect && (
                    <PresetsMenu />
                  )}
                  {hasAccessToBookmarks === true && <BookmarkMenu />}
                  {hasAccessToMultiConvo === true && <AddMultiConvo />}
                </div>
              )}
            </>
          )}
        </div>

        {!isSmallScreen && (
          <div data-header-controls className="flex items-center gap-2">
            <NotificationsBell />
            <LanguageToggle />
            <ExportAndShareMenu
              isSharedButtonEnabled={startupConfig?.sharedLinksEnabled ?? false}
            />
            {hasTemporaryChat && hasAccessToTemporaryChat === true && <TemporaryChat />}
          </div>
        )}
      </div>
      {/* Empty div for spacing */}
      <div />
    </div>
  );
}

const MemoizedHeader = memo(Header);
MemoizedHeader.displayName = 'Header';

export default MemoizedHeader;
