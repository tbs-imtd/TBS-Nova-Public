import React from 'react';
import { Bot } from 'lucide-react';
import { EModelEndpoint, isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type {
  TModelSpec,
  TAgentsMap,
  TAssistantsMap,
  TEndpointsConfig,
  TModelMetadata,
} from 'librechat-data-provider';
import type { useLocalize } from '~/hooks';
import SpecIcon from '~/components/Chat/Menus/Endpoints/components/SpecIcon';
import { AGENT_IDS } from '~/constants/agents';
import {
  OFFICIAL_AGENT_IMAGE_PATH,
  getBrandedImageProps,
  getLocalizedAgentName,
  getModelDisplayPresentation,
  getLocalizedModelMetadataDisplayName,
  getLocalizedModelSpecLabel,
} from '~/utils';
import { Endpoint, SelectedValues } from '~/common';

export function getModelSelectorSections(modelSpecs: TModelSpec[], mappedEndpoints: Endpoint[]) {
  const recommendedSpecs: TModelSpec[] = [];
  let hasGroupedSpecs = false;

  for (const spec of modelSpecs) {
    if (spec.group) {
      hasGroupedSpecs = true;
      continue;
    }

    recommendedSpecs.push(spec);
  }

  return {
    recommendedSpecs,
    hasAllModelsSection: mappedEndpoints.length > 0 || hasGroupedSpecs,
  };
}

export function filterItems<
  T extends {
    label: string;
    labelFr?: string;
    description?: string;
    descriptionFr?: string;
    name?: string;
    value?: string;
    hasModels?: boolean;
    models?: Array<{ name: string; isGlobal?: boolean }>;
    searchAliases?: string[];
    showMarketplace?: boolean;
    preset?: {
      model?: string | null;
      agent_id?: string | null;
      assistant_id?: string | null;
    };
  },
>(
  items: T[],
  searchValue: string,
  agentsMap: TAgentsMap | undefined,
  assistantsMap: TAssistantsMap | undefined,
  localize?: ReturnType<typeof useLocalize>,
  lang?: string | null,
  modelMetadataMap?: Map<string, TModelMetadata>,
): T[] | null {
  const searchTermLower = searchValue.trim().toLowerCase();
  if (!searchTermLower) {
    return null;
  }

  return items.filter((item) => {
    if (!shouldRenderEndpointOption(item)) {
      return false;
    }

    const localizedFields = lang?.toLowerCase().startsWith('fr')
      ? [item.labelFr, item.descriptionFr]
      : [item.description];
    const technicalId =
      item.preset?.agent_id ?? item.preset?.assistant_id ?? item.preset?.model ?? '';
    const adminDisplayName = getLocalizedModelMetadataDisplayName(
      modelMetadataMap?.get(technicalId),
      lang,
    );
    const itemMatches =
      item.label.toLowerCase().includes(searchTermLower) ||
      localizedFields.some((value) => value?.toLowerCase().includes(searchTermLower)) ||
      technicalId.toLowerCase().includes(searchTermLower) ||
      adminDisplayName.toLowerCase().includes(searchTermLower) ||
      (item.name && item.name.toLowerCase().includes(searchTermLower)) ||
      (item.value && item.value.toLowerCase().includes(searchTermLower)) ||
      item.searchAliases?.some((alias) => alias.toLowerCase().includes(searchTermLower)) ||
      (item.showMarketplace === true &&
        localize != null &&
        [localize('com_agents_marketplace'), localize('com_ui_marketplace')].some((label) =>
          label.toLowerCase().includes(searchTermLower),
        ));

    if (itemMatches) {
      return true;
    }

    if (item.models && item.models.length > 0) {
      return item.models.some((modelId) => {
        if (modelId.name.toLowerCase().includes(searchTermLower)) {
          return true;
        }

        const modelAdminDisplayName = getLocalizedModelMetadataDisplayName(
          modelMetadataMap?.get(modelId.name),
          lang,
        );
        if (modelAdminDisplayName.toLowerCase().includes(searchTermLower)) {
          return true;
        }

        if (isAgentsEndpoint(item.value) && agentsMap && modelId.name in agentsMap) {
          const agentName = agentsMap[modelId.name]?.name;
          return typeof agentName === 'string' && agentName.toLowerCase().includes(searchTermLower);
        }

        if (isAssistantsEndpoint(item.value) && assistantsMap) {
          const endpoint = item.value ?? '';
          const assistant = assistantsMap[endpoint][modelId.name];
          if (assistant && typeof assistant.name === 'string') {
            return assistant.name.toLowerCase().includes(searchTermLower);
          }
          return false;
        }

        return false;
      });
    }

    return false;
  });
}

export function shouldRenderEndpointOption(endpoint: {
  value?: string;
  hasModels?: boolean;
}): boolean {
  return !isAgentsEndpoint(endpoint.value) || endpoint.hasModels === true;
}

export function filterModels(
  endpoint: Endpoint,
  models: string[],
  searchValue: string,
  agentsMap: TAgentsMap | undefined,
  assistantsMap: TAssistantsMap | undefined,
  modelMetadataMap?: Map<string, TModelMetadata>,
  lang?: string | null,
): string[] {
  const searchTermLower = searchValue.trim().toLowerCase();
  if (!searchTermLower) {
    return models;
  }

  return models.filter((modelId) => {
    if (modelId.toLowerCase().includes(searchTermLower)) {
      return true;
    }

    const adminDisplayName = getLocalizedModelMetadataDisplayName(
      modelMetadataMap?.get(modelId),
      lang,
    );
    if (adminDisplayName.toLowerCase().includes(searchTermLower)) {
      return true;
    }

    let modelName = modelId;

    if (isAgentsEndpoint(endpoint.value) && agentsMap && agentsMap[modelId]) {
      modelName = agentsMap[modelId]?.name || modelId;
    } else if (
      isAssistantsEndpoint(endpoint.value) &&
      assistantsMap &&
      assistantsMap[endpoint.value]
    ) {
      const assistant = assistantsMap[endpoint.value][modelId];
      modelName =
        typeof assistant.name === 'string' && assistant.name ? (assistant.name as string) : modelId;
    }

    return modelName.toLowerCase().includes(searchTermLower);
  });
}

export function getModelMetadataKey(spec: TModelSpec): string {
  if (isAgentsEndpoint(spec.preset.endpoint) && spec.preset.agent_id) {
    return spec.preset.agent_id;
  }

  if (isAssistantsEndpoint(spec.preset.endpoint) && spec.preset.assistant_id) {
    return spec.preset.assistant_id;
  }

  return spec.preset.model ?? spec.name;
}

export function getEndpointModelDisplayPresentation({
  endpoint,
  modelId,
  metadata,
  lang,
  fallbackLabel,
}: {
  endpoint: Endpoint;
  modelId: string;
  metadata?: TModelMetadata;
  lang?: string | null;
  fallbackLabel?: string | null;
}) {
  const supportsManagedDisplayName = endpoint.value !== EModelEndpoint.azureOpenAI;

  return getModelDisplayPresentation({
    technicalId: modelId,
    metadata: supportsManagedDisplayName ? metadata : undefined,
    lang,
    fallbackLabel,
  });
}

function createSelectedImageIcon(imageUrl: string, alt: string): React.ReactElement {
  const { src, className } = getBrandedImageProps(imageUrl, 'h-full w-full object-cover');
  return React.createElement(
    'div',
    { className: 'h-5 w-5 overflow-hidden rounded-full' },
    React.createElement('img', { src, alt, className }),
  );
}

function isDefaultNovaAgentId(agentId: string): boolean {
  return agentId === AGENT_IDS.NOVA_DEFAULT || agentId === AGENT_IDS.PROTECTED_B_DEFAULT;
}

export function getSelectedIcon({
  mappedEndpoints,
  selectedValues,
  modelSpecs,
  endpointsConfig,
}: {
  mappedEndpoints: Endpoint[];
  selectedValues: SelectedValues;
  modelSpecs: TModelSpec[];
  endpointsConfig: TEndpointsConfig;
}): React.ReactNode | null {
  const { endpoint, model, modelSpec } = selectedValues;

  if (modelSpec) {
    const spec = modelSpecs.find((s) => s.name === modelSpec);
    if (!spec) {
      return null;
    }
    const { showIconInHeader = true } = spec;
    if (!showIconInHeader) {
      return null;
    }
    return React.createElement(SpecIcon, {
      currentSpec: spec,
      endpointsConfig,
    });
  }

  if (endpoint && model) {
    const selectedEndpoint = mappedEndpoints.find((e) => e.value === endpoint);
    if (!selectedEndpoint) {
      return null;
    }

    const modelIcon = selectedEndpoint.modelIcons?.[model];

    if (modelIcon) {
      return createSelectedImageIcon(modelIcon, model);
    }

    if (isAgentsEndpoint(selectedEndpoint.value) && isDefaultNovaAgentId(model)) {
      return createSelectedImageIcon(OFFICIAL_AGENT_IMAGE_PATH, model);
    }

    return (
      selectedEndpoint.icon ||
      React.createElement(Bot, {
        size: 20,
        className: 'icon-md shrink-0 text-text-primary',
      })
    );
  }

  if (endpoint) {
    const selectedEndpoint = mappedEndpoints.find((e) => e.value === endpoint);
    if (selectedEndpoint && isAgentsEndpoint(selectedEndpoint.value)) {
      return createSelectedImageIcon(OFFICIAL_AGENT_IMAGE_PATH, selectedEndpoint.label);
    }
    return selectedEndpoint?.icon || null;
  }

  return null;
}

export const getDisplayValue = ({
  localize,
  lang,
  mappedEndpoints,
  selectedValues,
  modelSpecs,
  agentsMap,
  modelMetadataMap,
}: {
  localize: ReturnType<typeof useLocalize>;
  lang?: string | null;
  selectedValues: SelectedValues;
  mappedEndpoints: Endpoint[];
  modelSpecs: TModelSpec[];
  agentsMap?: TAgentsMap;
  modelMetadataMap?: Map<string, TModelMetadata>;
}) => {
  if (selectedValues.modelSpec) {
    const spec = modelSpecs.find((s) => s.name === selectedValues.modelSpec);
    const technicalId = spec ? getModelMetadataKey(spec) : selectedValues.modelSpec;
    return getModelDisplayPresentation({
      technicalId,
      metadata: modelMetadataMap?.get(technicalId),
      lang,
      modelSpecLabel: getLocalizedModelSpecLabel(spec, lang),
      fallbackLabel: spec?.name || localize('com_ui_select_model'),
    }).primaryLabel;
  }

  if (selectedValues.model && selectedValues.endpoint) {
    const endpoint = mappedEndpoints.find((e) => e.value === selectedValues.endpoint);
    if (!endpoint) {
      return localize('com_ui_select_model');
    }

    if (
      isAgentsEndpoint(endpoint.value) &&
      endpoint.agentNames &&
      endpoint.agentNames[selectedValues.model]
    ) {
      return getEndpointModelDisplayPresentation({
        endpoint,
        modelId: selectedValues.model,
        metadata: modelMetadataMap?.get(selectedValues.model),
        lang,
        fallbackLabel: endpoint.agentNames[selectedValues.model],
      }).primaryLabel;
    } else if (isAgentsEndpoint(endpoint.value) && agentsMap) {
      const agent = agentsMap[selectedValues.model];
      return getEndpointModelDisplayPresentation({
        endpoint,
        modelId: selectedValues.model,
        metadata: modelMetadataMap?.get(selectedValues.model),
        lang,
        fallbackLabel: getLocalizedAgentName({ agent, lang }),
      }).primaryLabel;
    }

    if (
      isAssistantsEndpoint(endpoint.value) &&
      endpoint.assistantNames &&
      endpoint.assistantNames[selectedValues.model]
    ) {
      return getEndpointModelDisplayPresentation({
        endpoint,
        modelId: selectedValues.model,
        metadata: modelMetadataMap?.get(selectedValues.model),
        lang,
        fallbackLabel: endpoint.assistantNames[selectedValues.model],
      }).primaryLabel;
    }

    return getEndpointModelDisplayPresentation({
      endpoint,
      modelId: selectedValues.model,
      metadata: modelMetadataMap?.get(selectedValues.model),
      lang,
    }).primaryLabel;
  }

  if (selectedValues.endpoint) {
    const endpoint = mappedEndpoints.find((e) => e.value === selectedValues.endpoint);
    return endpoint?.label || localize('com_ui_select_model');
  }

  return localize('com_ui_select_model');
};
