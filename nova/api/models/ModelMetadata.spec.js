const ModelMetadata = require('./ModelMetadata');

describe('ModelMetadata display names', () => {
  it('persists trimmed bilingual display names when provided', () => {
    const metadata = new ModelMetadata({
      modelKey: 'gpt-5.6-sol',
      displayNameEn: '  TBS Nova Sol  ',
      displayNameFr: '  SCT Nova Sol  ',
    });

    expect(metadata.validateSync()).toBeUndefined();
    expect(metadata.displayNameEn).toBe('TBS Nova Sol');
    expect(metadata.displayNameFr).toBe('SCT Nova Sol');
  });

  it('keeps bilingual display names optional', () => {
    const metadata = new ModelMetadata({ modelKey: 'gpt-5.6-terra' });

    expect(metadata.validateSync()).toBeUndefined();
    expect(metadata.displayNameEn).toBeUndefined();
    expect(metadata.displayNameFr).toBeUndefined();
  });
});
