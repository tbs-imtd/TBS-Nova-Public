import { useEffect, useMemo, useRef } from 'react';
import { Spinner, useToastContext } from '@librechat/client';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useRecoilCallback, useRecoilValue, useSetRecoilState } from 'recoil';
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
  shouldHideLegacyNovaAgent,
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

type GuidedTourSetup = 'deep-research' | 'source-analysis';

/**
 * True when this location was produced by `useResumableSSE` promoting `/c/new`
 * to the real conversation id on the first turn (see `promoteNewConversationUrl`).
 */
export const isPromotedFromNewConversation = (state: unknown): boolean =>
  !!state &&
  typeof state === 'object' &&
  'promotedFromNewConversation' in state &&
  state.promotedFromNewConversation === true;

const getGuidedTourSetup = (state: unknown): GuidedTourSetup | null => {
  if (!state || typeof state !== 'object' || !('guidedTourSetup' in state)) {
    return null;
  }

  const setup = state.guidedTourSetup;
  return setup === 'deep-research' || setup === 'source-analysis' ? setup : null;
};

export function isInitializedChatRoute({
  hasSetConversation,
  initializedRouteKey,
  currentRouteKey,
  isLegacyNovaDraft,
}: {
  hasSetConversation: boolean;
  initializedRouteKey: string | null;
  currentRouteKey: string;
  isLegacyNovaDraft: boolean;
}): boolean {
  return hasSetConversation && initializedRouteKey === currentRouteKey && !isLegacyNovaDraft;
}

export default function ChatRoute() {
  const { isAuthenticated, isLoading: isAuthLoading, user, roles } = useAuthRedirect();
  const { data: startupConfig } = useGetStartupConfig(undefined, { isAuthenticated });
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
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { conversationId = '' } = useParams();
  useIdChangeEffect(conversationId);
  const { hasSetConversation, conversation } = store.useCreateConversationAtom(index);
  const { clearInvalidNewChatDefault, newConversation, resolvePlainNewChatPreset } = useNewConvo();
  const { showToast } = useToastContext();
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const agentsMap = useAgentsMapContext();
  const setDeepResearch = useSetRecoilState(store.deepResearch);
  const setSourceAnalysis = useSetRecoilState(store.sourceAnalysis);
  const guidedTourSetup = getGuidedTourSetup(location.state);
  /**
   * First-turn promotion of `/c/new` into the id the server just created, while
   * that turn's stream is still live in this mounted tree.
   *
   * The live submission is what separates a promotion from a back-navigation
   * onto the same (replaced) history entry: `newConversation()` clears the
   * submission, so returning here later never looks like a promotion. The
   * in-memory conversation is still `new` until the `created` event lands, so
   * both ids are accepted.
   */
  const activeSubmission = useRecoilValue(store.submissionByIndex(index));
  const isPromotedNewConversation =
    isPromotedFromNewConversation(location.state) &&
    conversationId !== Constants.NEW_CONVO &&
    activeSubmission?.userMessage?.messageId != null &&
    (conversation?.conversationId === Constants.NEW_CONVO ||
      conversation?.conversationId === conversationId);

  const modelsQuery = useGetModelsQuery({
    enabled: isAuthenticated,
    refetchOnMount: 'always',
  });
  const initializedRouteConvoIdRef = useRef<string | null>(null);
  const requestedNewChatAgentId = searchParams.get('agent_id') ?? '';
  const newChatAgentId = shouldHideLegacyNovaAgent(startupConfig, requestedNewChatAgentId)
    ? ''
    : requestedNewChatAgentId;
  const requestedNewChatSelection = [
    searchParams.get('spec') ?? '',
    searchParams.get('endpoint') ?? '',
    searchParams.get('model') ?? '',
    guidedTourSetup ?? '',
  ].join(':');
  const isLegacyNovaDraft =
    conversation?.conversationId === Constants.NEW_CONVO &&
    shouldHideLegacyNovaAgent(startupConfig, conversation.agent_id);
  const initializedRouteKey =
    conversationId === Constants.NEW_CONVO
      ? `${conversationId}:${newChatAgentId}:${requestedNewChatSelection}`
      : conversationId;
  const hasInitializedCurrentRoute = isInitializedChatRoute({
    hasSetConversation: hasSetConversation.current,
    initializedRouteKey: initializedRouteConvoIdRef.current,
    currentRouteKey: initializedRouteKey,
    isLegacyNovaDraft,
  });

  const markCurrentRouteInitialized = () => {
    hasSetConversation.current = true;
    initializedRouteConvoIdRef.current = initializedRouteKey;
  };

  const getNewChatRouteTemplate = () => {
    if (guidedTourSetup === 'source-analysis') {
      const protectedBAgentId = getProtectedBDefaultAgentId(startupConfig);
      return synchronizeConversationClassification({
        startupConfig,
        conversation: {
          conversationId: Constants.NEW_CONVO as string,
          endpoint: EModelEndpoint.agents,
          endpointType: EModelEndpoint.agents,
          agent_id: protectedBAgentId,
          model: protectedBAgentId,
          classificationMode: ClassificationMode.protected_b,
          classification: DataClassification.protected_b,
          dataClassification: DataClassification.protected_b,
        },
        classification: 'protected_b',
        protectedBAgentId,
        commitProtectedB: true,
      });
    }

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
    /** A promoted first turn already holds the conversation the server just
     * created, so the fetch would only race the live stream. */
    enabled:
      isAuthenticated &&
      conversationId !== Constants.NEW_CONVO &&
      !hasInitializedCurrentRoute &&
      !isPromotedNewConversation,
  });
  const endpointsQuery = useGetEndpointsQuery({ enabled: isAuthenticated });
  const assistantListMap = useAssistantListMap();

  const isTemporaryChat = isTemporaryConversation(conversation);

  useEffect(() => {
    /**
     * A promoted first turn flips `conversationId` off `new` while the
     * in-memory conversation is still the composer's copy — no `expiredAt`, so
     * `isTemporaryChat` reads false and this effect would clear the temporary
     * flag the user set before sending, persisting a chat they asked not to
     * keep. The composer's value is authoritative until the route is left.
     */
    if (isPromotedNewConversation) {
      return;
    }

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
    isPromotedNewConversation,
  ]);

  /** This effect is mainly for the first conversation state change on first load of the page.
   *  Adjusting this may have unintended consequences on the conversation state.
   */
  useEffect(() => {
    // Wait for roles to load so hasAgentAccess has a definitive value in useNewConvo
    const rolesLoaded = roles?.USER != null;
    const shouldSetConvo =
      (isAuthenticated &&
        !isAuthLoading &&
        startupConfig &&
        rolesLoaded &&
        !hasInitializedCurrentRoute &&
        !modelsQuery.data?.initial) ??
      false;
    /* Early exit if startupConfig is not loaded and conversation is already set and only initial models have loaded */
    if (!shouldSetConvo) {
      return;
    }

    const isNewConvo = conversationId === Constants.NEW_CONVO;

    const getNewConvoPreset = () => {
      const result = getDefaultModelSpec(startupConfig, endpointsQuery.data);
      const spec = result?.default ?? result?.last ?? result?.softDefault;
      const specPreset = spec ? getModelSpecPreset(spec, lang) : undefined;
      const resolveConfiguredSpecPreset = (preset?: Partial<TPreset>) => {
        if (!preset?.spec) {
          return { status: 'ready' as const, preset };
        }

        const configuredSpecs = startupConfig.modelSpecs?.list;
        if (configuredSpecs == null) {
          return { status: 'pending' as const };
        }

        const configuredSpec = configuredSpecs.find((candidate) => candidate.name === preset.spec);
        return {
          status: 'ready' as const,
          preset: configuredSpec ? getModelSpecPreset(configuredSpec, lang) : specPreset,
        };
      };
      const queryParams: Record<string, string> = {};
      searchParams.forEach((value, key) => {
        if (key === 'agent_id' && newChatAgentId === '') {
          return;
        }
        if (key !== 'prompt' && key !== 'q' && key !== 'submit') {
          queryParams[key] = value;
        }
      });
      const querySettings = processValidSettings(queryParams);

      if (Object.keys(querySettings).length > 0) {
        if (querySettings.spec && startupConfig.modelSpecs?.list == null) {
          return { status: 'pending' as const };
        }

        const requestedSpec = startupConfig.modelSpecs?.list?.find(
          (candidate) => candidate.name === querySettings.spec,
        );
        if (querySettings.spec && !requestedSpec) {
          return {
            status: 'ready' as const,
            preset: specPreset,
          };
        }
        const requestedSpecPreset = getModelSpecPreset(requestedSpec, lang);
        return {
          status: 'ready' as const,
          preset: mergeQuerySettingsWithSpec(requestedSpecPreset ?? specPreset, querySettings),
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
        ...resolveConfiguredSpecPreset(
          newChatResolution.status === 'valid' ? newChatResolution.preset : specPreset,
        ),
      };
    };

    /** The route's new-chat template is a one-time bootstrap. Once this mount has
     * initialized a /c/new route, later re-initializations triggered by query-string
     * changes (e.g. the app removing agent_id after an explicit selector choice) must
     * not rebuild defaults over the user's selection: the live conversation state is
     * authoritative while React Router catches up, unless the URL points at a different
     * agent than the conversation. */
    const previousRouteKey = initializedRouteConvoIdRef.current;
    const wasNewChatRoute = previousRouteKey?.startsWith(`${Constants.NEW_CONVO}:`) === true;

    /** The first turn of a brand-new conversation promotes `/c/new` to the real
     * conversation id while its stream is still live in this mounted tree. The
     * in-memory conversation is already the copy of what the server just
     * created, so adopt the promoted route instead of rebuilding it:
     * re-initializing would call `newConversation()`, which clears the
     * submission and would tear the live stream down. Only a promotion
     * navigation performed by this mount over its own `/c/new` route qualifies. */
    if (!isNewConvo && wasNewChatRoute && isPromotedNewConversation) {
      markCurrentRouteInitialized();
      return;
    }

    if (
      isNewConvo &&
      wasNewChatRoute &&
      !guidedTourSetup &&
      conversation != null &&
      !isLegacyNovaDraft &&
      (newChatAgentId === '' || conversation?.agent_id === newChatAgentId)
    ) {
      markCurrentRouteInitialized();
      return;
    }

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
        (conversation?.conversationId === Constants.NEW_CONVO && !isLegacyNovaDraft
          ? conversation
          : undefined);
      const preset = routeTemplate ? undefined : presetResult.preset;

      logger.log('conversation', 'ChatRoute, new convo effect', conversation);
      newConversation({
        modelsData: modelsQuery.data,
        template,
        ...(preset ? { preset } : {}),
      });
      if (guidedTourSetup) {
        setDeepResearch(guidedTourSetup === 'deep-research');
        setSourceAnalysis(guidedTourSetup === 'source-analysis');
      }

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
        template: routeTemplate ?? (isLegacyNovaDraft ? undefined : (conversation ?? undefined)),
        ...(preset ? { preset } : {}),
      });
      if (guidedTourSetup) {
        setDeepResearch(guidedTourSetup === 'deep-research');
        setSourceAnalysis(guidedTourSetup === 'source-analysis');
      }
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
    isAuthenticated,
    isAuthLoading,
    roles,
    startupConfig,
    initialConvoQuery.data,
    initialConvoQuery.isError,
    endpointsQuery.data,
    modelsQuery.data,
    assistantListMap,
    lang,
    resolvePlainNewChatPreset,
    initializedRouteKey,
    isLegacyNovaDraft,
    guidedTourSetup,
    setDeepResearch,
    setSourceAnalysis,
    isPromotedNewConversation,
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
