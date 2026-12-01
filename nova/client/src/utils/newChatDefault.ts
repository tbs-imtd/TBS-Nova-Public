import { EModelEndpoint, isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type {
  TAgentsMap,
  TAssistantsMap,
  TEndpointsConfig,
  TModelSpec,
  TModelsConfig,
  TNewChatDefault,
  TPreset,
  TStartupConfig,
} from 'librechat-data-provider';
import type { LocalizeFunction, SelectedValues } from '~/common';
import { AGENT_IDS } from '~/constants/agents';
import { getModelSpecPreset } from './endpoints';
import { getAllowedModelsForClassification, isAgentAllowedForClassification } from './protectedB';

type NewChatDefaultResolution =
  | {
      status: 'none';
    }
  | {
      status: 'pending';
    }
  | {
      status: 'invalid';
    }
  | {
      status: 'valid';
      preset: Partial<TPreset>;
    };

const formatEndpointSuffix = (endpoint?: string) => {
  return endpoint ? ` (${endpoint})` : '';
};

export function getNewChatDefaultFromSelection(
  selectedValues: SelectedValues,
): TNewChatDefault | null {
  const { endpoint, model, modelSpec } = selectedValues;

  if (modelSpec) {
    return {
      type: 'spec',
      specName: modelSpec,
    };
  }

  if (!endpoint || !model) {
    return null;
  }

  if (isAgentsEndpoint(endpoint)) {
    return {
      type: 'agent',
      agentId: model,
    };
  }

  if (isAssistantsEndpoint(endpoint)) {
    return {
      type: 'assistant',
      endpoint,
      assistantId: model,
    };
  }

  return {
    type: 'model',
    endpoint,
    model,
  };
}

export function isSelectedNewChatDefault(
  newChatDefault: TNewChatDefault | null | undefined,
  selectedValues: SelectedValues,
): boolean {
  const selection = getNewChatDefaultFromSelection(selectedValues);

  if (!selection || !newChatDefault) {
    return false;
  }

  switch (newChatDefault.type) {
    case 'agent':
      return selection.type === 'agent' && selection.agentId === newChatDefault.agentId;
    case 'spec':
      return selection.type === 'spec' && selection.specName === newChatDefault.specName;
    case 'assistant':
      return (
        selection.type === 'assistant' &&
        selection.endpoint === newChatDefault.endpoint &&
        selection.assistantId === newChatDefault.assistantId
      );
    case 'model':
      return (
        selection.type === 'model' &&
        selection.endpoint === newChatDefault.endpoint &&
        selection.model === newChatDefault.model
      );
  }
}

export function getNewChatDefaultLabel({
  newChatDefault,
  localize,
  modelSpecs,
  agentsMap,
  assistantsMap,
}: {
  newChatDefault: TNewChatDefault | null | undefined;
  localize: LocalizeFunction;
  modelSpecs?: TModelSpec[];
  agentsMap?: TAgentsMap;
  assistantsMap?: TAssistantsMap;
}): string {
  if (!newChatDefault) {
    return localize('com_ui_new_chat_default_none');
  }

  if (newChatDefault.type === 'agent') {
    return agentsMap?.[newChatDefault.agentId]?.name ?? newChatDefault.agentId;
  }

  if (newChatDefault.type === 'spec') {
    return (
      modelSpecs?.find((spec) => spec.name === newChatDefault.specName)?.label ??
      newChatDefault.specName
    );
  }

  if (newChatDefault.type === 'assistant') {
    const assistant = assistantsMap?.[newChatDefault.endpoint]?.[newChatDefault.assistantId];
    const assistantName =
      typeof assistant?.name === 'string' && assistant.name
        ? assistant.name
        : newChatDefault.assistantId;

    return `${assistantName}${formatEndpointSuffix(newChatDefault.endpoint)}`;
  }

  return `${newChatDefault.model}${formatEndpointSuffix(newChatDefault.endpoint)}`;
}

export function resolveNewChatDefaultPreset({
  newChatDefault,
  modelSpecs,
  agentsMap,
  assistantsMap,
  modelsConfig,
  endpointsConfig,
  startupConfig,
}: {
  newChatDefault: TNewChatDefault | null | undefined;
  modelSpecs?: TModelSpec[];
  agentsMap?: TAgentsMap;
  assistantsMap?: TAssistantsMap;
  modelsConfig?: TModelsConfig;
  endpointsConfig?: TEndpointsConfig;
  startupConfig?: TStartupConfig;
}): NewChatDefaultResolution {
  if (!newChatDefault) {
    return { status: 'none' };
  }

  if (newChatDefault.type === 'agent') {
    const legacyNovaDefaultIsRetired =
      Boolean(startupConfig?.modelSpecs?.interactionModeDefaults?.chat) &&
      newChatDefault.agentId === AGENT_IDS.DEFAULT;
    if (legacyNovaDefaultIsRetired) {
      return { status: 'invalid' };
    }

    if (!agentsMap) {
      return { status: 'pending' };
    }

    const agent = agentsMap[newChatDefault.agentId];
    if (
      !agent ||
      !isAgentAllowedForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        agent,
        agentId: newChatDefault.agentId,
      })
    ) {
      return { status: 'invalid' };
    }

    return {
      status: 'valid',
      preset: {
        endpoint: EModelEndpoint.agents,
        agent_id: newChatDefault.agentId,
      },
    };
  }

  if (newChatDefault.type === 'spec') {
    const spec = modelSpecs?.find((candidate) => candidate.name === newChatDefault.specName);
    if (!spec) {
      return { status: 'invalid' };
    }

    const specEndpoint = spec.preset.endpoint;
    if (!specEndpoint) {
      return { status: 'invalid' };
    }

    if (isAgentsEndpoint(specEndpoint)) {
      if (!agentsMap) {
        return { status: 'pending' };
      }

      if (spec.preset.agent_id) {
        const agent = agentsMap[spec.preset.agent_id];
        if (
          !agent ||
          !isAgentAllowedForClassification({
            startupConfig,
            dataClassification: 'unclassified',
            agent,
            agentId: spec.preset.agent_id,
          })
        ) {
          return { status: 'invalid' };
        }
      }
    }

    if (isAssistantsEndpoint(specEndpoint)) {
      const assistants = assistantsMap?.[specEndpoint];
      if (assistants == null) {
        return { status: 'pending' };
      }

      if (spec.preset.assistant_id && !assistants[spec.preset.assistant_id]) {
        return { status: 'invalid' };
      }
    }

    if (!isAgentsEndpoint(specEndpoint) && !isAssistantsEndpoint(specEndpoint)) {
      if (!endpointsConfig?.[specEndpoint]) {
        return { status: 'invalid' };
      }

      const specModel = spec.preset.model;
      if (specModel) {
        if (!modelsConfig) {
          return { status: 'pending' };
        }

        if (
          !getAllowedModelsForClassification({
            startupConfig,
            dataClassification: 'unclassified',
            provider: specEndpoint,
            modelsByProvider: modelsConfig,
          }).includes(specModel)
        ) {
          return { status: 'invalid' };
        }
      }
    }

    const preset = getModelSpecPreset(spec);
    if (!preset) {
      return { status: 'invalid' };
    }

    return {
      status: 'valid',
      preset,
    };
  }

  if (newChatDefault.type === 'assistant') {
    const assistants = assistantsMap?.[newChatDefault.endpoint];
    if (assistants == null) {
      return { status: 'pending' };
    }

    const assistant = assistants[newChatDefault.assistantId];
    if (!assistant) {
      return { status: 'invalid' };
    }

    return {
      status: 'valid',
      preset: {
        endpoint: newChatDefault.endpoint,
        assistant_id: newChatDefault.assistantId,
        model: assistant.model,
      },
    };
  }

  if (!endpointsConfig?.[newChatDefault.endpoint]) {
    return { status: 'invalid' };
  }

  if (!modelsConfig) {
    return { status: 'pending' };
  }

  if (
    !getAllowedModelsForClassification({
      startupConfig,
      dataClassification: 'unclassified',
      provider: newChatDefault.endpoint,
      modelsByProvider: modelsConfig,
    }).includes(newChatDefault.model)
  ) {
    return { status: 'invalid' };
  }

  return {
    status: 'valid',
    preset: {
      endpoint: newChatDefault.endpoint,
      model: newChatDefault.model,
    },
  };
}
