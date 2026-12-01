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

  test('matches PTU billing using normalized model aliases even when the saved row keeps the typed key', async () => {
    cachedSettings = formatModelBillingSettings({
      ptuBillingEntries: [{ modelKey: 'gpt-5.1-chat', creditMultiplier: 0 }],
      scopedEndpoints: [EModelEndpoint.azureOpenAI],
    });

    await expect(
      resolveModelBillingPolicy({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.1',
      }),
    ).resolves.toEqual({
      isPtuBacked: true,
      userMultiplier: 0,
      finopsMultiplier: 0,
    });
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
    ).resolves.toEqual({
      isPtuBacked: true,
      userMultiplier: 0,
      finopsMultiplier: 0,
    });
  });
});
