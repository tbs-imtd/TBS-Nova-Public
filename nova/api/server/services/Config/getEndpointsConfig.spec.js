jest.mock('@librechat/api', () => ({
  loadCustomEndpointsConfig: jest.fn(() => ({})),
}));

jest.mock('~/cache/getLogStores', () =>
  jest.fn(() => ({
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  })),
);

jest.mock('./loadDefaultEConfig', () => jest.fn());
jest.mock('./app', () => ({
  getAppConfig: jest.fn(),
}));

const loadDefaultEndpointsConfig = require('./loadDefaultEConfig');
const { getAppConfig } = require('./app');
const { EModelEndpoint, ReasoningEffort } = require('librechat-data-provider');
const { getEndpointsConfig } = require('./getEndpointsConfig');

describe('getEndpointsConfig', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('adds reasoningProfiles for Azure OpenAI models exposed in config groups', async () => {
    loadDefaultEndpointsConfig.mockResolvedValue({
      [EModelEndpoint.azureOpenAI]: {
        order: 1,
      },
    });

    getAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.azureOpenAI]: {
          groups: [
            {
              group: 'gpt-5.1-group',
              addParams: {
                reasoning_effort: ReasoningEffort.high,
              },
              models: {
                'gpt-5.1': true,
                unknown_alias: true,
              },
            },
            {
              group: 'o3-mini-group',
              models: {
                'o3-mini': true,
              },
            },
            {
              group: 'gpt-5.4-group',
              models: {
                'gpt-5.4': true,
              },
            },
            {
              group: 'gpt-5.5-group',
              addParams: {
                reasoning: {
                  effort: ReasoningEffort.high,
                },
              },
              models: {
                'gpt-5.5': true,
              },
            },
            {
              group: 'gpt-5.6-luna-group',
              addParams: {
                reasoning: {
                  effort: ReasoningEffort.high,
                },
              },
              models: {
                'gpt-5.6-luna': true,
                'gpt-6-astra': true,
                'gpt-6-luna': true,
                'gpt-6-sol': true,
              },
            },
            {
              group: 'gpt-6.1-group',
              addParams: {
                reasoning: {
                  effort: ReasoningEffort.medium,
                },
              },
              models: {
                'gpt-6.1-terra': true,
                'gpt-6.1-sol': true,
                'gpt-6.2-sol': true,
              },
            },
          ],
        },
      },
    });

    const result = await getEndpointsConfig({
      user: { role: 'user' },
    });

    expect(result?.[EModelEndpoint.azureOpenAI]?.reasoningProfiles).toEqual({
      'gpt-5.1': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.none,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.none,
        configuredDefaultEffort: ReasoningEffort.high,
      },
      'o3-mini': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
      },
      'gpt-5.4': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
      },
      'gpt-5.5': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.none,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
          ReasoningEffort.xhigh,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
        configuredDefaultEffort: ReasoningEffort.high,
      },
      'gpt-6-astra': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
          ReasoningEffort.xhigh,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
        configuredDefaultEffort: ReasoningEffort.high,
      },
      'gpt-5.6-luna': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.none,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
          ReasoningEffort.xhigh,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
        configuredDefaultEffort: ReasoningEffort.high,
      },
      'gpt-6-luna': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.none,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
          ReasoningEffort.xhigh,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
        configuredDefaultEffort: ReasoningEffort.high,
      },
      'gpt-6-sol': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.none,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
          ReasoningEffort.xhigh,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
        configuredDefaultEffort: ReasoningEffort.high,
      },
      'gpt-6.1-terra': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.none,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
          ReasoningEffort.xhigh,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
        configuredDefaultEffort: ReasoningEffort.medium,
      },
      'gpt-6.1-sol': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
          ReasoningEffort.xhigh,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
        configuredDefaultEffort: ReasoningEffort.medium,
      },
      'gpt-6.2-sol': {
        kind: 'openai',
        supportedEfforts: [
          ReasoningEffort.unset,
          ReasoningEffort.low,
          ReasoningEffort.medium,
          ReasoningEffort.high,
          ReasoningEffort.xhigh,
        ],
        defaultBehavior: 'model_default',
        nativeDefaultEffort: ReasoningEffort.medium,
        configuredDefaultEffort: ReasoningEffort.medium,
      },
    });
  });
});
