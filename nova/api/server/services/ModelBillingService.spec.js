const { EModelEndpoint } = require('librechat-data-provider');

let cachedSettings = null;

const mockCacheGet = jest.fn(async () => cachedSettings);
const mockCacheSet = jest.fn(async (_key, value) => {
  cachedSettings = value;
});
const mockCacheDelete = jest.fn(async () => {
  cachedSettings = null;
});

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({
    get: (...args) => mockCacheGet(...args),
    set: (...args) => mockCacheSet(...args),
    delete: (...args) => mockCacheDelete(...args),
  })),
}));

jest.mock('~/models/ModelBillingConfig', () => ({
  findOne: jest.fn(),
}));
jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: jest.fn(async () => ({ config: {} })),
}));

const {
  formatModelBillingSettings,
  normalizeBillingEntries,
  resolveModelBillingPolicy,
} = require('./ModelBillingService');

describe('ModelBillingService', () => {
  beforeEach(() => {
    cachedSettings = null;
    mockCacheGet.mockClear();
    mockCacheSet.mockClear();
    mockCacheDelete.mockClear();
  });

  test('preserves the entered PTU model key while deduping alias-equivalent rows', () => {
    expect(
      normalizeBillingEntries([
        { modelKey: 'gpt-5.1', creditMultiplier: 0.2 },
        { modelKey: 'gpt-5.1-chat', creditMultiplier: 0 },
      ]),
    ).toEqual([{ modelKey: 'gpt-5.1-chat', creditMultiplier: 0 }]);
  });

  test('does not grant PTU status through a generic pricing alias', async () => {
    cachedSettings = formatModelBillingSettings({
      ptuBillingEntries: [{ modelKey: 'gpt-5.1-chat', creditMultiplier: 0 }],
      scopedEndpoints: [EModelEndpoint.azureOpenAI],
    });

    await expect(
      resolveModelBillingPolicy({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.1',
      }),
    ).resolves.toMatchObject({
      source: 'legacy',
      isPtuBacked: false,
      userMultiplier: 1,
      finopsMultiplier: 1,
    });
  });

  test('charges zero credits for an exact legacy PTU model regardless of its stored multiplier', async () => {
    cachedSettings = formatModelBillingSettings({
      ptuBillingEntries: [{ modelKey: 'gpt-5.1', creditMultiplier: 0.2 }],
      scopedEndpoints: [EModelEndpoint.azureOpenAI],
    });

    await expect(
      resolveModelBillingPolicy({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.1',
      }),
    ).resolves.toMatchObject({
      source: 'legacy',
      isPtuBacked: true,
      userMultiplier: 0,
      finopsMultiplier: 0,
    });
  });

  test('bills the former PTU model after the exact PTU assignment moves', async () => {
    cachedSettings = formatModelBillingSettings({
      ptuBillingEntries: [{ modelKey: 'gpt-5.1', creditMultiplier: 0.1 }],
      scopedEndpoints: [EModelEndpoint.azureOpenAI],
    });

    await expect(
      resolveModelBillingPolicy({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.1',
      }),
    ).resolves.toMatchObject({ isPtuBacked: true, userMultiplier: 0 });
    await expect(
      resolveModelBillingPolicy({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.2',
      }),
    ).resolves.toMatchObject({ isPtuBacked: false, userMultiplier: 1 });

    cachedSettings = formatModelBillingSettings({
      ptuBillingEntries: [{ modelKey: 'gpt-5.2', creditMultiplier: 0.1 }],
      scopedEndpoints: [EModelEndpoint.azureOpenAI],
    });

    await expect(
      resolveModelBillingPolicy({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.1',
      }),
    ).resolves.toMatchObject({ isPtuBacked: false, userMultiplier: 1 });
    await expect(
      resolveModelBillingPolicy({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.2',
      }),
    ).resolves.toMatchObject({ isPtuBacked: true, userMultiplier: 0 });
  });

  test('matches PTU billing for agent requests when the provider is the Azure runtime alias', async () => {
    cachedSettings = formatModelBillingSettings({
      ptuBillingEntries: [{ modelKey: 'gpt-5', creditMultiplier: 0 }],
      scopedEndpoints: [EModelEndpoint.azureOpenAI],
    });

    await expect(
      resolveModelBillingPolicy({
        endpoint: EModelEndpoint.agents,
        provider: 'azure',
        model: 'gpt-5',
      }),
    ).resolves.toMatchObject({
      source: 'legacy',
      isPtuBacked: true,
      userMultiplier: 0,
      finopsMultiplier: 0,
    });
  });
});
