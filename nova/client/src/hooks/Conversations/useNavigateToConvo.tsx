import { useCallback, useRef } from 'react';
import { useSetRecoilState } from 'recoil';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  QueryKeys,
  Constants,
  LocalStorageKeys,
  dataService,
  getEndpointField,
  getDefaultParamsEndpoint,
} from 'librechat-data-provider';
import type { TEndpointsConfig, TModelsConfig, TConversation } from 'librechat-data-provider';
import {
  clearModelForNonEphemeralAgent,
  getDefaultEndpoint,
  clearMessagesCache,
  buildDefaultConvo,
  getConversationClassificationTarget,
  getModelSelectionSourceForConversation,
  logger,
  synchronizeConversationClassification,
} from '~/utils';
import { useApplyModelSpecEffects } from '~/hooks/Agents';
import { getStartupConfigQueryData } from '~/data-provider/Endpoints';
import store from '~/store';

const useNavigateToConvo = (index = 0) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const clearAllConversations = store.useClearConvoState();
  const applyModelSpecEffects = useApplyModelSpecEffects();
  const setSubmission = useSetRecoilState(store.submissionByIndex(index));
  const setModelSelectionSource = useSetRecoilState(store.modelSelectionSourceByIndex(index));
  const { hasSetConversation, setConversation: setConvo } = store.useCreateConversationAtom(index);
  const pendingNavigationIdRef = useRef<string | null>(null);

  const normalizeProtectedBConversation = useCallback(
    (conversation: TConversation): TConversation => {
      const startupConfig = getStartupConfigQueryData(queryClient);
      return {
        ...conversation,
        ...synchronizeConversationClassification({
          startupConfig,
          conversation,
        }),
      };
    },
    [queryClient],
  );

  const setConversation = useCallback(
    (conversation: TConversation) => {
      const normalizedConversation = normalizeProtectedBConversation(conversation);
      const startupConfig = getStartupConfigQueryData(queryClient);
      const selectionSource = getModelSelectionSourceForConversation({
        conversation: normalizedConversation,
        startupConfig,
      });
      localStorage.setItem(
        `${LocalStorageKeys.MODEL_SELECTION_SOURCE_PREFIX}${index}`,
        selectionSource,
      );
      setModelSelectionSource(selectionSource);
      setConvo(normalizedConversation);
      if (!normalizedConversation.spec) {
        return;
      }

      applyModelSpecEffects({
        startupConfig,
        specName: normalizedConversation.spec,
        convoId: normalizedConversation.conversationId,
        interactionMode: normalizedConversation.interactionMode,
        isProtectedB:
          getConversationClassificationTarget({
            startupConfig: getStartupConfigQueryData(queryClient),
            conversation: normalizedConversation,
          }) === 'protected_b',
      });
    },
    [
      setConvo,
      queryClient,
      applyModelSpecEffects,
      index,
      normalizeProtectedBConversation,
      setModelSelectionSource,
    ],
  );

  const fetchFreshData = async (conversation?: Partial<TConversation>) => {
    const conversationId = conversation?.conversationId;
    if (!conversationId) {
      return;
    }
    try {
      const data = await queryClient.fetchQuery([QueryKeys.conversation, conversationId], () =>
        dataService.getConversationById(conversationId),
      );
      logger.log('conversation', 'Fetched fresh conversation data', data);
      if (pendingNavigationIdRef.current !== conversationId) {
        return;
      }

      const convoData = { ...data };
      clearModelForNonEphemeralAgent(convoData);
      setConversation(convoData);
    } catch (error) {
      console.error('Error fetching conversation data on navigation', error);
      if (conversation && pendingNavigationIdRef.current === conversationId) {
        setConversation(conversation as TConversation);
      }
    }
  };

  const navigateToConvo = (
    conversation?: TConversation | null,
    options?: {
      currentConvoId?: string;
    },
  ) => {
    if (!conversation) {
      logger.warn('conversation', 'Conversation not provided to `navigateToConvo`');
      return;
    }
    const { currentConvoId } = options || {};
    logger.log('conversation', 'Navigating to conversation', conversation);
    hasSetConversation.current = true;
    setSubmission(null);

    let convo = { ...conversation };
    const endpointsConfig = queryClient.getQueryData<TEndpointsConfig>([QueryKeys.endpoints]);
    if (!convo.endpoint || !endpointsConfig?.[convo.endpoint]) {
      /* undefined/removed endpoint edge case */
      const modelsConfig = queryClient.getQueryData<TModelsConfig>([QueryKeys.models]);
      const defaultEndpoint = getDefaultEndpoint({
        convoSetup: conversation,
        endpointsConfig,
      });

      const endpointType = getEndpointField(endpointsConfig, defaultEndpoint, 'type');
      if (!conversation.endpointType && endpointType) {
        conversation.endpointType = endpointType;
      }

      const models = modelsConfig?.[defaultEndpoint ?? ''] ?? [];

      const defaultParamsEndpoint = getDefaultParamsEndpoint(endpointsConfig, defaultEndpoint);
      convo = buildDefaultConvo({
        models,
        conversation,
        endpoint: defaultEndpoint,
        lastConversationSetup: conversation,
        defaultParamsEndpoint,
      });
    }
    clearAllConversations(true);
    clearMessagesCache(queryClient, currentConvoId);
    if (convo.conversationId !== Constants.NEW_CONVO && convo.conversationId) {
      pendingNavigationIdRef.current = convo.conversationId;
      /**
       * Remove (not just invalidate) the target's messages so a freshly-mounted
       * ChatView refetches them. A prior `clearMessagesCache` can leave this
       * conversation cached as `[]`, which the messages query's `refetchOnMount: false`
       * would treat as valid — leaving the chat stuck on an empty cache with no
       * request when navigating in from a non-chat route (e.g. /projects).
       */
      queryClient.removeQueries([QueryKeys.messages, convo.conversationId]);
      queryClient.invalidateQueries([QueryKeys.conversation, convo.conversationId]);
      setConversation(convo);
      navigate(`/c/${convo.conversationId}`);
      void fetchFreshData(convo);
    } else {
      pendingNavigationIdRef.current = null;
      setConversation(convo);
      navigate(`/c/${convo.conversationId ?? Constants.NEW_CONVO}`, { state: { focusChat: true } });
    }
  };

  return {
    navigateToConvo,
  };
};

export default useNavigateToConvo;
