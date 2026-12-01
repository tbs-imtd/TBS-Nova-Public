import { useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import {
  Permissions,
  alternateName,
  PermissionBits,
  EModelEndpoint,
  PermissionTypes,
  isAgentsEndpoint,
  getConfigDefaults,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import type { TAssistantsMap, TEndpointsConfig } from 'librechat-data-provider';
import type { MentionOption } from '~/common';
import {
  useGetPresetsQuery,
  useGetEndpointsQuery,
  useListAgentsQuery,
  useGetStartupConfig,
} from '~/data-provider';
import useAssistantListMap from '~/hooks/Assistants/useAssistantListMap';
import {
  getAllowedModelsForClassification,
  getAllowedProvidersForClassification,
  getConversationClassificationTarget,
  getLocalizedModelSpecDescription,
  getLocalizedModelSpecLabel,
  getPresetTitle,
  isAgentAllowedForClassification,
  mapEndpoints,
  shouldHideLegacyNovaAgent,
} from '~/utils';
import { EndpointIcon } from '~/components/Endpoints';
import useHasAccess from '~/hooks/Roles/useHasAccess';
import store from '~/store';
import { filterMentionEndpoints } from './mentions';
import { getModelPickerEndpoints, getModelPickerSpecs } from '~/utils/modelPickerConfig';

const defaultInterface = getConfigDefaults().interface;

const assistantMapFn =
  ({
    endpoint,
    assistantMap,
    endpointsConfig,
  }: {
    endpoint: EModelEndpoint | string;
    assistantMap: TAssistantsMap;
    endpointsConfig: TEndpointsConfig;
  }) =>
  ({ id, name, description }) => ({
    type: endpoint,
    label: name ?? '',
    value: id,
    description: description ?? '',
    icon: EndpointIcon({
      conversation: { assistant_id: id, endpoint },
      containerClassName: 'shadow-stroke overflow-hidden rounded-full',
      endpointsConfig: endpointsConfig,
      context: 'menu-item',
      assistantMap,
      size: 20,
    }),
  });

export default function useMentions({
  assistantMap,
  includeAssistants,
  index = 0,
}: {
  assistantMap: TAssistantsMap;
  includeAssistants: boolean;
  index?: number;
}) {
  const hasAgentAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.USE,
  });

  const conversation = useRecoilValue(store.conversationByKeySelector(index));
  const lang = useRecoilValue(store.lang);
  const { data: presets, isLoading: isLoadingPresets } = useGetPresetsQuery();
  const { data: modelsConfig, isLoading: isLoadingModels } = useGetModelsQuery();
  const { data: startupConfig, isLoading: isLoadingStartup } = useGetStartupConfig();
  const { data: endpointsConfig, isLoading: isLoadingEndpoints } = useGetEndpointsQuery();
  const { data: endpoints = [] } = useGetEndpointsQuery({
    select: mapEndpoints,
  });
  const listMap = useAssistantListMap((res) =>
    res.data.map(({ id, name, description }) => ({
      id,
      name,
      description,
    })),
  );
  const interfaceConfig = useMemo(
    () => ({
      ...defaultInterface,
      ...(startupConfig?.interface ?? {}),
    }),
    [startupConfig?.interface],
  );
  const dataClassification = useMemo(
    () =>
      getConversationClassificationTarget({
        startupConfig,
        conversation,
      }),
    [conversation, startupConfig],
  );
  const includedEndpoints = useMemo(
    () => new Set(getModelPickerEndpoints(startupConfig?.modelSpecs, dataClassification) ?? []),
    [startupConfig?.modelSpecs, dataClassification],
  );
  const validEndpoints = useMemo(() => {
    const candidateEndpoints = filterMentionEndpoints({
      endpoints,
      includedEndpoints,
      includeAssistants,
      hasAgentAccess,
    });
    const allowedProviders = new Set(
      getAllowedProvidersForClassification({
        startupConfig,
        dataClassification,
        providers: candidateEndpoints,
      }),
    );

    return candidateEndpoints.filter((endpoint) => {
      if (isAgentsEndpoint(endpoint)) {
        return true;
      }
      if (isAssistantsEndpoint(endpoint)) {
        return dataClassification === 'unclassified';
      }
      return allowedProviders.has(endpoint);
    });
  }, [
    dataClassification,
    endpoints,
    hasAgentAccess,
    includeAssistants,
    includedEndpoints,
    startupConfig,
  ]);
  const validEndpointSet = useMemo(() => new Set(validEndpoints), [validEndpoints]);
  const hasAgentModelSpec = useMemo(
    () =>
      (startupConfig?.modelSpecs?.list ?? []).some((spec) =>
        isAgentsEndpoint(spec.preset?.endpoint),
      ),
    [startupConfig?.modelSpecs?.list],
  );
  const hasAgentPreset = useMemo(
    () => (presets ?? []).some((preset) => isAgentsEndpoint(preset.endpoint)),
    [presets],
  );
  const agentQueryEnabled =
    hasAgentAccess &&
    (hasAgentModelSpec ||
      hasAgentPreset ||
      (interfaceConfig.modelSelect === true &&
        (includedEndpoints.size === 0 || includedEndpoints.has(EModelEndpoint.agents))));
  const { data: agentsList = null, isLoading: isLoadingAgents } = useListAgentsQuery(
    { requiredPermission: PermissionBits.VIEW },
    {
      enabled: agentQueryEnabled,
      select: (res) => {
        const { data } = res;
        return data
          .filter(
            (agent) =>
              isAgentAllowedForClassification({
                startupConfig,
                dataClassification,
                agent,
              }) && !shouldHideLegacyNovaAgent(startupConfig, agent.id),
          )
          .map(({ id, name, avatar }) => ({
            value: id,
            label: name ?? '',
            type: EModelEndpoint.agents,
            icon: EndpointIcon({
              conversation: {
                agent_id: id,
                endpoint: EModelEndpoint.agents,
                iconURL: avatar?.filepath,
              },
              containerClassName: 'shadow-stroke overflow-hidden rounded-full',
              endpointsConfig: endpointsConfig,
              context: 'menu-item',
              size: 20,
            }),
          }));
      },
    },
  );
  const assistantListMap = useMemo(
    () => ({
      [EModelEndpoint.assistants]:
        dataClassification === 'unclassified'
          ? listMap[EModelEndpoint.assistants]
              ?.map(
                assistantMapFn({
                  endpoint: EModelEndpoint.assistants,
                  assistantMap,
                  endpointsConfig,
                }),
              )
              .filter(Boolean)
          : [],
      [EModelEndpoint.azureAssistants]:
        dataClassification === 'unclassified'
          ? listMap[EModelEndpoint.azureAssistants]
              ?.map(
                assistantMapFn({
                  endpoint: EModelEndpoint.azureAssistants,
                  assistantMap,
                  endpointsConfig,
                }),
              )
              .filter(Boolean)
          : [],
    }),
    [listMap, assistantMap, dataClassification, endpointsConfig],
  );

  const visibleAgentIds = useMemo(
    () => new Set((agentsList ?? []).map((agent) => agent.value)),
    [agentsList],
  );

  const visibleModelsConfig = useMemo(
    () =>
      validEndpoints.reduce<Record<string, string[]>>((acc, endpoint) => {
        if (isAgentsEndpoint(endpoint) || isAssistantsEndpoint(endpoint)) {
          return acc;
        }
        acc[endpoint] = getAllowedModelsForClassification({
          startupConfig,
          dataClassification,
          provider: endpoint,
          modelsByProvider: modelsConfig,
        });
        return acc;
      }, {}),
    [dataClassification, modelsConfig, startupConfig, validEndpoints],
  );

  const modelSpecs = useMemo(() => {
    const specs = getModelPickerSpecs(
      startupConfig?.modelSpecs,
      dataClassification,
      conversation?.interactionMode,
    );
    const modelsByProvider = specs.reduce<Record<string, string[]>>((acc, spec) => {
      const endpoint = spec.preset?.endpoint ?? '';
      const model = spec.preset?.model ?? '';
      if (endpoint && model) {
        acc[endpoint] = [...new Set([...(acc[endpoint] ?? []), model])];
      }
      return acc;
    }, {});
    const allowedProviders = new Set(
      getAllowedProvidersForClassification({
        startupConfig,
        dataClassification,
        providers: specs.map((spec) => spec.preset?.endpoint ?? ''),
      }),
    );

    return specs.filter((spec) => {
      const endpoint = spec.preset?.endpoint ?? '';
      if (!endpoint) {
        return false;
      }
      if (isAgentsEndpoint(endpoint)) {
        return !!spec.preset.agent_id && visibleAgentIds.has(spec.preset.agent_id);
      }
      if (isAssistantsEndpoint(endpoint)) {
        return dataClassification === 'unclassified';
      }
      if (!allowedProviders.has(endpoint)) {
        return false;
      }

      const model = spec.preset?.model ?? '';
      return (
        !model ||
        getAllowedModelsForClassification({
          startupConfig,
          dataClassification,
          provider: endpoint,
          modelsByProvider,
        }).includes(model)
      );
    });
  }, [dataClassification, startupConfig, visibleAgentIds, conversation?.interactionMode]);

  const visiblePresets = useMemo(
    () =>
      (presets ?? []).filter((preset) => {
        const endpoint = preset.endpoint ?? '';
        if (!endpoint) {
          return false;
        }
        if (isAgentsEndpoint(endpoint)) {
          return !!preset.agent_id && visibleAgentIds.has(preset.agent_id);
        }
        if (isAssistantsEndpoint(endpoint)) {
          return dataClassification === 'unclassified';
        }

        const model = preset.model ?? '';
        return (
          validEndpointSet.has(endpoint) &&
          (!model || (visibleModelsConfig[endpoint] ?? []).includes(model))
        );
      }),
    [dataClassification, presets, validEndpointSet, visibleAgentIds, visibleModelsConfig],
  );

  const options: MentionOption[] = useMemo(() => {
    const modelOptions = validEndpoints.flatMap((endpoint) => {
      if (isAssistantsEndpoint(endpoint) || isAgentsEndpoint(endpoint)) {
        return [];
      }

      if (interfaceConfig.modelSelect !== true) {
        return [];
      }

      const models = (visibleModelsConfig[endpoint] ?? []).map((model) => ({
        value: endpoint,
        label: model,
        type: 'model' as const,
        icon: EndpointIcon({
          conversation: { endpoint, model },
          endpointsConfig,
          context: 'menu-item',
          size: 20,
        }),
      }));
      return models;
    });

    const mentions = [
      ...(modelSpecs.length > 0 ? modelSpecs : []).map((modelSpec) => ({
        value: modelSpec.name,
        label: getLocalizedModelSpecLabel(modelSpec, lang),
        description: getLocalizedModelSpecDescription(modelSpec, lang),
        icon: EndpointIcon({
          conversation: {
            ...modelSpec.preset,
            iconURL: modelSpec.iconURL,
          },
          endpointsConfig,
          context: 'menu-item',
          size: 20,
        }),
        type: 'modelSpec' as const,
      })),
      ...(interfaceConfig.modelSelect === true ? validEndpoints : []).map((endpoint) => ({
        value: endpoint,
        label: alternateName[endpoint as string] ?? endpoint ?? '',
        type: 'endpoint' as const,
        icon: EndpointIcon({
          conversation: { endpoint },
          endpointsConfig,
          context: 'menu-item',
          size: 20,
        }),
      })),
      ...(interfaceConfig.modelSelect === true && validEndpointSet.has(EModelEndpoint.agents)
        ? (agentsList ?? [])
        : []),
      ...(endpointsConfig?.[EModelEndpoint.assistants] &&
      includeAssistants &&
      validEndpointSet.has(EModelEndpoint.assistants) &&
      interfaceConfig.modelSelect === true
        ? assistantListMap[EModelEndpoint.assistants] || []
        : []),
      ...(endpointsConfig?.[EModelEndpoint.azureAssistants] &&
      includeAssistants &&
      validEndpointSet.has(EModelEndpoint.azureAssistants) &&
      interfaceConfig.modelSelect === true
        ? assistantListMap[EModelEndpoint.azureAssistants] || []
        : []),
      ...((interfaceConfig.modelSelect === true && interfaceConfig.presets === true
        ? visiblePresets
        : []
      )?.map((preset, index) => ({
        value: preset.presetId ?? `preset-${index}`,
        label: preset.title ?? preset.modelLabel ?? preset.chatGptLabel ?? '',
        description: getPresetTitle(preset, true),
        icon: EndpointIcon({
          conversation: preset,
          containerClassName: 'shadow-stroke overflow-hidden rounded-full',
          endpointsConfig: endpointsConfig,
          context: 'menu-item',
          assistantMap,
          size: 20,
        }),
        type: 'preset' as const,
      })) ?? []),
      ...modelOptions,
    ];

    return mentions;
  }, [
    visiblePresets,
    modelSpecs,
    lang,
    agentsList,
    assistantMap,
    visibleModelsConfig,
    validEndpoints,
    validEndpointSet,
    endpointsConfig,
    assistantListMap,
    includeAssistants,
    interfaceConfig.presets,
    interfaceConfig.modelSelect,
  ]);

  const isLoading =
    isLoadingPresets ||
    isLoadingModels ||
    isLoadingStartup ||
    isLoadingEndpoints ||
    (agentQueryEnabled && isLoadingAgents);

  return {
    options,
    presets: visiblePresets,
    isLoading,
    modelSpecs,
    agentsList,
    modelsConfig: visibleModelsConfig,
    endpointsConfig,
    assistantListMap,
  };
}
