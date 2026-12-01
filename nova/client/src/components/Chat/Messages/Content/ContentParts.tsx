import { Fragment, memo, useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { ContentTypes, InteractionMode, ToolCallTypes } from 'librechat-data-provider';
import type {
  TMessageContentParts,
  SearchResultData,
  TAttachment,
  TMessage,
  Agents,
} from 'librechat-data-provider';
import { ParallelContentRenderer, type PartWithIndex } from './ParallelContent';
import { cn, mapAttachments, groupSequentialToolCalls } from '~/utils';
import { MessageContext, SearchContext, useMessageContext } from '~/Providers';
import { useOnboardingTour } from '~/components/Tour';
import { useLocalize } from '~/hooks';
import DeepResearchPlan from './DeepResearchPlan';
import WorkProcessRail from './WorkProcessRail';
import { capWorkProcessDetails, getWorkProcessCopy, resolveWorkProcessStatus } from './workProcess';
import type { DeepResearchMetadata, DeepResearchToolCallPart } from './DeepResearchPlan';
import type { WorkProcessStatus } from './workProcess';
import type { ToolCallGroupExpansionState } from './ToolCallGroup';
import {
  deriveToolActivity,
  isAgentWorkflowToolCall,
  isDeepResearchToolCall,
  isRecoveredWorkFailure,
} from './workToolActivity';
import {
  getSourceAnalysisCitationData,
  hasSourceAnalysisCitationSignal,
} from './SourceAnalysisCitation';
import { AttachmentGroup, EditTextPart, EmptyText } from './Parts';
import PendingSkillCall from './Parts/PendingSkillCall';
import MemoryArtifacts from './MemoryArtifacts';
import Sources from '~/components/Web/Sources';
import ToolCallGroup from './ToolCallGroup';
import Container from './Container';
import Part from './Part';
import store from '~/store';
import M365CalendarResult from './ToolOutput/M365CalendarResult';
import { mergeM365CalendarViews, parseM365CalendarView } from './ToolOutput/m365Calendar';
import type { M365CalendarView } from './ToolOutput/m365Calendar';

type ResearchResultsTourId = 'deep-research-results' | 'source-analysis-results';
type ResearchTourResultKind = 'deep-research' | 'source-analysis';

const getResearchTourResultKind = (
  tourId: ResearchResultsTourId | null,
): ResearchTourResultKind | undefined => {
  if (tourId === 'deep-research-results') {
    return 'deep-research';
  }
  if (tourId === 'source-analysis-results') {
    return 'source-analysis';
  }
  return undefined;
};

const completedResearchTourId = ({
  content,
  isCreatedByUser,
  isLatestMessage,
  isSubmitting,
  metadata,
}: {
  content: Array<TMessageContentParts | undefined> | undefined;
  isCreatedByUser: boolean;
  isLatestMessage?: boolean;
  isSubmitting: boolean;
  metadata?: DeepResearchMetadata;
}): ResearchResultsTourId | null => {
  if (isCreatedByUser || isLatestMessage !== true || isSubmitting || !metadata) {
    return null;
  }

  const steps = metadata.steps;
  const hasCompletedProcess =
    Array.isArray(steps) &&
    steps.length > 0 &&
    steps.every((step) => step.status === 'completed') &&
    steps.some((step) => step.id === 'final_report');
  const hasReport = (content ?? []).some(
    (part) =>
      part?.type === ContentTypes.TEXT &&
      'text' in part &&
      typeof part.text === 'string' &&
      part.text.trim().length > 0,
  );

  if (!hasCompletedProcess || !hasReport) {
    return null;
  }

  if (metadata.researchKind === 'unclassified_web') {
    return 'deep-research-results';
  }
  if (metadata.researchKind === 'protected_b_sources') {
    return 'source-analysis-results';
  }
  return null;
};

const getToolCallId = (part: TMessageContentParts): string =>
  (part?.[ContentTypes.TOOL_CALL] as Agents.ToolCall | undefined)?.id ?? '';

const parseCalendarPart = (part: TMessageContentParts | undefined): M365CalendarView | null => {
  if (part?.type !== ContentTypes.TOOL_CALL) {
    return null;
  }
  const toolCall = part[ContentTypes.TOOL_CALL];
  if (
    !toolCall ||
    !('args' in toolCall) ||
    (toolCall.type && toolCall.type !== ToolCallTypes.TOOL_CALL) ||
    typeof toolCall.output !== 'string'
  ) {
    return null;
  }
  const input =
    typeof toolCall.args === 'string' ? toolCall.args : JSON.stringify(toolCall.args ?? {});
  return parseM365CalendarView({
    functionName: toolCall.name ?? '',
    input,
    output: toolCall.output,
  });
};

const getToolGroupId = (parts: PartWithIndex[], fallbackScope: number): string => {
  const firstPart = parts[0];
  if (!firstPart) {
    return 'empty';
  }
  const toolCallId = getToolCallId(firstPart.part);
  if (toolCallId) {
    return `tool:${toolCallId}`;
  }
  return `fallback:${fallbackScope}:${firstPart.idx}`;
};

type PartWithContextProps = {
  part: TMessageContentParts;
  idx: number;
  isLastPart: boolean;
  messageId: string;
  conversationId?: string | null;
  nextType?: string;
  isSubmitting: boolean;
  isLatestMessage?: boolean;
  isCreatedByUser: boolean;
  isLast: boolean;
  partAttachments: TAttachment[] | undefined;
  hideAttachments?: boolean;
  toolCallsExpanded?: boolean;
  toolCallsExpandVersion?: number;
  toolCallsHidden?: boolean;
  onToolExpand?: () => void;
};

const PartWithContext = memo(function PartWithContext({
  part,
  idx,
  isLastPart,
  messageId,
  conversationId,
  nextType,
  isSubmitting,
  isLatestMessage,
  isCreatedByUser,
  isLast,
  partAttachments,
  hideAttachments,
  toolCallsExpanded,
  toolCallsExpandVersion,
  toolCallsHidden,
  onToolExpand,
}: PartWithContextProps) {
  const { sourceAnalysisCitationsEnabled, sourceAnalysisEvidence, sourceAnalysisSources } =
    useMessageContext();
  const contextValue = useMemo(
    () => ({
      messageId,
      isExpanded: true as const,
      conversationId,
      partIndex: idx,
      nextType,
      isSubmitting,
      isLatestMessage,
      toolCallsExpanded,
      toolCallsExpandVersion,
      toolCallsHidden,
      sourceAnalysisCitationsEnabled,
      sourceAnalysisEvidence,
      sourceAnalysisSources,
    }),
    [
      messageId,
      conversationId,
      idx,
      nextType,
      isSubmitting,
      isLatestMessage,
      toolCallsExpanded,
      toolCallsExpandVersion,
      toolCallsHidden,
      sourceAnalysisCitationsEnabled,
      sourceAnalysisEvidence,
      sourceAnalysisSources,
    ],
  );

  return (
    <MessageContext.Provider value={contextValue}>
      <Part
        part={part}
        attachments={partAttachments}
        isSubmitting={isSubmitting}
        key={`part-${messageId}-${idx}`}
        isCreatedByUser={isCreatedByUser}
        isLast={isLastPart}
        showCursor={isLastPart && isLast}
        hideAttachments={hideAttachments}
        onToolExpand={onToolExpand}
      />
    </MessageContext.Provider>
  );
});

type ContentPartsProps = {
  content: Array<TMessageContentParts | undefined> | undefined;
  messageId: string;
  /**
   * Skill names the user invoked manually via the `$` popover on this turn.
   * `createdHandler` seeds this on the assistant placeholder from
   * `submission.manualSkills`, and `finalHandler`'s server-backed
   * `responseMessage` replacement drops it — so the field is naturally
   * present only for the lifetime of the stream. Scalar string array (not
   * the full message object) so `React.memo` stays shallow-happy.
   */
  manualSkills?: string[];
  conversationId?: string | null;
  interactionMode?: 'chat' | 'work';
  attachments?: TAttachment[];
  searchResults?: { [key: string]: SearchResultData };
  metadata?: TMessage['metadata'];
  isCreatedByUser: boolean;
  isLast: boolean;
  isSubmitting: boolean;
  isLatestMessage?: boolean;
  edit?: boolean;
  enterEdit?: (cancel?: boolean) => void | null | undefined;
  siblingIdx?: number;
  setSiblingIdx?:
    | ((value: number) => void | React.Dispatch<React.SetStateAction<number>>)
    | null
    | undefined;
};

/**
 * ContentParts renders message content parts, handling both sequential and parallel layouts.
 *
 * For 90% of messages (single-agent, no parallel execution), this renders sequentially.
 * For multi-agent parallel execution, it uses ParallelContentRenderer to show columns.
 */
const ContentParts = memo(function ContentParts({
  edit,
  isLast,
  content,
  manualSkills,
  messageId,
  enterEdit,
  siblingIdx,
  attachments,
  isSubmitting,
  setSiblingIdx,
  searchResults,
  conversationId,
  interactionMode,
  metadata,
  isCreatedByUser,
  isLatestMessage,
}: ContentPartsProps) {
  const localize = useLocalize();
  const isWorkMode = interactionMode === InteractionMode.work;
  const { offerTour, setTourAvailability } = useOnboardingTour();
  const attachmentMap = useMemo(() => mapAttachments(attachments ?? []), [attachments]);
  const effectiveIsSubmitting = isLatestMessage ? isSubmitting : false;
  const toolGroupExpansionRef = useRef(new Map<string, ToolCallGroupExpansionState>());
  const fallbackScopeRef = useRef({ messageId, scope: 0 });
  if (fallbackScopeRef.current.messageId !== messageId) {
    if (!effectiveIsSubmitting) {
      fallbackScopeRef.current.scope += 1;
      toolGroupExpansionRef.current.clear();
    }
    fallbackScopeRef.current.messageId = messageId;
  }
  const fallbackScope = fallbackScopeRef.current.scope;

  const handleGroupExpansionChange = useCallback(
    (groupId: string, state: ToolCallGroupExpansionState) => {
      if (!state.userOverride) {
        toolGroupExpansionRef.current.delete(groupId);
        return;
      }
      toolGroupExpansionRef.current.set(groupId, state);
    },
    [],
  );
  const hideToolCallsByDefault = useRecoilValue(store.hideToolCalls);
  const expandToolCallsByDefault = useRecoilValue(store.expandToolCalls);
  const calendarViewsByPart = useMemo(() => {
    const result = new Map<TMessageContentParts, M365CalendarView>();
    for (const part of content ?? []) {
      if (!part) {
        continue;
      }
      const view = parseCalendarPart(part);
      if (view) {
        result.set(part, view);
      }
    }
    return result;
  }, [content]);
  const calendarView = useMemo(() => {
    if (calendarViewsByPart.size === 0 || (content ?? []).some((part) => part?.groupId != null)) {
      return null;
    }
    return mergeM365CalendarViews([...calendarViewsByPart.values()]);
  }, [calendarViewsByPart, content]);
  const toolActivityContent = useMemo(
    () =>
      calendarView
        ? (content ?? []).map((part) => (part && calendarViewsByPart.has(part) ? undefined : part))
        : content,
    [calendarView, calendarViewsByPart, content],
  );
  const toolActivity = useMemo(
    () =>
      deriveToolActivity({
        attachmentMap,
        content: toolActivityContent,
        effectiveIsSubmitting,
        isWorkMode,
        manualSkills,
      }),
    [attachmentMap, effectiveIsSubmitting, isWorkMode, manualSkills, toolActivityContent],
  );
  const [hideToolCalls, setHideToolCalls] = useState<boolean>(
    () => isWorkMode || (hideToolCallsByDefault && toolActivity.status === 'completed'),
  );
  const [expandToolCalls, setExpandToolCalls] = useState<boolean>(() => expandToolCallsByDefault);
  const [expandToolCallsVersion, setExpandToolCallsVersion] = useState(0);
  const [showEarlierWorkSteps, setShowEarlierWorkSteps] = useState(false);

  useEffect(() => {
    if (isWorkMode) {
      return;
    }
    if (toolActivity.status === 'completed') {
      setHideToolCalls(hideToolCallsByDefault);
      return;
    }
    setHideToolCalls(false);
    if (toolActivity.status === 'failed') {
      setExpandToolCalls(true);
      setExpandToolCallsVersion((prev) => prev + 1);
    }
  }, [hideToolCallsByDefault, isWorkMode, toolActivity.status]);

  const isRecoveredFailure = useCallback(
    (part: TMessageContentParts | undefined) =>
      isRecoveredWorkFailure(part, isWorkMode, toolActivity),
    [isWorkMode, toolActivity],
  );
  const shouldHidePart = useCallback(
    (part: TMessageContentParts | undefined) => {
      if (part?.type !== ContentTypes.TOOL_CALL) {
        return false;
      }
      if (isDeepResearchToolCall(part) || isAgentWorkflowToolCall(part)) {
        return false;
      }
      if (calendarViewsByPart.has(part)) {
        return calendarView != null;
      }
      if (isRecoveredFailure(part)) {
        return true;
      }
      return hideToolCalls;
    },
    [calendarView, calendarViewsByPart, hideToolCalls, isRecoveredFailure],
  );
  const visibleContent = useMemo(() => {
    if (!content) {
      return content;
    }
    return content.map((part) => (shouldHidePart(part) ? undefined : part));
  }, [content, shouldHidePart]);
  const toolCallCount = toolActivity.count;
  const hasToolCalls = toolCallCount > 0;
  const deepResearchParts = useMemo(
    () => (visibleContent ?? []).filter(isDeepResearchToolCall) as DeepResearchToolCallPart[],
    [visibleContent],
  );
  const firstDeepResearchIndex = useMemo(
    () => (visibleContent ?? []).findIndex(isDeepResearchToolCall),
    [visibleContent],
  );
  const deepResearchMetadata = useMemo(() => {
    const value = metadata?.deepResearch;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return undefined;
    }
    return value as DeepResearchMetadata;
  }, [metadata]);
  const hasDeepResearchPlan =
    deepResearchParts.length > 0 || (deepResearchMetadata?.steps?.length ?? 0) > 0;
  const researchResultsTourId = completedResearchTourId({
    content,
    isCreatedByUser,
    isLatestMessage,
    isSubmitting: effectiveIsSubmitting,
    metadata: deepResearchMetadata,
  });
  const researchTourResultKind = getResearchTourResultKind(researchResultsTourId);
  const offeredResearchResultRef = useRef<string | null>(null);
  const observedRunningResearchRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      isCreatedByUser ||
      isLatestMessage !== true ||
      !effectiveIsSubmitting ||
      !hasDeepResearchPlan
    ) {
      return;
    }

    observedRunningResearchRef.current = messageId;
  }, [effectiveIsSubmitting, hasDeepResearchPlan, isCreatedByUser, isLatestMessage, messageId]);

  useEffect(() => {
    if (!researchResultsTourId) {
      return;
    }

    setTourAvailability(researchResultsTourId, { available: true });
    return () => setTourAvailability(researchResultsTourId, null);
  }, [researchResultsTourId, setTourAvailability]);

  useEffect(() => {
    if (!researchResultsTourId || observedRunningResearchRef.current !== messageId) {
      return;
    }

    const offerKey = `${researchResultsTourId}:${messageId}`;
    if (offeredResearchResultRef.current === offerKey) {
      return;
    }

    const selector = `[data-tour-anchor="${
      researchResultsTourId === 'deep-research-results'
        ? 'deep-research-result'
        : 'source-analysis-result'
    }"]`;
    const frame = window.requestAnimationFrame(() => {
      const matchingResults = document.querySelectorAll(selector);
      if (matchingResults.length !== 1) {
        return;
      }

      if (offerTour(researchResultsTourId)) {
        offeredResearchResultRef.current = offerKey;
        observedRunningResearchRef.current = null;
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [messageId, offerTour, researchResultsTourId]);
  const sourceAnalysisCitationData = useMemo(
    () => getSourceAnalysisCitationData(metadata),
    [metadata],
  );
  const sourceAnalysisCitationsEnabled = useMemo(
    () =>
      sourceAnalysisCitationData.enabled || deepResearchParts.some(hasSourceAnalysisCitationSignal),
    [deepResearchParts, sourceAnalysisCitationData.enabled],
  );
  const shouldRenderDeepResearchPlanBeforeContent =
    hasDeepResearchPlan && firstDeepResearchIndex === -1;
  const renderDeepResearchPlan = useCallback(
    (key: string) => (
      <DeepResearchPlan
        key={key}
        parts={deepResearchParts}
        metadata={deepResearchMetadata}
        conversationId={conversationId}
        runId={messageId}
        isSubmitting={effectiveIsSubmitting}
        defaultExpanded={effectiveIsSubmitting}
        tourResultKind={researchTourResultKind}
      />
    ),
    [
      conversationId,
      deepResearchMetadata,
      deepResearchParts,
      effectiveIsSubmitting,
      messageId,
      researchTourResultKind,
    ],
  );
  const setAllExpanded = useCallback((expanded: boolean) => {
    setExpandToolCalls(expanded);
    setExpandToolCallsVersion((prev) => prev + 1);
  }, []);
  const hideAllToolCalls = useCallback(() => {
    setHideToolCalls(true);
  }, []);
  const showToolCallDetails = useCallback(() => {
    setHideToolCalls(false);
    if (!isWorkMode) {
      setAllExpanded(true);
    }
  }, [isWorkMode, setAllExpanded]);
  const toggleWorkProcessDetails = useCallback(() => {
    setHideToolCalls((hidden) => !hidden);
  }, []);
  const getNextVisibleType = useCallback(
    (idx: number): string | undefined => {
      if (!visibleContent) {
        return undefined;
      }
      for (let i = idx + 1; i < visibleContent.length; i += 1) {
        const nextPart = visibleContent[i];
        if (nextPart) {
          return nextPart.type;
        }
      }
      return undefined;
    },
    [visibleContent],
  );

  /**
   * Interim skill cards — rendered in a separate slot ABOVE the Parts
   * iteration based purely on the `manualSkills` message field. `content`
   * is only read to determine the "Running → Ran" visual transition
   * (`hasRealContent`), never to gate visibility, so backend deltas /
   * optimistic emissions can't race the pending cards off the screen.
   *
   * Lifecycle:
   *  - `useChatFunctions` seeds `manualSkills` on the assistant placeholder
   *    at construction → cards appear immediately on submit, with the
   *    shimmering "Running X" state (no content yet).
   *  - Through the stream, `useStepHandler` spreads the response on every
   *    update so `manualSkills` rides along; once the first real content
   *    part lands, `hasRealContent` flips true and the cards switch to
   *    the static "Ran X" state — matching what users see for
   *    model-invoked skills as they finish priming.
   *  - At finalize, `finalHandler` replaces the message with the server
   *    response (no `manualSkills` field) → interim cards disappear and
   *    the real `skill` tool_call part in `content` takes over.
   *
   * Skipped on the user side (they get `SkillPills` on the user
   * bubble) and when no skills were invoked on this turn.
   */
  const pendingSkills = useMemo(
    () => (!isCreatedByUser && manualSkills != null ? manualSkills : []),
    [isCreatedByUser, manualSkills],
  );
  const hasPendingSkills = pendingSkills.length > 0;

  /**
   * True once the assistant has started streaming something meaningful —
   * any non-text part, OR a text part with non-empty content. Drives the
   * "Running X → Ran X" transition on pending cards. An empty-text
   * placeholder (some endpoints seed one in `initialResponse.content` on
   * assistant-side) does NOT count as real content, to avoid flipping
   * the transition before the model has actually produced anything.
   */
  const hasRealContent = useMemo(
    () =>
      (content ?? []).some((part) => {
        if (part == null) {
          return false;
        }
        if (part.type !== ContentTypes.TEXT) {
          return true;
        }
        const text = typeof part.text === 'string' ? part.text : (part.text?.value ?? '');
        return text.length > 0;
      }),
    [content],
  );

  const renderPendingSkills = () =>
    pendingSkills.map((name) => (
      <PendingSkillCall key={`pending-skill-${name}`} skillName={name} loaded={hasRealContent} />
    ));

  const renderPart = useCallback(
    (part: TMessageContentParts, idx: number, isLastPart: boolean) => {
      return (
        <PartWithContext
          key={`provider-${messageId}-${idx}`}
          idx={idx}
          part={part}
          isLast={isLast}
          messageId={messageId}
          isLastPart={isLastPart}
          conversationId={conversationId}
          isLatestMessage={isLatestMessage}
          isCreatedByUser={isCreatedByUser}
          nextType={getNextVisibleType(idx)}
          isSubmitting={effectiveIsSubmitting}
          partAttachments={attachmentMap[getToolCallId(part)]}
          toolCallsExpanded={expandToolCalls}
          toolCallsExpandVersion={expandToolCallsVersion}
          toolCallsHidden={hideToolCalls}
        />
      );
    },
    [
      attachmentMap,
      conversationId,
      effectiveIsSubmitting,
      expandToolCalls,
      expandToolCallsVersion,
      getNextVisibleType,
      hideToolCalls,
      isCreatedByUser,
      isLast,
      isLatestMessage,
      messageId,
    ],
  );

  const renderGroupedPart = useCallback(
    (part: TMessageContentParts, idx: number, isLastPart: boolean, onToolExpand?: () => void) => {
      return (
        <PartWithContext
          key={`provider-${messageId}-${idx}`}
          idx={idx}
          part={part}
          isLast={isLast}
          messageId={messageId}
          isLastPart={isLastPart}
          conversationId={conversationId}
          isLatestMessage={isLatestMessage}
          isCreatedByUser={isCreatedByUser}
          nextType={getNextVisibleType(idx)}
          isSubmitting={effectiveIsSubmitting}
          partAttachments={attachmentMap[getToolCallId(part)]}
          toolCallsExpanded={expandToolCalls}
          toolCallsExpandVersion={expandToolCallsVersion}
          toolCallsHidden={hideToolCalls}
          hideAttachments
          onToolExpand={onToolExpand}
        />
      );
    },
    [
      attachmentMap,
      conversationId,
      effectiveIsSubmitting,
      expandToolCalls,
      expandToolCallsVersion,
      getNextVisibleType,
      hideToolCalls,
      isCreatedByUser,
      isLast,
      isLatestMessage,
      messageId,
    ],
  );

  const sequentialParts = useMemo<PartWithIndex[]>(() => {
    if (!visibleContent) {
      return [];
    }
    const result: PartWithIndex[] = [];
    visibleContent.forEach((part, idx) => {
      if (part) {
        result.push({ part, idx });
      }
    });
    return result;
  }, [visibleContent]);

  const groupedParts = useMemo(
    () =>
      groupSequentialToolCalls(
        sequentialParts.filter(({ part }) => !isDeepResearchToolCall(part)),
      ).map((group) => {
        if (group.type === 'single') {
          return group;
        }
        const groupId = getToolGroupId(group.parts, fallbackScope);
        const groupAttachments = group.parts.flatMap(
          ({ part }) => attachmentMap[getToolCallId(part)] ?? [],
        );
        return { ...group, groupId, groupAttachments };
      }),
    [sequentialParts, attachmentMap, fallbackScope],
  );
  const firstGroupAfterDeepResearchIndex = useMemo(() => {
    if (firstDeepResearchIndex === -1) {
      return -1;
    }

    return groupedParts.findIndex((group) => {
      const firstGroupIndex = group.type === 'single' ? group.part.idx : group.parts[0]?.idx;
      return firstGroupIndex != null && firstGroupIndex > firstDeepResearchIndex;
    });
  }, [firstDeepResearchIndex, groupedParts]);
  const shouldRenderDeepResearchPlanAfterContent =
    hasDeepResearchPlan && firstDeepResearchIndex !== -1 && firstGroupAfterDeepResearchIndex === -1;
  const renderDeepResearchPlanAtGroupBoundary = useCallback(
    (groupIndex: number) => {
      if (groupIndex !== firstGroupAfterDeepResearchIndex) {
        return null;
      }
      return renderDeepResearchPlan(`deep-research-plan-${messageId}-${firstDeepResearchIndex}`);
    },
    [firstDeepResearchIndex, firstGroupAfterDeepResearchIndex, messageId, renderDeepResearchPlan],
  );

  // Early return: no content to render AND no pending skill cards
  if (!content && !hasPendingSkills) {
    return null;
  }

  // Edit mode: render editable text parts. Interim skill cards are a
  // mid-stream concern, not relevant in edit mode.
  if (edit === true && enterEdit && setSiblingIdx) {
    return (
      <>
        {(content ?? []).map((part, idx) => {
          if (!part) {
            return null;
          }
          const isTextPart =
            part?.type === ContentTypes.TEXT ||
            typeof (part as unknown as Agents.MessageContentText)?.text === 'string';
          const isThinkPart =
            part?.type === ContentTypes.THINK ||
            typeof (part as unknown as Agents.ReasoningDeltaUpdate)?.think === 'string';
          if (!isTextPart && !isThinkPart) {
            return null;
          }

          const isToolCall = part.type === ContentTypes.TOOL_CALL || part['tool_call_ids'] != null;
          if (isToolCall) {
            return null;
          }

          return (
            <EditTextPart
              index={idx}
              part={part as Agents.MessageContentText | Agents.ReasoningDeltaUpdate}
              messageId={messageId}
              isSubmitting={isSubmitting}
              enterEdit={enterEdit}
              siblingIdx={siblingIdx ?? null}
              setSiblingIdx={setSiblingIdx}
              key={`edit-${messageId}-${idx}`}
            />
          );
        })}
      </>
    );
  }

  const lastContentIdx = (() => {
    if (!visibleContent) {
      return -1;
    }
    for (let i = visibleContent.length - 1; i >= 0; i -= 1) {
      if (visibleContent[i]) {
        return i;
      }
    }
    return -1;
  })();
  const hasVisibleContent = lastContentIdx !== -1;
  const showEmptyCursor = !hasVisibleContent && effectiveIsSubmitting;
  const showWorkRail = isWorkMode && (hasToolCalls || hasPendingSkills);
  const workStatus: WorkProcessStatus = showWorkRail
    ? resolveWorkProcessStatus({
        isSubmitting: effectiveIsSubmitting,
        hasDeliverable:
          toolActivity.deliverableCount > 0 && !toolActivity.hasUnresolvedPublishFailure,
        failedCount: toolActivity.failedCount,
        cancelledCount: toolActivity.cancelledCount,
      })
    : toolActivity.status;
  const workCopy = showWorkRail
    ? getWorkProcessCopy(
        {
          status: workStatus,
          hasCodeTool: toolActivity.hasCodeTool,
          activeHasCodeTool: toolActivity.activeHasCodeTool,
          activeFamily: toolActivity.activeFamily,
          activePhase: toolActivity.activePhase,
          artifactKind: toolActivity.artifactKind,
          hasPendingSkills,
          attachmentCount: toolActivity.deliverableCount,
        },
        localize,
      )
    : null;
  const isWorkProcessToolPart = (part: TMessageContentParts) =>
    part.type === ContentTypes.TOOL_CALL &&
    !isDeepResearchToolCall(part) &&
    !isAgentWorkflowToolCall(part);
  const workDetailCap = (() => {
    if (!showWorkRail || hideToolCalls) {
      return { visible: [] as PartWithIndex[], hiddenCount: 0 };
    }
    const parts: PartWithIndex[] = [];
    for (const group of groupedParts) {
      if (group.type === 'tool-group') {
        parts.push(...group.parts);
        continue;
      }
      if (isWorkProcessToolPart(group.part.part)) {
        parts.push(group.part);
      }
    }
    return capWorkProcessDetails(parts, showEarlierWorkSteps);
  })();
  const messageGroups = showWorkRail
    ? groupedParts.filter((group) => {
        if (group.type === 'tool-group') {
          return false;
        }
        return !isWorkProcessToolPart(group.part.part);
      })
    : groupedParts;
  const workProcessRail =
    workCopy != null ? (
      <WorkProcessRail
        title={workCopy.title}
        titleVariants={workCopy.titleVariants}
        badge={workCopy.badge}
        status={workStatus}
        isExpanded={!hideToolCalls}
        onToggle={toggleWorkProcessDetails}
        attachments={toolActivity.attachments}
        hiddenEarlierCount={workDetailCap.hiddenCount}
        onShowEarlier={
          workDetailCap.hiddenCount > 0 ? () => setShowEarlierWorkSteps(true) : undefined
        }
        sources={
          <Sources
            messageId={messageId}
            conversationId={conversationId || undefined}
            variant="work"
          />
        }
      >
        {hideToolCalls || workDetailCap.visible.length === 0
          ? null
          : workDetailCap.visible.map(({ part, idx }) =>
              renderGroupedPart(part, idx, isLast && idx === lastContentIdx),
            )}
      </WorkProcessRail>
    ) : null;
  const toolActivitySegments = (() => {
    let primary = localize('com_ui_tool_activity_ran_code');

    if (toolActivity.status === 'failed') {
      if (toolActivity.failedHasCodeTool) {
        primary = localize('com_ui_tool_activity_code_failed');
      } else {
        const key =
          toolActivity.failedCount === 1
            ? 'com_ui_tool_activity_tool_failed_var'
            : 'com_ui_tool_activity_tools_failed_var';
        primary = localize(key, { 0: toolActivity.failedCount });
      }
    } else if (toolActivity.status === 'running') {
      if (toolActivity.activeHasCodeTool) {
        primary = localize('com_ui_tool_activity_running_code');
      } else {
        const key =
          toolActivity.activeCount === 1
            ? 'com_ui_tool_activity_running_tool_var'
            : 'com_ui_tool_activity_running_tools_var';
        primary = localize(key, { 0: toolActivity.activeCount });
      }
    } else if (toolActivity.status === 'cancelled') {
      primary = localize('com_ui_cancelled');
    } else if (!toolActivity.hasCodeTool) {
      const key =
        toolActivity.count === 1
          ? 'com_ui_tool_activity_ran_tool_var'
          : 'com_ui_tool_activity_ran_tools_var';
      primary = localize(key, { 0: toolActivity.count });
    }

    if (toolActivity.attachmentCount === 0) {
      return [primary];
    }

    const createdFileKey =
      toolActivity.attachmentCount === 1
        ? 'com_ui_tool_activity_created_file_var'
        : 'com_ui_tool_activity_created_files_var';

    return [primary, localize(createdFileKey, { 0: toolActivity.attachmentCount })];
  })();
  const toolActivityLabel = toolActivitySegments.join(' · ');
  const toolCallControls =
    !showWorkRail && hasToolCalls ? (
      <div className="mb-1.5 flex w-full flex-col gap-1.5 text-xs">
        <div
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1',
            toolActivity.status === 'failed'
              ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
              : 'border-border-light bg-surface-secondary text-text-secondary',
          )}
        >
          <span className="min-w-0 truncate" aria-label={toolActivityLabel}>
            {toolActivitySegments.map((segment, index) => (
              <Fragment key={segment}>
                {index > 0 && <span className="mx-1 text-text-tertiary">·</span>}
                <span className={index === 0 ? 'font-medium text-text-primary' : ''}>
                  {segment}
                </span>
              </Fragment>
            ))}
          </span>
          <button
            type="button"
            className="shrink-0 rounded px-1.5 py-0.5 text-text-primary transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
            onClick={hideToolCalls ? showToolCallDetails : hideAllToolCalls}
          >
            {localize(hideToolCalls ? 'com_ui_view_details' : 'com_ui_hide_details')}
          </button>
        </div>
        {hideToolCalls && toolActivity.attachmentCount > 0 && (
          <AttachmentGroup attachments={toolActivity.attachments} />
        )}
      </div>
    ) : null;

  // Parallel content: use dedicated renderer with columns (TMessageContentParts includes ContentMetadata)
  const hasParallelContent = (visibleContent ?? []).some((part) => part?.groupId != null);
  if (hasParallelContent) {
    return (
      <>
        {!showWorkRail && renderPendingSkills()}
        <ParallelContentRenderer
          content={visibleContent ?? []}
          messageId={messageId}
          conversationId={conversationId}
          attachments={attachments}
          searchResults={searchResults}
          isSubmitting={effectiveIsSubmitting}
          renderHeader={workProcessRail ?? toolCallControls}
          renderPart={renderPart}
        />
      </>
    );
  }

  // Sequential content: render parts in order (90% of cases)
  return (
    <MessageContext.Provider
      value={{
        messageId,
        isExpanded: true,
        conversationId,
        isSubmitting: effectiveIsSubmitting,
        isLatestMessage,
        sourceAnalysisCitationsEnabled,
        sourceAnalysisEvidence: sourceAnalysisCitationData.evidence,
        sourceAnalysisSources: sourceAnalysisCitationsEnabled
          ? sourceAnalysisCitationData.sources
          : [],
      }}
    >
      <SearchContext.Provider value={{ searchResults }}>
        <MemoryArtifacts attachments={attachments} />
        {!showWorkRail && (
          <Sources
            messageId={messageId}
            conversationId={conversationId || undefined}
            tourAnchor={
              researchResultsTourId === 'deep-research-results'
                ? 'deep-research-result-sources'
                : undefined
            }
          />
        )}
        {!showWorkRail && renderPendingSkills()}
        {workProcessRail}
        {toolCallControls}
        {calendarView && <M365CalendarResult view={calendarView} />}
        {shouldRenderDeepResearchPlanBeforeContent &&
          renderDeepResearchPlan(`deep-research-plan-${messageId}`)}
        {showEmptyCursor && !showWorkRail && (
          <Container>
            <EmptyText />
          </Container>
        )}
        {messageGroups.map((group, groupIndex) => {
          const deepResearchPlan = renderDeepResearchPlanAtGroupBoundary(groupIndex);
          const renderedGroup =
            group.type === 'single' ? (
              renderPart(group.part.part, group.part.idx, group.part.idx === lastContentIdx)
            ) : (
              <ToolCallGroup
                key={`tool-group-${group.groupId}`}
                parts={group.parts}
                isSubmitting={effectiveIsSubmitting}
                isLast={group.parts.some((p) => p.idx === lastContentIdx)}
                renderPart={renderGroupedPart}
                lastContentIdx={lastContentIdx}
                groupAttachments={group.groupAttachments}
                toolCallsExpanded={expandToolCalls}
                toolCallsExpandVersion={expandToolCallsVersion}
                initialExpansionState={toolGroupExpansionRef.current.get(group.groupId)}
                onExpansionChange={(state) => handleGroupExpansionChange(group.groupId, state)}
              />
            );

          return (
            <Fragment
              key={
                group.type === 'single'
                  ? `content-group-${messageId}-${groupIndex}`
                  : `content-group-${group.groupId}`
              }
            >
              {deepResearchPlan}
              {renderedGroup}
            </Fragment>
          );
        })}
        {shouldRenderDeepResearchPlanAfterContent &&
          renderDeepResearchPlan(`deep-research-plan-${messageId}-${firstDeepResearchIndex}`)}
      </SearchContext.Provider>
    </MessageContext.Provider>
  );
});

export default ContentParts;
