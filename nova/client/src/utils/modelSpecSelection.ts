import { getResponseSender, isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type { TConversation, TEndpointOption, TMessage, TModelSpec } from 'librechat-data-provider';
import type { SelectedValues } from '~/common';

export function getCanonicalModelSpec({
  endpoint,
  model,
  modelSpecs,
}: {
  endpoint?: string | null;
  model?: string | null;
  modelSpecs: TModelSpec[];
}): TModelSpec | undefined {
  if (!endpoint || !model || isAgentsEndpoint(endpoint) || isAssistantsEndpoint(endpoint)) {
    return;
  }

  let canonicalSpec: TModelSpec | undefined;
  for (const modelSpec of modelSpecs) {
    if (modelSpec.preset.endpoint !== endpoint || modelSpec.preset.model !== model) {
      continue;
    }
    if (canonicalSpec) {
      return;
    }
    canonicalSpec = modelSpec;
  }

  return canonicalSpec;
}

export function getResponseSenderOption({
  endpointOption,
  modelSpecs,
}: {
  endpointOption: TEndpointOption;
  modelSpecs: TModelSpec[];
}): TEndpointOption {
  const modelSpec = modelSpecs.find(({ name }) => name === endpointOption.spec);
  if (modelSpec?.promptProfile !== 'tbs-nova') {
    return endpointOption;
  }

  return {
    ...endpointOption,
    modelLabel: null,
    chatGptLabel: null,
  };
}

export function getResponseDisplayLabel({
  conversation,
  message,
  modelSpecs,
}: {
  conversation?: TConversation | null;
  message?: TMessage | null;
  modelSpecs: TModelSpec[];
}): string | undefined {
  const modelSpec = modelSpecs.find(({ name }) => name === conversation?.spec);
  const modelLabel = getResponseSender({
    endpoint: message?.endpoint ?? conversation?.endpoint,
    model: message?.model ?? conversation?.model,
  });
  if (modelSpec?.promptProfile === 'tbs-nova') {
    return modelLabel;
  }

  // Older messages persisted only the GPT version. Recover the variant without replacing custom names.
  if (
    message?.model &&
    message.sender &&
    /^GPT-\d+(?:\.\d+)?[a-z]?$/.test(message.sender) &&
    modelLabel.startsWith(`${message.sender} `)
  ) {
    return modelLabel;
  }
  return message?.sender;
}

export function isModelSelectionActive({
  endpoint,
  model,
  modelSpecs,
  selectedValues,
}: {
  endpoint?: string | null;
  model?: string | null;
  modelSpecs: TModelSpec[];
  selectedValues: SelectedValues;
}): boolean {
  if (
    !endpoint ||
    !model ||
    selectedValues.endpoint !== endpoint ||
    selectedValues.model !== model
  ) {
    return false;
  }

  if (!selectedValues.modelSpec) {
    return true;
  }

  return getCanonicalModelSpec({ endpoint, model, modelSpecs })?.name === selectedValues.modelSpec;
}
