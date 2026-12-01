import { EModelEndpoint } from 'librechat-data-provider';
import type { AgentModelParameters } from 'librechat-data-provider';

const generalAgentModelParameterKeys = new Set(['max_tokens']);
const azureGPT5AgentModelParameterKeys = new Set(['max_tokens']);

export function isAzureGPT5AgentModel(provider: string, model: string) {
  return provider === EModelEndpoint.azureOpenAI && /^gpt-5(?:[.-]|$)/i.test(model.trim());
}

export function getVisibleAgentModelParameterKeys(provider: string, model: string) {
  return isAzureGPT5AgentModel(provider, model)
    ? azureGPT5AgentModelParameterKeys
    : generalAgentModelParameterKeys;
}

export function getAgentModelMaxTokens(modelParameters?: AgentModelParameters | null) {
  const params = (modelParameters ?? {}) as Record<string, unknown>;
  const legacyValue = params.max_tokens;

  if (typeof legacyValue === 'number') {
    return legacyValue;
  }

  return typeof modelParameters?.max_output_tokens === 'number'
    ? modelParameters.max_output_tokens
    : null;
}

export function setAgentModelMaxTokens(
  modelParameters: AgentModelParameters | null | undefined,
  value: number | null,
) {
  const nextModelParameters = {
    ...(modelParameters ?? {}),
    max_output_tokens: value,
    max_tokens: value,
  } as AgentModelParameters & { max_tokens?: number | null };

  return nextModelParameters as AgentModelParameters;
}

export function sanitizeAgentModelParameters(
  provider: string,
  model: string,
  modelParameters?: AgentModelParameters | null,
) {
  if (!modelParameters || getVisibleAgentModelParameterKeys(provider, model).has('temperature')) {
    return modelParameters;
  }

  if (typeof modelParameters.temperature !== 'number') {
    return modelParameters;
  }

  const { temperature: _temperature, ...nextModelParameters } = modelParameters;
  return nextModelParameters as AgentModelParameters;
}
