import { useEffect, useState, useRef, useCallback } from 'react';
import { v4 } from 'uuid';
import { SSE } from 'sse.js';
import { useSetRecoilState } from 'recoil';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  request,
  Constants,
  QueryKeys,
  ErrorTypes,
  apiBaseUrl,
  UsageEvents,
  StepEvents,
  createPayload,
  removeNullishValues,
  GUARDRAIL_REVIEW_EVENT,
  GUARDRAIL_PREPARATION_EVENT,
} from 'librechat-data-provider';
import type {
  TMessage,
  TPayload,
  TSubmission,
  TConversation,
  EventSubmission,
} from 'librechat-data-provider';
import type { EventHandlerParams } from './useEventHandlers';
import type { ActiveJobsResponse } from '~/data-provider';
import {
  setGuardrailPreparation,
  clearGuardrailPreparation,
  setGuardrailPreparationNewStream,
} from '~/store/guardrailPreparation';
import {
  parseGuardrailReview,
  keepGuardrailApprovals,
  mergeGuardrailApproval,
} from '~/utils/guardrailReview';
import { useGetStartupConfig, useGetUserBalance, queueTitleGeneration } from '~/data-provider';
import { clearAllDrafts, removeConvoFromAllQueries, upsertConvoInAllQueries } from '~/utils';
import useEventHandlers, { buildCreatedInitialResponse } from './useEventHandlers';
import { streamStatusQueryKey } from '~/data-provider/SSE/queries';
import { useLiveAnnouncer } from '~/Providers/AnnouncerContext';
import { useAuthContext } from '~/hooks/AuthContext';
import useLocalize from '~/hooks/useLocalize';
import useUsageHandler from './useUsageHandler';
import store from '~/store';

type StartErrorSummary = {
  status?: number;
  code?: string;
  errorId?: string;
};

/**
 * Harmless fields for the console. Never the request, response body or config, which can hold
 * user content or local development match diagnostics.
 */
function summarizeStartError(error: unknown): StartErrorSummary {
  if (error == null || typeof error !== 'object') {
    return {};
  }
  const { code, response } = error as {
    code?: unknown;
    response?: { status?: unknown; data?: unknown };
  };
  const data = response?.data;
  const body =
    data != null && typeof data === 'object'
      ? (data as { code?: unknown; guardrail?: { errorId?: unknown } })
      : undefined;
  const summary: StartErrorSummary = {};
  if (typeof response?.status === 'number') {
    summary.status = response.status;
  }
  const errorCode = typeof body?.code === 'string' ? body.code : code;
  if (typeof errorCode === 'string') {
    summary.code = errorCode.slice(0, 64);
  }
  const errorId = body?.guardrail?.errorId;
  if (typeof errorId === 'string') {
    summary.errorId = errorId.slice(0, 64);
  }
  return summary;
}

type ChatHelpers = Pick<
  EventHandlerParams,
  'setMessages' | 'getMessages' | 'setConversation' | 'setIsSubmitting' | 'newConversation'
>;

type GenerationStart = {
  streamId: string;
  conversationId: string;
};

export type ResumableSSEOptions = {
  embedded?: boolean;
  onConversationStarted?: (conversationId: string) => void;
};

const MAX_RETRIES = 5;

/**
 * Heuristic to detect a raw HTML error body (e.g. a 404/5xx page served by the
 * proxy/ingress in front of the app when an SSE connection is reaped or the
 * generation job no longer exists). Such bodies must never be rendered verbatim
 * inside a chat answer.
 */
const isHtmlErrorBody = (data: unknown): boolean => {
  if (typeof data !== 'string') {
    return false;
  }
  const trimmed = data.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<');
};

/**
 * Serialized typed error the renderer (`Error.tsx`) maps to the localized
 * "The response stream has expired or already completed." copy.
 */
const streamExpiredErrorText = JSON.stringify({ type: ErrorTypes.STREAM_EXPIRED });

/**
 * Serialized typed error the renderer maps to the localized "This response
 * could not be saved to the conversation." copy. Used when the stream completed
 * but the client failed to finalize it, so the rail must not read as a
 * successful, complete answer. Client-side only, hence a literal rather than an
 * `ErrorTypes` member — the key is registered in
 * `client/src/components/Messages/Content/Error.tsx`.
 */
const streamFinalizeFailedErrorText = JSON.stringify({ type: 'stream_finalize_failed' });

const getToolCallName = (toolCall: unknown) =>
  toolCall != null && typeof toolCall === 'object' && 'name' in toolCall
    ? toolCall.name
    : undefined;

const isOAuthToolCallName = (name: unknown) =>
  typeof name === 'string' && name.startsWith(`oauth${Constants.mcp_delimiter}`);

const hasOAuthToolCall = (toolCalls: unknown) =>
  Array.isArray(toolCalls) &&
  toolCalls.some((toolCall) => isOAuthToolCallName(getToolCallName(toolCall)));

const isOAuthStepEvent = (data: unknown) => {
  if (data == null || typeof data !== 'object' || !('event' in data)) {
    return false;
  }

  const event = data.event;
  const payload = 'data' in data ? data.data : undefined;
  if (payload == null || typeof payload !== 'object') {
    return false;
  }

  if (event === StepEvents.ON_RUN_STEP) {
    const stepDetails = 'stepDetails' in payload ? payload.stepDetails : undefined;
    return (
      stepDetails != null &&
      typeof stepDetails === 'object' &&
      'tool_calls' in stepDetails &&
      hasOAuthToolCall(stepDetails.tool_calls)
    );
  }

  if (event === StepEvents.ON_RUN_STEP_DELTA) {
    const delta = 'delta' in payload ? payload.delta : undefined;
    if (delta == null || typeof delta !== 'object') {
      return false;
    }
    return (
      ('auth' in delta && delta.auth != null) ||
      ('tool_calls' in delta && hasOAuthToolCall(delta.tool_calls))
    );
  }

  if (event === StepEvents.ON_RUN_STEP_COMPLETED) {
    const result = 'result' in payload ? payload.result : undefined;
    if (result == null || typeof result !== 'object' || !('tool_call' in result)) {
      return false;
    }
    return isOAuthToolCallName(getToolCallName(result.tool_call));
  }

  return false;
};

const hasConcreteConversationId = (conversationId?: string | null) =>
  !!conversationId &&
  conversationId !== Constants.NEW_CONVO &&
  conversationId !== Constants.PENDING_CONVO;

const isInitialNewConversation = (submission: TSubmission) => {
  const conversationId = submission.conversation?.conversationId;
  const parentMessageId = submission.userMessage?.parentMessageId;
  return (
    (parentMessageId == null || parentMessageId === Constants.NO_PARENT) &&
    !hasConcreteConversationId(conversationId)
  );
};

const shouldHydrateMessage = (message: TMessage) =>
  !hasConcreteConversationId(message.conversationId);

const hydrateMessageConversationId = (message: TMessage, conversationId: string): TMessage =>
  shouldHydrateMessage(message) ? { ...message, conversationId } : message;

const getOptimisticMessages = (
  submission: TSubmission,
  conversationId: string,
  messages?: TMessage[],
): TMessage[] => {
  const sourceMessages =
    messages && messages.length > 0
      ? messages
      : [submission.userMessage, submission.initialResponse].filter(
          (message): message is TMessage => message != null,
        );

  return sourceMessages.map((message) => hydrateMessageConversationId(message, conversationId));
};

const buildOptimisticConversation = (
  submission: TSubmission,
  conversationId: string,
): TConversation => {
  const now = new Date().toISOString();
  const messageIds = [
    submission.userMessage?.messageId,
    submission.initialResponse?.messageId,
  ].filter((messageId): messageId is string => typeof messageId === 'string' && messageId !== '');

  return {
    ...submission.conversation,
    conversationId,
    endpoint: submission.conversation.endpoint ?? null,
    title: submission.conversation.title ?? 'New Chat',
    messages: messageIds.length > 0 ? messageIds : submission.conversation.messages,
    createdAt: submission.conversation.createdAt ?? now,
    updatedAt: now,
  } as TConversation;
};

const hydrateSubmissionMessages = (
  submission: TSubmission,
  conversationId: string,
): TSubmission => ({
  ...submission,
  conversation: {
    ...submission.conversation,
    conversationId,
  },
  userMessage: hydrateMessageConversationId(submission.userMessage, conversationId),
  initialResponse: submission.initialResponse
    ? hydrateMessageConversationId(submission.initialResponse, conversationId)
    : submission.initialResponse,
});

/**
 * Hook for resumable SSE streams.
 * Separates generation start (POST) from stream subscription (GET EventSource).
 * Supports auto-reconnection with exponential backoff.
 *
 * Key behavior:
 * - Navigation away does NOT abort the generation (just closes SSE)
 * - Only explicit abort (via stop button → backend abort endpoint) stops generation
 * - Backend emits `done` event with `aborted: true` on abort, handled via finalHandler
 */
export default function useResumableSSE(
  submission: TSubmission | null,
  chatHelpers: ChatHelpers,
  isAddedRequest = false,
  runIndex = 0,
  options: ResumableSSEOptions = {},
) {
  const { embedded = false, onConversationStarted } = options;
  const logDebug = (...args: unknown[]) => {
    if (import.meta.env.DEV) {
      console.log(...args);
    }
  };

  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const setActiveRunId = useSetRecoilState(store.activeRunFamily(runIndex));

  /**
   * The live router location, read through a ref so the SSE callbacks below can
   * consult it without being re-created (and therefore without re-subscribing)
   * on every navigation.
   */
  const locationRef = useRef(location);
  locationRef.current = location;
  /** Conversation id this hook instance has already promoted `/c/new` to. */
  const promotedConversationIdRef = useRef<string | null>(null);
  /** History key of the `/c/new` entry the current submission was composed on. */
  const composerLocationKeyRef = useRef<string | null>(null);

  /**
   * Promote `/c/new` to `/c/<conversationId>` for the first turn of a brand-new
   * conversation.
   *
   * This must be a real router navigation, not `window.history.replaceState`:
   * React Router never observes a bare `replaceState`, so `useParams()` and
   * `useLocation()` stay on `new` for the whole first turn. That desync is what
   * kept `ChatView` reading the `['messages', 'new']` cache, kept
   * `useResumeOnLoad` from being able to recover a dropped first-turn stream,
   * and made the second message parent itself to the first *user* message
   * (orphaning the persisted first reply onto a hidden sibling branch).
   *
   * The navigation cannot kill the live stream: `/c/:conversationId?` is a
   * single route whose element is preserved across a param-only change, no
   * component in the chat tree is keyed on the conversation id, and the effect
   * that owns the `SSE` instance depends on `[submission]` alone.
   * `promotedFromNewConversation` in the router state tells `ChatRoute` to adopt
   * the promoted route instead of re-initializing it (a re-initialization would
   * call `newConversation()`, which clears the submission and would tear the
   * stream down).
   */
  const promoteNewConversationUrl = useCallback(
    (conversationId: string) => {
      if (!hasConcreteConversationId(conversationId)) {
        return;
      }
      if (promotedConversationIdRef.current === conversationId) {
        return;
      }
      const currentLocation = locationRef.current;
      if (currentLocation.pathname !== `/c/${Constants.NEW_CONVO}`) {
        return;
      }
      /**
       * "New chat" navigates to a *fresh* `/c/new` entry, so the pathname alone
       * cannot tell the original composer apart from a chat the user has since
       * abandoned. The history key can: promoting onto someone else's `/c/new`
       * would drag them into a conversation they walked away from.
       */
      const composerLocationKey = composerLocationKeyRef.current;
      if (composerLocationKey != null && currentLocation.key !== composerLocationKey) {
        logDebug('[ResumableSSE] Skipping URL promotion - the route was replaced', {
          conversationId,
          composerLocationKey,
          currentLocationKey: currentLocation.key,
        });
        return;
      }
      promotedConversationIdRef.current = conversationId;
      navigate(`/c/${conversationId}`, {
        replace: true,
        state: {
          ...(typeof currentLocation.state === 'object' && currentLocation.state !== null
            ? currentLocation.state
            : {}),
          promotedFromNewConversation: true,
        },
      });
    },
    [navigate],
  );

  const { token, isAuthenticated } = useAuthContext();
  const localize = useLocalize();
  const { announcePolite } = useLiveAnnouncer();
  const { setMessages, getMessages, setConversation, setIsSubmitting, newConversation } =
    chatHelpers;

  /**
   * Optimistically add a job ID to the active jobs cache.
   * Called when generation starts.
   */
  const addActiveJob = useCallback(
    (jobId: string) => {
      if (embedded) {
        return;
      }
      queryClient.setQueryData<ActiveJobsResponse>([QueryKeys.activeJobs], (old) => ({
        activeJobIds: [...new Set([...(old?.activeJobIds ?? []), jobId])],
      }));
    },
    [embedded, queryClient],
  );

  /**
   * Optimistically remove a job ID from the active jobs cache.
   * Called when generation completes, aborts, or errors.
   */
  const removeActiveJob = useCallback(
    (jobId: string) => {
      if (embedded) {
        return;
      }
      queryClient.setQueryData<ActiveJobsResponse>([QueryKeys.activeJobs], (old) => ({
        activeJobIds: (old?.activeJobIds ?? []).filter((id) => id !== jobId),
      }));
    },
    [embedded, queryClient],
  );

  const addOptimisticConversation = useCallback(
    (conversationId: string, currentSubmission: TSubmission): TSubmission => {
      if (!isInitialNewConversation(currentSubmission)) {
        return currentSubmission;
      }
      if (embedded) {
        return hydrateSubmissionMessages(currentSubmission, conversationId);
      }

      const optimisticConversation = buildOptimisticConversation(currentSubmission, conversationId);
      const optimisticMessages = getOptimisticMessages(
        currentSubmission,
        conversationId,
        getMessages(),
      );

      queryClient.setQueryData<TConversation>(
        [QueryKeys.conversation, conversationId],
        (current) => current ?? optimisticConversation,
      );
      queryClient.setQueryData<TMessage[]>(
        [QueryKeys.messages, conversationId],
        optimisticMessages,
      );
      queryClient.setQueryData<TMessage[]>(
        [QueryKeys.messages, Constants.NEW_CONVO],
        optimisticMessages,
      );
      upsertConvoInAllQueries(queryClient, optimisticConversation);

      return hydrateSubmissionMessages(currentSubmission, conversationId);
    },
    [embedded, getMessages, queryClient],
  );
  const [_completed, setCompleted] = useState(new Set());
  const [streamId, setStreamId] = useState<string | null>(null);
  const setAbortScroll = useSetRecoilState(store.abortScrollFamily(runIndex));
  const setShowStopButton = useSetRecoilState(store.showStopButtonByIndex(runIndex));

  const sseRef = useRef<SSE | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const submissionRef = useRef<TSubmission | null>(null);
  const optimisticStreamIdsRef = useRef(new Set<string>());
  const createdStreamIdsRef = useRef(new Set<string>());

  const {
    stepHandler,
    finalHandler,
    errorHandler,
    clearStepMaps,
    messageHandler,
    contentHandler,
    createdHandler,
    syncStepMessage,
    attachmentHandler,
    resetContentHandler,
  } = useEventHandlers({
    setMessages,
    getMessages,
    setCompleted,
    isAddedRequest,
    embedded,
    setConversation,
    setIsSubmitting,
    newConversation,
    setShowStopButton,
  });

  const { data: startupConfig } = useGetStartupConfig();
  const balanceQuery = useGetUserBalance({
    enabled: !!isAuthenticated && startupConfig?.balance?.enabled,
  });
  const {
    contextHandler,
    usageHandler,
    tapStream,
    tapContent,
    finalizeUsage,
    resetLive,
    backfillUsage,
  } = useUsageHandler();

  /**
   * Subscribe to stream via SSE library (supports custom headers)
   * Follows same auth pattern as useSSE
   * @param isResume - If true, adds ?resume=true to trigger sync event from server
   */
  const subscribeToStream = useCallback(
    (currentStreamId: string, currentSubmission: TSubmission, isResume = false) => {
      let { userMessage } = currentSubmission;
      let textIndex: number | null = null;
      const preCreatedStepEvents: Array<Parameters<typeof stepHandler>[0]> = [];
      const replayPreCreatedStepEvents = () => {
        if (preCreatedStepEvents.length === 0) {
          return;
        }

        const eventSubmission = { ...currentSubmission, userMessage } as EventSubmission;
        for (const event of preCreatedStepEvents.splice(0)) {
          stepHandler(event, eventSubmission);
        }
      };

      /**
       * AI review of a flagged hit, live or restored on resume. A live outcome ends its progress;
       * a restored one does not, since the resume snapshot carries the current progress. An
       * approval lets the request continue: its cumulative count is merged into the user's message
       * (the server persists the same value) and announced only when it rises above what this
       * request already recorded. The baseline is the stream's own user message, which survives
       * reconnects through `submissionRef`, so a replay that re-seeds the shown message restores
       * the caption without announcing again. A blocking outcome arrives with the error.
       */
      const applyGuardrailReview = (payload: unknown, live = true) => {
        if (live) {
          clearGuardrailPreparation(currentStreamId, false);
        }
        const review = parseGuardrailReview(payload);
        if (review?.decision !== 'approved' || userMessage?.messageId == null) {
          return;
        }
        const count = review.count ?? 1;
        const approvedMessageId = userMessage.messageId;
        const messages = getMessages() ?? [];
        const index = messages.findIndex((m) => m.messageId === approvedMessageId);
        const shown = index >= 0 ? messages[index] : undefined;
        const merged = mergeGuardrailApproval(userMessage, count);
        const mergedShown = shown != null ? mergeGuardrailApproval(shown, count) : undefined;
        const risen = merged !== userMessage;
        if (risen) {
          userMessage = merged;
          currentSubmission = { ...currentSubmission, userMessage };
          submissionRef.current = currentSubmission;
        }
        if (mergedShown == null || mergedShown === shown) {
          return;
        }
        const updated = [...messages];
        updated[index] = mergedShown;
        setMessages(updated);
        if (!risen) {
          return;
        }
        announcePolite({
          message: localize('com_a11y_guardrail_review_approved'),
          isStatus: true,
        });
      };

      const baseUrl = `${apiBaseUrl()}/api/agents/chat/stream/${encodeURIComponent(currentStreamId)}`;
      const url = isResume ? `${baseUrl}?resume=true` : baseUrl;
      logDebug('[ResumableSSE] Subscribing to stream:', url, { isResume });

      // An earlier request's progress in this conversation never appears in this one's response;
      // other conversations' streams keep theirs. A new conversation keeps its stream link.
      clearGuardrailPreparation(currentStreamId, false);
      const sse = new SSE(url, {
        headers: { Authorization: `Bearer ${token}` },
        method: 'GET',
      });
      sseRef.current = sse;

      sse.addEventListener('open', () => {
        logDebug('[ResumableSSE] Stream connected');
        setAbortScroll(false);
        // Restore UI state on successful connection (including reconnection)
        setIsSubmitting(true);
        setShowStopButton(true);
        reconnectAttemptRef.current = 0;
      });

      sse.addEventListener('message', (e: MessageEvent) => {
        if (typeof e.data !== 'string' || e.data.trim().length === 0) {
          return;
        }
        try {
          const data = JSON.parse(e.data);

          if (data.final != null) {
            clearGuardrailPreparation(currentStreamId);
            logDebug('[ResumableSSE] Received FINAL event', {
              aborted: data.aborted,
              conversationId: data.conversation?.conversationId,
              hasResponseMessage: !!data.responseMessage,
            });
            if (!embedded) {
              clearAllDrafts(currentSubmission.conversation?.conversationId);
              if (optimisticStreamIdsRef.current.has(currentStreamId)) {
                clearAllDrafts(Constants.NEW_CONVO);
              }
            }
            // Approvals shown live stay on the request if the server copy reports fewer.
            if (data.requestMessage != null) {
              data.requestMessage = keepGuardrailApprovals(data.requestMessage, userMessage);
            }
            let finalized = false;
            try {
              finalHandler(data, currentSubmission as EventSubmission);
              finalized = true;
            } catch (error) {
              console.error('[ResumableSSE] Error in finalHandler:', error);
              /**
               * Finalizing failed, so the message the user is looking at is not
               * the persisted answer. Route it through `errorHandler` rather
               * than swallowing it, otherwise the rail settles as if the turn
               * completed successfully.
               */
              const initialResponse = currentSubmission.initialResponse as TMessage | undefined;
              const finalizeFailure: Partial<TMessage> = {
                messageId: initialResponse?.messageId ?? `${userMessage.messageId}_`,
                conversationId:
                  data.conversation?.conversationId ??
                  userMessage.conversationId ??
                  currentSubmission.conversation?.conversationId ??
                  '',
                parentMessageId: userMessage.messageId,
                isCreatedByUser: false,
                sender: initialResponse?.sender,
                text: streamFinalizeFailedErrorText,
              };
              errorHandler({
                data: finalizeFailure,
                submission: { ...currentSubmission, userMessage } as EventSubmission,
              });
              setIsSubmitting(false);
              setShowStopButton(false);
            }

            if (finalized) {
              /**
               * Usage accounting is a side channel: it must never be able to
               * replace a finalized, server-persisted answer with an error
               * message (`errorHandler` rebuilds the thread from
               * `submission.messages`, which is empty on a first turn).
               */
              try {
                finalizeUsage(data, { ...currentSubmission, userMessage });
              } catch (error) {
                console.error('[ResumableSSE] Error in finalizeUsage:', error);
              }
            }
            // Clear handler maps on stream completion to prevent memory leaks
            clearStepMaps();
            // Optimistically remove from active jobs
            removeActiveJob(currentStreamId);
            !embedded && (startupConfig?.balance?.enabled ?? false) && balanceQuery.refetch();
            sse.close();
            setStreamId(null);
            optimisticStreamIdsRef.current.delete(currentStreamId);
            createdStreamIdsRef.current.delete(currentStreamId);
            return;
          }

          if (data.created != null) {
            logDebug('[ResumableSSE] Received CREATED event', {
              messageId: data.message?.messageId,
              conversationId: data.message?.conversationId,
            });
            createdStreamIdsRef.current.add(currentStreamId);
            if (!embedded) {
              setActiveRunId(v4());
            }
            userMessage = {
              ...userMessage,
              ...data.message,
              overrideParentMessageId: userMessage.overrideParentMessageId,
            };
            const createdInitialResponse = buildCreatedInitialResponse({
              initialResponse: currentSubmission.initialResponse as TMessage,
              userMessage,
              isRegenerate: currentSubmission.isRegenerate,
            });
            currentSubmission = {
              ...currentSubmission,
              userMessage,
              initialResponse: createdInitialResponse,
            };
            submissionRef.current = currentSubmission;
            createdHandler(data, currentSubmission as EventSubmission);
            replayPreCreatedStepEvents();
            const createdConversationId =
              data.conversationId ??
              data.conversation?.conversationId ??
              data.message?.conversationId ??
              currentStreamId;
            if (optimisticStreamIdsRef.current.has(currentStreamId)) {
              promoteNewConversationUrl(createdConversationId);
            }
            return;
          }

          // Safety preparation of a large context: phases and counts, shown while pending.
          if (data.event === GUARDRAIL_PREPARATION_EVENT) {
            setGuardrailPreparation(currentStreamId, data.data);
            return;
          }

          if (data.event === GUARDRAIL_REVIEW_EVENT) {
            applyGuardrailReview(data.data);
            return;
          }

          if (data.event === 'attachment' && data.data) {
            attachmentHandler({
              data: data.data,
              submission: currentSubmission as EventSubmission,
            });
            return;
          }

          if (data.event === UsageEvents.ON_CONTEXT_USAGE) {
            contextHandler(data.data, { ...currentSubmission, userMessage });
            return;
          }

          if (data.event === UsageEvents.ON_TOKEN_USAGE) {
            usageHandler(data.data, { ...currentSubmission, userMessage });
            return;
          }

          if (data.event != null) {
            const eventSubmission = {
              ...currentSubmission,
              userMessage,
            } as EventSubmission;
            if (
              data.event === StepEvents.ON_MESSAGE_DELTA ||
              data.event === StepEvents.ON_REASONING_DELTA
            ) {
              tapStream(data.data, eventSubmission);
            }
            if (!isResume && !createdStreamIdsRef.current.has(currentStreamId)) {
              preCreatedStepEvents.push(data);
              if (isOAuthStepEvent(data)) {
                stepHandler(data, eventSubmission);
              }
              return;
            }
            stepHandler(data, eventSubmission);
            return;
          }

          if (data.sync != null) {
            logDebug('[ResumableSSE] SYNC received', {
              runSteps: data.resumeState?.runSteps?.length ?? 0,
              pendingEvents: data.pendingEvents?.length ?? 0,
            });
            const syncSubmission = {
              ...currentSubmission,
              userMessage,
            } as EventSubmission;

            if (!embedded) {
              setActiveRunId(v4());
            }

            if (data.resumeState?.contextUsage != null) {
              contextHandler(data.resumeState.contextUsage, syncSubmission);
            }
            // Approvals so far (cumulative, merged with max). Applied before preparation is
            // restored, since a review outcome ends any review progress.
            if (data.resumeState?.guardrailReview != null) {
              applyGuardrailReview(data.resumeState.guardrailReview, false);
            }
            // A resumed request still being safety-checked shows where its preparation stands.
            if (data.resumeState?.guardrailPreparation != null) {
              setGuardrailPreparation(currentStreamId, data.resumeState.guardrailPreparation);
            }
            if (data.resumeState?.collectedUsage?.length > 0) {
              backfillUsage(data.resumeState.collectedUsage, syncSubmission);
            }

            if (data.resumeState?.runSteps) {
              for (const runStep of data.resumeState.runSteps) {
                stepHandler({ event: StepEvents.ON_RUN_STEP, data: runStep }, syncSubmission);
              }
            }

            if (data.resumeState?.aggregatedContent && userMessage?.messageId) {
              const messages = getMessages() ?? [];
              const userMsgId = userMessage.messageId;
              const serverResponseId = data.resumeState.responseMessageId;

              let responseIdx = -1;
              if (serverResponseId) {
                responseIdx = messages.findIndex((m) => m.messageId === serverResponseId);
              }
              if (responseIdx < 0) {
                responseIdx = messages.findIndex(
                  (m) =>
                    !m.isCreatedByUser &&
                    (m.messageId === `${userMsgId}_` || m.parentMessageId === userMsgId),
                );
              }

              logDebug('[ResumableSSE] SYNC update', {
                userMsgId,
                serverResponseId,
                responseIdx,
                foundMessageId: responseIdx >= 0 ? messages[responseIdx]?.messageId : null,
                messagesCount: messages.length,
                aggregatedContentLength: data.resumeState.aggregatedContent?.length,
              });

              if (responseIdx >= 0) {
                const updated = [...messages];
                const oldContent = updated[responseIdx]?.content;
                updated[responseIdx] = {
                  ...updated[responseIdx],
                  content: data.resumeState.aggregatedContent,
                };
                logDebug('[ResumableSSE] SYNC updating message', {
                  messageId: updated[responseIdx]?.messageId,
                  oldContentLength: Array.isArray(oldContent) ? oldContent.length : 0,
                  newContentLength: data.resumeState.aggregatedContent?.length,
                });
                setMessages(updated);
                resetContentHandler();
                syncStepMessage(updated[responseIdx]);
                logDebug('[ResumableSSE] SYNC complete, handlers synced');
              } else {
                const responseId = serverResponseId ?? `${userMsgId}_`;
                const newMessage = {
                  messageId: responseId,
                  parentMessageId: userMsgId,
                  conversationId: currentSubmission.conversation?.conversationId ?? '',
                  text: '',
                  content: data.resumeState.aggregatedContent,
                  isCreatedByUser: false,
                } as TMessage;
                setMessages([...messages, newMessage]);
                resetContentHandler();
                syncStepMessage(newMessage);
              }
            }

            if (data.pendingEvents?.length > 0) {
              logDebug(`[ResumableSSE] Replaying ${data.pendingEvents.length} pending events`);
              for (const pendingEvent of data.pendingEvents) {
                if (pendingEvent.event === UsageEvents.ON_CONTEXT_USAGE) {
                  contextHandler(pendingEvent.data, syncSubmission);
                } else if (pendingEvent.event === UsageEvents.ON_TOKEN_USAGE) {
                  usageHandler(pendingEvent.data, syncSubmission);
                } else if (pendingEvent.event === GUARDRAIL_REVIEW_EVENT) {
                  applyGuardrailReview(pendingEvent.data, false);
                } else if (pendingEvent.event != null) {
                  if (
                    pendingEvent.event === StepEvents.ON_MESSAGE_DELTA ||
                    pendingEvent.event === StepEvents.ON_REASONING_DELTA
                  ) {
                    tapStream(pendingEvent.data, syncSubmission);
                  }
                  stepHandler(pendingEvent, syncSubmission);
                } else if (pendingEvent.type != null) {
                  tapContent(pendingEvent.text, syncSubmission);
                  contentHandler({ data: pendingEvent, submission: syncSubmission });
                }
              }
            }

            setIsSubmitting(true);
            setShowStopButton(true);
            return;
          }

          if (data.type != null) {
            const { text, index } = data;
            if (text != null && index !== textIndex) {
              textIndex = index;
            }
            const eventSubmission = {
              ...currentSubmission,
              userMessage,
            } as EventSubmission;
            tapContent(text, eventSubmission);
            contentHandler({ data, submission: eventSubmission });
            return;
          }

          if (data.message != null) {
            const text = data.text ?? data.response;
            const initialResponse = {
              ...(currentSubmission.initialResponse as TMessage),
              parentMessageId: data.parentMessageId,
              messageId: data.messageId,
            };
            tapContent(text, { ...currentSubmission, userMessage });
            messageHandler(text, { ...currentSubmission, userMessage, initialResponse });
          }
        } catch (error) {
          console.error('[ResumableSSE] Error processing message:', error);
        }
      });

      /**
       * Error event handler - handles BOTH:
       * 1. HTTP-level errors (responseCode present) - 404, 401, network failures
       * 2. Server-sent error events (event: error with data) - known errors like ViolationTypes/ErrorTypes
       *
       * Order matters: check responseCode first since HTTP errors may also include data
       */
      sse.addEventListener('error', async (e: MessageEvent) => {
        !embedded && (startupConfig?.balance?.enabled ?? false) && balanceQuery.refetch();

        /* @ts-ignore - sse.js types don't expose responseCode */
        const responseCode = e.responseCode;

        // 404 means job doesn't exist (completed/deleted) - don't retry
        if (responseCode === 404) {
          const convoId = currentSubmission.conversation?.conversationId;
          logDebug('[ResumableSSE] Stream 404, invalidating messages for:', convoId);
          sse.close();
          removeActiveJob(currentStreamId);
          if (!embedded) {
            clearAllDrafts(convoId);
            if (optimisticStreamIdsRef.current.has(currentStreamId)) {
              clearAllDrafts(Constants.NEW_CONVO);
            }
          }
          clearStepMaps();
          resetLive({ ...currentSubmission, userMessage });
          if (convoId && !embedded) {
            queryClient.invalidateQueries({ queryKey: [QueryKeys.messages, convoId] });
            queryClient.removeQueries({ queryKey: streamStatusQueryKey(convoId) });
          }
          if (
            !createdStreamIdsRef.current.has(currentStreamId) &&
            optimisticStreamIdsRef.current.has(currentStreamId)
          ) {
            removeConvoFromAllQueries(queryClient, currentStreamId);
          }
          setIsSubmitting(false);
          setShowStopButton(false);
          setStreamId(null);
          optimisticStreamIdsRef.current.delete(currentStreamId);
          createdStreamIdsRef.current.delete(currentStreamId);
          reconnectAttemptRef.current = 0;
          return;
        }

        // Check for 401 and try to refresh token (same pattern as useSSE)
        if (responseCode === 401) {
          try {
            const refreshResponse = await request.refreshToken();
            const newToken = refreshResponse?.token ?? '';
            if (!newToken) {
              throw new Error('Token refresh failed.');
            }
            sse.headers = {
              Authorization: `Bearer ${newToken}`,
            };
            request.dispatchTokenUpdatedEvent(newToken);
            sse.stream();
            return;
          } catch (error) {
            logDebug('[ResumableSSE] Token refresh failed:', error);
          }
        }

        const closeAndCleanup = () => {
          sse.close();
          clearGuardrailPreparation(currentStreamId);
          removeActiveJob(currentStreamId);
          resetLive({ ...currentSubmission, userMessage });
          if (
            !createdStreamIdsRef.current.has(currentStreamId) &&
            optimisticStreamIdsRef.current.has(currentStreamId)
          ) {
            removeConvoFromAllQueries(queryClient, currentStreamId);
          }
          setIsSubmitting(false);
          setShowStopButton(false);
          setStreamId(null);
          optimisticStreamIdsRef.current.delete(currentStreamId);
          createdStreamIdsRef.current.delete(currentStreamId);
          reconnectAttemptRef.current = 0;
        };

        /**
         * Server-sent error event (event: error with data) - no responseCode.
         * These are known errors (ErrorTypes, ViolationTypes) that should be displayed to user.
         * Only check e.data if there's no HTTP responseCode, since HTTP errors may also have body data.
         * Note: responseCode === 0 means transport failure (connection dropped) - treat as network error,
         * not a server-sent error payload. Use `== null` to only match undefined/null (no HTTP status).
         */
        if (responseCode == null && e.data) {
          logDebug('[ResumableSSE] Server-sent error event received:', e.data);
          try {
            const errorData = JSON.parse(e.data);
            const errorString = errorData.error ?? errorData.message ?? JSON.stringify(errorData);

            // Display the error to user via errorHandler
            closeAndCleanup();
            errorHandler({
              data: { text: errorString } as unknown as Parameters<typeof errorHandler>[0]['data'],
              submission: currentSubmission as EventSubmission,
            });
            return;
          } catch (parseError) {
            // If this payload isn't valid JSON (including proxy HTML pages),
            // treat it as transport noise and let reconnect/backoff handle it.
            logDebug('[ResumableSSE] Unparseable error payload, retrying stream', {
              parseError,
              htmlBody: isHtmlErrorBody(e.data),
            });
          }
        }

        // Network failure or unknown HTTP error - attempt reconnection with backoff
        logDebug('[ResumableSSE] Stream error (network failure) - will attempt reconnect', {
          responseCode,
          hasData: !!e.data,
        });

        if (reconnectAttemptRef.current < MAX_RETRIES) {
          // Increment counter BEFORE close() so abort handler knows we're reconnecting
          reconnectAttemptRef.current++;
          const delay = Math.min(1000 * Math.pow(2, reconnectAttemptRef.current - 1), 30000);

          logDebug(
            `[ResumableSSE] Reconnecting in ${delay}ms (attempt ${reconnectAttemptRef.current}/${MAX_RETRIES})`,
          );

          sse.close();

          reconnectTimeoutRef.current = setTimeout(() => {
            if (submissionRef.current) {
              // Reconnect with isResume=true to get sync event with any missed content
              subscribeToStream(currentStreamId, submissionRef.current, true);
            }
          }, delay);

          // Keep UI in "submitting" state during reconnection attempts
          // so user knows we're still trying (abort handler may have reset these)
          setIsSubmitting(true);
          setShowStopButton(true);
        } else {
          console.error('[ResumableSSE] Max reconnect attempts reached');
          sse.close();
          resetLive({ ...currentSubmission, userMessage });
          errorHandler({ data: undefined, submission: currentSubmission as EventSubmission });
          // Optimistically remove from active jobs on max retries
          removeActiveJob(currentStreamId);
          if (
            !createdStreamIdsRef.current.has(currentStreamId) &&
            optimisticStreamIdsRef.current.has(currentStreamId)
          ) {
            removeConvoFromAllQueries(queryClient, currentStreamId);
          }
          setIsSubmitting(false);
          setShowStopButton(false);
          setStreamId(null);
          optimisticStreamIdsRef.current.delete(currentStreamId);
          createdStreamIdsRef.current.delete(currentStreamId);
        }
      });

      /**
       * Abort event - fired when sse.close() is called (intentional close).
       * This happens on cleanup/navigation OR when error handler closes to reconnect.
       * Only reset state if we're NOT in a reconnection cycle.
       */
      sse.addEventListener('abort', () => {
        // If we're in a reconnection cycle, don't reset state
        // (error handler will set up the reconnect timeout)
        if (reconnectAttemptRef.current > 0) {
          logDebug('[ResumableSSE] Stream closed for reconnect - preserving state');
          return;
        }

        logDebug('[ResumableSSE] Stream aborted (intentional close) - no reconnect');
        // Clear any pending reconnect attempts
        if (reconnectTimeoutRef.current) {
          clearTimeout(reconnectTimeoutRef.current);
          reconnectTimeoutRef.current = null;
        }
        // Reset UI state - useResumeOnLoad will restore if user returns to this conversation
        setIsSubmitting(false);
        setShowStopButton(false);
        setStreamId(null);
      });

      // Start the SSE connection
      sse.stream();

      // Debug hooks for testing reconnection vs clean close behavior (dev only)
      if (import.meta.env.DEV) {
        const debugWindow = window as Window & {
          __sse?: SSE;
          __killNetwork?: () => void;
          __closeClean?: () => void;
        };
        debugWindow.__sse = sse;

        /** Simulate network drop - triggers error event → reconnection */
        debugWindow.__killNetwork = () => {
          console.log('[Debug] Simulating network drop...');
          // @ts-ignore - sse.js types are incorrect, dispatchEvent actually takes Event
          sse.dispatchEvent(new Event('error'));
        };

        /** Simulate clean close (navigation away) - triggers abort event → no reconnection */
        debugWindow.__closeClean = () => {
          console.log('[Debug] Simulating clean close (navigation away)...');
          sse.close();
        };
      }
    },
    [
      token,
      setAbortScroll,
      setActiveRunId,
      setShowStopButton,
      finalHandler,
      finalizeUsage,
      createdHandler,
      attachmentHandler,
      contextHandler,
      usageHandler,
      tapStream,
      tapContent,
      resetLive,
      backfillUsage,
      stepHandler,
      contentHandler,
      resetContentHandler,
      syncStepMessage,
      clearStepMaps,
      messageHandler,
      errorHandler,
      setIsSubmitting,
      getMessages,
      setMessages,
      localize,
      announcePolite,
      startupConfig?.balance?.enabled,
      balanceQuery,
      embedded,
      queryClient,
      removeActiveJob,
      promoteNewConversationUrl,
    ],
  );

  /**
   * Start generation (POST request that returns streamId)
   * Uses request.post which has axios interceptors for automatic token refresh.
   * Retries up to 3 times on network errors with exponential backoff.
   */
  const startGeneration = useCallback(
    async (currentSubmission: TSubmission): Promise<GenerationStart | null> => {
      const payloadData = createPayload(currentSubmission);
      let { payload } = payloadData;
      payload = removeNullishValues(payload) as TPayload;

      clearStepMaps();

      const url = payloadData.server;

      const maxRetries = 3;
      let lastError: unknown = null;

      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          // Use request.post which handles auth token refresh via axios interceptors
          const data = (await request.post(url, payload)) as {
            streamId?: string;
            conversationId?: string;
          };
          if (!data.streamId) {
            return null;
          }

          const conversationId = data.conversationId ?? data.streamId;
          logDebug('[ResumableSSE] Generation started:', {
            streamId: data.streamId,
            conversationId,
          });
          return {
            streamId: data.streamId,
            conversationId,
          };
        } catch (error) {
          lastError = error;
          // Check if it's a network error (retry) vs server error (don't retry)
          const isNetworkError =
            error instanceof Error &&
            'code' in error &&
            (error.code === 'ERR_NETWORK' || error.code === 'ERR_INTERNET_DISCONNECTED');

          if (isNetworkError && attempt < maxRetries) {
            const delay = Math.min(1000 * Math.pow(2, attempt - 1), 8000);
            logDebug(
              `[ResumableSSE] Network error starting generation, retrying in ${delay}ms (attempt ${attempt}/${maxRetries})`,
            );
            await new Promise((resolve) => setTimeout(resolve, delay));
            continue;
          }

          // Don't retry: either not a network error or max retries reached
          break;
        }
      }

      const axiosError = lastError as { response?: { data?: unknown } };
      const errorData = axiosError?.response?.data;
      // The raw Axios error also retains the response body in `request.responseText` and
      // `response.request`, so only a projected summary is logged.
      console.error('[ResumableSSE] Error starting generation:', summarizeStartError(lastError));
      const guardrailRejectedBeforeGeneration =
        errorData != null &&
        typeof errorData === 'object' &&
        'code' in errorData &&
        (errorData.code === 'guardrail_blocked' ||
          errorData.code === 'guardrail_harm' ||
          errorData.code === 'guardrail_unavailable' ||
          errorData.code === 'guardrail_evaluation_failed');
      let normalizedErrorText: string | undefined;
      if (isHtmlErrorBody(errorData)) {
        normalizedErrorText = streamExpiredErrorText;
      } else if (typeof errorData === 'string') {
        normalizedErrorText = errorData;
      } else if (errorData && typeof errorData === 'object') {
        normalizedErrorText = JSON.stringify(errorData);
      }

      if (normalizedErrorText) {
        errorHandler({
          data: { text: normalizedErrorText } as unknown as Parameters<
            typeof errorHandler
          >[0]['data'],
          submission: currentSubmission as EventSubmission,
          guardrailRejectedBeforeGeneration,
        });
      } else {
        errorHandler({ data: undefined, submission: currentSubmission as EventSubmission });
      }
      setIsSubmitting(false);
      return null;
    },
    [clearStepMaps, errorHandler, setIsSubmitting],
  );

  useEffect(() => {
    if (!submission || Object.keys(submission).length === 0) {
      logDebug('[ResumableSSE] No submission, cleaning up');
      // Clear reconnect timeout if submission is cleared
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      // Close SSE but do NOT dispatch cancel - navigation should not abort
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      // Stopped or left: its progress must not reappear in a later request's pending response.
      // A resumed stream restores its own progress from the resume state.
      // (A stream's identifier is its conversation's.)
      const endedStreamId = submissionRef.current?.conversation?.conversationId;
      if (endedStreamId) {
        clearGuardrailPreparation(endedStreamId);
      }
      setStreamId(null);
      reconnectAttemptRef.current = 0;
      submissionRef.current = null;
      return;
    }

    const resumeStreamId = (submission as TSubmission & { resumeStreamId?: string }).resumeStreamId;
    logDebug('[ResumableSSE] Effect triggered', {
      conversationId: submission.conversation?.conversationId,
      hasResumeStreamId: !!resumeStreamId,
      resumeStreamId,
      userMessageId: submission.userMessage?.messageId,
    });

    submissionRef.current = submission;

    let cancelled = false;
    const initStream = async () => {
      /** The history entry this submission was composed on (see `promoteNewConversationUrl`). */
      composerLocationKeyRef.current = locationRef.current.key;
      setIsSubmitting(true);
      setShowStopButton(true);

      if (resumeStreamId) {
        // Resume: just subscribe to existing stream, don't start new generation
        logDebug('[ResumableSSE] Resuming existing stream:', resumeStreamId);
        setStreamId(resumeStreamId);
        // Optimistically add to active jobs (in case it's not already there)
        addActiveJob(resumeStreamId);
        subscribeToStream(resumeStreamId, submission, true); // isResume=true
      } else {
        // New generation: start and then subscribe
        logDebug('[ResumableSSE] Starting NEW generation');
        const generationStart = await startGeneration(submission);
        if (generationStart) {
          const { streamId: newStreamId, conversationId: startedConversationId } = generationStart;
          if (cancelled) {
            if (embedded) {
              await request
                .post(`${apiBaseUrl()}/api/agents/chat/abort`, {
                  streamId: newStreamId,
                  conversationId: startedConversationId,
                  isTemporary: submission.isTemporary,
                })
                .catch((error) => {
                  console.error('[ResumableSSE] Failed to abort cancelled embedded stream:', error);
                });
              return;
            }
            /**
             * The submission changed while the POST was in flight (the user
             * started a new chat, or navigated away). Navigation deliberately
             * does not abort the backend, but this effect has already been torn
             * down: opening a stream now would leak an `SSE` nothing can close,
             * and promoting the URL would drag the user into the conversation
             * they just walked away from. Record the job so `useResumeOnLoad`
             * can pick it up if they come back.
             */
            logDebug('[ResumableSSE] Generation started after teardown - leaving it to resume', {
              streamId: newStreamId,
              conversationId: startedConversationId,
            });
            addActiveJob(newStreamId);
            return;
          }
          onConversationStarted?.(startedConversationId);
          setStreamId(newStreamId);
          // Optimistically add to active jobs
          addActiveJob(newStreamId);
          // Queue title generation if this is a new conversation (first message)
          const isNewConvo = submission.userMessage?.parentMessageId === Constants.NO_PARENT;
          if (isNewConvo && !embedded) {
            queueTitleGeneration(newStreamId);
          }
          if (!embedded && isInitialNewConversation(submission)) {
            optimisticStreamIdsRef.current.add(newStreamId);
          }
          const streamSubmission = addOptimisticConversation(startedConversationId, submission);
          if (!embedded && isInitialNewConversation(submission)) {
            promoteNewConversationUrl(startedConversationId);
          }
          submissionRef.current = streamSubmission;
          if (!embedded && isInitialNewConversation(submission)) {
            setGuardrailPreparationNewStream(newStreamId);
          }
          subscribeToStream(newStreamId, streamSubmission);
        } else {
          console.error('[ResumableSSE] Failed to get streamId from startGeneration');
        }
      }
    };

    initStream();

    return () => {
      cancelled = true;
      logDebug('[ResumableSSE] Cleanup - closing SSE, resetting UI state');
      // Cleanup on unmount/navigation - close connection but DO NOT abort backend
      // Reset UI state so it doesn't leak to other conversations
      // If user returns to this conversation, useResumeOnLoad will restore the state
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      // Reset reconnect counter before closing (so abort handler doesn't think we're reconnecting)
      reconnectAttemptRef.current = 0;
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      // Clear handler maps to prevent memory leaks and stale state
      clearStepMaps();
      // Reset UI state on cleanup - useResumeOnLoad will restore if needed
      setIsSubmitting(false);
      setShowStopButton(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submission]);

  return { streamId };
}
