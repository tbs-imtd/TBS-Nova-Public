import { render, screen } from '@testing-library/react';
import type { TMessage } from 'librechat-data-provider';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import GuardrailReviewCaption from '../GuardrailReviewCaption';
import Container from '../Container';

let mockLocale: typeof en = en;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: keyof typeof en, values?: Record<string, string>) =>
    Object.entries(values ?? {}).reduce(
      (text, [name, value]) => text.replace(`{{${name}}}`, value),
      mockLocale[key],
    ),
}));
jest.mock('../MessageQuotes', () => () => null);
jest.mock('../Files', () => () => null);
jest.mock('../SkillPills', () => () => null);

describe.each([
  ['en', en],
  ['fr', fr],
])('AI review approval caption (%s)', (_language, locale) => {
  beforeEach(() => {
    mockLocale = locale;
  });

  it('states one or several approvals as static, non-focusable text', () => {
    const { rerender } = render(
      <GuardrailReviewCaption metadata={{ guardrailReview: { decision: 'approved' } }} />,
    );
    const caption = screen.getByTestId('guardrail-review-caption');
    expect(caption).toHaveTextContent(locale.com_ui_guardrail_review_approved);
    expect(caption).not.toHaveAttribute('role');
    expect(caption).not.toHaveAttribute('aria-live');
    expect(caption.querySelector('[tabindex], button, a')).toBeNull();
    rerender(
      <GuardrailReviewCaption metadata={{ guardrailReview: { decision: 'approved', count: 3 } }} />,
    );
    expect(screen.getByTestId('guardrail-review-caption')).toHaveTextContent(
      locale.com_ui_guardrail_review_approved_count.replace('{{0}}', '3'),
    );
  });
});

it('shows nothing for unreviewed, blocking or malformed metadata', () => {
  for (const guardrailReview of [
    undefined,
    { decision: 'upheld' },
    { decision: 'unavailable' },
    { decision: 'approved', count: 0 },
    { decision: 'approved', count: 101 },
    { decision: 'approved', model: 'reviewer', reasoning: 'text' },
  ]) {
    // Stored metadata is untrusted: these shapes violate the typed contract on purpose.
    const metadata = { guardrailReview } as unknown as TMessage['metadata'];
    const { container, unmount } = render(<GuardrailReviewCaption metadata={metadata} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
  }
});

it('appears under the request on user messages only, as loaded from history', () => {
  const approved = { guardrailReview: { decision: 'approved' } };
  const user = { messageId: 'u', isCreatedByUser: true, metadata: approved } as TMessage;
  const { rerender } = render(
    <Container message={user}>
      <p data-testid="request" />
    </Container>,
  );
  expect(screen.getByTestId('guardrail-review-caption')).toBeInTheDocument();
  rerender(
    <Container message={{ ...user, isCreatedByUser: false }}>
      <p data-testid="answer" />
    </Container>,
  );
  expect(screen.queryByTestId('guardrail-review-caption')).toBeNull();
});
