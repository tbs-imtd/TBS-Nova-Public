import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { useRecoilValue } from 'recoil';
import { useParams } from 'react-router-dom';
import { Constants } from 'librechat-data-provider';
import { useToastContext, useMediaQuery } from '@librechat/client';
import type { TConversation } from 'librechat-data-provider';
import { genTitleQueryKey } from '~/data-provider/SSE';
import { useUpdateConversationMutation } from '~/data-provider';
import { useNavigateToConvo, useLocalize, useShiftKey } from '~/hooks';
import useChatCategoryColors from '~/hooks/useChatCategoryColors';
import { NotificationSeverity } from '~/common';
import { ConvoOptions } from './ConvoOptions';
import ConversationClassificationIcon from './ConversationClassificationIcon';
import RenameForm from './RenameForm';
import { cn, isProtectedBConversation, logger, normalizeConversationListTitle } from '~/utils';
import ConvoLink from './ConvoLink';
import store from '~/store';

type SidebarConversation = TConversation & {
  searchSnippet?: string;
  searchMatchType?: 'title' | 'tag' | 'message';
};

interface ConversationProps {
  conversation: SidebarConversation;
  retainView: () => void;
  toggleNav: () => void;
  isGenerating?: boolean;
  searchQuery?: string;
}

export default function Conversation({
  conversation,
  retainView,
  toggleNav,
  isGenerating = false,
  searchQuery,
}: ConversationProps) {
  const params = useParams();
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { getColor } = useChatCategoryColors();
  const { navigateToConvo } = useNavigateToConvo();
  const currentConvoId = useMemo(() => params.conversationId, [params.conversationId]);
  const updateConvoMutation = useUpdateConversationMutation(currentConvoId ?? '');
  const activeConvos = useRecoilValue(store.allConversationsSelector);
  const isSmallScreen = useMediaQuery('(max-width: 768px)');
  const isShiftHeld = useShiftKey();
  const { conversationId, title: rawListTitle, tags = [], expiredAt, searchSnippet } = conversation;
  const displayTitle = useMemo(() => normalizeConversationListTitle(rawListTitle), [rawListTitle]);
  const titleGenKey =
    conversationId && conversationId !== Constants.NEW_CONVO ? conversationId : '__title_idle__';
  const isTitleGenFetching = useIsFetching({
    queryKey: genTitleQueryKey(titleGenKey),
    exact: true,
  });
  const showTitleRowLoading =
    displayTitle === '' &&
    conversationId != null &&
    conversationId !== '' &&
    conversationId !== Constants.NEW_CONVO &&
    (isGenerating === true || isTitleGenFetching > 0);
  const category = Array.isArray(tags) ? tags[0]?.trim() : undefined;
  const isTemporary = expiredAt != null;
  const isProtectedB = isProtectedBConversation(conversation);
  const classificationTooltip = `${localize('com_ui_classification_label')}: ${localize(
    isProtectedB ? 'com_ui_classification_protected_b' : 'com_ui_classification_unclassified',
  )}`;
  const conversationLabel = localize('com_ui_conversation_label', {
    title: showTitleRowLoading
      ? localize('com_ui_loading')
      : displayTitle || localize('com_ui_untitled'),
  });
  const accessibleLabel = category
    ? `${conversationLabel}, ${localize('com_ui_category')}: ${category}`
    : conversationLabel;

  const [titleInput, setTitleInput] = useState(displayTitle || '');
  const [renaming, setRenaming] = useState(false);
  const [isPopoverActive, setIsPopoverActive] = useState(false);
  // Lazy-load ConvoOptions to avoid running heavy hooks for all conversations
  const [hasInteracted, setHasInteracted] = useState(false);
  // Keep ConvoOptions mounted while a portaled dialog is open (delete/share/etc.)
  const [isOptionsDialogOpen, setIsOptionsDialogOpen] = useState(false);
  const optionsDialogOpenRef = useRef(false);

  const previousTitle = useRef(displayTitle);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (displayTitle !== previousTitle.current) {
      setTitleInput(displayTitle);
      previousTitle.current = displayTitle;
    }
  }, [displayTitle]);

  const isActiveConvo = useMemo(() => {
    if (conversationId === Constants.NEW_CONVO) {
      return currentConvoId === Constants.NEW_CONVO;
    }

    if (currentConvoId !== Constants.NEW_CONVO) {
      return currentConvoId === conversationId;
    } else {
      const latestConvo = activeConvos?.[0];
      return latestConvo === conversationId;
    }
  }, [currentConvoId, conversationId, activeConvos]);

  const handleRename = () => {
    setIsPopoverActive(false);
    setTitleInput(displayTitle);
    setRenaming(true);
  };

  const handleRenameSubmit = async (newTitle: string) => {
    if (!conversationId || newTitle === displayTitle) {
      setRenaming(false);
      return;
    }

    try {
      await updateConvoMutation.mutateAsync({
        conversationId,
        title: newTitle.trim() || localize('com_ui_untitled'),
      });
      setRenaming(false);
    } catch (error) {
      logger.error('Error renaming conversation', error);
      setTitleInput(displayTitle);
      showToast({
        message: localize('com_ui_rename_failed'),
        severity: NotificationSeverity.ERROR,
        showIcon: true,
      });
      setRenaming(false);
    }
  };

  const handleCancelRename = () => {
    setTitleInput(displayTitle);
    setRenaming(false);
  };

  const handleMouseEnter = useCallback(() => {
    if (!hasInteracted) {
      setHasInteracted(true);
    }
  }, [hasInteracted]);

  const handleMouseLeave = useCallback(() => {
    if (!isPopoverActive && !optionsDialogOpenRef.current) {
      setHasInteracted(false);
    }
  }, [isPopoverActive]);

  const handleBlur = useCallback(
    (e: React.FocusEvent<HTMLDivElement>) => {
      // Don't reset if focus is moving to a child element within this container
      if (e.currentTarget.contains(e.relatedTarget as Node)) {
        return;
      }
      if (!isPopoverActive && !optionsDialogOpenRef.current) {
        setHasInteracted(false);
      }
    },
    [isPopoverActive],
  );

  const handleOptionsDialogOpenChange = useCallback((open: boolean) => {
    optionsDialogOpenRef.current = open;
    setIsOptionsDialogOpen(open);
  }, []);

  const handlePopoverOpenChange = useCallback((open: boolean) => {
    setIsPopoverActive(open);
    if (!open) {
      requestAnimationFrame(() => {
        if (optionsDialogOpenRef.current) {
          return;
        }
        const container = containerRef.current;
        if (container && !container.contains(document.activeElement)) {
          setHasInteracted(false);
        }
      });
    }
  }, []);

  const handleNavigation = (ctrlOrMetaKey: boolean) => {
    if (ctrlOrMetaKey && !isGenerating) {
      toggleNav();
      const baseUrl = window.location.origin;
      const path = `/c/${conversationId}`;
      window.open(baseUrl + path, '_blank');
      return;
    }

    if (currentConvoId === conversationId || isPopoverActive) {
      return;
    }

    toggleNav();

    if (displayTitle.length > 0) {
      document.title = displayTitle;
    }

    navigateToConvo(conversation, {
      currentConvoId,
    });
  };

  const convoOptionsProps = {
    conversation,
    title: displayTitle,
    retainView,
    renameHandler: handleRename,
    isActiveConvo,
    conversationId,
    category,
    isTemporary,
    isPopoverActive,
    setIsPopoverActive: handlePopoverOpenChange,
    onDialogOpenChange: handleOptionsDialogOpenChange,
    isShiftHeld: isActiveConvo ? isShiftHeld : false,
  };

  return (
    <div
      ref={containerRef}
      className={cn(
        'group relative flex h-11 w-full scroll-mb-1 scroll-mt-1 items-center rounded-md outline-none transition-colors focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light md:h-9',
        searchQuery && searchSnippet ? 'h-14 md:h-14' : '',
        isActiveConvo || isPopoverActive
          ? 'bg-surface-active-alt text-text-primary shadow-[inset_0_0_0_1px_rgba(38,55,74,0.08)] before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-0.5 before:rounded-full before:bg-gc-navy dark:before:bg-white'
          : 'text-text-primary hover:bg-surface-hover',
      )}
      role="button"
      tabIndex={renaming ? -1 : 0}
      aria-label={accessibleLabel}
      aria-current={isActiveConvo ? 'page' : undefined}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleMouseEnter}
      onBlur={handleBlur}
      onClick={(e) => {
        if (renaming) {
          return;
        }
        if (e.button === 0) {
          handleNavigation(e.ctrlKey || e.metaKey);
        }
      }}
      onKeyDown={(e) => {
        if (renaming) {
          return;
        }
        if (e.target !== e.currentTarget) {
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleNavigation(false);
        }
      }}
      style={{ cursor: renaming ? 'default' : 'pointer' }}
      data-testid="convo-item"
    >
      {renaming ? (
        <RenameForm
          titleInput={titleInput}
          setTitleInput={setTitleInput}
          onSubmit={handleRenameSubmit}
          onCancel={handleCancelRename}
          localize={localize}
        />
      ) : (
        <>
          {isGenerating ? (
            <span className="ml-2 inline-flex h-6 w-6 shrink-0 items-center justify-center">
              <svg
                data-testid="conversation-generating-spinner"
                className="h-5 w-5 flex-shrink-0 animate-spin text-text-primary"
                viewBox="0 0 24 24"
                fill="none"
                aria-label={localize('com_ui_generating')}
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
            </span>
          ) : (
            <ConversationClassificationIcon
              isProtectedB={isProtectedB}
              tooltip={classificationTooltip}
              className="ml-2 h-5 w-5"
            />
          )}
          <ConvoLink
            isActiveConvo={isActiveConvo}
            isPopoverActive={isPopoverActive}
            title={displayTitle}
            isTitleLoading={showTitleRowLoading}
            category={category}
            searchQuery={searchQuery}
            searchSnippet={searchSnippet}
            onRename={handleRename}
            isSmallScreen={isSmallScreen}
            localize={localize}
          />
        </>
      )}
      <div
        className={cn(
          'mr-2 flex origin-left',
          isPopoverActive || isActiveConvo
            ? 'pointer-events-auto scale-x-100 opacity-100'
            : 'pointer-events-none max-w-0 scale-x-0 opacity-0 group-focus-within:pointer-events-auto group-focus-within:max-w-[60px] group-focus-within:scale-x-100 group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:max-w-[60px] group-hover:scale-x-100 group-hover:opacity-100',
          !isPopoverActive && isActiveConvo && isShiftHeld ? 'max-w-[60px]' : 'max-w-[28px]',
        )}
        // Removing aria-hidden to fix accessibility issue: ARIA hidden element must not be focusable or contain focusable elements
        // but not sure what its original purpose was, so leaving the property commented out until it can be cleared safe to delete.
        // aria-hidden={!(isPopoverActive || isActiveConvo)}
      >
        {/* Only render ConvoOptions when user interacts (hover/focus), dialog open, or for active conversation */}
        {!renaming && !isGenerating && (hasInteracted || isActiveConvo || isOptionsDialogOpen) && (
          <ConvoOptions {...convoOptionsProps} />
        )}
      </div>
      {category && (
        <span
          className="pointer-events-none absolute bottom-1.5 right-0.5 top-1.5 z-10 w-1 rounded-full ring-1 ring-inset ring-border-medium"
          style={{ backgroundColor: getColor(category) }}
          data-testid="conversation-category-indicator"
          aria-hidden="true"
        />
      )}
    </div>
  );
}
