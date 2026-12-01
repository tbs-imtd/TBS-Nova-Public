import { useCallback } from 'react';
import { EModelEndpoint } from 'librechat-data-provider';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import type { TAssistantsMap, TEndpointsConfig } from 'librechat-data-provider';
import { useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import { resolveNewChatDefaultPreset } from '~/utils';
import { useAgentsMapContext, useAssistantsMapContext } from '~/Providers';
import useAssistantListMap from '~/hooks/Assistants/useAssistantListMap';
import { useAgentsMap, useAuthContext } from '~/hooks';

export default function useResolvedNewChatDefault() {
  const { data: startupConfig } = useGetStartupConfig();
  const { user, isAuthenticated } = useAuthContext();
  const { data: endpointsConfig = {} as TEndpointsConfig } = useGetEndpointsQuery();
  const { data: modelsConfig } = useGetModelsQuery();
  const contextAgentsMap = useAgentsMapContext();
  const assistantsMap = useAssistantsMapContext();
  const assistantsListMap = useAssistantListMap();
  const lazyAgentsMap = useAgentsMap({
    isAuthenticated,
    enabled: user?.newChatDefault?.type === 'agent' || user?.newChatDefault?.type === 'spec',
  });
  const agentsMap = contextAgentsMap ?? lazyAgentsMap;

  const resolveNewChatDefault = useCallback(() => {
    const resolvedAssistantsMap = {
      [EModelEndpoint.assistants]:
        assistantsListMap[EModelEndpoint.assistants] == null
          ? undefined
          : assistantsMap?.[EModelEndpoint.assistants],
      [EModelEndpoint.azureAssistants]:
        assistantsListMap[EModelEndpoint.azureAssistants] == null
          ? undefined
          : assistantsMap?.[EModelEndpoint.azureAssistants],
    } as TAssistantsMap | undefined;

    return resolveNewChatDefaultPreset({
      newChatDefault: user?.newChatDefault,
      modelSpecs: startupConfig?.modelSpecs?.list,
      agentsMap,
      assistantsMap: resolvedAssistantsMap,
      modelsConfig,
      endpointsConfig,
      startupConfig,
    });
  }, [
    user?.newChatDefault,
    agentsMap,
    assistantsMap,
    assistantsListMap,
    modelsConfig,
    endpointsConfig,
    startupConfig,
  ]);

  return { resolveNewChatDefault };
}
