const { buildPriceSuggestions, parseMeterName } = require('./azureRetailPrices');

describe('parseMeterName', () => {
  test.each([
    ['gpt 4.1 Inp glbl Tokens', { kind: 'input', modelKey: 'gpt4.1' }],
    ['gpt 4.1 Outp glbl Tokens', { kind: 'output', modelKey: 'gpt4.1' }],
    ['gpt 4.1 cached Inp glbl Tokens', { kind: 'cached', modelKey: 'gpt4.1' }],
    ['gpt-4o-0806-Inp-glbl Tokens', { kind: 'input', modelKey: 'gpt4o0806' }],
    ['o3 mini 0131 input glbl Tokens', { kind: 'input', modelKey: 'o3mini0131' }],
    ['gpt 4o 0513 Output global Tokens', { kind: 'output', modelKey: 'gpt4o0513' }],
    ['gpt 4.1 mini Inp regnl Tokens', { kind: 'input', modelKey: 'gpt4.1mini' }],
  ])('parses %s', (meterName, expected) => {
    expect(parseMeterName(meterName)).toEqual(expected);
  });

  test.each([
    ['text-embedding-3-large-glbl Tokens'],
    ['gpt 4.1 ft Inp glbl Tokens'],
    ['gpt 4o realtime Inp glbl Tokens'],
    ['Provisioned Managed Unit'],
    [''],
    [null],
  ])('ignores %s', (meterName) => {
    expect(parseMeterName(meterName)).toBeNull();
  });
});

describe('buildPriceSuggestions', () => {
  const meter = (meterName, retailPrice) => ({
    meterName,
    retailPrice,
    unitOfMeasure: '1K',
  });

  test('converts per-1K rates to per-million and groups them by model', () => {
    expect(
      buildPriceSuggestions([
        meter('gpt 4.1 Inp glbl Tokens', 0.0028),
        meter('gpt 4.1 Outp glbl Tokens', 0.0112),
        meter('gpt 4.1 cached Inp glbl Tokens', 0.0007),
      ]),
    ).toEqual([
      {
        modelKey: 'gpt4.1',
        inputCadPerMillion: 2.8,
        outputCadPerMillion: 11.2,
        cachedInputCadPerMillion: 0.7,
      },
    ]);
  });

  test('keeps the lowest rate when the same meter appears more than once', () => {
    expect(
      buildPriceSuggestions([
        meter('gpt 4.1 Inp glbl Tokens', 0.004),
        meter('gpt 4.1 Inp regnl Tokens', 0.003),
      ]),
    ).toEqual([{ modelKey: 'gpt4.1', inputCadPerMillion: 3 }]);
  });

  test('skips meters that are not priced per 1K tokens', () => {
    expect(
      buildPriceSuggestions([
        { meterName: 'gpt 4.1 Inp glbl Tokens', retailPrice: 5, unitOfMeasure: '1 Hour' },
        meter('gpt 4.1 Outp glbl Tokens', 0.01),
      ]),
    ).toEqual([{ modelKey: 'gpt4.1', outputCadPerMillion: 10 }]);
  });

  test('skips invalid prices and tolerates missing input', () => {
    expect(buildPriceSuggestions([meter('gpt 4.1 Inp glbl Tokens', -1)])).toEqual([]);
    expect(buildPriceSuggestions(undefined)).toEqual([]);
  });
});
