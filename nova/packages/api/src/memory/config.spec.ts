import { logger } from '@librechat/data-schemas';

import type { TCustomConfig } from 'librechat-data-provider';

import { isMemoryAgentEnabled, isMemoryEnabled, loadMemoryConfig } from './config';

describe('memory config', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps memory enabled without configuring an automatic memory agent', () => {
    const config: TCustomConfig['memory'] = {
      personalize: true,
    };

    const loaded = loadMemoryConfig(config);

    expect(isMemoryEnabled(loaded)).toBe(true);
    expect(isMemoryAgentEnabled(loaded)).toBe(false);
    expect(loaded?.charLimit).toBe(10000);
    expect(loaded?.maxInputTokens).toBe(4096);
    expect(loaded?.messageWindowSize).toBe(5);
    expect(loaded?.personalize).toBe(true);
  });

  it('requires explicit memory agent enablement before enabling the automatic agent flow', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const config: TCustomConfig['memory'] = {
      agent: {
        id: 'memory-agent',
      },
    };

    const loaded = loadMemoryConfig(config);

    expect(isMemoryEnabled(loaded)).toBe(true);
    expect(isMemoryAgentEnabled(loaded)).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(
      '[memory] Agent config detected without explicit `enabled: true`. Automatic memory extraction is now opt-in. Add `memory.agent.enabled: true` to keep automatic memory updates.',
    );
  });

  it('loads provider/model agent config without explicit enablement', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const config: TCustomConfig['memory'] = {
      tokenLimit: 10000,
      personalize: true,
      messageWindowSize: 5,
      agent: {
        provider: 'azureOpenAI',
        model: 'gpt-5',
      },
    };

    const loaded = loadMemoryConfig(config);

    expect(isMemoryEnabled(loaded)).toBe(true);
    expect(isMemoryAgentEnabled(loaded)).toBe(false);
    expect(loaded?.tokenLimit).toBe(10000);
    expect(warnSpy).toHaveBeenCalledWith(
      '[memory] Agent config detected without explicit `enabled: true`. Automatic memory extraction is now opt-in. Add `memory.agent.enabled: true` to keep automatic memory updates.',
    );
  });

  it('does not enable the automatic memory agent flow when explicitly disabled', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const config: TCustomConfig['memory'] = {
      agent: {
        enabled: false,
        id: 'memory-agent',
      },
    };

    const loaded = loadMemoryConfig(config);

    expect(isMemoryEnabled(loaded)).toBe(true);
    expect(isMemoryAgentEnabled(loaded)).toBe(false);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('enables the automatic memory agent flow when explicitly configured', () => {
    const config: TCustomConfig['memory'] = {
      agent: {
        enabled: true,
        provider: 'openai',
        model: 'gpt-4o-mini',
      },
    };

    const loaded = loadMemoryConfig(config);

    expect(isMemoryEnabled(loaded)).toBe(true);
    expect(isMemoryAgentEnabled(loaded)).toBe(true);
  });

  it('keeps disabled memory disabled even when the agent is explicitly enabled', () => {
    const config: TCustomConfig['memory'] = {
      disabled: true,
      agent: {
        enabled: true,
        id: 'memory-agent',
      },
    };

    const loaded = loadMemoryConfig(config);

    expect(isMemoryEnabled(loaded)).toBe(false);
    expect(isMemoryAgentEnabled(loaded)).toBe(false);
  });
});
