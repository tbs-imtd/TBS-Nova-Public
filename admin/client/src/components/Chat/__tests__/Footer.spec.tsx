import React from 'react';
import { render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import Footer from '../Footer';

let mockIsSmallScreen = false;
let mockIsCompactHeight = false;

const localizedText: Record<string, string> = {
  com_ui_warning: 'Warning',
  com_ui_latest_footer: 'Responses might be inaccurate.',
  com_ui_terms_of_service: 'Terms of service',
  com_ui_accessibility_statement: 'Accessibility statement',
  com_ui_accessibility_statement_title: 'Accessibility statement',
  com_ui_accessibility_feedback_survey: 'feedback survey',
  com_ui_accessibility_feedback_sentence_no_link:
    'If you encounter accessibility barriers or require support, please fill out the feedback survey.',
  com_ui_accessibility_statement_content: 'Accessibility information. {{feedbackSentence}}',
};

jest.mock('@librechat/client', () => ({
  useMediaQuery: jest.fn((query: string) => {
    if (query.includes('max-width')) {
      return mockIsSmallScreen;
    }
    return mockIsCompactHeight;
  }),
}));

jest.mock('react-gtm-module', () => ({
  initialize: jest.fn(),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({
    data: {
      interface: {
        termsOfService: {},
      },
    },
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) => {
    const text = localizedText[key] ?? key;
    if (values == null) {
      return text;
    }
    return Object.entries(values).reduce(
      (result, [name, value]) => result.replace(`{{${name}}}`, value),
      text,
    );
  },
}));

jest.mock('~/components/ui/TermsAndConditionsModal', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="terms-modal" /> : null),
}));

const renderFooter = () =>
  render(
    <RecoilRoot>
      <Footer />
    </RecoilRoot>,
  );

describe('Chat Footer', () => {
  beforeEach(() => {
    mockIsSmallScreen = false;
    mockIsCompactHeight = false;
  });

  it('renders the full footer on normal desktop height', () => {
    renderFooter();

    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(screen.queryByTestId('compact-chat-footer')).not.toBeInTheDocument();
    expect(screen.getByText('Responses might be inaccurate.')).toBeInTheDocument();
    expect(screen.getByText('Accessibility statement')).toBeInTheDocument();
    expect(screen.getByText('Terms of service')).toBeInTheDocument();
  });

  it('renders a compact footer without clipping focusable links', () => {
    mockIsCompactHeight = true;

    renderFooter();

    const footer = screen.getByTestId('compact-chat-footer');
    expect(footer).not.toHaveAttribute('role', 'contentinfo');
    expect(footer).toHaveClass('flex-wrap');
    expect(footer).not.toHaveClass('overflow-hidden');
    expect(screen.getByText('Responses might be inaccurate.')).toBeInTheDocument();
    expect(screen.getByText('Accessibility statement')).toBeInTheDocument();
    expect(screen.getByText('Terms of service')).toBeInTheDocument();
  });

  it('does not render the footer on small screens', () => {
    mockIsSmallScreen = true;
    mockIsCompactHeight = true;

    renderFooter();

    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
  });
});
