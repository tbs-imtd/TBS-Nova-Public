import { useCallback, useRef } from 'react';
import { useToastContext } from '@librechat/client';
import { useNavigate } from 'react-router-dom';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import { useRecoilState, useRecoilValue, useSetRecoilState, useRecoilCallback } from 'recoil';
import {
  Constants,
  FileSources,
  Permissions,
  EModelEndpoint,
  InteractionMode,
  ClassificationMode,
  DataClassification,
  isParamEndpoint,
  PermissionTypes,
  getEndpointField,
  isAgentsEndpoint,
  LocalStorageKeys,
  isEphemeralAgentId,
  isAssistantsEndpoint,
  getDefaultParamsEndpoint,
} from 'librechat-data-provider';
import type {
  TPreset,
  TSubmission,
  TModelsConfig,
  TConversation,
  TEndpointsConfig,
  TStartupConfig,
} from 'librechat-data-provider';
import type { AssistantListItem } from '~/common';
import { AGENT_IDS } from '~/constants/agents';
import {
  updateLastSelectedModel,
  getLocalStorageItems,
  getDefaultEndpoint,
  getDefaultModelSpec,
  getInteractionModeDefaultModelSpec,
  getModelSpecPreset,
  buildDefaultConvo,
  logger,
  synchronizeConversationClassification,
} from '~/utils';
import {
  useDeleteFilesMutation,
  useGetEndpointsQuery,
  useGetStartupConfig,
  useUpdateUserPreferencesMutation,
} from '~/data-provider';
import useGetConversation from './Conversations/useGetConversation';
import useAssistantListMap from './Assistants/useAssistantListMap';
import { useResetChatBadges } from './useChatBadges';
import { useApplyModelSpecEffects } from './Agents';
import { usePauseGlobalAudio } from './Audio';
import { useAuthContext, useHasAccess, useLocalize } from '~/hooks';
import useResolvedNewChatDefault from './Conversations/useResolvedNewChatDefault';
import store from '~/store';

type NewConversationRouteSearchOptions = {
  currentSearch?: string;
  conversationId?: string | null;
  routeAgentId?: string | null;
};

const agentRoutePreservedSearchParams = new Set(['prompt', 'q', 'submit']);

export const getNewConversationRouteSearch = ({
  currentSearch = '',
  conversationId,
  routeAgentId,
}: NewConversationRouteSearchOptions): string => {
  if (conversationId !== Constants.NEW_CONVO) {
    return currentSearch;
  }

  const params = new URLSearchParams(currentSearch);
  if (routeAgentId && !isEphemeralAgentId(routeAgentId)) {
    const routeParams = new URLSearchParams();
    params.forEach((value, key) => {
      if (agentRoutePreservedSearchParams.has(key)) {
        routeParams.set(key, value);
      }
    });
    routeParams.set('agent_id', routeAgentId);
    const nextRouteParams = routeParams.toString();
    return nextRouteParams ? `?${nextRouteParams}` : '';
  }

  params.delete('agent_id');
  const nextParams = params.toString();
  return nextParams ? `?${nextParams}` : '';
};

export const getNewConversationInteractionMode = (
  conversation: Pick<TConversation, 'interactionMode'>,
  preset?: Pick<TPreset, 'interactionMode'> | null,
): TConversation['interactionMode'] => preset?.interactionMode ?? conversation.interactionMode;

export const getAutomaticChatModelSpecPreset = (
  startupConfig?: TStartupConfig,
  lang?: string | null,
): Partial<TPreset> | undefined =>
  getModelSpecPreset(
    getInteractionModeDefaultModelSpec({
      interactionMode: InteractionMode.chat,
      startupConfig,
    }),
    lang,
  );

const useNewConvo = (index = 0) => {
  const navigate = useNavigate();
  const { data: startupConfig } = useGetStartupConfig();
  const getConversation = useGetConversation(index);
  const { user } = useAuthContext();
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const applyModelSpecEffects = useApplyModelSpecEffects();
  const clearAllConversations = store.useClearConvoState();
  const defaultPreset = useRecoilValue(store.defaultPreset);
  const lang = useRecoilValue(store.lang);
  const modelSelectionSource = useRecoilValue(store.modelSelectionSourceByIndex(index));
  const setModelSelectionSource = useSetRecoilState(store.modelSelectionSourceByIndex(index));
  const { setConversation } = store.useSetConversationAtom(index);
  const [files, setFiles] = useRecoilState(store.filesByIndex(index));
  const saveBadgesState = useRecoilValue<boolean>(store.saveBadgesState);
  const setSubmission = useSetRecoilState<TSubmission | null>(store.submissionByIndex(index));
  const { data: endpointsConfig = {} as TEndpointsConfig } = useGetEndpointsQuery();

  const hasAgentAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.USE,
  });

  const modelsQuery = useGetModelsQuery();
  const assistantsListMap = useAssistantListMap();
  const { pauseGlobalAudio } = usePauseGlobalAudio(index);
  const saveDrafts = useRecoilValue<boolean>(store.saveDrafts);
  const resetBadges = useResetChatBadges();
  const invalidDefaultKeyRef = useRef<string | null>(null);
  const updateUserPreferencesMutation = useUpdateUserPreferencesMutation();
  const { resolveNewChatDefault } = useResolvedNewChatDefault();
  const normalizeProtectedBConversation = useCallback(
    (conversation: TConversation): TConversation => {
      return {
        ...conversation,
        ...synchronizeConversationClassification({
          startupConfig,
          conversation,
        }),
      };
    },
    [startupConfig],
  );

  const { mutateAsync } = useDeleteFilesMutation({
    onSuccess: () => undefined,
    onError: () => undefined,
  });

  const resolvePlainNewChatPreset = resolveNewChatDefault;

  const clearInvalidNewChatDefault = useCallback(() => {
    if (!user?.newChatDefault) {
      return;
    }

    const invalidPreferenceKey = JSON.stringify(user.newChatDefault);
    if (invalidDefaultKeyRef.current === invalidPreferenceKey) {
      return;
    }

    invalidDefaultKeyRef.current = invalidPreferenceKey;
    updateUserPreferencesMutation.mutate({ newChatDefault: null });
    showToast({
      message: localize('com_ui_new_chat_default_unavailable'),
      status: 'warning',
    });
  }, [user?.newChatDefault, updateUserPreferencesMutation, showToast, localize]);

  const switchToConversation = useRecoilCallback(
    () =>
      async (
        conversation: TConversation,
        preset: Partial<TPreset> | null = null,
        modelsData?: TModelsConfig,
        buildDefault?: boolean,
        keepAddedConvos?: boolean,
        disableFocus?: boolean,
        _disableParams?: boolean,
        routeAgentId?: string | null,
      ) => {
        const modelsConfig = modelsData ?? modelsQuery.data;
        const { endpoint = null } = conversation;
        const buildDefaultConversation = (endpoint === null || buildDefault) ?? false;
        const activePreset = preset;

        const disableParams =
          _disableParams ??
          (activePreset?.presetId != null &&
            activePreset.presetId &&
            activePreset.presetId === defaultPreset?.presetId);

        if (buildDefaultConversation) {
          let defaultEndpoint = getDefaultEndpoint({
            convoSetup: activePreset ?? conversation,
            endpointsConfig,
          });

          // If the selected endpoint is agents but user doesn't have access, find an alternative
          // Skip this check for existing agent conversations (they have agent_id set)
          // Also check localStorage for new conversations restored after refresh
          const { lastConversationSetup } = getLocalStorageItems();
          const storedAgentId =
            isAgentsEndpoint(lastConversationSetup?.endpoint) && lastConversationSetup?.agent_id;
          const isExistingAgentConvo =
            isAgentsEndpoint(defaultEndpoint) &&
            ((conversation.agent_id && !isEphemeralAgentId(conversation.agent_id)) ||
              (storedAgentId && !isEphemeralAgentId(storedAgentId)));
          if (
            defaultEndpoint &&
            isAgentsEndpoint(defaultEndpoint) &&
            !hasAgentAccess &&
            !isExistingAgentConvo
          ) {
            defaultEndpoint = Object.keys(endpointsConfig ?? {}).find(
              (ep) => !isAgentsEndpoint(ep as EModelEndpoint) && endpointsConfig?.[ep],
            ) as EModelEndpoint | undefined;
          }

          if (!defaultEndpoint) {
            // Find first available endpoint that's not agents (if no access) or any endpoint
            defaultEndpoint = Object.keys(endpointsConfig ?? {}).find((ep) => {
              if (
                isAgentsEndpoint(ep as EModelEndpoint) &&
                !hasAgentAccess &&
                !isExistingAgentConvo
              ) {
                return false;
              }
              return !!endpointsConfig?.[ep];
            }) as EModelEndpoint;
          }

          const endpointType = getEndpointField(endpointsConfig, defaultEndpoint, 'type');
          if (!conversation.endpointType && endpointType) {
            conversation.endpointType = endpointType;
          } else if (conversation.endpointType && !endpointType) {
            conversation.endpointType = undefined;
          }

          const isAssistantEndpoint = isAssistantsEndpoint(defaultEndpoint);
          const assistants: AssistantListItem[] = assistantsListMap[defaultEndpoint] ?? [];
          const currentAssistantId = conversation.assistant_id ?? '';
          const currentAssistant = assistantsListMap[defaultEndpoint]?.[currentAssistantId] as
            | AssistantListItem
            | undefined;

          if (currentAssistantId && !currentAssistant) {
            conversation.assistant_id = undefined;
          }

          if (!currentAssistantId && isAssistantEndpoint) {
            conversation.assistant_id =
              localStorage.getItem(
                `${LocalStorageKeys.ASST_ID_PREFIX}${index}${defaultEndpoint}`,
              ) ?? assistants[0]?.id;
          }

          if (
            currentAssistantId &&
            isAssistantEndpoint &&
            conversation.conversationId === Constants.NEW_CONVO
          ) {
            const assistant = assistants.find((asst) => asst.id === currentAssistantId);
            conversation.model = assistant?.model;
            updateLastSelectedModel({
              endpoint: defaultEndpoint,
              model: conversation.model,
            });
          }

          if (currentAssistantId && !isAssistantEndpoint) {
            conversation.assistant_id = undefined;
          }

          const models = modelsConfig?.[defaultEndpoint] ?? [];
          const defaultParamsEndpoint = getDefaultParamsEndpoint(endpointsConfig, defaultEndpoint);
          conversation = buildDefaultConvo({
            conversation,
            lastConversationSetup: activePreset as TConversation,
            endpoint: defaultEndpoint,
            models,
            defaultParamsEndpoint,
          });
        }

        conversation = normalizeProtectedBConversation(conversation);

        const routeOwnsAgentSearch =
          !!routeAgentId &&
          isAgentsEndpoint(conversation.endpoint ?? '') &&
          conversation.agent_id === routeAgentId &&
          !isEphemeralAgentId(routeAgentId);

        if (
          disableParams === true ||
          (conversation.conversationId === Constants.NEW_CONVO && routeOwnsAgentSearch)
        ) {
          conversation.disableParams = true;
        }

        if (!(keepAddedConvos ?? false)) {
          clearAllConversations(true);
        }
        const isCancelled = conversation.conversationId?.startsWith('_');
        if (isCancelled) {
          logger.log(
            'conversation',
            'Cancelled conversation, setting to `new` in `useNewConvo`',
            conversation,
          );
          setConversation({
            ...conversation,
            conversationId: Constants.NEW_CONVO as string,
          });
        } else {
          logger.log('conversation', 'Setting conversation from `useNewConvo`', conversation);
          setConversation(conversation);
        }
        setSubmission({} as TSubmission);
        if (isCancelled) {
          return;
        }

        const getParams = () =>
          getNewConversationRouteSearch({
            conversationId: conversation.conversationId,
            currentSearch: window.location.search ?? '',
            routeAgentId: routeOwnsAgentSearch ? routeAgentId : null,
          });

        if (conversation.conversationId === Constants.NEW_CONVO && !modelsData) {
          const appTitle = localStorage.getItem(LocalStorageKeys.APP_TITLE) ?? '';
          if (appTitle) {
            document.title = appTitle;
          }
          const path = `/c/${Constants.NEW_CONVO}${getParams()}`;
          navigate(path, { state: { focusChat: true } });
          return;
        }

        const path = `/c/${conversation.conversationId}${getParams()}`;
        navigate(path, {
          replace: true,
          state: disableFocus ? {} : { focusChat: true },
        });
      },
    [endpointsConfig, defaultPreset, assistantsListMap, modelsQuery.data, hasAgentAccess],
  );

  const newConversation = useCallback(
    function createNewConvo({
      template: _template = {},
      preset: _preset,
      modelsData,
      disableFocus,
      buildDefault = true,
      keepAddedConvos = false,
      disableParams,
    }: {
      template?: Partial<TConversation>;
      preset?: Partial<TPreset>;
      modelsData?: TModelsConfig;
      buildDefault?: boolean;
      disableFocus?: boolean;
      keepAddedConvos?: boolean;
      disableParams?: boolean;
    } = {}) {
      pauseGlobalAudio();
      if (!saveBadgesState) {
        resetBadges();
      }

      const templateConvoId = _template.conversationId ?? '';
      const isFreshNewChat = Object.keys(_template).length === 0 && _preset == null;
      const paramEndpoint =
        isParamEndpoint(_template.endpoint ?? '', _template.endpointType ?? '') === true ||
        isParamEndpoint(_preset?.endpoint ?? '', _preset?.endpointType ?? '');
      const template =
        paramEndpoint === true && templateConvoId && templateConvoId === Constants.NEW_CONVO
          ? {
              endpoint: _template.endpoint,
              endpointType: _template.endpointType,
              agent_id: _template.agent_id,
              assistant_id: _template.assistant_id,
              model: _template.model,
              spec: _template.spec,
              classificationMode: _template.classificationMode,
              classification: _template.classification,
              dataClassification: _template.dataClassification,
              interactionMode: _template.interactionMode,
            }
          : _template;
      let preset = _preset;
      let deferFreshNewChatBootstrap = false;
      let routeAgentId: string | null = null;
      if (typeof template.agent_id === 'string' && template.agent_id !== '') {
        routeAgentId = template.agent_id;
      } else if (typeof preset?.agent_id === 'string' && preset.agent_id !== '') {
        routeAgentId = preset.agent_id;
      }

      if (isFreshNewChat) {
        const newChatResolution = resolvePlainNewChatPreset();
        if (newChatResolution.status === 'valid') {
          preset = newChatResolution.preset;
          setModelSelectionSource('user');
        } else if (newChatResolution.status === 'invalid') {
          clearInvalidNewChatDefault();
          preset = getAutomaticChatModelSpecPreset(startupConfig, lang);
          setModelSelectionSource('automatic');
        } else if (newChatResolution.status === 'pending') {
          deferFreshNewChatBootstrap = true;
        } else if (newChatResolution.status === 'none') {
          const storedSelectionSource = localStorage.getItem(
            `${LocalStorageKeys.MODEL_SELECTION_SOURCE_PREFIX}${index}`,
          );
          const modelSpecResolution = getDefaultModelSpec(
            startupConfig,
            endpointsConfig,
            storedSelectionSource === 'automatic' || storedSelectionSource === 'user'
              ? modelSelectionSource
              : undefined,
          );
          const modelSpec =
            modelSpecResolution?.default ??
            modelSpecResolution?.last ??
            modelSpecResolution?.softDefault;
          preset = getModelSpecPreset(modelSpec, lang);
          if (modelSpecResolution?.last) {
            setModelSelectionSource('user');
          } else if (modelSpecResolution?.default || modelSpecResolution?.softDefault) {
            setModelSelectionSource('automatic');
          }
          if (!preset) {
            preset = getAutomaticChatModelSpecPreset(startupConfig, lang);
            if (preset) {
              setModelSelectionSource('automatic');
            } else {
              localStorage.setItem(
                `${LocalStorageKeys.AGENT_ID_PREFIX}${index}`,
                AGENT_IDS.DEFAULT,
              );
            }
          }
        }
      }

      let freshNewChatEndpoint: TConversation['endpoint'] | undefined = null;
      let freshNewChatAgentId = '';

      if (deferFreshNewChatBootstrap) {
        freshNewChatEndpoint = undefined;
      } else if (isFreshNewChat && preset == null) {
        freshNewChatEndpoint = EModelEndpoint.agents;
        freshNewChatAgentId = AGENT_IDS.DEFAULT;
      }

      const conversationEndpoint =
        template.endpoint === undefined ? (freshNewChatEndpoint ?? null) : template.endpoint;

      const conversation = normalizeProtectedBConversation({
        conversationId: Constants.NEW_CONVO as string,
        title: localize('com_ui_new_chat'),
        classificationMode: ClassificationMode.unclassified,
        classification: DataClassification.unclassified,
        dataClassification: DataClassification.unclassified,
        agent_id: freshNewChatAgentId,
        model: '',
        assistant_id: '',
        spec: null,
        iconURL: null,
        modelLabel: null,
        ...template,
        endpoint: conversationEndpoint,
        createdAt: '',
        updatedAt: '',
      });

      const prevConversation = getConversation();
      applyModelSpecEffects({
        startupConfig,
        specName: preset?.spec,
        convoId: conversation.conversationId,
        prevConvoId: prevConversation?.conversationId,
        prevSpecName: prevConversation?.spec,
        interactionMode: getNewConversationInteractionMode(conversation, preset),
        isProtectedB:
          conversation.classificationMode === ClassificationMode.protected_b ||
          conversation.dataClassification === DataClassification.protected_b,
      });

      if (conversation.conversationId === Constants.NEW_CONVO && !modelsData) {
        const filesToDelete = Array.from(files.values())
          .filter(
            (file) =>
              file.filepath != null &&
              file.filepath !== '' &&
              file.source &&
              !(file.embedded ?? false) &&
              file.temp_file_id,
          )
          .map((file) => ({
            file_id: file.file_id,
            embedded: !!(file.embedded ?? false),
            filepath: file.filepath as string,
            source: file.source as FileSources, // Ensure that the source is of type FileSources
          }));

        setFiles(new Map());
        localStorage.setItem(LocalStorageKeys.FILES_TO_DELETE, JSON.stringify({}));

        if (!saveDrafts && filesToDelete.length > 0) {
          mutateAsync({ files: filesToDelete });
        }
      }

      switchToConversation(
        conversation,
        preset,
        modelsData,
        deferFreshNewChatBootstrap ? false : buildDefault,
        keepAddedConvos,
        disableFocus,
        disableParams,
        routeAgentId,
      );
    },
    [
      files,
      setFiles,
      saveDrafts,
      mutateAsync,
      resetBadges,
      startupConfig,
      saveBadgesState,
      getConversation,
      pauseGlobalAudio,
      switchToConversation,
      applyModelSpecEffects,
      index,
      normalizeProtectedBConversation,
      clearInvalidNewChatDefault,
      resolvePlainNewChatPreset,
      localize,
      endpointsConfig,
      lang,
      modelSelectionSource,
      setModelSelectionSource,
    ],
  );

  return {
    clearInvalidNewChatDefault,
    resolvePlainNewChatPreset,
    switchToConversation,
    newConversation,
  };
};

export default useNewConvo;
