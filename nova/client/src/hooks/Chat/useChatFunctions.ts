import { v4 } from 'uuid';
import { cloneDeep } from 'lodash';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useSetRecoilState, useRecoilValue, useRecoilCallback } from 'recoil';
import {
  Constants,
  QueryKeys,
  ContentTypes,
  EModelEndpoint,
  getEndpointField,
  isAgentsEndpoint,
  parseCompactConvo,
  replaceSpecialVars,
  isAssistantsEndpoint,
  getDefaultParamsEndpoint,
} from 'librechat-data-provider';
import type {
  TMessage,
  TSubmission,
  TConversation,
  TStartupConfig,
  TEndpointOption,
  TEndpointsConfig,
  EndpointSchemaKey,
} from 'librechat-data-provider';
import type { SetterOrUpdater } from 'recoil';
import type { TAskFunction, ExtendedFile, TRegenerateOptions } from '~/common';
import {
  logger,
  getModelSpec,
  createDualMessageContent,
  clampEphemeralAgentCapabilities,
  synchronizeConversationClassification,
  getNormalizedConversationClassification,
} from '~/utils';
import useFocusRegeneratedResponse from './useFocusRegeneratedResponse';
import useSetFilesToDelete from '~/hooks/Files/useSetFilesToDelete';
import useGetSender from '~/hooks/Conversations/useGetSender';
import { useTrackAgentUsageMutation } from '~/data-provider';
import store, { useGetEphemeralAgent } from '~/store';
import { startupConfigKey } from '~/data-provider';
import useUserKey from '~/hooks/Input/useUserKey';
import { useAuthContext } from '~/hooks';

const logChatRequest = (request: Record<string, unknown>) => {
  logger.log('=====================================\nAsk function called with:');
  logger.dir(request);
  logger.log('=====================================');
};

type SourceAnalysisConversationParams = {
  conversation: TConversation | null;
  startupConfig?: TStartupConfig;
  sourceAnalysisEnabled: boolean;
};

type KnowledgeBaseSelection = {
  id?: string;
  checked?: boolean;
  filters?: KnowledgeBaseSelection[];
};

type SourceFileSelection = {
  file_id?: string;
};

const collectSelectedKBIds = (items: KnowledgeBaseSelection[] = []): string[] =>
  items.reduce<string[]>((ids, item) => {
    const nestedIds =
      Array.isArray(item.filters) && item.filters.length > 0
        ? collectSelectedKBIds(item.filters)
        : [];
    const itemIds = item.checked && item.id ? [item.id] : [];
    return [...ids, ...nestedIds, ...itemIds];
  }, []);

const countSelectedFiles = (items: Iterable<SourceFileSelection> = []): number =>
  new Set(
    Array.from(items)
      .map((file) => file.file_id)
      .filter(Boolean),
  ).size;

export const getSourceAnalysisConversation = ({
  conversation,
  startupConfig,
  sourceAnalysisEnabled,
}: SourceAnalysisConversationParams): TConversation | null => {
  if (!conversation || !sourceAnalysisEnabled) {
    return conversation;
  }

  return {
    ...conversation,
    ...synchronizeConversationClassification({
      startupConfig,
      conversation,
      classification: 'protected_b',
      commitProtectedB: true,
    }),
  };
};

export const getNewConversationSubmissionPath = (conversation: TConversation | null): string => {
  const agentId = conversation?.agent_id;
  return typeof agentId === 'string' && agentId.trim()
    ? `/c/new?agent_id=${encodeURIComponent(agentId)}`
    : '/c/new';
};

export const isCurrentNewConversationPath = (targetPath: string): boolean =>
  `${window.location.pathname}${window.location.search}` === targetPath;

type RegenerateTargetResponseArgs = {
  messages: TMessage[];
  parentMessageId?: string | null;
  targetResponseMessageId?: string | null;
  latestMessage?: TMessage | null;
};

const isAssistantResponseForParent = (
  message: TMessage | null | undefined,
  parentMessageId?: string | null,
): message is TMessage =>
  !!message &&
  !message.isCreatedByUser &&
  !!parentMessageId &&
  message.parentMessageId === parentMessageId;

/**
 * A message whose id still carries the streaming placeholder suffix (`_`) has
 * not been persisted, so it must never be adopted as a parent.
 */
const isPersistedMessage = (message: TMessage): boolean =>
  !!message.messageId && !message.messageId.endsWith('_') && message.error !== true;

const getCreatedAtTime = (message: TMessage): number => {
  const createdAt = message.createdAt;
  if (!createdAt) {
    return 0;
  }
  const time = new Date(createdAt).getTime();
  return Number.isNaN(time) ? 0 : time;
};

/**
 * Newest persisted child of `parentMessageId` on the requested side, by
 * `createdAt`; ties (and missing timestamps) fall back to the order the caller
 * listed the messages in, which is how the rest of the tree code breaks ties.
 */
const findNewestPersistedChild = (
  messages: TMessage[],
  parentMessageId: string,
  createdByUser: boolean,
): TMessage | null => {
  let newest: TMessage | null = null;
  for (const message of messages) {
    if (
      message.parentMessageId !== parentMessageId ||
      (message.isCreatedByUser === true) !== createdByUser ||
      !isPersistedMessage(message)
    ) {
      continue;
    }
    if (newest == null || getCreatedAtTime(message) >= getCreatedAtTime(newest)) {
      newest = message;
    }
  }
  return newest;
};

/**
 * Defence in depth against orphaned replies.
 *
 * A new (non-regenerate, non-edit) turn parents itself to the tail of the
 * active branch. If a first-turn stream is lost before the client sees the
 * reply, the messages cache can still end at the *user* message even though the
 * assistant reply was persisted server-side — parenting the next user message
 * there makes the two siblings and hides the persisted reply on a dead branch
 * (the shape reproduced on dev: `user1 <- assistant1` and `user1 <- user2`).
 *
 * When the derived parent is a user message that already has a persisted
 * assistant child, walk down that branch — assistant, then its user reply, and
 * so on — and parent to the deepest assistant message reached, so a cache that
 * is several turns behind still lands on the branch tail.
 */
export function resolveUnorphanedParentMessageId({
  parentMessageId,
  messageSets,
}: {
  parentMessageId: string;
  messageSets: Array<TMessage[] | undefined>;
}): string {
  if (!parentMessageId || parentMessageId === Constants.NO_PARENT) {
    return parentMessageId;
  }

  /** Deduplicated by message id; the first set listed wins for a given id. */
  const messages: TMessage[] = [];
  const seenMessageIds = new Set<string>();
  for (const messageSet of messageSets) {
    if (!Array.isArray(messageSet)) {
      continue;
    }
    for (const message of messageSet) {
      if (!message?.messageId || seenMessageIds.has(message.messageId)) {
        continue;
      }
      seenMessageIds.add(message.messageId);
      messages.push(message);
    }
  }

  const parentMessage = messages.find((message) => message.messageId === parentMessageId);
  if (parentMessage == null || parentMessage.isCreatedByUser !== true) {
    /** Unknown parent, or one that is already an assistant message. */
    return parentMessageId;
  }

  let resolvedParentMessageId = parentMessageId;
  let currentUserMessageId: string | null = parentMessageId;
  const visited = new Set<string>([parentMessageId]);

  while (currentUserMessageId != null) {
    const assistantChild = findNewestPersistedChild(messages, currentUserMessageId, false);
    if (assistantChild == null || visited.has(assistantChild.messageId)) {
      break;
    }
    visited.add(assistantChild.messageId);
    resolvedParentMessageId = assistantChild.messageId;

    const userChild = findNewestPersistedChild(messages, assistantChild.messageId, true);
    if (userChild == null || visited.has(userChild.messageId)) {
      break;
    }
    visited.add(userChild.messageId);
    currentUserMessageId = userChild.messageId;
  }

  if (resolvedParentMessageId === parentMessageId) {
    return parentMessageId;
  }

  logger.log(
    'message_state',
    `Re-parenting new message from user message ${parentMessageId} to the persisted branch tail ${resolvedParentMessageId}`,
  );
  return resolvedParentMessageId;
}

/** Rejected pre-generation turns exist only in the UI and cannot parent server history. */
export function resolveRejectedGuardrailParent(
  parentMessageId: string,
  messages: TMessage[],
): string {
  const visited = new Set<string>();
  let parent = parentMessageId;
  while (!visited.has(parent)) {
    visited.add(parent);
    const message = messages.find((entry) => entry.messageId === parent);
    if (message?.metadata?.guardrailRejectedBeforeGeneration !== true) {
      return parent;
    }
    parent = message.parentMessageId ?? Constants.NO_PARENT;
  }
  return Constants.NO_PARENT;
}

export function getPreliminaryRegenerateResponseMessageId(
  responseMessageId?: string | null,
): string | null {
  if (typeof responseMessageId !== 'string' || responseMessageId.length === 0) {
    return null;
  }

  return `${responseMessageId.replace(/_+$/, '')}_`;
}

export function getRegenerateTargetResponseMessage({
  messages,
  parentMessageId,
  targetResponseMessageId,
  latestMessage,
}: RegenerateTargetResponseArgs): TMessage | null {
  if (!parentMessageId) {
    return null;
  }

  if (targetResponseMessageId) {
    const targetResponse = messages.find(
      (message) =>
        message.messageId === targetResponseMessageId &&
        isAssistantResponseForParent(message, parentMessageId),
    );
    if (targetResponse) {
      return targetResponse;
    }
  }

  if (isAssistantResponseForParent(latestMessage, parentMessageId)) {
    return latestMessage;
  }

  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (isAssistantResponseForParent(message, parentMessageId)) {
      return message;
    }
  }

  return null;
}

export function getRegenerateSubmissionMessages({
  messages,
  targetResponseMessage,
  initialResponseId,
}: {
  messages: TMessage[];
  targetResponseMessage?: TMessage | null;
  initialResponseId?: string | null;
}): TMessage[] {
  if (!targetResponseMessage?.messageId) {
    return messages.filter((message) => message.messageId !== initialResponseId);
  }

  const childMessageIdsByParent = new Map<string, string[]>();
  for (const message of messages) {
    if (!message.parentMessageId) {
      continue;
    }

    const childMessageIds = childMessageIdsByParent.get(message.parentMessageId) ?? [];
    childMessageIds.push(message.messageId);
    childMessageIdsByParent.set(message.parentMessageId, childMessageIds);
  }

  const removed = new Set<string>();
  const pendingMessageIds = [targetResponseMessage.messageId];
  while (pendingMessageIds.length > 0) {
    const messageId = pendingMessageIds.pop();
    if (!messageId || removed.has(messageId)) {
      continue;
    }

    removed.add(messageId);
    const childMessageIds = childMessageIdsByParent.get(messageId);
    if (childMessageIds) {
      pendingMessageIds.push(...childMessageIds);
    }
  }

  return messages.filter((message) => !removed.has(message.messageId));
}

export default function useChatFunctions({
  index = 0,
  files,
  setFiles,
  getMessages,
  setMessages,
  isSubmitting,
  latestMessage,
  setSubmission,
  conversation: immutableConversation,
}: {
  index?: number;
  isSubmitting: boolean;
  paramId?: string | undefined;
  conversation: TConversation | null;
  latestMessage: TMessage | null;
  getMessages: () => TMessage[] | undefined;
  setMessages: (messages: TMessage[]) => void;
  files?: Map<string, ExtendedFile>;
  setFiles?: SetterOrUpdater<Map<string, ExtendedFile>>;
  setSubmission: SetterOrUpdater<TSubmission | null>;
}) {
  const navigate = useNavigate();
  const getSender = useGetSender();
  const { user } = useAuthContext();
  const queryClient = useQueryClient();
  const setFilesToDelete = useSetFilesToDelete();
  const getEphemeralAgent = useGetEphemeralAgent();
  const trackAgentUsageMutation = useTrackAgentUsageMutation();
  const isTemporary = useRecoilValue(store.isTemporary);
  const deepResearch = useRecoilValue(store.deepResearch);
  const deepResearchIncludeWeb = useRecoilValue(store.deepResearchIncludeWeb);
  const sourceAnalysis = useRecoilValue(store.sourceAnalysis);
  const knowledgeBases = useRecoilValue(store.knowledgeBasesState);
  const { getExpiry } = useUserKey(immutableConversation?.endpoint ?? '');
  const setIsSubmitting = useSetRecoilState(store.isSubmittingFamily(index));
  const setShowStopButton = useSetRecoilState(store.showStopButtonByIndex(index));
  const focusRegeneratedResponse = useFocusRegeneratedResponse();

  /**
   * Atomically read + reset the per-conversation queue of manually-invoked
   * skills from the `$` popover. Reading and resetting in a single Recoil
   * snapshot guarantees that if the user selects more skills between here and
   * the next submission, their picks are never silently lost into a reset atom.
   *
   * The `hasValue` guard is defensive: this atom has a synchronous default of
   * `[]` so `.contents` is always the resolved value in practice, but reading
   * `.contents` on a loading/errored loadable yields a Promise/Error, which
   * would make the `string[]` cast unsound.
   */
  const drainPendingManualSkills = useRecoilCallback(
    ({ snapshot, reset }) =>
      (convoId: string): string[] => {
        const loadable = snapshot.getLoadable(store.pendingManualSkillsByConvoId(convoId));
        const skills = loadable.state === 'hasValue' ? (loadable.contents as string[]) : [];
        if (skills.length > 0) {
          reset(store.pendingManualSkillsByConvoId(convoId));
        }
        return skills;
      },
    [],
  );

  const drainPendingWebSearchIntent = useRecoilCallback(
    ({ snapshot, reset }) =>
      (convoId: string): boolean => {
        const state = store.pendingWebSearchByConvoId(convoId);
        const loadable = snapshot.getLoadable(state);
        const isPending = loadable.state === 'hasValue' && loadable.contents === true;
        if (isPending) {
          reset(state);
        }
        return isPending;
      },
    [],
  );

  const ask: TAskFunction = (
    {
      text,
      overrideConvoId,
      overrideUserMessageId,
      parentMessageId = null,
      conversationId = null,
      messageId = null,
    },
    {
      editedContent = null,
      editedMessageId = null,
      isRegenerate = false,
      isContinued = false,
      isEdited = false,
      overrideMessages,
      overrideFiles,
      targetResponseMessageId,
      overrideManualSkills,
      addedConvo,
      conversationOverride,
      deepResearchClarification,
      guardrailRetry,
    } = {},
  ) => {
    setShowStopButton(false);

    text = text.trim();
    if (!!isSubmitting || text === '') {
      return;
    }

    let conversation = cloneDeep(immutableConversation);
    const endpointsConfig = queryClient.getQueryData<TEndpointsConfig>([QueryKeys.endpoints]);
    const startupConfig = queryClient.getQueryData<TStartupConfig>(startupConfigKey(true));
    if (conversationOverride && conversation) {
      Object.assign(conversation, conversationOverride);
    }
    const normalizedClassification = getNormalizedConversationClassification({
      startupConfig,
      conversation,
    });
    const isProtectedB =
      normalizedClassification.classificationMode === 'protected_b' ||
      normalizedClassification.dataClassification === 'protected_b';
    const modelSpec = getModelSpec({ specName: conversation?.spec, startupConfig });
    const webSearchAllowed = !isProtectedB && modelSpec?.webSearch !== false;
    const deepResearchAllowed = !isProtectedB && modelSpec?.deepResearch !== false;
    const allowedDeepResearchClarification = deepResearchAllowed
      ? deepResearchClarification
      : undefined;
    const selectedKnowledgeBases = [
      ...new Set(collectSelectedKBIds(knowledgeBases as KnowledgeBaseSelection[]).filter(Boolean)),
    ];
    const sourceAnalysisFileCount = countSelectedFiles(
      overrideFiles ?? (files ? Array.from(files.values()) : []),
    );
    const sourceAnalysisEnabled =
      sourceAnalysis &&
      startupConfig?.protectedBResearch?.enabled === true &&
      (normalizedClassification.classificationMode === 'protected_b' ||
        normalizedClassification.dataClassification === 'protected_b') &&
      sourceAnalysisFileCount + selectedKnowledgeBases.length > 0;
    conversation = getSourceAnalysisConversation({
      conversation,
      startupConfig,
      sourceAnalysisEnabled,
    });

    const endpoint = conversation?.endpoint;
    if (endpoint === null) {
      console.error('No endpoint available');
      return;
    }

    conversationId = conversationId ?? conversation?.conversationId ?? null;
    if (conversationId == 'search') {
      console.error('cannot send any message under search view!');
      return;
    }

    if (isContinued && !latestMessage) {
      console.error('cannot continue AI message without latestMessage!');
      return;
    }

    const currentEphemeralAgent = getEphemeralAgent(conversationId ?? Constants.NEW_CONVO);
    const ephemeralAgent =
      isProtectedB || modelSpec?.webSearch === false
        ? clampEphemeralAgentCapabilities({
            isProtectedB,
            modelSpec,
            agent: currentEphemeralAgent,
          })
        : {
            ...currentEphemeralAgent,
            web_search: currentEphemeralAgent?.web_search ?? webSearchAllowed,
          };
    /**
     * Manual skill selection resolution:
     *  - Explicit `overrideManualSkills` wins (regenerate / save-and-submit
     *    pass the original user message's persisted `manualSkills` so the
     *    resubmitted turn primes the same skills — the pills are still
     *    visible to the user, it would be strange to quietly drop them).
     *  - Regenerate / continue / edit without an override → empty, and the
     *    compose-time atom is deliberately NOT drained (those flows replay
     *    a prior turn, not compose a new one).
     *  - Fresh submit → drain the per-convo atom into the message.
     */
    let manualSkills = overrideManualSkills;
    if (manualSkills == null) {
      manualSkills =
        isRegenerate || isContinued || isEdited
          ? []
          : drainPendingManualSkills(conversationId ?? Constants.NEW_CONVO);
    }
    const pendingWebSearchIntent =
      !isRegenerate && !isContinued && !isEdited && guardrailRetry == null
        ? drainPendingWebSearchIntent(conversationId ?? Constants.NEW_CONVO)
        : false;
    const webSearchIntent = webSearchAllowed && pendingWebSearchIntent;
    const isEditOrContinue = isEdited || isContinued;

    let currentMessages: TMessage[] | null = overrideMessages ?? getMessages() ?? [];

    if (conversation?.promptPrefix) {
      conversation.promptPrefix = replaceSpecialVars({
        text: conversation.promptPrefix,
        user,
      });
    }

    // construct the query message
    // this is not a real messageId, it is used as placeholder before real messageId returned
    const intermediateId = overrideUserMessageId ?? v4();
    const hasExplicitParentMessageId = parentMessageId != null;
    parentMessageId = parentMessageId ?? latestMessage?.messageId ?? Constants.NO_PARENT;
    parentMessageId = resolveRejectedGuardrailParent(parentMessageId, currentMessages);
    currentMessages = currentMessages.filter(
      (message) => message.metadata?.guardrailRejectedBeforeGeneration !== true,
    );

    if (!hasExplicitParentMessageId && !isRegenerate && !isEditOrContinue) {
      /**
       * The messages cache can be keyed to `new` while the conversation already
       * has a real id (a first turn whose URL promotion was missed), so consult
       * the real conversation's cache too before settling on a parent.
       */
      const recoilConversationId = conversation?.conversationId;
      const persistedMessages =
        recoilConversationId != null &&
        recoilConversationId !== Constants.NEW_CONVO &&
        recoilConversationId !== Constants.PENDING_CONVO
          ? queryClient.getQueryData<TMessage[]>([QueryKeys.messages, recoilConversationId])
          : undefined;

      parentMessageId = resolveUnorphanedParentMessageId({
        parentMessageId,
        messageSets: [currentMessages, persistedMessages],
      });
    }

    logChatRequest({
      index,
      conversation,
      latestMessage,
      conversationId,
      intermediateId,
      parentMessageId,
      currentMessages,
    });

    if (conversationId == Constants.NEW_CONVO) {
      parentMessageId = Constants.NO_PARENT;
      currentMessages = [];
      conversationId = null;
      const newConversationPath = getNewConversationSubmissionPath(conversation);
      if (!isCurrentNewConversationPath(newConversationPath)) {
        navigate(newConversationPath, { state: { focusChat: true } });
      }
    }

    const targetParentMessageId = isRegenerate ? messageId : latestMessage?.parentMessageId;
    /**
     * If the user regenerated or resubmitted the message, the current parent is technically
     * the latest user message, which is passed into `ask`; otherwise, we can rely on the
     * latestMessage to find the parent.
     */
    const targetParentMessage = currentMessages.find(
      (msg) => msg.messageId === targetParentMessageId,
    );
    const targetResponseMessage = isRegenerate
      ? getRegenerateTargetResponseMessage({
          messages: currentMessages,
          parentMessageId: messageId,
          targetResponseMessageId,
          latestMessage,
        })
      : null;

    let thread_id = targetParentMessage?.thread_id ?? latestMessage?.thread_id;
    if (thread_id == null) {
      thread_id = currentMessages.find((message) => message.thread_id)?.thread_id;
    }

    const endpointType = getEndpointField(endpointsConfig, endpoint, 'type');
    const iconURL = conversation?.iconURL;
    const defaultParamsEndpoint = getDefaultParamsEndpoint(endpointsConfig, endpoint);

    /** This becomes part of the `endpointOption` */
    const convo = parseCompactConvo({
      endpoint: endpoint as EndpointSchemaKey,
      endpointType: endpointType as EndpointSchemaKey,
      conversation: conversation ?? {},
      defaultParamsEndpoint,
    });

    const { modelDisplayLabel } = endpointsConfig?.[endpoint ?? ''] ?? {};
    const endpointOption = Object.assign(
      {
        endpoint,
        endpointType,
        overrideConvoId,
        overrideUserMessageId,
      },
      convo,
    ) as TEndpointOption;
    if (endpoint !== EModelEndpoint.agents) {
      endpointOption.key = getExpiry();
      endpointOption.thread_id = thread_id;
      endpointOption.modelDisplayLabel = modelDisplayLabel;
    } else {
      endpointOption.key = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    }
    if (guardrailRetry != null) {
      // A skill retry reruns the blocked agent turn; research routes never prime skills.
    } else if (sourceAnalysisEnabled) {
      endpointOption.deepResearch = {
        enabled: true,
        researchKind: 'protected_b_sources',
        searchProvider: 'azure_deep_research',
        mode: startupConfig.deepResearch?.defaultMode ?? 'full',
        reportDepth: startupConfig.deepResearch?.defaultReportDepth ?? 'deep',
        sourceProfile: startupConfig.deepResearch?.sourceProfile ?? 'canada_first',
        includeWeb: false,
      };
    } else if (
      deepResearchAllowed &&
      deepResearch &&
      startupConfig?.deepResearch?.enabled === true
    ) {
      endpointOption.deepResearch = {
        enabled: true,
        researchKind: 'unclassified_web',
        searchProvider: startupConfig.deepResearch.defaultSearchProvider,
        mode: startupConfig.deepResearch.defaultMode ?? 'full',
        reportDepth: startupConfig.deepResearch.defaultReportDepth ?? 'deep',
        sourceProfile: startupConfig.deepResearch.sourceProfile ?? 'canada_first',
        allowedDomains: startupConfig.deepResearch.allowedDomains ?? [],
        blockedDomains: startupConfig.deepResearch.blockedDomains ?? [],
        includeWeb: deepResearchIncludeWeb,
        ...(allowedDeepResearchClarification
          ? { clarification: allowedDeepResearchClarification }
          : {}),
      };
    }
    const responseSender = getSender({ model: conversation?.model, ...endpointOption });

    const currentMsg: TMessage = {
      text,
      sender: 'User',
      clientTimestamp: new Date().toLocaleString('sv').replace(' ', 'T'),
      isCreatedByUser: true,
      parentMessageId,
      conversationId,
      messageId: isContinued && messageId != null && messageId ? messageId : intermediateId,
      thread_id,
      error: false,
      ...(allowedDeepResearchClarification
        ? {
            metadata: {
              deepResearch: {
                clarification: allowedDeepResearchClarification,
              },
            },
          }
        : {}),
      /**
       * UI-only metadata. Survives reload because the backend persists the
       * field on the message schema, and `SkillPills` reads straight
       * off the message so there's no Recoil state to clean up. Runtime
       * skill resolution reads the top-level `manualSkills` payload field.
       */
      manualSkills: manualSkills.length > 0 ? manualSkills : undefined,
    };

    const submissionFiles = overrideFiles ?? targetParentMessage?.files;
    const reuseFiles =
      (isRegenerate || (overrideFiles != null && overrideFiles.length)) &&
      submissionFiles &&
      submissionFiles.length > 0;

    if (guardrailRetry != null) {
      // The retried turn keeps exactly its own attachments; the composer draft is left alone.
      if (submissionFiles && submissionFiles.length > 0) {
        currentMsg.files = [...submissionFiles];
      }
    } else if (setFiles && reuseFiles === true) {
      currentMsg.files = [...submissionFiles];
      setFiles(new Map());
      setFilesToDelete({});
    } else if (setFiles && files && files.size > 0) {
      currentMsg.files = Array.from(files.values()).map((file) => ({
        file_id: file.file_id,
        filepath: file.filepath,
        type: file.type ?? '', // Ensure type is not undefined
        height: file.height,
        width: file.width,
      }));
      setFiles(new Map());
      setFilesToDelete({});
    }

    if (selectedKnowledgeBases.length > 0) {
      currentMsg.knowledgeBases = selectedKnowledgeBases;
      endpointOption.kbAttachments = selectedKnowledgeBases;
    }

    const responseMessageId =
      editedMessageId ??
      (isRegenerate
        ? getPreliminaryRegenerateResponseMessageId(
            targetResponseMessage?.messageId ?? targetResponseMessageId,
          )
        : null) ??
      null;
    const initialResponseId =
      responseMessageId ?? `${isRegenerate ? messageId : intermediateId}`.replace(/_+$/, '') + '_';

    const initialResponse: TMessage = {
      sender: responseSender,
      text: '',
      endpoint: endpoint ?? '',
      parentMessageId: isRegenerate ? messageId : intermediateId,
      messageId: initialResponseId,
      thread_id,
      conversationId,
      unfinished: false,
      isCreatedByUser: false,
      model: convo?.model,
      error: false,
      iconURL,
      /**
       * Seed the assistant placeholder with the turn's manually-invoked
       * skill names so `ContentParts` can render interim `SkillCall` cards
       * from the very first render — no round-trip through the `created`
       * SSE event required. Rides along with every subsequent spread
       * (`useStepHandler` response construction, `updateContent` result
       * spreads) and drops out naturally at `finalHandler` when the
       * server-backed `responseMessage` replacement takes over.
       */
      manualSkills: manualSkills.length > 0 ? manualSkills : undefined,
      ...(guardrailRetry != null ? { metadata: { guardrailSkillRetry: true } } : {}),
    };

    if (isAssistantsEndpoint(endpoint)) {
      initialResponse.model = conversation?.assistant_id ?? '';
      initialResponse.text = '';
      initialResponse.content = [
        {
          type: ContentTypes.TEXT,
          [ContentTypes.TEXT]: {
            value: '',
          },
        },
      ];
    } else if (endpoint != null) {
      initialResponse.model = isAgentsEndpoint(endpoint)
        ? (conversation?.agent_id ?? '')
        : (conversation?.model ?? '');
      initialResponse.text = '';

      if (editedContent && latestMessage?.content) {
        initialResponse.content = cloneDeep(latestMessage.content);
        const { index, type, ...part } = editedContent;
        if (initialResponse.content && index >= 0 && index < initialResponse.content.length) {
          const contentPart = initialResponse.content[index];
          if (type === ContentTypes.THINK && contentPart.type === ContentTypes.THINK) {
            contentPart[ContentTypes.THINK] = part[ContentTypes.THINK];
          } else if (type === ContentTypes.TEXT && contentPart.type === ContentTypes.TEXT) {
            contentPart[ContentTypes.TEXT] = part[ContentTypes.TEXT];
          }
        }
      } else if (addedConvo && conversation) {
        // Pre-populate placeholders for smooth UI - these will be overridden/extended
        // as SSE events arrive with actual content, preserving the agent-based agentId
        initialResponse.content = createDualMessageContent(
          conversation,
          addedConvo,
          endpointsConfig,
          startupConfig?.modelSpecs?.list,
        );
      } else {
        initialResponse.content = [];
      }
      setIsSubmitting(true);
      setShowStopButton(true);
    }

    if (isContinued) {
      currentMessages = currentMessages.filter((msg) => msg.messageId !== responseMessageId);
    }

    const submissionMessages = isRegenerate
      ? getRegenerateSubmissionMessages({
          messages: currentMessages,
          targetResponseMessage,
          initialResponseId: initialResponse.messageId,
        })
      : currentMessages;
    const regenerateMessages = isRegenerate ? [...currentMessages] : undefined;

    logger.log('message_state', initialResponse);
    const submission: TSubmission = {
      conversation: {
        ...conversation,
        conversationId,
      },
      endpointOption,
      userMessage: {
        ...currentMsg,
        responseMessageId,
        overrideParentMessageId: isRegenerate ? messageId : null,
      },
      messages: submissionMessages,
      regenerateMessages,
      isEdited: isEditOrContinue,
      isContinued,
      isRegenerate,
      initialResponse,
      isTemporary,
      ephemeralAgent,
      editedContent,
      addedConvo,
      manualSkills: manualSkills.length > 0 ? manualSkills : undefined,
      webSearchIntent: webSearchIntent || undefined,
      guardrailRetry,
    };

    if (isRegenerate) {
      setMessages([...submissionMessages, initialResponse]);
      focusRegeneratedResponse(initialResponse.parentMessageId);
    } else {
      setMessages([...submissionMessages, currentMsg, initialResponse]);
    }

    if (isAgentsEndpoint(endpoint) && conversation?.agent_id) {
      trackAgentUsageMutation.mutate({ agent_id: conversation.agent_id });
    }

    setSubmission(submission);
    logger.dir('message_stream', submission, { depth: null });
  };

  const regenerate = (
    message: Partial<Pick<TMessage, 'messageId' | 'parentMessageId' | 'isCreatedByUser'>>,
    options?: TRegenerateOptions,
  ) => {
    const messages = getMessages();
    const parentMessageId =
      message.isCreatedByUser === true ? message.messageId : message.parentMessageId;
    const targetResponseMessageId =
      message.isCreatedByUser === true ? undefined : message.messageId;
    const parentMessage = messages?.find((element) => element.messageId == parentMessageId);

    if (parentMessage && parentMessage.isCreatedByUser) {
      const guardrailRetry = options?.guardrailRetry;
      if (
        guardrailRetry != null &&
        parentMessage.metadata?.guardrailRejectedBeforeGeneration === true
      ) {
        /** The rejected turn was never saved, so it cannot be regenerated: send the same text,
         *  attachments and manual skills again under the same parent. `ask` drops the local
         *  rejected pair, and explicit overrides keep the composer draft out of the retry. */
        ask(
          {
            text: parentMessage.text,
            parentMessageId: parentMessage.parentMessageId ?? Constants.NO_PARENT,
          },
          {
            addedConvo: options?.addedConvo ?? undefined,
            overrideFiles: parentMessage.files ?? [],
            overrideManualSkills: parentMessage.manualSkills ?? [],
            guardrailRetry,
          },
        );
        return;
      }
      ask(
        { ...parentMessage },
        {
          isRegenerate: true,
          addedConvo: options?.addedConvo ?? undefined,
          targetResponseMessageId,
          /** Carry the original user message's manual skill picks forward
           *  so the regenerated response is primed with the same skills.
           *  The compose-time atom was drained on the first submit; without
           *  this the model sees an unprimed turn even though the pills
           *  still show on the user bubble. */
          overrideManualSkills: parentMessage.manualSkills,
          guardrailRetry,
        },
      );
    } else {
      console.error(
        'Failed to regenerate the message: parentMessage not found or not created by user.',
      );
    }
  };

  return {
    ask,
    regenerate,
  };
}
