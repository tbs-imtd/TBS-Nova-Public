import React from 'react';
import { render, screen } from '@testing-library/react';
import DataHandlingNoticeModal from '../DataHandlingNoticeModal';

const localizedText: Record<string, string> = {
  com_ui_data_handling_notice_title: 'Nova Data Handling and Privacy Notice',
  com_ui_data_handling_notice_content: 'How Nova handles information.',
};

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => localizedText[key] ?? key,
}));

jest.mock('../TermsAndConditionsModal', () => ({
  __esModule: true,
  default: ({
    open,
    title,
    ariaLabel,
    modalContent,
    isTermsAcceptance,
  }: {
    open: boolean;
    title: string;
    ariaLabel: string;
    modalContent: string;
    isTermsAcceptance: boolean;
  }) =>
    open ? (
      <section aria-label={ariaLabel} data-acceptance={String(isTermsAcceptance)}>
        <h1>{title}</h1>
        <p>{modalContent}</p>
      </section>
    ) : null,
}));

describe('DataHandlingNoticeModal', () => {
  it('renders the localized notice as a view-only policy document', () => {
    render(<DataHandlingNoticeModal open={true} onOpenChange={jest.fn()} />);

    const notice = screen.getByRole('region', {
      name: 'Nova Data Handling and Privacy Notice',
    });
    expect(notice).toHaveAttribute('data-acceptance', 'false');
    expect(screen.getByRole('heading')).toHaveTextContent('Nova Data Handling and Privacy Notice');
    expect(screen.getByText('How Nova handles information.')).toBeInTheDocument();
  });
});
