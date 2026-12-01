import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import FAQModal from '../FAQModal';

jest.mock('@librechat/client', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    __esModule: true,
    OGDialog: ({ children, open }: any) =>
      open ? <div data-testid="faq-dialog">{children}</div> : null,
    DialogTemplate: ({ title, main }: any) => (
      <div>
        <h1>{title}</h1>
        {main}
      </div>
    ),
    Input: (props: any) => <input {...props} />,
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <span>{content}</span>,
}));

const faqContent = JSON.stringify([
  {
    tabTitleKey: 'tab.general',
    faqs: [
      { questionKey: 'q1', answerKey: 'a1' },
      { questionKey: 'q2', answerKey: 'a2' },
    ],
  },
  {
    tabTitleKey: 'tab.other',
    faqs: [{ questionKey: 'q3', answerKey: 'a3' }],
  },
]);

describe('FAQModal', () => {
  it('filters FAQs by search term', async () => {
    render(<FAQModal open={true} onOpenChange={jest.fn()} title="FAQ" content={faqContent} />);

    expect(screen.getByText('q1')).toBeInTheDocument();
    expect(screen.getByText('q2')).toBeInTheDocument();

    await userEvent.type(screen.getByPlaceholderText('com_ui_faq_search_placeholder'), 'q2');

    expect(screen.queryByText('q1')).not.toBeInTheDocument();
    expect(screen.getByText('q2')).toBeInTheDocument();
  });
});
