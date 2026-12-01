import { Fragment, memo, useMemo, useCallback, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { ContentTypes } from 'librechat-data-provider';
import type {
  TMessageContentParts,
  SearchResultData,
  TAttachment,
  TMessage,
  Agents,
} from 'librechat-data-provider';
import { ParallelContentRenderer, type PartWithIndex } from './ParallelContent';
import { mapAttachments, groupSequentialToolCalls } from '~/utils';
import { MessageContext, SearchContext, useMessageContext } from '~/Providers';
import { useLocalize } from '~/hooks';
import DeepResearchPlan from './DeepResearchPlan';
import {
  getSourceAnalysisCitationData,
  hasSourceAnalysisCitationSignal,
} from './SourceAnalysisCitation';
import type { DeepResearchMetadata, DeepResearchToolCallPart } from './DeepResearchPlan';
import { EditTextPart, EmptyText } from './Parts';
import PendingSkillCall from './Parts/PendingSkillCall';
import MemoryArtifacts from './MemoryArtifacts';
import Sources from '~/components/Web/Sources';
import ToolCallGroup from './ToolCallGroup';
import Container from './Container';
import Part from './Part';
import store from '~/store';

const getToolCallId = (part: TMessageContentParts): string =>
  (part?.[ContentTypes.TOOL_CALL] as Agents.ToolCall | undefined)?.id ?? '';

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
  metadata,
  isCreatedByUser,
  isLatestMessage,
}: ContentPartsProps) {
  const localize = useLocalize();
  const attachmentMap = useMemo(() => mapAttachments(attachments ?? []), [attachments]);
  const effectiveIsSubmitting = isLatestMessage ? isSubmitting : false;
  const hideToolCallsByDefault = useRecoilValue(store.hideToolCalls);
  const expandToolCallsByDefault = useRecoilValue(store.expandToolCalls);
  const [hideToolCalls, setHideToolCalls] = useState<boolean>(() => hideToolCallsByDefault);
  const [expandToolCalls, setExpandToolCalls] = useState<boolean>(() => expandToolCallsByDefault);
  const [expandToolCallsVersion, setExpandToolCallsVersion] = useState(0);
  const isDeepResearchToolCall = useCallback((part: TMessageContentParts | undefined) => {
    if (part?.type !== ContentTypes.TOOL_CALL) {
      return false;
    }

    const toolCall = part[ContentTypes.TOOL_CALL] as Agents.ToolCall | undefined;
    return typeof toolCall?.name === 'string' && toolCall.name.startsWith('deep_research_');
  }, []);
  const shouldHidePart = useCallback(
    (part: TMessageContentParts | undefined) =>
      hideToolCalls && part?.type === ContentTypes.TOOL_CALL && !isDeepResearchToolCall(part),
    [hideToolCalls, isDeepResearchToolCall],
  );
  const visibleContent = useMemo(() => {
    if (!content) {
      return content;
    }
    if (!hideToolCalls) {
      return content;
    }
    return content.map((part) => (shouldHidePart(part) ? undefined : part));
  }, [content, hideToolCalls, shouldHidePart]);
  const toolCallCount = useMemo(
    () =>
      (content ?? []).filter(
        (part) => part?.type === ContentTypes.TOOL_CALL && !isDeepResearchToolCall(part),
      ).length,
    [content, isDeepResearchToolCall],
  );
  const hasToolCalls = toolCallCount > 0;
  const deepResearchParts = useMemo(
    () => (visibleContent ?? []).filter(isDeepResearchToolCall) as DeepResearchToolCallPart[],
    [isDeepResearchToolCall, visibleContent],
  );
  const firstDeepResearchIndex = useMemo(
    () => (visibleContent ?? []).findIndex(isDeepResearchToolCall),
    [isDeepResearchToolCall, visibleContent],
  );
  const deepResearchMetadata = useMemo(() => {
    const value = metadata?.deepResearch;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return undefined;
    }
    return value as DeepResearchMetadata;
  }, [metadata]);
  const sourceAnalysisCitationData = useMemo(
    () => getSourceAnalysisCitationData(metadata),
    [metadata],
  );
  const sourceAnalysisCitationsEnabled = useMemo(
    () =>
      sourceAnalysisCitationData.enabled || deepResearchParts.some(hasSourceAnalysisCitationSignal),
    [deepResearchParts, sourceAnalysisCitationData.enabled],
  );
  const hasDeepResearchPlan =
    deepResearchParts.length > 0 || (deepResearchMetadata?.steps?.length ?? 0) > 0;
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
      />
    ),
    [conversationId, deepResearchMetadata, deepResearchParts, effectiveIsSubmitting, messageId],
  );
  const setAllExpanded = useCallback((expanded: boolean) => {
    setExpandToolCalls(expanded);
    setExpandToolCallsVersion((prev) => prev + 1);
  }, []);
  const showAllToolCalls = useCallback(() => {
    setHideToolCalls(false);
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
          hideAttachments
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
        const groupAttachments = group.parts.flatMap(
          ({ part }) => attachmentMap[getToolCallId(part)] ?? [],
        );
        return { ...group, groupAttachments };
      }),
    [sequentialParts, attachmentMap, isDeepResearchToolCall],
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
  const toolCallControls = hasToolCalls ? (
    <div className="mb-1.5 flex w-full flex-wrap items-center gap-1.5 text-xs">
      {hideToolCalls ? (
        <div className="flex w-full items-center justify-between rounded-md border border-border-light bg-surface-secondary px-2 py-1 text-text-secondary">
          <span>{localize('com_ui_tool_calls_hidden_var', { 0: toolCallCount })}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="rounded px-1.5 py-0.5 text-text-primary transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
              onClick={showAllToolCalls}
            >
              {localize('com_ui_show_all')}
            </button>
            <button
              type="button"
              className="rounded px-1.5 py-0.5 text-text-primary transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
              onClick={() => {
                showAllToolCalls();
                setAllExpanded(true);
              }}
            >
              {localize('com_ui_expand')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <span className="rounded-md border border-border-light bg-surface-secondary px-2 py-0.5 font-medium text-text-primary">
            {localize('com_ui_tool_calls_var', { 0: toolCallCount })}
          </span>
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-text-secondary transition-colors duration-150 hover:bg-surface-hover-alt hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
            onClick={() => setHideToolCalls(true)}
          >
            {localize('com_ui_hide_tool_calls')}
          </button>
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-text-secondary transition-colors duration-150 hover:bg-surface-hover-alt hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
            onClick={() => setAllExpanded(!expandToolCalls)}
          >
            {localize(expandToolCalls ? 'com_ui_collapse' : 'com_ui_expand')}
          </button>
        </>
      )}
    </div>
  ) : null;

  // Parallel content: use dedicated renderer with columns (TMessageContentParts includes ContentMetadata)
  const hasParallelContent = (visibleContent ?? []).some((part) => part?.groupId != null);
  if (hasParallelContent) {
    return (
      <>
        {renderPendingSkills()}
        <ParallelContentRenderer
          content={visibleContent ?? []}
          messageId={messageId}
          conversationId={conversationId}
          attachments={attachments}
          searchResults={searchResults}
          isSubmitting={effectiveIsSubmitting}
          renderHeader={toolCallControls}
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
        <Sources messageId={messageId} conversationId={conversationId || undefined} />
        {renderPendingSkills()}
        {toolCallControls}
        {shouldRenderDeepResearchPlanBeforeContent &&
          renderDeepResearchPlan(`deep-research-plan-${messageId}`)}
        {showEmptyCursor && (
          <Container>
            <EmptyText />
          </Container>
        )}
        {groupedParts.map((group, groupIndex) => {
          const deepResearchPlan = renderDeepResearchPlanAtGroupBoundary(groupIndex);
          const renderedGroup =
            group.type === 'single' ? (
              renderPart(group.part.part, group.part.idx, group.part.idx === lastContentIdx)
            ) : (
              <ToolCallGroup
                key={`tool-group-${group.parts[0].idx}`}
                parts={group.parts}
                isSubmitting={effectiveIsSubmitting}
                isLast={group.parts.some((p) => p.idx === lastContentIdx)}
                renderPart={renderGroupedPart}
                lastContentIdx={lastContentIdx}
                groupAttachments={group.groupAttachments}
                toolCallsExpanded={expandToolCalls}
                toolCallsExpandVersion={expandToolCallsVersion}
              />
            );

          return (
            <Fragment key={`content-group-${messageId}-${groupIndex}`}>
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
