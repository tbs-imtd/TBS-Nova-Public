import { memo, useRef, useMemo, useEffect, useState, useCallback } from 'react';
import { useWatch } from 'react-hook-form';
import { useRecoilState, useRecoilValue } from 'recoil';
import {
  Constants,
  dataService,
  isVisionInputFile,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import type { SetterOrUpdater } from 'recoil';
import type {
  DeepResearchClarificationDraft,
  DeepResearchClarificationPayload,
} from '~/utils/deepResearchClarification';
import type { ToolsMenuMode } from '~/components/Chat/Input/useToolsMenuItems';
import type { ConvoGenerator, ExtendedFile } from '~/common';
import {
  cn,
  getModelSpec,
  isImageHistoryUnsupported,
  countSelectedKnowledgeBases,
  getNormalizedConversationClassification,
  getProtectedBDefaultAgentId,
  hasProtectedBPolicyConfig,
  hasProtectedBAttachedFile,
  isConversationClassificationSelectionLocked,
  isProtectedBExplicitlyDisabled,
  isProtectedBEnabled,
  synchronizeConversationClassification,
} from '~/utils';
import {
  useTextarea,
  useAutoSave,
  useLocalize,
  useRequiresKey,
  useHandleKeyUp,
  useQueryParams,
  useSubmitMessage,
  useFocusChatEffect,
  useIntroVisibility,
  useModelImageInputSupport,
  useActiveBranchHasImageInput,
} from '~/hooks';
import {
  useChatContext,
  useChatFormContext,
  useAddedChatContext,
  useAssistantsMapContext,
  BadgeRowProvider,
} from '~/Providers';
import {
  ConversationComposer,
  ConversationComposerFooter,
  ConversationComposerInput,
} from './ConversationComposer';
import useClassificationToggleHandler from '~/hooks/Conversations/useClassificationToggleHandler';
import { getInteractionMode, InteractionMode } from '~/common/interaction';
import KnowledgeBaseFormChat from './KnowledgeBases/KnowledgeBaseFormChat';
import StandardChatRetentionNotice from './StandardChatRetentionNotice';
import DeepResearchClarification from './DeepResearchClarification';
import PendingManualSkillsChips from './PendingManualSkillsChips';
import ModelImageInputNotice from './ModelImageInputNotice';
import ReasoningEffortControl from './ReasoningEffortControl';
import ModelSelector from '../Menus/Endpoints/ModelSelector';
import PendingWebSearchChip from './PendingWebSearchChip';
import resolveToolsMenuMode from './resolveToolsMenuMode';
import ClassificationTicker from './ClassificationTicker';
import SourceAnalysisScope from './SourceAnalysisScope';
import { useGetStartupConfig } from '~/data-provider';
import { mainTextareaId, BadgeItem } from '~/common';
import AttachFileChat from './Files/AttachFileChat';
import DeepResearchScope from './DeepResearchScope';
import FileFormChat from './Files/FileFormChat';
import TextareaHeader from './TextareaHeader';
import PromptsCommand from './PromptsCommand';
import SkillsCommand from './SkillsCommand';
import AudioRecorder from './AudioRecorder';
import CollapseChat from './CollapseChat';
import StreamAudio from './StreamAudio';
import StopButton from './StopButton';
import SendButton from './SendButton';
import EditBadges from './EditBadges';
import BadgeRow from './BadgeRow';
import Mention from './Mention';
import store from '~/store';

interface ChatFormProps {
  index: number;
  interactionMode: InteractionMode;
  files: Map<string, ExtendedFile>;
  setFiles: SetterOrUpdater<Map<string, ExtendedFile>>;
  conversation: TConversation | null;
  setConversation: SetterOrUpdater<TConversation | null>;
  isSubmitting: boolean;
  filesLoading: boolean;
  setFilesLoading: React.Dispatch<React.SetStateAction<boolean>>;
  newConversation: ConvoGenerator;
  handleStopGenerating: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

const ChatForm = memo(function ChatForm({
  index,
  interactionMode,
  files,
  setFiles,
  conversation,
  setConversation,
  isSubmitting,
  filesLoading,
  setFilesLoading,
  newConversation,
  handleStopGenerating,
}: ChatFormProps) {
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const localize = useLocalize();

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [, setIsScrollable] = useState(false);
  const [visualRowCount, setVisualRowCount] = useState(1);
  const [isTextAreaFocused, setIsTextAreaFocused] = useState(false);
  const [backupBadges, setBackupBadges] = useState<Pick<BadgeItem, 'id'>[]>([]);

  const SpeechToText = useRecoilValue(store.speechToText);
  const TextToSpeech = useRecoilValue(store.textToSpeech);
  const chatDirection = useRecoilValue(store.chatDirection);
  const automaticPlayback = useRecoilValue(store.automaticPlayback);
  const maximizeChatSpace = useRecoilValue(store.maximizeChatSpace);
  const { anyIntroVisible, isBlockingIntros } = useIntroVisibility(conversation);
  const centerFormOnLanding = useRecoilValue(store.centerFormOnLanding) && !anyIntroVisible;
  const isTemporary = useRecoilValue(store.isTemporary);
  const lang = useRecoilValue(store.lang);

  const [badges, setBadges] = useRecoilState(store.chatBadges);
  const [isEditingBadges, setIsEditingBadges] = useRecoilState(store.isEditingBadges);
  const deepResearch = useRecoilValue(store.deepResearch);
  const deepResearchIncludeWeb = useRecoilValue(store.deepResearchIncludeWeb);
  const sourceAnalysis = useRecoilValue(store.sourceAnalysis);
  const knowledgeBases = useRecoilValue(store.knowledgeBasesState);
  const [showStopButton, setShowStopButton] = useRecoilState(store.showStopButtonByIndex(index));
  const plusPopoverAtom = useMemo(() => store.showPlusPopoverFamily(index), [index]);
  const mentionPopoverAtom = useMemo(() => store.showMentionPopoverFamily(index), [index]);

  const { requiresKey } = useRequiresKey();
  const methods = useChatFormContext();
  const {
    generateConversation,
    conversation: addedConvo,
    setConversation: setAddedConvo,
  } = useAddedChatContext();
  const assistantMap = useAssistantsMapContext();
  const { data: startupConfig } = useGetStartupConfig();
  const handleClassificationToggle = useClassificationToggleHandler({
    startupConfig,
    conversation,
    index,
    setConversation,
  });

  const endpoint = useMemo(
    () => conversation?.endpointType ?? conversation?.endpoint,
    [conversation?.endpointType, conversation?.endpoint],
  );
  const modelSpec = useMemo(
    () => getModelSpec({ specName: conversation?.spec, startupConfig }),
    [conversation?.spec, startupConfig],
  );
  const hideBadgeRow = modelSpec?.hideBadgeRow === true;
  const conversationId = useMemo(
    () => conversation?.conversationId ?? Constants.NEW_CONVO,
    [conversation?.conversationId],
  );
  const isLandingSession = useMemo(
    () =>
      centerFormOnLanding &&
      (conversationId == null || conversationId === Constants.NEW_CONVO) &&
      !isSubmitting &&
      conversation?.messages?.length === 0,
    [centerFormOnLanding, conversationId, isSubmitting, conversation?.messages?.length],
  );
  const isExpandedWorkLanding = isLandingSession && interactionMode === InteractionMode.work;

  const isRTL = useMemo(
    () => (chatDirection != null ? chatDirection?.toLowerCase() === 'rtl' : false),
    [chatDirection],
  );
  const invalidAssistant = useMemo(
    () =>
      isAssistantsEndpoint(endpoint) &&
      (!(conversation?.assistant_id ?? '') ||
        !assistantMap?.[endpoint ?? '']?.[conversation?.assistant_id ?? '']),
    [conversation?.assistant_id, endpoint, assistantMap],
  );
  const disableInputs = useMemo(
    () => requiresKey || invalidAssistant,
    [requiresKey, invalidAssistant],
  );
  const protectedBEnabled = isProtectedBEnabled(startupConfig);
  const hasLoadedProtectedBPolicy = hasProtectedBPolicyConfig(startupConfig);
  const protectedBDefaultAgentId = getProtectedBDefaultAgentId(startupConfig);
  const normalizedClassification = useMemo(
    () =>
      getNormalizedConversationClassification({
        startupConfig,
        conversation,
      }),
    [conversation, startupConfig],
  );
  const classificationMode = normalizedClassification.classificationMode;
  const isProtectedB =
    classificationMode === 'protected_b' ||
    normalizedClassification.dataClassification === 'protected_b';
  const isClassificationLocked = isConversationClassificationSelectionLocked(conversation);
  const isProtectedBReadOnly = isProtectedB && isProtectedBExplicitlyDisabled(startupConfig);
  const messagePlaceholder = useMemo(() => {
    if (isProtectedBReadOnly) {
      return '';
    }
    if (interactionMode === InteractionMode.work) {
      return localize('com_ui_work_placeholder');
    }
    return localize('com_endpoint_message');
  }, [interactionMode, isProtectedBReadOnly, localize]);
  const researchToolsAvailable =
    (startupConfig?.deepResearch?.enabled === true && !isProtectedB) ||
    (startupConfig?.protectedBResearch?.enabled === true && isProtectedB);
  const toolsMode: ToolsMenuMode = useMemo(
    () =>
      resolveToolsMenuMode({
        endpoint,
        agentId: conversation?.agent_id,
        hideBadgeRow,
        isProtectedB,
        researchToolsAvailable,
      }),
    [conversation?.agent_id, endpoint, hideBadgeRow, isProtectedB, researchToolsAvailable],
  );
  const shouldRequestDeepResearchClarification =
    modelSpec?.deepResearch !== false &&
    !isProtectedB &&
    startupConfig?.deepResearch?.enabled === true &&
    startupConfig.deepResearch.defaultSearchProvider === 'azure_deep_research' &&
    startupConfig.deepResearch.azureDeepResearchEnabled === true &&
    startupConfig.deepResearch.azureDeepResearchConfigured === true;
  const hasProtectedAttachedFile = useMemo(
    () => hasProtectedBAttachedFile(files.values()),
    [files],
  );
  const primaryImageSupport = useModelImageInputSupport(conversation);
  const addedImageSupport = useModelImageInputSupport(addedConvo);
  const primarySupportsVision = primaryImageSupport.supportsVision;
  const addedSupportsVision = addedImageSupport.supportsVision;
  const supportsVision =
    primarySupportsVision === false || (addedConvo != null && addedSupportsVision === false)
      ? false
      : primarySupportsVision;
  const activeBranchHasImages = useActiveBranchHasImageInput(
    index,
    isImageHistoryUnsupported(primaryImageSupport, addedConvo ? addedImageSupport : null),
  );
  const unsupportedPendingImages = useMemo(
    () => (supportsVision === false ? Array.from(files.values()).filter(isVisionInputFile) : []),
    [files, supportsVision],
  );
  const unsupportedHistoryImages = activeBranchHasImages;
  // The chat route refuses these too; blocking here keeps images from silently reaching the model.
  const imageInputBlocked = unsupportedPendingImages.length > 0 || unsupportedHistoryImages;
  const disableUnclassifiedOption = isClassificationLocked || hasProtectedAttachedFile;
  const disableProtectedBOption =
    isClassificationLocked || (hasLoadedProtectedBPolicy && protectedBEnabled !== true);

  const handleContainerClick = useCallback(() => {
    /** Check if the device is a touchscreen */
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      return;
    }
    textAreaRef.current?.focus();
  }, []);

  const focusMessageInput = useCallback(() => textAreaRef.current?.focus(), []);

  const handleFocusOrClick = useCallback(() => {
    if (isCollapsed) {
      setIsCollapsed(false);
    }
  }, [isCollapsed]);

  const handleTextareaFocus = useCallback(() => {
    handleFocusOrClick();
    setIsTextAreaFocused(true);
  }, [handleFocusOrClick]);

  const handleTextareaBlur = useCallback(() => {
    setIsTextAreaFocused(false);
  }, []);

  useAutoSave({
    files,
    setFiles,
    textAreaRef,
    conversationId,
    isSubmitting,
    conversation,
    setConversation,
    disableDrafts: isProtectedBReadOnly,
  });

  useEffect(() => {
    if (!conversation) {
      return;
    }

    if (
      conversation.classificationMode === normalizedClassification.classificationMode &&
      conversation.dataClassification === normalizedClassification.dataClassification
    ) {
      return;
    }

    const synchronizedConversation = synchronizeConversationClassification({
      startupConfig,
      conversation,
    });

    setConversation((current) =>
      current
        ? {
            ...current,
            ...synchronizedConversation,
          }
        : current,
    );
  }, [conversation, normalizedClassification, setConversation, startupConfig]);

  useEffect(() => {
    if (
      !conversation ||
      !hasProtectedAttachedFile ||
      normalizedClassification.dataClassification === 'protected_b'
    ) {
      return;
    }

    const synchronizedConversation = synchronizeConversationClassification({
      startupConfig,
      conversation,
      classification: 'protected_b',
      protectedBAgentId: protectedBDefaultAgentId,
      commitProtectedB: true,
    });

    setConversation((current) =>
      current
        ? {
            ...current,
            ...synchronizedConversation,
          }
        : current,
    );
  }, [
    conversation,
    hasProtectedAttachedFile,
    normalizedClassification.dataClassification,
    protectedBDefaultAgentId,
    setConversation,
    startupConfig,
  ]);

  const { submitMessage, submitPrompt } = useSubmitMessage();

  const handleKeyUp = useHandleKeyUp({
    index,
    textAreaRef,
  });
  const {
    isNotAppendable,
    handlePaste,
    handleKeyDown,
    handleCompositionStart,
    handleCompositionEnd,
  } = useTextarea({
    textAreaRef,
    submitButtonRef,
    setIsScrollable,
    disabled: disableInputs || isProtectedBReadOnly,
    placeholder: messagePlaceholder,
  });
  const disableMessageEditing = disableInputs || isNotAppendable || isProtectedBReadOnly;
  const selectedSourceFileCount = useMemo(
    () =>
      new Set(
        Array.from(files.values())
          .map((file) => file.file_id)
          .filter(Boolean),
      ).size,
    [files],
  );
  const sourceAnalysisNeedsSource =
    sourceAnalysis &&
    selectedSourceFileCount + countSelectedKnowledgeBases(knowledgeBases ?? []) === 0;
  const shouldAutoFocusChat =
    conversationId === Constants.NEW_CONVO &&
    (conversation?.messages?.length ?? 0) === 0 &&
    !disableMessageEditing &&
    !isSubmitting;
  const prefillComposer = useCallback(
    (text: string) => {
      methods.setValue('text', text, { shouldDirty: true, shouldTouch: true });
    },
    [methods],
  );
  useFocusChatEffect(textAreaRef, shouldAutoFocusChat, prefillComposer, isBlockingIntros);

  // Provide a concrete reason so inactive send controls remain discoverable to keyboard users.
  const sendDisabledReason = useMemo(() => {
    if (filesLoading) {
      return localize('com_ui_send_disabled_files_loading');
    }
    if (isSubmitting) {
      return localize('com_ui_send_disabled_submitting');
    }
    if (isProtectedBReadOnly) {
      return (
        localize('com_ui_protected_b_disabled_view_only') ||
        'Protected B chats are view-only while the feature is disabled.'
      );
    }
    if (sourceAnalysisNeedsSource) {
      return localize('com_ui_source_analysis_requires_sources');
    }
    if (imageInputBlocked) {
      return localize('com_ui_send_disabled_model_images');
    }
    if (requiresKey) {
      return localize('com_endpoint_config_placeholder');
    }
    if (invalidAssistant) {
      return localize('com_endpoint_assistant_placeholder');
    }
    if (isNotAppendable) {
      return localize('com_endpoint_message_not_appendable');
    }
    return null;
  }, [
    filesLoading,
    imageInputBlocked,
    invalidAssistant,
    isNotAppendable,
    isProtectedBReadOnly,
    isSubmitting,
    localize,
    requiresKey,
    sourceAnalysisNeedsSource,
  ]);

  useQueryParams({ textAreaRef });

  const { ref, ...registerProps } = methods.register('text', {
    required: true,
    onChange: useCallback(
      (e: React.ChangeEvent<HTMLTextAreaElement>) =>
        methods.setValue('text', e.target.value, { shouldValidate: true }),
      [methods],
    ),
  });

  const textValue = useWatch({ control: methods.control, name: 'text' });
  const [deepResearchClarificationDraft, setDeepResearchClarificationDraft] =
    useState<DeepResearchClarificationDraft | null>(null);
  const [pendingDeepResearchClarificationText, setPendingDeepResearchClarificationText] =
    useState('');
  const [isDeepResearchClarifying, setIsDeepResearchClarifying] = useState(false);
  const [deepResearchClarificationError, setDeepResearchClarificationError] = useState<
    string | null
  >(null);
  const deepResearchClarificationRequestIdRef = useRef(0);

  useEffect(() => {
    if (textAreaRef.current) {
      const style = window.getComputedStyle(textAreaRef.current);
      const lineHeight = parseFloat(style.lineHeight);
      setVisualRowCount(Math.floor(textAreaRef.current.scrollHeight / lineHeight));
    }
  }, [textValue]);

  useEffect(() => {
    const clarificationText =
      deepResearchClarificationDraft?.originalText || pendingDeepResearchClarificationText;
    if (!clarificationText) {
      return;
    }
    if ((textValue ?? '').trim() !== clarificationText) {
      deepResearchClarificationRequestIdRef.current += 1;
      setDeepResearchClarificationDraft(null);
      setPendingDeepResearchClarificationText('');
      setIsDeepResearchClarifying(false);
      setDeepResearchClarificationError(null);
    }
  }, [deepResearchClarificationDraft, pendingDeepResearchClarificationText, textValue]);

  useEffect(() => {
    if (isEditingBadges && backupBadges.length === 0) {
      setBackupBadges([...badges]);
    }
  }, [isEditingBadges, badges, backupBadges.length]);

  const handleSaveBadges = useCallback(() => {
    setIsEditingBadges(false);
    setBackupBadges([]);
  }, [setIsEditingBadges, setBackupBadges]);

  const handleCancelBadges = useCallback(() => {
    if (backupBadges.length > 0) {
      setBadges([...backupBadges]);
    }
    setIsEditingBadges(false);
    setBackupBadges([]);
  }, [backupBadges, setBadges, setIsEditingBadges]);

  const isMoreThanThreeRows = visualRowCount > 3;

  const handleClassificationSend = useCallback(
    (classification: 'unclassified' | 'protected_b') => {
      if (!conversation) {
        return;
      }
      if (classification === classificationMode) {
        return;
      }
      if (classification === 'unclassified' && disableUnclassifiedOption) {
        return;
      }
      if (classification === 'protected_b' && disableProtectedBOption) {
        return;
      }

      handleClassificationToggle(classification);
    },
    [
      handleClassificationToggle,
      classificationMode,
      conversation,
      disableProtectedBOption,
      disableUnclassifiedOption,
    ],
  );

  const clearDeepResearchClarification = useCallback(() => {
    deepResearchClarificationRequestIdRef.current += 1;
    setDeepResearchClarificationDraft(null);
    setPendingDeepResearchClarificationText('');
    setIsDeepResearchClarifying(false);
    setDeepResearchClarificationError(null);
  }, []);

  useEffect(() => {
    if (modelSpec?.deepResearch === false) {
      clearDeepResearchClarification();
    }
  }, [clearDeepResearchClarification, modelSpec?.deepResearch]);

  const submitDeepResearchWithClarification = useCallback(
    (clarification: DeepResearchClarificationPayload) => {
      clearDeepResearchClarification();
      submitMessage(
        { text: clarification.originalQuery },
        {
          deepResearchClarification: clarification,
        },
      );
    },
    [clearDeepResearchClarification, submitMessage],
  );

  const submitDeepResearchWithoutClarification = useCallback(() => {
    const text =
      deepResearchClarificationDraft?.originalText ||
      pendingDeepResearchClarificationText ||
      (textValue ?? '').trim();
    if (!text) {
      return;
    }
    clearDeepResearchClarification();
    submitMessage({ text });
  }, [
    clearDeepResearchClarification,
    deepResearchClarificationDraft,
    pendingDeepResearchClarificationText,
    submitMessage,
    textValue,
  ]);

  const requestDeepResearchClarification = useCallback(
    async (text: string) => {
      const requestId = deepResearchClarificationRequestIdRef.current + 1;
      deepResearchClarificationRequestIdRef.current = requestId;
      setDeepResearchClarificationDraft(null);
      setPendingDeepResearchClarificationText(text);
      setDeepResearchClarificationError(null);
      setIsDeepResearchClarifying(true);

      try {
        const clarification = await dataService.createDeepResearchClarification({
          text,
          language: lang,
          conversationId,
          endpoint,
          model: conversation?.model,
          dataClassification: classificationMode,
          deepResearch: {
            searchProvider: startupConfig?.deepResearch?.defaultSearchProvider,
            mode: startupConfig?.deepResearch?.defaultMode ?? 'full',
            reportDepth: startupConfig?.deepResearch?.defaultReportDepth ?? 'deep',
            sourceProfile: startupConfig?.deepResearch?.sourceProfile ?? 'canada_first',
            allowedDomains: startupConfig?.deepResearch?.allowedDomains ?? [],
            blockedDomains: startupConfig?.deepResearch?.blockedDomains ?? [],
            includeWeb: deepResearchIncludeWeb,
          },
        });

        if (deepResearchClarificationRequestIdRef.current !== requestId) {
          return;
        }

        setIsDeepResearchClarifying(false);

        if (clarification.shouldClarify && clarification.questions.length > 0) {
          setDeepResearchClarificationDraft({
            originalText: clarification.originalQuery || text,
            questions: clarification.questions,
          });
          return;
        }

        const refinedPrompt =
          typeof clarification.refinedPrompt === 'string' ? clarification.refinedPrompt.trim() : '';
        if (refinedPrompt) {
          submitDeepResearchWithClarification({
            originalQuery: clarification.originalQuery || text,
            refinedPrompt,
            answers: [],
            defaultsApplied: false,
          });
          return;
        }

        setPendingDeepResearchClarificationText('');
        submitMessage({ text });
      } catch {
        if (deepResearchClarificationRequestIdRef.current !== requestId) {
          return;
        }

        setIsDeepResearchClarifying(false);
        setDeepResearchClarificationError(
          localize('com_ui_deep_research_clarification_error_description'),
        );
      }
    },
    [
      classificationMode,
      conversation?.model,
      conversationId,
      deepResearchIncludeWeb,
      endpoint,
      lang,
      localize,
      startupConfig,
      submitDeepResearchWithClarification,
      submitMessage,
    ],
  );

  const retryDeepResearchClarification = useCallback(() => {
    const text = pendingDeepResearchClarificationText || (textValue ?? '').trim();
    if (!text) {
      return;
    }
    void requestDeepResearchClarification(text);
  }, [pendingDeepResearchClarificationText, requestDeepResearchClarification, textValue]);

  const handleMessageSubmit = useCallback(
    (data: { text: string }) => {
      const text = data.text.trim();
      if (
        deepResearchClarificationDraft ||
        isDeepResearchClarifying ||
        deepResearchClarificationError
      ) {
        return;
      }
      if (sourceAnalysisNeedsSource || imageInputBlocked) {
        return;
      }
      if (
        deepResearch &&
        !sourceAnalysis &&
        shouldRequestDeepResearchClarification &&
        text.length > 0
      ) {
        void requestDeepResearchClarification(text);
        return;
      }

      submitMessage({ text: data.text });
    },
    [
      deepResearch,
      deepResearchClarificationDraft,
      deepResearchClarificationError,
      imageInputBlocked,
      isDeepResearchClarifying,
      requestDeepResearchClarification,
      shouldRequestDeepResearchClarification,
      sourceAnalysis,
      sourceAnalysisNeedsSource,
      submitMessage,
    ],
  );

  const actionControl = useMemo(() => {
    if (isSubmitting && showStopButton) {
      return <StopButton stop={handleStopGenerating} setShowStopButton={setShowStopButton} />;
    }

    if (isProtectedBReadOnly) {
      return (
        <div
          className={cn(
            'flex h-9 items-center rounded-full px-3 text-right text-xs font-medium',
            'bg-surface-secondary text-text-secondary',
          )}
          role="status"
          aria-live="polite"
        >
          <span>{sendDisabledReason}</span>
        </div>
      );
    }

    if (!endpoint) {
      return null;
    }

    return (
      <SendButton
        ref={submitButtonRef}
        control={methods.control}
        disabledReason={sendDisabledReason}
        disabled={
          filesLoading ||
          isSubmitting ||
          disableMessageEditing ||
          sourceAnalysisNeedsSource ||
          imageInputBlocked
        }
        menuDisabled={filesLoading || isSubmitting || disableMessageEditing}
        disableUnclassifiedOption={disableUnclassifiedOption}
        disableProtectedBOption={disableProtectedBOption}
        classificationMode={classificationMode}
        showClassificationMenu={true}
        onClassificationSelect={handleClassificationSend}
      />
    );
  }, [
    classificationMode,
    disableProtectedBOption,
    disableUnclassifiedOption,
    disableMessageEditing,
    endpoint,
    filesLoading,
    handleClassificationSend,
    handleStopGenerating,
    imageInputBlocked,
    isProtectedBReadOnly,
    isSubmitting,
    methods.control,
    sendDisabledReason,
    setShowStopButton,
    showStopButton,
    sourceAnalysisNeedsSource,
  ]);

  return (
    <form
      onSubmit={methods.handleSubmit(handleMessageSubmit)}
      className={cn(
        'mx-auto flex w-full flex-row gap-3 transition-[max-width] duration-300 sm:px-2',
        maximizeChatSpace ? 'max-w-full' : 'md:max-w-3xl xl:max-w-4xl',
        // Keep extra vertical space below the landing content and the reminder bar.
        isLandingSession ? 'pt-5 transition-all duration-200 sm:mb-28 sm:pt-6' : 'sm:mb-10',
      )}
    >
      <div className="relative flex h-full flex-1 items-stretch md:flex-col">
        <div className={cn('flex w-full items-center', isRTL && 'flex-row-reverse')}>
          <Mention
            index={index}
            popoverAtom={plusPopoverAtom}
            newConversation={generateConversation}
            textAreaRef={textAreaRef}
            commandChar="+"
            placeholder="com_ui_add_model_preset"
            includeAssistants={false}
          />
          <Mention
            index={index}
            popoverAtom={mentionPopoverAtom}
            newConversation={newConversation}
            textAreaRef={textAreaRef}
          />
          <PromptsCommand index={index} textAreaRef={textAreaRef} submitPrompt={submitPrompt} />
          <SkillsCommand
            index={index}
            textAreaRef={textAreaRef}
            conversationId={conversationId}
            agentId={conversation?.agent_id}
          />
          <div
            className={cn(
              'relative flex w-full flex-col pt-3',
              isExpandedWorkLanding && 'min-h-[10.5rem]',
            )}
          >
            <ClassificationTicker />
            <div
              className={cn(
                'relative flex w-full flex-col rounded-t-3xl focus-within:ring-2 sm:rounded-3xl',
                isProtectedB
                  ? 'focus-within:ring-[#c4161c] dark:focus-within:ring-[#ef4444]'
                  : 'focus-within:ring-gc-navy dark:focus-within:ring-gc-navy-light',
              )}
            >
              <ConversationComposer
                onClick={handleContainerClick}
                expanded={isExpandedWorkLanding}
                protectedTone={isProtectedB}
                focused={isTextAreaFocused}
                temporary={isTemporary}
              >
                <StandardChatRetentionNotice />
                <div
                  role="list"
                  aria-label={localize('com_ui_composer_selections')}
                  className="flex flex-wrap gap-1.5 px-5 pt-2 empty:hidden"
                >
                  <TextareaHeader addedConvo={addedConvo} setAddedConvo={setAddedConvo} />
                  {!isProtectedB && modelSpec?.webSearch !== false && (
                    <PendingWebSearchChip conversationId={conversationId} />
                  )}
                  <PendingManualSkillsChips conversationId={conversationId} />
                  <KnowledgeBaseFormChat />
                </div>
                {/* WIP */}
                <EditBadges
                  isEditingChatBadges={isEditingBadges}
                  handleCancelBadges={handleCancelBadges}
                  handleSaveBadges={handleSaveBadges}
                  setBadges={setBadges}
                />
                <FileFormChat
                  conversation={conversation}
                  files={files}
                  setFiles={setFiles}
                  setFilesLoading={setFilesLoading}
                />
                <ModelImageInputNotice
                  pendingImages={unsupportedPendingImages}
                  hasHistoryImages={unsupportedHistoryImages}
                  setFiles={setFiles}
                  onImagesRemoved={focusMessageInput}
                />
                {(deepResearchClarificationDraft ||
                  isDeepResearchClarifying ||
                  deepResearchClarificationError) && (
                  <DeepResearchClarification
                    draft={deepResearchClarificationDraft}
                    error={deepResearchClarificationError}
                    isLoading={isDeepResearchClarifying}
                    isRTL={isRTL}
                    onCancel={clearDeepResearchClarification}
                    onRetry={retryDeepResearchClarification}
                    onSkip={submitDeepResearchWithoutClarification}
                    onSubmit={submitDeepResearchWithClarification}
                  />
                )}
                <DeepResearchScope />
                <SourceAnalysisScope />
                {endpoint && (
                  <div className={cn('flex', isRTL ? 'flex-row-reverse' : 'flex-row')}>
                    <div
                      className="relative flex-1"
                      style={
                        isCollapsed
                          ? {
                              WebkitMaskImage:
                                'linear-gradient(to bottom, black 60%, transparent 90%)',
                              maskImage: 'linear-gradient(to bottom, black 60%, transparent 90%)',
                            }
                          : undefined
                      }
                    >
                      {/* Tour anchor: message input field. */}
                      <ConversationComposerInput
                        {...registerProps}
                        ref={(e) => {
                          ref(e);
                          (
                            textAreaRef as React.MutableRefObject<HTMLTextAreaElement | null>
                          ).current = e;
                        }}
                        disabled={disableMessageEditing}
                        onPaste={handlePaste}
                        onKeyDown={handleKeyDown}
                        onKeyUp={handleKeyUp}
                        onCompositionStart={handleCompositionStart}
                        onCompositionEnd={handleCompositionEnd}
                        id={mainTextareaId}
                        tabIndex={0}
                        data-testid="text-input"
                        placeholder={messagePlaceholder}
                        rows={isExpandedWorkLanding ? 3 : 1}
                        onFocus={handleTextareaFocus}
                        onBlur={handleTextareaBlur}
                        aria-label={localize('com_ui_message_input')}
                        onClick={handleFocusOrClick}
                        style={{ height: isExpandedWorkLanding ? 84 : 44, overflowY: 'auto' }}
                        data-tour="message-input"
                        collapsed={isCollapsed}
                        scrollable={isMoreThanThreeRows}
                      />
                      {isCollapsed && (
                        <div
                          className="pointer-events-none absolute bottom-0 left-0 right-0 h-10 transition-all duration-200"
                          style={{
                            backdropFilter: 'blur(2px)',
                            WebkitMaskImage: 'linear-gradient(to top, black 15%, transparent 75%)',
                            maskImage: 'linear-gradient(to top, black 15%, transparent 75%)',
                          }}
                        />
                      )}
                    </div>
                    <div className="flex flex-col items-start justify-start pr-2.5 pt-1.5">
                      <CollapseChat
                        isCollapsed={isCollapsed}
                        isScrollable={isMoreThanThreeRows}
                        setIsCollapsed={setIsCollapsed}
                      />
                    </div>
                  </div>
                )}
                <ConversationComposerFooter className={cn(isRTL ? 'flex-row-reverse' : 'flex-row')}>
                  <BadgeRowProvider
                    conversationId={conversationId}
                    specName={conversation?.spec}
                    isSubmitting={isSubmitting}
                    interactionMode={interactionMode}
                    isProtectedB={isProtectedB}
                  >
                    <div className={cn('flex items-center gap-1', isRTL ? 'mr-2' : 'ml-2')}>
                      <AttachFileChat
                        index={index}
                        interactionMode={interactionMode}
                        toolsMode={toolsMode}
                        conversation={conversation}
                        setConversation={setConversation}
                        files={files}
                        setFiles={setFiles}
                        setFilesLoading={setFilesLoading}
                        disableInputs={disableInputs || isProtectedBReadOnly}
                      />
                    </div>
                    <BadgeRow
                      onChange={setBadges}
                      isInChat={
                        Array.isArray(conversation?.messages) && conversation.messages.length >= 1
                      }
                    />
                    <div className="mx-auto flex" />
                    {SpeechToText && !isProtectedBReadOnly && (
                      <AudioRecorder
                        methods={methods}
                        ask={submitMessage}
                        textAreaRef={textAreaRef}
                        disabled={disableMessageEditing}
                        isSubmitting={isSubmitting}
                      />
                    )}
                    <div className={cn('flex items-center gap-2', isRTL ? 'ml-2' : 'mr-2')}>
                      <div className="flex min-w-0 items-center rounded-full border border-border-light bg-surface-secondary shadow-sm">
                        <ModelSelector
                          startupConfig={startupConfig}
                          index={index}
                          locked={isProtectedB}
                          variant="composer"
                        />
                        <div className="h-5 w-px shrink-0 bg-border-light" aria-hidden />
                        <ReasoningEffortControl
                          conversation={conversation}
                          disabled={filesLoading || isSubmitting || disableMessageEditing}
                          index={index}
                          variant="composer"
                        />
                      </div>
                      {actionControl}
                    </div>
                  </BadgeRowProvider>
                </ConversationComposerFooter>
                {TextToSpeech && automaticPlayback && <StreamAudio index={index} />}
              </ConversationComposer>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
});

ChatForm.displayName = 'ChatForm';

function ChatFormWrapper({ index = 0 }: { index?: number }) {
  const {
    files,
    setFiles,
    conversation,
    setConversation,
    isSubmitting,
    filesLoading,
    setFilesLoading,
    newConversation,
    handleStopGenerating,
  } = useChatContext();

  const handleStopRef = useRef(handleStopGenerating);
  handleStopRef.current = handleStopGenerating;
  const stableHandleStop = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => handleStopRef.current(e),
    [],
  );

  const newConvoRef = useRef(newConversation);
  newConvoRef.current = newConversation;
  const stableNewConversation: ConvoGenerator = useCallback(
    (...args: Parameters<ConvoGenerator>): ReturnType<ConvoGenerator> =>
      newConvoRef.current(...args),
    [],
  );

  return (
    <ChatForm
      index={index}
      interactionMode={getInteractionMode(conversation)}
      files={files}
      setFiles={setFiles}
      conversation={conversation}
      setConversation={setConversation}
      isSubmitting={isSubmitting}
      filesLoading={filesLoading}
      setFilesLoading={setFilesLoading}
      newConversation={stableNewConversation}
      handleStopGenerating={stableHandleStop}
    />
  );
}

ChatFormWrapper.displayName = 'ChatFormWrapper';

export default ChatFormWrapper;
