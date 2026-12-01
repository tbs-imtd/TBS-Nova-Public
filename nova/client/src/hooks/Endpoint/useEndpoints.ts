import React, { useMemo, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import {
  Permissions,
  alternateName,
  EModelEndpoint,
  PermissionTypes,
  getEndpointField,
  getConfigDefaults,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import type {
  TEndpointsConfig,
  TAssistantsMap,
  TStartupConfig,
  Assistant,
  Agent,
} from 'librechat-data-provider';
import type { Endpoint } from '~/common';
import { useGetEndpointsQuery } from '~/data-provider';
import { getModelPickerEndpoints } from '~/utils/modelPickerConfig';
import {
  OFFICIAL_AGENT_IMAGE_PATH,
  getAllowedModelsForClassification,
  getAllowedProvidersForClassification,
  getIconKey,
  getLocalizedAgentName,
  isAgentAllowedForClassification,
  isOfficialAgent,
  mapEndpoints,
  shouldHideLegacyNovaAgent,
} from '~/utils';
import { useHasAccess, useLocalize } from '~/hooks';
import store from '~/store';
import { icons } from './Icons';

const defaultInterface = getConfigDefaults().interface;

export const useEndpoints = ({
  agents,
  assistantsMap,
  dataClassification,
  endpointsConfig,
  startupConfig,
}: {
  agents?: Agent[] | null;
  assistantsMap?: TAssistantsMap;
  dataClassification?: 'unclassified' | 'protected_b';
  endpointsConfig: TEndpointsConfig;
  startupConfig: TStartupConfig | undefined;
}) => {
  const lang = useRecoilValue(store.lang);
  const localize = useLocalize();
  const modelsQuery = useGetModelsQuery();
  const { data: endpoints = [] } = useGetEndpointsQuery({ select: mapEndpoints });
  const interfaceConfig = useMemo(
    () => ({
      ...defaultInterface,
      ...(startupConfig?.interface ?? {}),
    }),
    [startupConfig?.interface],
  );
  const includedEndpoints = useMemo(
    () => new Set(getModelPickerEndpoints(startupConfig?.modelSpecs, dataClassification) ?? []),
    [startupConfig?.modelSpecs, dataClassification],
  );

  const hasAgentAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.USE,
  });

  const assistants: Assistant[] = useMemo(
    () => Object.values(assistantsMap?.[EModelEndpoint.assistants] ?? {}),
    [assistantsMap],
  );

  const azureAssistants: Assistant[] = useMemo(
    () => Object.values(assistantsMap?.[EModelEndpoint.azureAssistants] ?? {}),
    [assistantsMap],
  );

  const filteredEndpoints = useMemo(() => {
    if (!interfaceConfig.modelSelect) {
      return [];
    }
    const allowedProviders = new Set(
      getAllowedProvidersForClassification({
        startupConfig,
        dataClassification,
        providers: endpoints,
      }),
    );
    const result: EModelEndpoint[] = [];
    for (let i = 0; i < endpoints.length; i++) {
      if (endpoints[i] === EModelEndpoint.agents && !hasAgentAccess) {
        continue;
      }
      if (isAssistantsEndpoint(endpoints[i]) && dataClassification === 'protected_b') {
        continue;
      }
      if (
        endpoints[i] !== EModelEndpoint.agents &&
        endpoints[i] !== EModelEndpoint.assistants &&
        endpoints[i] !== EModelEndpoint.azureAssistants &&
        !allowedProviders.has(endpoints[i])
      ) {
        continue;
      }
      if (includedEndpoints.size > 0 && !includedEndpoints.has(endpoints[i])) {
        continue;
      }
      result.push(endpoints[i]);
    }

    return result;
  }, [
    dataClassification,
    endpoints,
    hasAgentAccess,
    includedEndpoints,
    interfaceConfig.modelSelect,
    startupConfig,
  ]);

  const endpointRequiresUserKey = useCallback(
    (ep: string) => {
      return !!getEndpointField(endpointsConfig, ep, 'userProvide');
    },
    [endpointsConfig],
  );

  const mappedEndpoints: Endpoint[] = useMemo(() => {
    return filteredEndpoints.map((ep) => {
      const endpointType = getEndpointField(endpointsConfig, ep, 'type');
      const iconKey = getIconKey({ endpoint: ep, endpointsConfig, endpointType });
      const Icon = icons[iconKey];
      const endpointIconURL = getEndpointField(endpointsConfig, ep, 'iconURL');
      const allowedModels = getAllowedModelsForClassification({
        startupConfig,
        dataClassification,
        provider: ep,
        modelsByProvider: modelsQuery.data,
      });
      const visibleAgents =
        ep !== EModelEndpoint.agents || !agents
          ? []
          : agents.filter(
              (agent) =>
                isAgentAllowedForClassification({
                  startupConfig,
                  dataClassification,
                  agent,
                }) && !shouldHideLegacyNovaAgent(startupConfig, agent.id),
            );
      const showAgentMarketplace = ep === EModelEndpoint.agents;
      const hasModels =
        (ep === EModelEndpoint.agents && (visibleAgents.length > 0 || showAgentMarketplace)) ||
        (ep === EModelEndpoint.assistants && assistants?.length > 0) ||
        (ep !== EModelEndpoint.assistants && allowedModels.length > 0);

      // Base result object with formatted default icon
      const result: Endpoint = {
        value: ep,
        label:
          ep === EModelEndpoint.agents ? localize('com_endpoint_agents') : alternateName[ep] || ep,
        hasModels,
        showMarketplace: showAgentMarketplace,
        searchAliases: showAgentMarketplace ? ['agent marketplace', 'marketplace'] : undefined,
        icon: Icon
          ? React.createElement(Icon, {
              size: 20,
              className: 'text-text-primary shrink-0 icon-md',
              iconURL: endpointIconURL,
              endpoint: ep,
            })
          : null,
      };

      // Handle agents case
      if (ep === EModelEndpoint.agents && visibleAgents.length > 0) {
        result.models = visibleAgents.map((agent) => ({
          name: agent.id,
          isGlobal: agent.isPublic ?? false,
        }));
        result.agentNames = visibleAgents.reduce((acc, agent) => {
          acc[agent.id] = getLocalizedAgentName({ agent, lang }) || agent.id;
          return acc;
        }, {});
        result.modelIcons = visibleAgents.reduce((acc, agent) => {
          acc[agent.id] = isOfficialAgent(agent)
            ? OFFICIAL_AGENT_IMAGE_PATH
            : agent?.avatar?.filepath;
          return acc;
        }, {});
      }

      // Handle assistants case
      else if (ep === EModelEndpoint.assistants && assistants.length > 0) {
        result.models = assistants.map((assistant: { id: string }) => ({
          name: assistant.id,
          isGlobal: false,
        }));
        result.assistantNames = assistants.reduce(
          (acc: Record<string, string>, assistant: Assistant) => {
            acc[assistant.id] = assistant.name || '';
            return acc;
          },
          {},
        );
        result.modelIcons = assistants.reduce(
          (acc: Record<string, string | undefined>, assistant: Assistant) => {
            acc[assistant.id] = assistant.metadata?.avatar;
            return acc;
          },
          {},
        );
      } else if (ep === EModelEndpoint.azureAssistants && azureAssistants.length > 0) {
        result.models = azureAssistants.map((assistant: { id: string }) => ({
          name: assistant.id,
          isGlobal: false,
        }));
        result.assistantNames = azureAssistants.reduce(
          (acc: Record<string, string>, assistant: Assistant) => {
            acc[assistant.id] = assistant.name || '';
            return acc;
          },
          {},
        );
        result.modelIcons = azureAssistants.reduce(
          (acc: Record<string, string | undefined>, assistant: Assistant) => {
            acc[assistant.id] = assistant.metadata?.avatar;
            return acc;
          },
          {},
        );
      }

      // For other endpoints with models from the modelsQuery
      else if (
        ep !== EModelEndpoint.agents &&
        ep !== EModelEndpoint.assistants &&
        allowedModels.length > 0
      ) {
        result.models = allowedModels.map((model) => ({
          name: model,
          isGlobal: false,
        }));
      }

      return result;
    });
  }, [
    filteredEndpoints,
    endpointsConfig,
    modelsQuery.data,
    agents,
    assistants,
    azureAssistants,
    dataClassification,
    lang,
    localize,
    startupConfig,
  ]);

  return {
    mappedEndpoints,
    endpointRequiresUserKey,
  };
};

export default useEndpoints;
