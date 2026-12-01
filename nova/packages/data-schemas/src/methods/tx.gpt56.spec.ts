/**
 * Pricing coverage for the Nova-deployed GPT-5.6 variants.
 *
 * Lives in its own spec because `tx.spec.ts` requires `@librechat/api`, whose
 * transitive `mathjs`/`@mistralai/mistralai` ESM imports are not transformed by
 * this package's jest config. Only `./tx` is imported here, so it always runs.
 */
import { USD_TO_CAD_RATE } from './currency';
import {
  tokenValues,
  getValueKey,
  getMultiplier,
  getCadMultiplier,
  cacheTokenValues,
  getCacheMultiplier,
  getCadCacheMultiplier,
} from './tx';

/** USD per 1M tokens, Azure Global Standard (short context), read 2026-09-02. */
const AZURE_LIST_USD = {
  'gpt-5.6-sol': { prompt: 5, completion: 30, write: 6.25, read: 0.5 },
  'gpt-5.6-terra': { prompt: 2, completion: 12, write: 2.5, read: 0.2 },
  'gpt-5.6-luna': { prompt: 0.2, completion: 1.2, write: 0.25, read: 0.02 },
} as const;

type Gpt56Model = keyof typeof AZURE_LIST_USD;
const models = Object.keys(AZURE_LIST_USD) as Gpt56Model[];

describe('gpt-5.6 pricing table entries', () => {
  it.each(models)('%s has explicit USD prompt/completion rates', (model) => {
    expect(tokenValues[model]).toEqual({
      prompt: AZURE_LIST_USD[model].prompt,
      completion: AZURE_LIST_USD[model].completion,
    });
  });

  it.each(models)('%s has explicit USD cache write/read rates', (model) => {
    expect(cacheTokenValues[model]).toEqual({
      write: AZURE_LIST_USD[model].write,
      read: AZURE_LIST_USD[model].read,
    });
  });

  it('does not define a bare "gpt-5.6" key in either table', () => {
    expect(tokenValues['gpt-5.6']).toBeUndefined();
    expect(cacheTokenValues['gpt-5.6']).toBeUndefined();
  });

  it('prices cache writes above input and cached reads far below it', () => {
    for (const model of models) {
      expect(cacheTokenValues[model]?.write).toBeGreaterThan(tokenValues[model]?.prompt as number);
      expect(cacheTokenValues[model]?.read).toBeLessThan(tokenValues[model]?.prompt as number);
    }
  });
});

describe('gpt-5.6 substring matching', () => {
  it.each(models)('resolves %s to its own key, not "gpt-5"', (model) => {
    expect(getValueKey(model)).toBe(model);
    expect(getValueKey(model, 'azureOpenAI')).toBe(model);
  });

  it('prefers the longest match for suffixed deployment names', () => {
    expect(getValueKey('gpt-5.6-sol-2026-08-01')).toBe('gpt-5.6-sol');
    expect(getValueKey('azure/gpt-5.6-luna')).toBe('gpt-5.6-luna');
  });

  it('leaves pre-5.6 gpt-5 style names on the gpt-5 key', () => {
    expect(getValueKey('gpt-5')).toBe('gpt-5');
    expect(getValueKey('gpt-5-chat-latest')).toBe('gpt-5');
    /** No bare 'gpt-5.6' key, so an unsuffixed 5.6 name still falls back. */
    expect(getValueKey('gpt-5.6')).toBe('gpt-5');
  });

  it('keeps neighbouring gpt-5.x keys untouched', () => {
    expect(getValueKey('gpt-5.5')).toBe('gpt-5.5');
    expect(getValueKey('gpt-5-mini')).toBe('gpt-5-mini');
  });
});

describe('gpt-5.6 rate resolution through the azureOpenAI path', () => {
  it.each(models)('%s resolves USD multipliers by model name', (model) => {
    const expected = AZURE_LIST_USD[model];
    expect(getMultiplier({ model, endpoint: 'azureOpenAI', tokenType: 'prompt' })).toBe(
      expected.prompt,
    );
    expect(getMultiplier({ model, endpoint: 'azureOpenAI', tokenType: 'completion' })).toBe(
      expected.completion,
    );
    expect(getCacheMultiplier({ model, endpoint: 'azureOpenAI', cacheType: 'write' })).toBe(
      expected.write,
    );
    expect(getCacheMultiplier({ model, endpoint: 'azureOpenAI', cacheType: 'read' })).toBe(
      expected.read,
    );
  });

  it.each(models)('%s converts to CAD per million at the fixed FX rate', (model) => {
    const expected = AZURE_LIST_USD[model];
    expect(getCadMultiplier({ model, endpoint: 'azureOpenAI', tokenType: 'prompt' })).toBeCloseTo(
      expected.prompt * USD_TO_CAD_RATE,
      10,
    );
    expect(
      getCadMultiplier({ model, endpoint: 'azureOpenAI', tokenType: 'completion' }),
    ).toBeCloseTo(expected.completion * USD_TO_CAD_RATE, 10);
    expect(
      getCadCacheMultiplier({ model, endpoint: 'azureOpenAI', cacheType: 'write' }),
    ).toBeCloseTo(expected.write * USD_TO_CAD_RATE, 10);
    expect(
      getCadCacheMultiplier({ model, endpoint: 'azureOpenAI', cacheType: 'read' }),
    ).toBeCloseTo(expected.read * USD_TO_CAD_RATE, 10);
  });

  it('still honours an endpointTokenConfig override ahead of the table', () => {
    const endpointTokenConfig = {
      'gpt-5.6-terra': { prompt: 9, completion: 90, write: 11, read: 1 },
    };
    expect(
      getMultiplier({
        model: 'gpt-5.6-terra',
        endpoint: 'azureOpenAI',
        tokenType: 'prompt',
        endpointTokenConfig,
      }),
    ).toBe(9);
    expect(
      getCacheMultiplier({
        model: 'gpt-5.6-terra',
        endpoint: 'azureOpenAI',
        cacheType: 'write',
        endpointTokenConfig,
      }),
    ).toBe(11);
  });

  it('bills the example 14004-token call at the expected CAD credit split', () => {
    const model: Gpt56Model = 'gpt-5.6-sol';
    const inputRate = getCadMultiplier({ model, endpoint: 'azureOpenAI', tokenType: 'prompt' });
    const writeRate = getCadCacheMultiplier({ model, endpoint: 'azureOpenAI', cacheType: 'write' });
    const readRate = getCadCacheMultiplier({ model, endpoint: 'azureOpenAI', cacheType: 'read' });
    const credits = 43 * inputRate + 1019 * (writeRate as number) + 12942 * (readRate as number);
    expect(credits).toBeCloseTo(17623.9125, 4);
  });
});
