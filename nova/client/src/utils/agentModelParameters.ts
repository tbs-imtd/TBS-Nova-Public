import {
  EModelEndpoint,
  getAgentMaxOutputTokens,
  normalizeAgentMaxOutputTokens,
} from 'librechat-data-provider';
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
  return getAgentMaxOutputTokens(modelParameters);
}

export function setAgentModelMaxTokens(
  modelParameters: AgentModelParameters | null | undefined,
  value: number | null,
) {
  return normalizeAgentMaxOutputTokens({
    ...(modelParameters ?? {}),
    max_output_tokens: value,
    maxOutputTokens: value,
    max_tokens: value,
  }) as AgentModelParameters;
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
