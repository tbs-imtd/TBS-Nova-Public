import { describe, expect, it } from '@jest/globals';
import { EModelEndpoint } from 'librechat-data-provider';
import type { AgentModelParameters } from 'librechat-data-provider';
import {
  getAgentModelMaxTokens,
  getVisibleAgentModelParameterKeys,
  isAzureGPT5AgentModel,
  sanitizeAgentModelParameters,
  setAgentModelMaxTokens,
} from '../agentModelParameters';

const makeModelParameters = (values: Partial<AgentModelParameters> = {}): AgentModelParameters => ({
  temperature: null,
  maxContextTokens: null,
  max_context_tokens: null,
  max_output_tokens: null,
  maxOutputTokens: null,
  top_p: null,
  frequency_penalty: null,
  presence_penalty: null,
  ...values,
});

describe('isAzureGPT5AgentModel', () => {
  it('matches Azure GPT-5 family models', () => {
    expect(isAzureGPT5AgentModel(EModelEndpoint.azureOpenAI, 'gpt-5')).toBe(true);
    expect(isAzureGPT5AgentModel(EModelEndpoint.azureOpenAI, 'gpt-5.1')).toBe(true);
    expect(isAzureGPT5AgentModel(EModelEndpoint.azureOpenAI, 'gpt-5.2')).toBe(true);
  });

  it('does not match non-Azure or non-GPT-5 models', () => {
    expect(isAzureGPT5AgentModel(EModelEndpoint.openAI, 'gpt-5')).toBe(false);
    expect(isAzureGPT5AgentModel(EModelEndpoint.azureOpenAI, 'gpt-4o')).toBe(false);
  });
});

describe('getVisibleAgentModelParameterKeys', () => {
  it('limits Azure GPT-5 models to max tokens only', () => {
    expect(
      Array.from(getVisibleAgentModelParameterKeys(EModelEndpoint.azureOpenAI, 'gpt-5.1')),
    ).toEqual(['max_tokens']);
  });

  it('limits all providers to max tokens only', () => {
    expect(Array.from(getVisibleAgentModelParameterKeys(EModelEndpoint.openAI, 'gpt-5'))).toEqual([
      'max_tokens',
    ]);
    expect(
      Array.from(getVisibleAgentModelParameterKeys(EModelEndpoint.azureOpenAI, 'gpt-4o')),
    ).toEqual(['max_tokens']);
  });
});

describe('agent model max token helpers', () => {
  it('prefers canonical max_output_tokens when both shapes are present', () => {
    expect(
      getAgentModelMaxTokens(makeModelParameters({ max_output_tokens: 400, max_tokens: 800 })),
    ).toBe(400);
  });

  it('falls back to legacy max_tokens', () => {
    expect(
      getAgentModelMaxTokens(makeModelParameters({ max_output_tokens: null, max_tokens: 800 })),
    ).toBe(800);
  });

  it('falls back to the provider camel-case alias before legacy max_tokens', () => {
    expect(
      getAgentModelMaxTokens(
        makeModelParameters({
          max_output_tokens: null,
          maxOutputTokens: 600,
          max_tokens: 800,
        }),
      ),
    ).toBe(600);
  });

  it('writes all max token shapes for compatibility', () => {
    expect(setAgentModelMaxTokens(makeModelParameters({ temperature: 0.7 }), 1200)).toEqual(
      expect.objectContaining({
        temperature: 0.7,
        max_output_tokens: 1200,
        maxOutputTokens: 1200,
        max_tokens: 1200,
      }),
    );
  });

  it('clears all max token shapes when Auto is selected', () => {
    expect(
      setAgentModelMaxTokens(
        makeModelParameters({ max_output_tokens: 1200, max_tokens: 1200 }),
        null,
      ),
    ).toEqual(
      expect.objectContaining({
        max_output_tokens: null,
        maxOutputTokens: null,
        max_tokens: null,
      }),
    );
  });
});

describe('sanitizeAgentModelParameters', () => {
  it('removes temperature for Azure GPT-5 family models', () => {
    const sanitized = sanitizeAgentModelParameters(
      EModelEndpoint.azureOpenAI,
      'gpt-5.1',
      makeModelParameters({ temperature: 0.7, max_output_tokens: 1200 }),
    );

    expect(sanitized).not.toHaveProperty('temperature');
    expect(sanitized).toEqual(expect.objectContaining({ max_output_tokens: 1200 }));
  });

  it('removes temperature for all providers', () => {
    const sanitized = sanitizeAgentModelParameters(
      EModelEndpoint.azureOpenAI,
      'gpt-4o',
      makeModelParameters({ temperature: 0.7, max_output_tokens: 1200 }),
    );

    expect(sanitized).not.toHaveProperty('temperature');
    expect(sanitized).toEqual(expect.objectContaining({ max_output_tokens: 1200 }));
  });
});
