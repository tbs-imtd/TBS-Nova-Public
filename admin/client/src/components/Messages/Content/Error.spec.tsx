import { RecoilRoot } from 'recoil';
import { render, screen } from 'test/layout-test-utils';
import i18n from '~/locales/i18n';
import store from '~/store';
import Error from './Error';

describe('Localized token balance error', () => {
  it.each([
    ['en', 'Prompt tokens 42', 'Balance 10', 'Cost 12'],
    ['fr-CA', 'Jetons de requête 42', 'solde 10', 'Coût 12'],
  ])('renders usage details in %s', async (language, tokens, balance, cost) => {
    await i18n.changeLanguage(language);
    render(
      <RecoilRoot initializeState={({ set }) => set(store.lang, language)}>
        <Error
          text={JSON.stringify({
            type: 'token_balance',
            balance: 10,
            promptTokens: 42,
            tokenCost: 12,
          })}
        />
      </RecoilRoot>,
    );

    const message = screen.getByText(new RegExp(tokens));
    expect(message).toHaveTextContent(balance);
    expect(message).toHaveTextContent(cost);
    expect(message).not.toHaveTextContent('{{');
    if (language === 'fr-CA') {
      expect(message).not.toHaveTextContent('Prompt tokens');
    }
  });
});
