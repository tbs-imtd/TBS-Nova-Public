import React, { useRef, useState, useMemo, useEffect, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import * as Ariakit from '@ariakit/react';
import { BookOpen, FilePlus2, Plus, WandSparkles } from 'lucide-react';
import { EModelEndpoint, defaultAgentCapabilities } from 'librechat-data-provider';
import { FileUpload, TooltipAnchor, DropdownPopup, SharePointIcon } from '@librechat/client';
import type { EndpointFileConfig, TConversation } from 'librechat-data-provider';
import type { SetterOrUpdater } from 'recoil';
import type { ResearchSetupTourId, ToolsMenuMode } from '../useToolsMenuItems';
import type { SharePointFile } from '~/data-provider/Files/sharepoint';
import type { ExtendedFile, FileSetter } from '~/common';
import type { MenuItemProps } from '~/common';
import {
  useAgentToolPermissions,
  useAgentCapabilities,
  useGetAgentsConfig,
  useFileHandlingNoChatContext,
  useInteractionModeSelection,
  useLocalize,
} from '~/hooks';
import { useSharePointFileHandlingNoChatContext } from '~/hooks/Files/useSharePointFileHandling';
import { KnowledgeBaseMenuContent } from '../KnowledgeBases/KnowledgeBaseButton';
import useComposerActionItems from '../ComposerActions/useComposerActionItems';
import { SharePointPickerDialog } from '~/components/SharePoint';
import { isElementVisible } from '~/components/Tour/tourSteps';
import { InteractionMode } from '~/common/interaction';
import { useOnboardingTour } from '~/components/Tour';
import { useGetStartupConfig } from '~/data-provider';
import useToolsMenuItems from '../useToolsMenuItems';
import { ephemeralAgentByConvoId } from '~/store';
import { cn } from '~/utils';
import store from '~/store';

const MENU_GUTTER = 10;
const MENU_VIEWPORT_MARGIN = 16;
const MIN_DOWNWARD_MENU_HEIGHT = 176;
const MAX_MENU_HEIGHT = 384;
const RESEARCH_SCOPE_WAIT_MS = 2000;

const researchScopeSelectorByTourId: Record<ResearchSetupTourId, string> = {
  'deep-research-setup': '[data-tour-anchor="deep-research-scope"]',
  'source-analysis-setup': '[data-tour-anchor="source-analysis-scope"]',
};

const isResearchScopeVisible = (tourId: ResearchSetupTourId): boolean => {
  const scopes = document.querySelectorAll<HTMLElement>(researchScopeSelectorByTourId[tourId]);
  return scopes.length === 1 && isElementVisible(scopes[0]);
};

export const waitForResearchScope = (
  tourId: ResearchSetupTourId,
  signal: AbortSignal,
  timeoutMs = RESEARCH_SCOPE_WAIT_MS,
): Promise<boolean> => {
  if (signal.aborted) {
    return Promise.resolve(false);
  }
  if (isResearchScopeVisible(tourId)) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;

    const settle = (visible: boolean) => {
      if (settled) {
        return;
      }

      settled = true;
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
      observer.disconnect();
      signal.removeEventListener('abort', handleAbort);
      resolve(visible);
    };
    const check = () => {
      if (isResearchScopeVisible(tourId)) {
        settle(true);
      }
    };
    const handleAbort = () => settle(false);
    const observer = new MutationObserver(check);
    const intervalId = window.setInterval(check, 50);
    const timeoutId = window.setTimeout(() => settle(false), timeoutMs);

    if (document.body) {
      observer.observe(document.body, { attributes: true, childList: true, subtree: true });
    }
    signal.addEventListener('abort', handleAbort, { once: true });
  });
};

interface AttachFileMenuProps {
  index: number;
  interactionMode: InteractionMode;
  toolsMode: ToolsMenuMode;
  agentId?: string | null;
  endpoint?: string | null;
  disabled?: boolean | null;
  uploadsDisabled?: boolean;
  conversationId: string;
  endpointType?: EModelEndpoint | string;
  endpointFileConfig?: EndpointFileConfig;
  useResponsesApi?: boolean;
  files: Map<string, ExtendedFile>;
  setFiles: FileSetter;
  setFilesLoading: React.Dispatch<React.SetStateAction<boolean>>;
  conversation: TConversation | null;
  setConversation: SetterOrUpdater<TConversation | null>;
}

const AttachFileMenu = ({
  index,
  interactionMode,
  toolsMode,
  agentId,
  disabled,
  uploadsDisabled,
  conversationId,
  endpointFileConfig,
  files,
  setFiles,
  setFilesLoading,
  conversation,
  setConversation,
}: AttachFileMenuProps) => {
  const localize = useLocalize();
  const { isComposerMenuTourOpen, offerTour } = useOnboardingTour();
  const inputsDisabled = disabled ?? false;
  const canUploadFiles = !inputsDisabled && uploadsDisabled !== true;
  const inputRef = useRef<HTMLInputElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const pendingResearchTourRef = useRef<ResearchSetupTourId | null>(null);
  const researchScopeWaitRef = useRef<AbortController | null>(null);
  const researchScopeFrameRef = useRef<number | null>(null);
  const [isPopoverActive, setIsPopoverActive] = useState(false);
  const composerActionItems = useComposerActionItems(index);
  const ephemeralAgent = useRecoilValue(ephemeralAgentByConvoId(conversationId));
  const knowledgeBases = useRecoilValue(store.knowledgeBasesState);
  const { handleFileChange } = useFileHandlingNoChatContext(undefined, {
    files,
    setFiles,
    setFilesLoading,
    conversation,
    setConversation,
  });
  const { agentsConfig } = useGetAgentsConfig();
  const { data: startupConfig } = useGetStartupConfig();
  const sharePointEnabled = startupConfig?.sharePointFilePickerEnabled;

  const [isSharePointDialogOpen, setIsSharePointDialogOpen] = useState(false);

  const cancelResearchScopeWait = useCallback(() => {
    researchScopeWaitRef.current?.abort();
    researchScopeWaitRef.current = null;
    if (researchScopeFrameRef.current != null) {
      window.cancelAnimationFrame(researchScopeFrameRef.current);
      researchScopeFrameRef.current = null;
    }
  }, []);

  useEffect(() => cancelResearchScopeWait, [cancelResearchScopeWait]);

  const handleResearchSetupTourRequested = useCallback(
    (tourId: ResearchSetupTourId | null) => {
      pendingResearchTourRef.current = tourId;
      if (tourId == null) {
        cancelResearchScopeWait();
      }
    },
    [cancelResearchScopeWait],
  );

  /** TODO: Ephemeral Agent Capabilities
   * Allow defining agent capabilities on a per-endpoint basis
   * Use definition for agents endpoint for ephemeral agents
   * */
  const capabilities = useAgentCapabilities(agentsConfig?.capabilities ?? defaultAgentCapabilities);

  const { fileSearchAllowedByAgent, codeAllowedByAgent } = useAgentToolPermissions(
    agentId,
    ephemeralAgent,
  );
  const fileSearchAvailable = capabilities.fileSearchEnabled && fileSearchAllowedByAgent;
  const dataAnalysisAvailable = capabilities.codeEnabled && codeAllowedByAgent;
  const toolItems = useToolsMenuItems({
    toolsMode,
    interactionMode,
    agentId,
    dataAnalysisAvailable,
    onResearchSetupTourRequested: handleResearchSetupTourRequested,
  });
  const automaticRouting = useMemo(
    () => ({
      interactionMode,
      contextAvailable: capabilities.contextEnabled,
      fileSearchAvailable,
      dataAnalysisAvailable,
    }),
    [capabilities.contextEnabled, dataAnalysisAvailable, fileSearchAvailable, interactionMode],
  );
  const { handleSharePointFiles, isProcessing, downloadProgress } =
    useSharePointFileHandlingNoChatContext(
      { routing: automaticRouting },
      { files, setFiles, setFilesLoading, conversation, setConversation },
    );

  const handleUploadClick = useCallback(() => {
    if (!inputRef.current) {
      return;
    }
    inputRef.current.value = '';
    inputRef.current.accept = '';
    inputRef.current.click();
  }, []);

  /** Anchors the menu to the composer box so it matches its width and edges, like ChatGPT. */
  const getComposerAnchorRect = useCallback(() => {
    const button = menuButtonRef.current;
    const anchor = button?.closest('[data-composer-anchor]') ?? button;
    const rect = anchor?.getBoundingClientRect();
    return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
  }, []);

  /**
   * Prefers opening downward (like ChatGPT's landing composer): when the space below the
   * composer at open time can fit a usable menu, lock placement down and cap the height so it
   * scrolls internally; otherwise fall back to Ariakit's flip (composer at viewport bottom).
   */
  const [downwardMaxHeight, setDownwardMaxHeight] = useState<number | null>(null);
  const offerPendingResearchTour = useCallback(() => {
    const pendingTourId = pendingResearchTourRef.current;
    if (!pendingTourId) {
      return;
    }

    cancelResearchScopeWait();
    const abortController = new AbortController();
    researchScopeWaitRef.current = abortController;
    researchScopeFrameRef.current = window.requestAnimationFrame(() => {
      researchScopeFrameRef.current = null;
      void waitForResearchScope(pendingTourId, abortController.signal).then((scopeVisible) => {
        if (
          !scopeVisible ||
          abortController.signal.aborted ||
          pendingResearchTourRef.current !== pendingTourId
        ) {
          return;
        }

        researchScopeWaitRef.current = null;
        if (offerTour(pendingTourId)) {
          pendingResearchTourRef.current = null;
        }
      });
    });
  }, [cancelResearchScopeWait, offerTour]);

  const handleMenuOpenChange = useCallback(
    (open: boolean) => {
      if (!open && isComposerMenuTourOpen) {
        return;
      }

      if (open) {
        cancelResearchScopeWait();
        const rect = getComposerAnchorRect();
        const spaceBelow =
          rect == null
            ? 0
            : window.innerHeight - (rect.y + rect.height) - MENU_GUTTER - MENU_VIEWPORT_MARGIN;
        setDownwardMaxHeight(
          spaceBelow >= MIN_DOWNWARD_MENU_HEIGHT ? Math.round(spaceBelow) : null,
        );
      }
      setIsPopoverActive(open);
    },
    [cancelResearchScopeWait, getComposerAnchorRect, isComposerMenuTourOpen],
  );

  useEffect(() => {
    if (!isPopoverActive && pendingResearchTourRef.current) {
      offerPendingResearchTour();
    }
  }, [isPopoverActive, offerPendingResearchTour]);

  const canSwitchToWork =
    toolsMode === 'full' &&
    interactionMode === InteractionMode.chat &&
    !inputsDisabled &&
    files.size === 0;
  const selectInteractionMode = useInteractionModeSelection({
    conversation,
    index,
    setConversation,
  });

  const handleSwitchToWork = useCallback(() => {
    selectInteractionMode(InteractionMode.work);
  }, [selectInteractionMode]);

  const dropdownItems = useMemo(() => {
    const sourceItems: MenuItemProps[] = [];

    if (canUploadFiles) {
      sourceItems.push({
        label: localize('com_ui_add_files'),
        description: localize(
          interactionMode === InteractionMode.work
            ? 'com_ui_add_files_work_description'
            : 'com_ui_add_files_chat_description',
        ),
        onClick: handleUploadClick,
        icon: <FilePlus2 className="icon-md" />,
      });
    }

    if (
      startupConfig?.interface?.knowledgeBases !== false &&
      knowledgeBases != null &&
      knowledgeBases.length > 0
    ) {
      sourceItems.push({
        id: 'knowledge-bases',
        label: localize('com_sidepanel_attach_knowledgebases'),
        description: localize('com_ui_attach_knowledge_description'),
        disabled: inputsDisabled,
        icon: <BookOpen className="icon-md" />,
        submenuContent: <KnowledgeBaseMenuContent conversation={conversation} showHeader={false} />,
      });
    }

    if (sharePointEnabled && canUploadFiles) {
      sourceItems.push({
        label: localize('com_files_upload_sharepoint'),
        description: localize('com_ui_sharepoint_files_description'),
        onClick: () => setIsSharePointDialogOpen(true),
        icon: <SharePointIcon className="icon-md" />,
      });
    }

    const localItems = [...sourceItems];

    if (toolItems.length > 0) {
      localItems.push({ separate: true });
      localItems.push(...toolItems);
    }

    if (composerActionItems.length > 0) {
      localItems.push({ separate: true });
      localItems.push(...composerActionItems);
    }

    if (canSwitchToWork) {
      localItems.push({ separate: true });
      localItems.push({
        label: localize('com_ui_switch_to_work'),
        description: localize('com_ui_switch_to_work_description'),
        onClick: handleSwitchToWork,
        icon: <WandSparkles className="icon-md text-gc-navy dark:text-gc-navy-light" />,
      });
    }
    return localItems;
  }, [
    canSwitchToWork,
    canUploadFiles,
    composerActionItems,
    conversation,
    handleSwitchToWork,
    handleUploadClick,
    interactionMode,
    inputsDisabled,
    localize,
    knowledgeBases,
    sharePointEnabled,
    startupConfig?.interface?.knowledgeBases,
    toolItems,
  ]);

  const hasMenuItems = dropdownItems.length > 0;
  const isTriggerDisabled = inputsDisabled || !hasMenuItems;
  const isMenuOpen = isPopoverActive || (isComposerMenuTourOpen && hasMenuItems);

  const menuTrigger = (
    <TooltipAnchor
      render={
        <>
          {/* Tour anchor: attach files menu trigger. */}
          <Ariakit.MenuButton
            ref={menuButtonRef}
            disabled={isTriggerDisabled}
            id="attach-file-menu-button"
            aria-label={localize('com_ui_add_files_more')}
            data-tour="attach-files"
            className={cn(
              // Use an inset ring so keyboard focus remains visible inside clipped containers.
              'flex size-9 items-center justify-center rounded-full p-1 text-text-primary transition-all duration-200 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
              'active:scale-[0.92] motion-reduce:transition-none motion-reduce:active:scale-100',
              isMenuOpen && 'bg-surface-hover',
            )}
          >
            <Plus
              className={cn(
                'h-5 w-5 transition-transform duration-200 motion-reduce:transition-none',
                isMenuOpen && 'rotate-45',
              )}
              strokeWidth={1.8}
              aria-hidden
            />
          </Ariakit.MenuButton>
        </>
      }
      id="attach-file-menu-button"
      description={localize('com_ui_add_files_more')}
      disabled={isTriggerDisabled}
    />
  );
  const handleSharePointFilesSelected = async (sharePointFiles: SharePointFile[]) => {
    try {
      await handleSharePointFiles(sharePointFiles);
      setIsSharePointDialogOpen(false);
    } catch (error) {
      console.error('SharePoint file processing error:', error);
    }
  };

  return (
    <>
      <FileUpload
        ref={inputRef}
        handleFileChange={(e) => {
          handleFileChange(e, automaticRouting);
        }}
      >
        <DropdownPopup
          menuId="attach-file-menu"
          className="max-h-[min(24rem,calc(100vh-6rem))] overflow-y-auto p-2"
          isOpen={isMenuOpen}
          setIsOpen={handleMenuOpenChange}
          modal={!isComposerMenuTourOpen}
          portal={true}
          placement="bottom-start"
          sameWidth={true}
          gutter={MENU_GUTTER}
          flip={downwardMaxHeight == null}
          getAnchorRect={getComposerAnchorRect}
          mountByState={true}
          unmountOnHide={true}
          trigger={menuTrigger}
          items={dropdownItems}
          iconClassName="mr-0"
          itemVariant="composer"
          style={
            downwardMaxHeight == null
              ? undefined
              : {
                  // Tracks Ariakit's live available-space measurement so post-open layout
                  // shifts of the composer cannot push the menu past the viewport edge.
                  maxHeight: `min(${MAX_MENU_HEIGHT}px, calc(var(--popover-available-height, ${downwardMaxHeight}px) - 8px))`,
                }
          }
        />
      </FileUpload>
      <SharePointPickerDialog
        isOpen={isSharePointDialogOpen}
        onOpenChange={setIsSharePointDialogOpen}
        onFilesSelected={handleSharePointFilesSelected}
        isDownloading={isProcessing}
        downloadProgress={downloadProgress}
        maxSelectionCount={endpointFileConfig?.fileLimit}
      />
    </>
  );
};

export default React.memo(AttachFileMenu);
