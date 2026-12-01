import React from 'react';
import { RecoilRoot } from 'recoil';
import { render, waitFor } from '@testing-library/react';
import i18n from '~/locales/i18n';
import store from '~/store';
import LanguageSync from './LanguageSync';

jest.mock('~/locales/i18n', () => ({
  __esModule: true,
  default: {
    language: 'en-US',
    changeLanguage: jest.fn().mockResolvedValue(undefined),
  },
}));

const renderLanguageSync = (language: string) =>
  render(
    <RecoilRoot initializeState={({ set }) => set(store.lang, language)}>
      <LanguageSync />
    </RecoilRoot>,
  );

describe('LanguageSync', () => {
  const changeLanguage = i18n.changeLanguage as jest.MockedFunction<typeof i18n.changeLanguage>;

  beforeEach(() => {
    changeLanguage.mockClear();
    i18n.language = 'en-US';
    document.documentElement.lang = 'en-US';
  });

  it('synchronizes the document language when persisted French already matches i18n', () => {
    i18n.language = 'fr-FR';
    document.documentElement.lang = 'en-US';

    renderLanguageSync('fr-FR');

    expect(document.documentElement.lang).toBe('fr-FR');
    expect(changeLanguage).not.toHaveBeenCalled();
  });

  it('synchronizes i18n and the document language when the persisted language changes', async () => {
    renderLanguageSync('fr-FR');

    expect(document.documentElement.lang).toBe('fr-FR');
    await waitFor(() => expect(changeLanguage).toHaveBeenCalledWith('fr-FR'));
  });

  it('normalizes English variants for the document language', () => {
    i18n.language = 'en';
    document.documentElement.lang = 'fr-FR';

    renderLanguageSync('en-CA');

    expect(document.documentElement.lang).toBe('en-US');
    expect(changeLanguage).not.toHaveBeenCalled();
  });
});
