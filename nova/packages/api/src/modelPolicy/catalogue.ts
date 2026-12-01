import crypto from 'crypto';
import {
  EModelEndpoint,
  extractEnvVariable,
  MAX_MODEL_CATALOGUE_ENTRIES,
  deploymentModelDefinitionSchema,
  deploymentModelPolicyConfigSchema,
} from 'librechat-data-provider';
import type {
  TEndpoint,
  TAzureBaseSchema,
  ModelPolicyAssignments,
  DeploymentModelDefinition,
  DeploymentModelCatalogue,
  DeploymentModelCatalogueEntry,
  DeploymentModelCatalogueResponse,
} from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import { validateFoundryIdentityURL } from '~/auth/foundry';

type Availability = Pick<DeploymentModelCatalogueEntry, 'availability' | 'availabilityReasonCode'>;

const defaultDiscoveredModelCapabilities: DeploymentModelDefinition['capabilities'] = {
  classifications: ['unclassified'],
  reasoningEfforts: [],
  verbosityLevels: [],
  supportsTools: false,
  supportsVision: false,
  supportsCodeInterpreter: false,
  supportsWebSearch: false,
  supportsDeepResearch: false,
};

export class InvalidDeploymentModelPolicyConfigError extends Error {
  constructor(readonly reason: 'missing' | 'invalid') {
    super(`Deployment model policy configuration is ${reason}`);
    this.name = 'InvalidDeploymentModelPolicyConfigError';
  }
}

const environmentVariablePattern = /^\$\{([A-Z][A-Z0-9_]*)\}$/;

const isResolvedValue = (value: string | undefined): boolean => {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }

  const environmentVariable = value.match(environmentVariablePattern)?.[1];
  if (!environmentVariable) {
    return true;
  }

  const resolvedValue = process.env[environmentVariable];
  return typeof resolvedValue === 'string' && resolvedValue.trim().length > 0;
};

const hasConfiguredModel = (models: TEndpoint['models'], model: string): boolean =>
  models.default.some((entry) => (typeof entry === 'string' ? entry : entry.name) === model);

const hasConfiguredAzureAuth = (group: TAzureBaseSchema): boolean => {
  if (!group.authType || group.authType === 'apiKey') {
    return isResolvedValue(group.apiKey);
  }
  if (
    (group.authType !== 'managedIdentity' && group.authType !== 'azureCli') ||
    group.apiKey ||
    group.serverless !== true ||
    group.assistants === true ||
    (group.authType === 'azureCli' && process.env.NODE_ENV === 'production')
  ) {
    return false;
  }

  // Catalogue availability checks configuration, not live token acquisition or Azure RBAC.
  try {
    validateFoundryIdentityURL(extractEnvVariable(group.baseURL ?? ''));
    return true;
  } catch {
    return false;
  }
};

const getAzureAvailability = (appConfig: AppConfig, model: string): Availability => {
  const azureConfig = appConfig.endpoints?.[EModelEndpoint.azureOpenAI];
  if (!azureConfig) {
    return { availability: 'unavailable', availabilityReasonCode: 'endpoint_not_configured' };
  }
  if (!azureConfig.modelNames.includes(model)) {
    return { availability: 'unavailable', availabilityReasonCode: 'model_not_deployed' };
  }

  const groupName = azureConfig.modelGroupMap[model]?.group;
  const group = groupName ? azureConfig.groupMap[groupName] : undefined;
  if (!group || !hasConfiguredAzureAuth(group)) {
    return {
      availability: 'misconfigured',
      availabilityReasonCode: 'deployment_configuration_unresolved',
    };
  }

  const modelConfig = group.models[model];
  const modelDeploymentName =
    typeof modelConfig === 'object' ? modelConfig.deploymentName : undefined;
  const hasResolvedEndpoint = group.serverless
    ? isResolvedValue(group.baseURL)
    : isResolvedValue(group.instanceName) &&
      isResolvedValue(group.deploymentName ?? modelDeploymentName);
  if (!hasResolvedEndpoint) {
    return {
      availability: 'misconfigured',
      availabilityReasonCode: 'deployment_configuration_unresolved',
    };
  }

  return { availability: 'available' };
};

const getCustomEndpointAvailability = (
  appConfig: AppConfig,
  endpointName: string,
  model: string,
): Availability => {
  const endpoints = appConfig.endpoints?.[EModelEndpoint.custom];
  const endpoint = endpoints?.find((candidate) => candidate.name === endpointName);
  if (!endpoint) {
    return { availability: 'unavailable', availabilityReasonCode: 'endpoint_not_configured' };
  }
  if (!endpoint.models || !hasConfiguredModel(endpoint.models, model)) {
    return { availability: 'unavailable', availabilityReasonCode: 'model_not_deployed' };
  }
  if (!isResolvedValue(endpoint.apiKey) || !isResolvedValue(endpoint.baseURL)) {
    return {
      availability: 'misconfigured',
      availabilityReasonCode: 'deployment_configuration_unresolved',
    };
  }
  return { availability: 'available' };
};

const getBuiltInEndpointAvailability = (
  appConfig: AppConfig,
  endpoint: string,
  model: string,
): Availability => {
  const endpoints = appConfig.endpoints;
  if (endpoint === EModelEndpoint.bedrock) {
    if (!endpoints?.bedrock) {
      return { availability: 'unavailable', availabilityReasonCode: 'endpoint_not_configured' };
    }
    const configuredModels = appConfig.config.endpoints?.bedrock?.models;
    if (configuredModels && !configuredModels.includes(model)) {
      return { availability: 'unavailable', availabilityReasonCode: 'model_not_deployed' };
    }
    return { availability: 'available' };
  }

  if (endpoint === EModelEndpoint.assistants || endpoint === EModelEndpoint.azureAssistants) {
    const endpointConfig =
      endpoint === EModelEndpoint.assistants ? endpoints?.assistants : endpoints?.azureAssistants;
    if (!endpointConfig) {
      return { availability: 'unavailable', availabilityReasonCode: 'endpoint_not_configured' };
    }
    if (endpointConfig.models && !hasConfiguredModel(endpointConfig.models, model)) {
      return { availability: 'unavailable', availabilityReasonCode: 'model_not_deployed' };
    }
    return { availability: 'available' };
  }

  const configured =
    (endpoint === EModelEndpoint.openAI && endpoints?.openAI) ||
    (endpoint === EModelEndpoint.google && endpoints?.google) ||
    (endpoint === EModelEndpoint.anthropic && endpoints?.anthropic) ||
    (endpoint === EModelEndpoint.agents && endpoints?.agents);
  return configured
    ? { availability: 'available' }
    : { availability: 'unavailable', availabilityReasonCode: 'endpoint_not_configured' };
};

const getAvailability = (
  appConfig: AppConfig,
  definition: DeploymentModelDefinition,
): Availability => {
  if (definition.endpoint === EModelEndpoint.azureOpenAI) {
    return getAzureAvailability(appConfig, definition.model);
  }

  const customEndpoints = appConfig.endpoints?.[EModelEndpoint.custom];
  if (customEndpoints?.some((endpoint) => endpoint.name === definition.endpoint)) {
    return getCustomEndpointAvailability(appConfig, definition.endpoint, definition.model);
  }

  return getBuiltInEndpointAvailability(appConfig, definition.endpoint, definition.model);
};

const buildModelDefinitions = (
  appConfig: AppConfig,
  configuredDefinitions: DeploymentModelDefinition[],
): DeploymentModelDefinition[] => {
  const definitions = [...configuredDefinitions];
  const configuredAzureModels = configuredDefinitions.reduce<Set<string>>((models, definition) => {
    if (definition.endpoint === EModelEndpoint.azureOpenAI) {
      models.add(definition.model);
    }
    return models;
  }, new Set<string>());

  for (const model of appConfig.endpoints?.[EModelEndpoint.azureOpenAI]?.modelNames ?? []) {
    if (configuredAzureModels.has(model)) {
      continue;
    }
    configuredAzureModels.add(model);
    const parsedDefinition = deploymentModelDefinitionSchema.safeParse({
      id: `${EModelEndpoint.azureOpenAI}:${model}`,
      label: model,
      provider: 'azure',
      endpoint: EModelEndpoint.azureOpenAI,
      model,
      capabilities: defaultDiscoveredModelCapabilities,
    });
    if (!parsedDefinition.success || parsedDefinition.data.model !== model) {
      throw new InvalidDeploymentModelPolicyConfigError('invalid');
    }
    definitions.push(parsedDefinition.data);
  }

  return definitions;
};

const buildCatalogueVersion = (
  models: DeploymentModelCatalogueEntry[],
  fallbackAssignments: ModelPolicyAssignments,
): string =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify({ schemaVersion: 1, models, fallbackAssignments }))
    .digest('hex');

export const buildDeploymentModelCatalogue = (
  appConfig: AppConfig,
  now = new Date(),
): DeploymentModelCatalogueResponse => {
  const rawConfig = appConfig.config.modelPolicy;
  if (!rawConfig) {
    throw new InvalidDeploymentModelPolicyConfigError('missing');
  }

  const parsedConfig = deploymentModelPolicyConfigSchema.safeParse(rawConfig);
  if (!parsedConfig.success) {
    throw new InvalidDeploymentModelPolicyConfigError('invalid');
  }

  const modelDefinitions = buildModelDefinitions(appConfig, parsedConfig.data.models);
  if (modelDefinitions.length > MAX_MODEL_CATALOGUE_ENTRIES) {
    throw new InvalidDeploymentModelPolicyConfigError('invalid');
  }

  const models = modelDefinitions
    .map((definition) => ({ ...definition, ...getAvailability(appConfig, definition) }))
    .sort((left, right) => left.id.localeCompare(right.id));
  const catalogue: DeploymentModelCatalogue = {
    schemaVersion: 1,
    catalogueVersion: buildCatalogueVersion(models, parsedConfig.data.fallbackAssignments),
    generatedAt: now.toISOString(),
    models,
    fallbackAssignments: parsedConfig.data.fallbackAssignments,
  };

  const deploymentStatus = models.reduce<DeploymentModelCatalogueResponse['deploymentStatus']>(
    (status, model) => {
      if (model.availability === 'available') {
        status.availableModels += 1;
      } else if (model.availability === 'unavailable') {
        status.unavailableModels += 1;
        status.state = 'degraded';
      } else {
        status.misconfiguredModels += 1;
        status.state = 'degraded';
      }
      return status;
    },
    {
      state: 'ready',
      availableModels: 0,
      unavailableModels: 0,
      misconfiguredModels: 0,
    },
  );

  return { catalogue, deploymentStatus };
};
