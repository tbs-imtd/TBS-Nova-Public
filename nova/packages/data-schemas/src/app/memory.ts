import type { TCustomConfig, TMemoryConfig } from 'librechat-data-provider';

import logger from '~/config/winston';

const DEFAULT_MEMORY_CHAR_LIMIT = 10000;
const DEFAULT_MEMORY_MAX_INPUT_TOKENS = 4096;
const DEFAULT_MEMORY_PERSONALIZE = true;
const DEFAULT_MEMORY_MESSAGE_WINDOW_SIZE = 5;

const hasValidAgent = (agent: TMemoryConfig['agent']) =>
  !!agent &&
  (('id' in agent && !!agent.id) ||
    ('provider' in agent && 'model' in agent && !!agent.provider && !!agent.model));

const isDisabled = (config?: TMemoryConfig | TCustomConfig['memory']) =>
  !config || config.disabled === true;

const readNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const readPositiveNumber = (value: unknown): number | undefined => {
  const number = readNumber(value);
  return number && number > 0 ? number : undefined;
};

const readBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

export function loadMemoryConfig(config: TCustomConfig['memory']): TMemoryConfig | undefined {
  if (!config) return undefined;
  if (isDisabled(config)) return config as TMemoryConfig;

  if (hasValidAgent(config.agent) && config.agent?.enabled == null) {
    logger.warn(
      '[memory] Agent config detected without explicit `enabled: true`. Automatic memory extraction is now opt-in. Add `memory.agent.enabled: true` to keep automatic memory updates.',
    );
  }

  const tokenLimit = readNumber(config.tokenLimit);
  const charLimit = readNumber(config.charLimit) ?? DEFAULT_MEMORY_CHAR_LIMIT;
  const maxInputTokens =
    readPositiveNumber(config.maxInputTokens) ?? DEFAULT_MEMORY_MAX_INPUT_TOKENS;
  const personalize = readBoolean(config.personalize, DEFAULT_MEMORY_PERSONALIZE);
  const messageWindowSize =
    readNumber(config.messageWindowSize) ?? DEFAULT_MEMORY_MESSAGE_WINDOW_SIZE;

  return {
    ...config,
    tokenLimit,
    charLimit,
    maxInputTokens,
    personalize,
    messageWindowSize,
  };
}

export function isMemoryEnabled(config: TMemoryConfig | undefined): boolean {
  return !isDisabled(config);
}

export function isMemoryAgentEnabled(config: TMemoryConfig | undefined): boolean {
  if (!isMemoryEnabled(config)) return false;
  return config?.agent?.enabled === true && hasValidAgent(config.agent);
}
