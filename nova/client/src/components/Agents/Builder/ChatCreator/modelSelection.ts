import { EModelEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type t from 'librechat-data-provider';

export const getBuilderProviderKeys = (
  endpointsConfig: t.TEndpointsConfig,
  modelsByProvider: t.TModelsConfig,
): string[] => {
  const config = endpointsConfig ?? {};
  const agentsEndpoint = config[EModelEndpoint.agents] as
    | { allowedProviders?: string[] }
    | undefined;
  const allowedProviderList = (agentsEndpoint?.allowedProviders ?? []) as string[];
  const allowedProviders = new Set(allowedProviderList);

  return Object.keys(config)
    .filter((key) => {
      if (key === EModelEndpoint.agents || isAssistantsEndpoint(key)) {
        return false;
      }
      if (allowedProviders.size > 0 && !allowedProviders.has(key)) {
        return false;
      }
      return (modelsByProvider[key]?.length ?? 0) > 0;
    })
    .sort((left, right) => left.localeCompare(right));
};

export const resolveBuilderModelSelection = (
  preferredProvider: string,
  preferredModel: string,
  providerKeys: string[],
  modelsByProvider: t.TModelsConfig,
): { provider: string; model: string } => {
  const provider = providerKeys.includes(preferredProvider)
    ? preferredProvider
    : (providerKeys[0] ?? '');
  const models = provider ? (modelsByProvider[provider] ?? []) : [];
  const model = models.includes(preferredModel) ? preferredModel : (models[0] ?? '');

  return { provider, model };
};

export const hasResolvedBuilderModels = (
  modelsByProvider: t.TModelsConfig,
  fetchedAfterMount: boolean,
): boolean =>
  fetchedAfterMount ||
  Object.values(modelsByProvider).some((models) => Array.isArray(models) && models.length > 0);
