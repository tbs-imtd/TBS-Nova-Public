import { describe, expect, it } from '@jest/globals';
import { EModelEndpoint } from 'librechat-data-provider';
import {
  getAgentModelMaxTokens,
  getVisibleAgentModelParameterKeys,
  isAzureGPT5AgentModel,
  sanitizeAgentModelParameters,
  setAgentModelMaxTokens,
} from '../agentModelParameters';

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
  it('prefers max_tokens when present', () => {
    expect(getAgentModelMaxTokens({ max_output_tokens: 400, max_tokens: 800 } as any)).toBe(800);
  });

  it('falls back to max_output_tokens', () => {
    expect(getAgentModelMaxTokens({ max_output_tokens: 400 } as any)).toBe(400);
  });

  it('writes both max token shapes for compatibility', () => {
    expect(setAgentModelMaxTokens({ temperature: 0.7 } as any, 1200)).toEqual(
      expect.objectContaining({
        temperature: 0.7,
        max_output_tokens: 1200,
        max_tokens: 1200,
      }),
    );
  });
});

describe('sanitizeAgentModelParameters', () => {
  it('removes temperature for Azure GPT-5 family models', () => {
    expect(
      sanitizeAgentModelParameters(EModelEndpoint.azureOpenAI, 'gpt-5.1', {
        temperature: 0.7,
        max_output_tokens: 1200,
      } as any),
    ).toEqual({ max_output_tokens: 1200 });
  });

  it('removes temperature for all providers', () => {
    expect(
      sanitizeAgentModelParameters(EModelEndpoint.azureOpenAI, 'gpt-4o', {
        temperature: 0.7,
        max_output_tokens: 1200,
      } as any),
    ).toEqual({ max_output_tokens: 1200 });
  });
});
