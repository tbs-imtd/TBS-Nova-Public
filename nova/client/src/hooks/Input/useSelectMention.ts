import { useCallback } from 'react';
import { useToastContext } from '@librechat/client';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import {
  EModelEndpoint,
  ClassificationMode,
  isAgentsEndpoint,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import type {
  TPreset,
  TModelSpec,
  TConversation,
  TAssistantsMap,
  TEndpointsConfig,
} from 'librechat-data-provider';
import type { MentionOption, ConvoGenerator } from '~/common';
import {
  clearModelForNonEphemeralAgent,
  removeUnavailableTools,
  getModelSpecPreset,
  getConvoSwitchLogic,
  isAllowedProtectedBModel,
  isProtectedBConversationLocked,
  isProtectedBEndpointSelectionAllowed,
  logger,
  synchronizeConversationClassification,
} from '~/utils';
import { useDefaultConvo, useLocalize } from '~/hooks';
import { useGetStartupConfig, useTrackAgentUsageMutation } from '~/data-provider';
import { useAgentsMapContext } from '~/Providers';
import { getCanonicalModelSpec } from '~/utils/modelSpecSelection';
import store from '~/store';

const conversationEndpoints = new Set<string>(Object.values(EModelEndpoint));

const toConversationEndpoint = (endpoint?: string | null): EModelEndpoint | null | undefined => {
  if (endpoint == null) {
    return endpoint;
  }

  return conversationEndpoints.has(endpoint) ? (endpoint as EModelEndpoint) : undefined;
};

const toConversationTemplate = (
  template: Partial<TPreset> | Partial<TConversation>,
): Partial<TConversation> => {
  const { endpoint, endpointType, ...conversationTemplate } = template;

  return {
    ...conversationTemplate,
    endpoint: toConversationEndpoint(endpoint),
    endpointType: toConversationEndpoint(endpointType),
  };
};

export default function useSelectMention({
  presets,
  modelSpecs,
  assistantsMap,
  returnHandlers,
  endpointsConfig,
  getConversation,
  newConversation,
  index = 0,
}: {
  presets?: TPreset[];
  modelSpecs: TModelSpec[];
  returnHandlers?: boolean;
  assistantsMap?: TAssistantsMap;
  newConversation: ConvoGenerator;
  endpointsConfig: TEndpointsConfig;
  getConversation: () => TConversation | null;
  index?: number;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const getDefaultConversation = useDefaultConvo();
  const { data: startupConfig } = useGetStartupConfig();
  const agentsMap = useAgentsMapContext();
  const modularChat = useRecoilValue(store.modularChat);
  const lang = useRecoilValue(store.lang);
  const availableTools = useRecoilValue(store.availableTools);
  const setModelSelectionSource = useSetRecoilState(store.modelSelectionSourceByIndex(index));
  const trackAgentUsageMutation = useTrackAgentUsageMutation();

  const commitProtectedBForAgentTemplate = useCallback(
    (template: Partial<TPreset> | Partial<TConversation>, agentId: string) => {
      const agent = agentsMap?.[agentId];
      if (
        !isProtectedBEndpointSelectionAllowed({
          startupConfig,
          agent: agent ?? { id: agentId },
        })
      ) {
        return;
      }
      const synced = synchronizeConversationClassification({
        startupConfig,
        conversation: {
          ...toConversationTemplate(template),
          endpoint: EModelEndpoint.agents,
          agent_id: agentId,
          classificationMode: ClassificationMode.protected_b,
        },
        classification: 'protected_b',
        protectedBAgentId: agentId,
        commitProtectedB: true,
      });
      template.classificationMode = synced.classificationMode;
      template.classification = synced.classification;
      template.dataClassification = synced.dataClassification;
    },
    [agentsMap, startupConfig],
  );

  const isAllowedProtectedBTarget = useCallback(
    ({
      endpoint,
      model,
      agentId,
    }: {
      endpoint?: string | null;
      model?: string | null;
      agentId?: string | null;
    }) => {
      if (agentId) {
        return isProtectedBEndpointSelectionAllowed({
          startupConfig,
          agent: agentsMap?.[agentId] ?? { id: agentId },
        });
      }

      return isAllowedProtectedBModel(startupConfig, endpoint, model);
    },
    [agentsMap, startupConfig],
  );

  const blockProtectedBSwitch = useCallback(
    ({
      endpoint,
      model,
      agentId,
    }: {
      endpoint?: string | null;
      model?: string | null;
      agentId?: string | null;
    }) => {
      const conversation = getConversation();
      if (!isProtectedBConversationLocked(conversation)) {
        return false;
      }

      if (startupConfig?.protectedB?.enabled === false) {
        showToast({
          message:
            localize('com_ui_protected_b_disabled_view_only') ||
            'Protected B chats are view-only while the feature is disabled.',
          status: 'warning',
        });
        return true;
      }

      if (isAllowedProtectedBTarget({ endpoint, model, agentId })) {
        return false;
      }

      showToast({
        message:
          localize('com_ui_protected_b_switch_blocked') ||
          'Protected B chats cannot switch to non-Protected-B models or agents.',
        status: 'warning',
      });
      return true;
    },
    [
      getConversation,
      isAllowedProtectedBTarget,
      localize,
      showToast,
      startupConfig?.protectedB?.enabled,
    ],
  );

  const onSelectSpec = useCallback(
    (spec?: TModelSpec) => {
      if (!spec) {
        return;
      }
      if (
        blockProtectedBSwitch({
          endpoint: spec.preset?.endpoint,
          model: spec.preset?.model,
          agentId: spec.preset?.agent_id,
        })
      ) {
        return;
      }
      const conversation = getConversation();
      setModelSelectionSource('user');
      const preset = getModelSpecPreset(spec, lang) as TPreset;
      const { endpoint } = preset;
      const newEndpoint = endpoint ?? '';
      if (!newEndpoint) {
        return;
      }

      const {
        template,
        shouldSwitch,
        isNewModular,
        newEndpointType,
        isCurrentModular,
        isExistingConversation,
      } = getConvoSwitchLogic({
        newEndpoint,
        modularChat,
        conversation,
        endpointsConfig,
      });

      if (newEndpointType) {
        preset.endpointType = newEndpointType;
      }

      if (
        isAssistantsEndpoint(newEndpoint) &&
        preset.assistant_id != null &&
        !(preset.model ?? '')
      ) {
        preset.model = assistantsMap?.[newEndpoint]?.[preset.assistant_id]?.model;
      }

      if (isAgentsEndpoint(newEndpoint) && preset.agent_id) {
        commitProtectedBForAgentTemplate(template, preset.agent_id);
      }

      const isModular = isCurrentModular && isNewModular && shouldSwitch;
      if (isExistingConversation && isModular) {
        template.endpointType = newEndpointType as EModelEndpoint | undefined;

        const currentConvo = getDefaultConversation({
          /* target endpointType is necessary to avoid endpoint mixing */
          conversation: { ...(conversation ?? {}), endpointType: template.endpointType },
          preset: template,
          cleanOutput: true,
        });

        /* We don't reset the latest message, only when changing settings mid-converstion */
        logger.info('conversation', 'Switching conversation to new spec (modular)', conversation);
        newConversation({
          template: currentConvo,
          preset,
          keepAddedConvos: true,
        });
        return spec;
      }

      logger.info('conversation', 'Switching conversation to new spec', conversation);
      newConversation({
        template: { ...(template as Partial<TConversation>) },
        preset,
        keepAddedConvos: isModular,
      });
      return spec;
    },
    [
      blockProtectedBSwitch,
      commitProtectedBForAgentTemplate,
      getConversation,
      getDefaultConversation,
      modularChat,
      newConversation,
      endpointsConfig,
      assistantsMap,
      lang,
      setModelSelectionSource,
    ],
  );

  type Kwargs = {
    model?: string;
    agent_id?: string;
    assistant_id?: string;
    spec?: string | null;
  };

  const onSelectEndpoint = useCallback(
    (_newEndpoint?: EModelEndpoint | string | null, kwargs: Kwargs = {}) => {
      const newEndpoint = _newEndpoint ?? '';
      if (!newEndpoint) {
        return;
      }
      const canonicalSpec = getCanonicalModelSpec({
        endpoint: newEndpoint,
        model: kwargs.model,
        modelSpecs,
      });
      if (canonicalSpec) {
        return onSelectSpec(canonicalSpec);
      }
      if (
        blockProtectedBSwitch({
          endpoint: newEndpoint,
          model: kwargs.model,
          agentId: kwargs.agent_id,
        })
      ) {
        return;
      }

      const conversation = getConversation();
      setModelSelectionSource('user');

      const {
        shouldSwitch,
        isNewModular,
        isCurrentModular,
        isExistingConversation,
        newEndpointType,
        template,
      } = getConvoSwitchLogic({
        newEndpoint,
        modularChat,
        conversation,
        endpointsConfig,
      });

      const model = kwargs.model ?? '';
      if (model) {
        template.model = model;
      }

      const assistant_id = kwargs.assistant_id ?? '';
      if (assistant_id) {
        template.assistant_id = assistant_id;
      }
      const agent_id = kwargs.agent_id ?? '';
      if (agent_id) {
        template.agent_id = agent_id;
        trackAgentUsageMutation.mutate({ agent_id, agent: agentsMap?.[agent_id] });
        if (isAgentsEndpoint(newEndpoint)) {
          commitProtectedBForAgentTemplate(template, agent_id);
        }
      }
      clearModelForNonEphemeralAgent(template);

      template.spec = null;
      template.iconURL = null;
      template.modelLabel = null;
      if (isExistingConversation && isCurrentModular && isNewModular && shouldSwitch) {
        template.endpointType = newEndpointType;

        const currentConvo = getDefaultConversation({
          /* target endpointType is necessary to avoid endpoint mixing */
          conversation: {
            ...(conversation ?? {}),
            spec: null,
            iconURL: null,
            modelLabel: null,
            endpointType: template.endpointType,
          },
          preset: template,
        });

        /* We don't reset the latest message, only when changing settings mid-converstion */
        logger.info(
          'conversation',
          'Switching conversation to new endpoint/model (modular)',
          currentConvo,
        );
        newConversation({
          template: currentConvo,
          preset: currentConvo,
          keepAddedConvos: true,
        });
        return true;
      }

      logger.info('conversation', 'Switching conversation to new endpoint/model', template);
      newConversation({
        template: { ...(template as Partial<TConversation>) },
        preset: { ...kwargs, spec: null, iconURL: null, modelLabel: null, endpoint: newEndpoint },
        keepAddedConvos: isNewModular,
      });
      return true;
    },
    [
      blockProtectedBSwitch,
      commitProtectedBForAgentTemplate,
      getConversation,
      getDefaultConversation,
      modularChat,
      modelSpecs,
      newConversation,
      onSelectSpec,
      endpointsConfig,
      agentsMap,
      trackAgentUsageMutation,
      setModelSelectionSource,
    ],
  );

  const onSelectPreset = useCallback(
    (_newPreset?: TPreset) => {
      if (!_newPreset) {
        return;
      }
      if (
        blockProtectedBSwitch({
          endpoint: _newPreset.endpoint,
          model: _newPreset.model,
          agentId: _newPreset.agent_id,
        })
      ) {
        return;
      }

      const conversation = getConversation();
      setModelSelectionSource('user');

      const newPreset = removeUnavailableTools(_newPreset, availableTools);
      const newEndpoint = newPreset.endpoint ?? '';

      const {
        template,
        shouldSwitch,
        isNewModular,
        newEndpointType,
        isCurrentModular,
        isExistingConversation,
      } = getConvoSwitchLogic({
        newEndpoint,
        modularChat,
        conversation,
        endpointsConfig,
      });

      newPreset.spec = null;
      newPreset.iconURL = newPreset.iconURL ?? null;
      newPreset.modelLabel = newPreset.modelLabel ?? null;
      const isModular = isCurrentModular && isNewModular && shouldSwitch;
      const disableParams = newPreset.defaultPreset === true;
      if (isExistingConversation && isModular) {
        template.endpointType = newEndpointType as EModelEndpoint | undefined;
        template.spec = null;
        template.iconURL = null;
        template.modelLabel = null;
        const currentConvo = getDefaultConversation({
          /* target endpointType is necessary to avoid endpoint mixing */
          conversation: { ...(conversation ?? {}), endpointType: template.endpointType },
          preset: template,
          cleanInput: true,
        });

        /* We don't reset the latest message, only when changing settings mid-converstion */
        logger.info('conversation', 'Switching conversation to new preset (modular)', currentConvo);
        newConversation({
          template: currentConvo,
          preset: newPreset,
          keepAddedConvos: true,
          disableParams,
        });
        return;
      }

      logger.info('conversation', 'Switching conversation to new preset', template);
      newConversation({
        preset: newPreset,
        keepAddedConvos: isModular,
        disableParams,
      });
    },
    [
      blockProtectedBSwitch,
      modularChat,
      getConversation,
      availableTools,
      newConversation,
      endpointsConfig,
      getDefaultConversation,
      setModelSelectionSource,
    ],
  );

  const onSelectMention = useCallback(
    (option: MentionOption) => {
      const key = option.value;
      if (option.type === 'preset') {
        const preset = presets?.find((p) => p.presetId === key);
        onSelectPreset(preset);
      } else if (option.type === 'modelSpec') {
        const modelSpec = modelSpecs.find((spec) => spec.name === key);
        onSelectSpec(modelSpec);
      } else if (option.type === 'model') {
        onSelectEndpoint(key, { model: option.label });
      } else if (option.type === 'endpoint') {
        onSelectEndpoint(key);
      } else if (isAssistantsEndpoint(option.type)) {
        onSelectEndpoint(option.type, {
          assistant_id: key,
          model: assistantsMap?.[option.type]?.[key]?.model ?? '',
        });
      } else if (isAgentsEndpoint(option.type)) {
        onSelectEndpoint(option.type, {
          agent_id: key,
        });
      }
    },
    [modelSpecs, onSelectEndpoint, onSelectPreset, onSelectSpec, presets, assistantsMap],
  );

  if (returnHandlers) {
    return {
      onSelectSpec,
      onSelectEndpoint,
    };
  }

  return {
    onSelectMention,
  };
}
