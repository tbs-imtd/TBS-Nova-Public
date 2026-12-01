import { useEffect, useMemo, useRef } from 'react';
import { Spinner, useToastContext } from '@librechat/client';
import { useParams, useSearchParams } from 'react-router-dom';
import { useRecoilCallback, useRecoilValue } from 'recoil';
import {
  Constants,
  ClassificationMode,
  DataClassification,
  EModelEndpoint,
  getConfigDefaults,
} from 'librechat-data-provider';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import type { TConversation, TPreset } from 'librechat-data-provider';
import {
  getProtectedBDefaultAgentId,
  getModelSpecPreset,
  getDefaultModelSpec,
  isProtectedBAgent,
  isNotFoundError,
  isTemporaryConversation,
  logger,
  mergeQuerySettingsWithSpec,
  processValidSettings,
  synchronizeConversationClassification,
} from '~/utils';
import {
  useAssistantListMap,
  useIdChangeEffect,
  useAppStartup,
  useNewConvo,
  useLocalize,
} from '~/hooks';
import { useGetConvoIdQuery, useGetStartupConfig, useGetEndpointsQuery } from '~/data-provider';
import { ToolCallsMapProvider, useAgentsMapContext } from '~/Providers';
import ChatView from '~/components/Chat/ChatView';
import { NotificationSeverity } from '~/common';
import useAuthRedirect from './useAuthRedirect';
import temporaryStore from '~/store/temporary';
import store from '~/store';

function RouteLoadingSpinner() {
  return (
    <div className="flex h-screen items-center justify-center" aria-live="polite" role="status">
      <Spinner className="text-text-primary" />
    </div>
  );
}

export default function ChatRoute() {
  const { data: startupConfig } = useGetStartupConfig();
  const { isAuthenticated, user, roles } = useAuthRedirect();
  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? getConfigDefaults().interface,
    [startupConfig],
  );

  const defaultTemporaryChat = useRecoilValue(temporaryStore.defaultTemporaryChat);
  const setIsTemporary = useRecoilCallback(
    ({ set }) =>
      (value: boolean) => {
        set(temporaryStore.isTemporary, value);
      },
    [],
  );
  useAppStartup({ startupConfig, user });

  const index = 0;
  const [searchParams] = useSearchParams();
  const { conversationId = '' } = useParams();
  useIdChangeEffect(conversationId);
  const { hasSetConversation, conversation } = store.useCreateConversationAtom(index);
  const { clearInvalidNewChatDefault, newConversation, resolvePlainNewChatPreset } = useNewConvo();
  const { showToast } = useToastContext();
  const localize = useLocalize();
  const agentsMap = useAgentsMapContext();

  const modelsQuery = useGetModelsQuery({
    enabled: isAuthenticated,
    refetchOnMount: 'always',
  });
  const initializedRouteConvoIdRef = useRef<string | null>(null);
  const newChatAgentId = searchParams.get('agent_id') ?? '';
  const initializedRouteKey =
    conversationId === Constants.NEW_CONVO ? `${conversationId}:${newChatAgentId}` : conversationId;
  const hasInitializedCurrentRoute =
    hasSetConversation.current && initializedRouteConvoIdRef.current === initializedRouteKey;

  const markCurrentRouteInitialized = () => {
    hasSetConversation.current = true;
    initializedRouteConvoIdRef.current = initializedRouteKey;
  };

  const getNewChatRouteTemplate = () => {
    if (!newChatAgentId) {
      return undefined;
    }

    const template: Partial<TConversation> = {
      conversationId: Constants.NEW_CONVO as string,
      endpoint: EModelEndpoint.agents,
      endpointType: EModelEndpoint.agents,
      agent_id: newChatAgentId,
      model: newChatAgentId,
    };

    const routeAgent = agentsMap?.[newChatAgentId];
    const isProtectedAgent =
      isProtectedBAgent(routeAgent) ||
      newChatAgentId === getProtectedBDefaultAgentId(startupConfig);

    if (!isProtectedAgent) {
      return template;
    }

    return synchronizeConversationClassification({
      startupConfig,
      conversation: {
        ...template,
        classificationMode: ClassificationMode.protected_b,
        classification: DataClassification.protected_b,
        dataClassification: DataClassification.protected_b,
      },
      classification: 'protected_b',
      protectedBAgentId: newChatAgentId,
      commitProtectedB: true,
    });
  };

  const initialConvoQuery = useGetConvoIdQuery(conversationId, {
    enabled:
      isAuthenticated && conversationId !== Constants.NEW_CONVO && !hasInitializedCurrentRoute,
  });
  const endpointsQuery = useGetEndpointsQuery({ enabled: isAuthenticated });
  const assistantListMap = useAssistantListMap();

  const isTemporaryChat = isTemporaryConversation(conversation);

  useEffect(() => {
    // Prevent new temporary chats when the feature is disabled in config.
    if (interfaceConfig.temporaryChat !== true) {
      if (conversationId === Constants.NEW_CONVO) {
        setIsTemporary(false);
        return;
      }
      if (isTemporaryChat) {
        setIsTemporary(true);
        return;
      }
      setIsTemporary(false);
      return;
    }

    if (conversationId === Constants.NEW_CONVO) {
      setIsTemporary(defaultTemporaryChat);
    } else if (isTemporaryChat) {
      setIsTemporary(isTemporaryChat);
    } else {
      setIsTemporary(false);
    }
  }, [
    conversationId,
    isTemporaryChat,
    setIsTemporary,
    defaultTemporaryChat,
    interfaceConfig.temporaryChat,
  ]);

  /** This effect is mainly for the first conversation state change on first load of the page.
   *  Adjusting this may have unintended consequences on the conversation state.
   */
  useEffect(() => {
    // Wait for roles to load so hasAgentAccess has a definitive value in useNewConvo
    const rolesLoaded = roles?.USER != null;
    const shouldSetConvo =
      (startupConfig && rolesLoaded && !hasInitializedCurrentRoute && !modelsQuery.data?.initial) ??
      false;
    /* Early exit if startupConfig is not loaded and conversation is already set and only initial models have loaded */
    if (!shouldSetConvo) {
      return;
    }

    const isNewConvo = conversationId === Constants.NEW_CONVO;

    const getNewConvoPreset = () => {
      const result = getDefaultModelSpec(startupConfig);
      const spec = result?.default ?? result?.last;
      const specPreset = spec ? getModelSpecPreset(spec) : undefined;
      const queryParams: Record<string, string> = {};
      searchParams.forEach((value, key) => {
        if (key !== 'prompt' && key !== 'q' && key !== 'submit') {
          queryParams[key] = value;
        }
      });
      const querySettings = processValidSettings(queryParams);

      if (Object.keys(querySettings).length > 0) {
        return {
          status: 'ready' as const,
          preset: mergeQuerySettingsWithSpec(specPreset, querySettings),
        };
      }

      const newChatResolution = resolvePlainNewChatPreset();
      if (newChatResolution.status === 'pending') {
        return { status: 'pending' as const };
      }

      if (newChatResolution.status === 'invalid') {
        clearInvalidNewChatDefault();
      }

      return {
        status: 'ready' as const,
        preset: newChatResolution.status === 'valid' ? newChatResolution.preset : specPreset,
      };
    };

    if (isNewConvo && endpointsQuery.data && modelsQuery.data) {
      const routeTemplate = getNewChatRouteTemplate();
      const presetResult = routeTemplate
        ? { status: 'ready' as const, preset: undefined }
        : getNewConvoPreset();
      if (presetResult.status === 'pending') {
        return;
      }
      const template =
        routeTemplate ??
        (conversation?.conversationId === Constants.NEW_CONVO ? conversation : undefined);
      const preset = routeTemplate ? undefined : presetResult.preset;

      logger.log('conversation', 'ChatRoute, new convo effect', conversation);
      newConversation({
        modelsData: modelsQuery.data,
        template,
        ...(preset ? { preset } : {}),
      });

      markCurrentRouteInitialized();
    } else if (initialConvoQuery.data && endpointsQuery.data && modelsQuery.data) {
      logger.log('conversation', 'ChatRoute initialConvoQuery', initialConvoQuery.data);
      newConversation({
        template: initialConvoQuery.data,
        /* this is necessary to load all existing settings */
        preset: initialConvoQuery.data as TPreset,
        modelsData: modelsQuery.data,
      });
      markCurrentRouteInitialized();
    } else if (
      conversationId &&
      endpointsQuery.data &&
      modelsQuery.data &&
      initialConvoQuery.isError &&
      isNotFoundError(initialConvoQuery.error)
    ) {
      showToast({
        message: localize('com_ui_conversation_not_found'),
        severity: NotificationSeverity.WARNING,
      });
      logger.log(
        'conversation',
        'ChatRoute initialConvoQuery isNotFoundError',
        initialConvoQuery.error,
      );
      const presetResult = getNewConvoPreset();
      if (presetResult.status === 'pending') {
        return;
      }

      newConversation({
        modelsData: modelsQuery.data,
        ...(presetResult.preset ? { preset: presetResult.preset } : {}),
      });
      markCurrentRouteInitialized();
    } else if (
      isNewConvo &&
      assistantListMap[EModelEndpoint.assistants] &&
      assistantListMap[EModelEndpoint.azureAssistants]
    ) {
      const routeTemplate = getNewChatRouteTemplate();
      const presetResult = routeTemplate
        ? { status: 'ready' as const, preset: undefined }
        : getNewConvoPreset();
      if (presetResult.status === 'pending') {
        return;
      }

      logger.log('conversation', 'ChatRoute new convo, assistants effect', conversation);
      const preset = routeTemplate ? undefined : presetResult.preset;
      newConversation({
        modelsData: modelsQuery.data,
        template: routeTemplate ?? (conversation ? conversation : undefined),
        ...(preset ? { preset } : {}),
      });
      markCurrentRouteInitialized();
    } else if (
      initialConvoQuery.data &&
      assistantListMap[EModelEndpoint.assistants] &&
      assistantListMap[EModelEndpoint.azureAssistants]
    ) {
      logger.log('conversation', 'ChatRoute convo, assistants effect', initialConvoQuery.data);
      newConversation({
        template: initialConvoQuery.data,
        preset: initialConvoQuery.data as TPreset,
        modelsData: modelsQuery.data,
      });
      markCurrentRouteInitialized();
    }
    /* Creates infinite render if all dependencies included due to newConversation invocations exceeding call stack before hasSetConversation.current becomes truthy */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    roles,
    startupConfig,
    initialConvoQuery.data,
    initialConvoQuery.isError,
    endpointsQuery.data,
    modelsQuery.data,
    assistantListMap,
    resolvePlainNewChatPreset,
    initializedRouteKey,
  ]);

  if (endpointsQuery.isLoading || modelsQuery.isLoading) {
    return <RouteLoadingSpinner />;
  }

  if (!isAuthenticated) {
    return null;
  }

  // if not a conversation
  if (conversation?.conversationId === Constants.SEARCH) {
    return null;
  }
  const isRouteAgentNewChat =
    conversationId === Constants.NEW_CONVO && newChatAgentId.trim() !== '';
  if (!conversation && isRouteAgentNewChat) {
    return <RouteLoadingSpinner />;
  }
  // if conversationId not match
  if (conversation?.conversationId !== conversationId && !conversation) {
    return null;
  }
  // if conversationId is null
  if (!conversationId) {
    return null;
  }
  if (
    isRouteAgentNewChat &&
    !hasInitializedCurrentRoute &&
    conversation?.disableParams !== true &&
    conversation?.agent_id !== newChatAgentId
  ) {
    return <RouteLoadingSpinner />;
  }

  return (
    <ToolCallsMapProvider conversationId={conversation.conversationId ?? ''}>
      <ChatView index={index} />
    </ToolCallsMapProvider>
  );
}
