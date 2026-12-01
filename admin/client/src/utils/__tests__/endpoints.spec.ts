import { describe, expect, it } from '@jest/globals';
import { getModelDisplayName } from '../endpoints';

describe('getModelDisplayName', () => {
  it('returns a mapped display name for known models', () => {
    expect(getModelDisplayName('gpt-4o')).toBe('GPT-4o');
  });

  it('matches known models after stripping date suffixes', () => {
    expect(getModelDisplayName('claude-sonnet-4-20250514')).toBe('Claude Sonnet 4');
  });

  it('returns the French label when the UI language is French', () => {
    expect(getModelDisplayName('gpt-4o-mini', 'fr-FR')).toBe('GPT-4o Mini');
  });

  it('formats unknown models into a readable fallback label', () => {
    expect(getModelDisplayName('my-custom-model-20250101')).toBe('My Custom Model');
  });
});
