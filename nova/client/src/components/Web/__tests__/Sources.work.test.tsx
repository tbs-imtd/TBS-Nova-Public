import React from 'react';
import { render, screen } from '@testing-library/react';
import type { SearchResultData } from 'librechat-data-provider';
import Sources from '../Sources';

let mockSearchResults: Record<string, SearchResultData> = {};

jest.mock('recoil', () => ({
  useRecoilValue: () => ({ id: 'user-1' }),
}));

jest.mock('@librechat/client', () => ({
  AnimatedTabs: ({
    tabs,
  }: {
    tabs: Array<{ label: React.ReactNode; content: React.ReactNode }>;
  }) => (
    <div data-testid="animated-tabs">
      {tabs.map((tab, index) => (
        <section key={index}>
          <div>{tab.label}</div>
          <div>{tab.content}</div>
        </section>
      ))}
    </div>
  ),
  OGDialog: ({ children }: React.PropsWithChildren) => <>{children}</>,
  OGDialogClose: ({ children }: React.PropsWithChildren) => <button>{children}</button>,
  OGDialogContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  OGDialogTitle: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  OGDialogTrigger: ({ children }: React.PropsWithChildren) => <button>{children}</button>,
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/Providers', () => ({
  useSearchContext: () => ({ searchResults: mockSearchResults }),
}));

jest.mock('~/data-provider', () => ({
  useFileDownload: () => ({ refetch: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<number, string | number>) => {
    const translations: Record<string, string> = {
      com_sources_agent_file: 'Agent file',
      com_sources_agent_files: 'Agent files',
      com_sources_region_label: 'Sources',
      com_sources_tab_files: 'Files',
      com_sources_tab_images: 'Images',
      com_sources_title: 'Sources',
      com_ui_work_process_source_count_var: `${values?.[0]} source`,
      com_ui_work_process_sources_consulted: 'Sources consulted',
      com_ui_work_process_sources_count_var: `${values?.[0]} sources`,
    };
    return translations[key] ?? key;
  },
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: { user: {} },
}));

describe('Sources Work variant', () => {
  beforeEach(() => {
    mockSearchResults = {};
  });

  it('keeps file-search sources inside the Work rail', () => {
    mockSearchResults = {
      search: {
        references: [
          {
            type: 'file',
            link: '',
            title: 'budget-workbook.xlsx',
            fileId: 'file-1',
            pages: [2],
          },
        ],
      },
    };

    render(<Sources messageId="message-1" conversationId="conversation-1" variant="work" />);

    expect(screen.getByRole('region', { name: 'Sources' })).toBeInTheDocument();
    expect(screen.getAllByText('budget-workbook.xlsx').length).toBeGreaterThan(0);
  });

  it('keeps image sources alongside web citations in the Work rail', () => {
    mockSearchResults = {
      search: {
        organic: [
          {
            link: 'https://www.canada.ca/example',
            title: 'Government source',
          },
        ],
        images: [
          {
            imageUrl: 'https://www.canada.ca/chart.png',
            title: 'Government chart',
          },
        ],
      },
    };

    render(<Sources messageId="message-1" conversationId="conversation-1" variant="work" />);

    expect(screen.getAllByText('Government source').length).toBeGreaterThan(0);
    expect(screen.getByAltText('Government chart')).toBeInTheDocument();
  });

  it('promotes a linked answer box into the Work citation list', () => {
    mockSearchResults = {
      search: {
        answerBox: {
          link: 'https://www.canada.ca/answer',
          title: 'Official answer',
          snippet: 'Current official information',
        },
      },
    };

    render(<Sources messageId="message-1" conversationId="conversation-1" variant="work" />);

    expect(screen.getAllByText('Official answer').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /Official answer/ })[0]).toHaveAttribute(
      'href',
      'https://www.canada.ca/answer',
    );
  });
});
