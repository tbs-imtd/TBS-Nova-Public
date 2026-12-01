import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Markdown from '../Markdown';
import MarkdownLite from '../MarkdownLite';
import { RecoilRoot } from 'recoil';
import type { SearchResultData } from 'librechat-data-provider';
import { UI_RESOURCE_MARKER } from '~/components/MCPUIResource/plugin';
import {
  SearchContext,
  useMessageContext,
  useOptionalMessagesConversation,
  useOptionalMessagesOperations,
} from '~/Providers';
import { useGetMessagesByConvoId } from '~/data-provider';
import { useLocalize } from '~/hooks';

// Mocks for hooks used by MCPUIResource when rendered inside Markdown.
// Keep Provider components intact while mocking only the hooks we use.
jest.mock('~/Providers', () => ({
  ...jest.requireActual('~/Providers'),
  useMessageContext: jest.fn(),
  useOptionalMessagesConversation: jest.fn(),
  useOptionalMessagesOperations: jest.fn(),
}));
jest.mock('~/data-provider', () => ({
  useFileDownload: jest.fn(() => ({ refetch: jest.fn() })),
  useGetMessagesByConvoId: jest.fn(),
}));
jest.mock('~/hooks');

// Mock @mcp-ui/client to render identifiable elements for assertions
jest.mock('@mcp-ui/client', () => ({
  UIResourceRenderer: ({ resource }: any) => (
    <div data-testid="ui-resource-renderer" data-resource-uri={resource?.uri} />
  ),
}));

jest.mock('../FilePreviewDialog', () => ({
  __esModule: true,
  default: ({
    fileName,
    open,
  }: {
    fileName: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) => (open ? <div data-testid="source-analysis-file-preview">{fileName}</div> : null),
}));

const mockUseMessageContext = useMessageContext as jest.MockedFunction<typeof useMessageContext>;
const mockUseMessagesConversation = useOptionalMessagesConversation as jest.MockedFunction<
  typeof useOptionalMessagesConversation
>;
const mockUseMessagesOperations = useOptionalMessagesOperations as jest.MockedFunction<
  typeof useOptionalMessagesOperations
>;
const mockUseGetMessagesByConvoId = useGetMessagesByConvoId as jest.MockedFunction<
  typeof useGetMessagesByConvoId
>;
const mockUseLocalize = useLocalize as jest.MockedFunction<typeof useLocalize>;

describe('Markdown with MCP UI markers (resource IDs)', () => {
  let currentTestMessages: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    currentTestMessages = [];

    mockUseMessageContext.mockReturnValue({ messageId: 'msg-weather' } as any);
    mockUseMessagesConversation.mockReturnValue({
      conversation: { conversationId: 'conv1' },
      conversationId: 'conv1',
    } as any);
    mockUseMessagesOperations.mockReturnValue({
      ask: jest.fn(),
      getMessages: () => currentTestMessages,
    } as any);
    mockUseLocalize.mockReturnValue(((key: string, values?: { label?: string }) => {
      if (key === 'com_citation_more_details') {
        return `More details about ${values?.label ?? ''}`;
      }
      return key;
    }) as any);
  });

  it('renders two UIResourceRenderer components for markers with resource IDs across separate attachments', () => {
    // Two tool responses, each produced one ui_resources attachment
    const paris = {
      resourceId: 'abc123',
      uri: 'ui://weather/paris',
      mimeType: 'text/html',
      text: '<div>Paris Weather</div>',
    };
    const nyc = {
      resourceId: 'def456',
      uri: 'ui://weather/nyc',
      mimeType: 'text/html',
      text: '<div>NYC Weather</div>',
    };

    currentTestMessages = [
      {
        messageId: 'msg-weather',
        attachments: [
          { type: 'ui_resources', ui_resources: [paris] },
          { type: 'ui_resources', ui_resources: [nyc] },
        ],
      },
    ];

    mockUseGetMessagesByConvoId.mockReturnValue({ data: currentTestMessages } as any);

    const content = [
      'Here are the current weather conditions for both Paris and New York:',
      '',
      '- Paris: Slight rain, 53°F, humidity 76%, wind 9 mph.',
      '- New York: Clear sky, 63°F, humidity 91%, wind 6 mph.',
      '',
      `Browse these weather cards for more details ${UI_RESOURCE_MARKER}{abc123} ${UI_RESOURCE_MARKER}{def456}`,
    ].join('\n');

    render(
      <RecoilRoot>
        <Markdown content={content} isLatestMessage={false} />
      </RecoilRoot>,
    );

    const renderers = screen.getAllByTestId('ui-resource-renderer');
    expect(renderers).toHaveLength(2);
    expect(renderers[0]).toHaveAttribute('data-resource-uri', 'ui://weather/paris');
    expect(renderers[1]).toHaveAttribute('data-resource-uri', 'ui://weather/nyc');
  });

  it('renders Source Analysis numeric citations as internal source chips', () => {
    render(
      <RecoilRoot>
        <Markdown
          content="Finding from the selected policy brief [1]."
          isLatestMessage={false}
          sourceAnalysisSources={[
            {
              id: 'file-1',
              type: 'file',
              title: 'nova-source-analysis-policy-brief.md',
              snippet: 'Pilot must use selected Protected B sources only.',
              file_id: 'file-1',
              metadata: {
                citationNumber: 1,
                citationLabel: '[1]',
                mimeType: 'text/markdown',
              },
            },
          ]}
          sourceAnalysisEvidence={[
            {
              source_id: 'file-1',
              quote: 'Pilot must use selected Protected B sources only.',
            },
          ]}
        />
      </RecoilRoot>,
    );

    const citation = screen.getAllByRole('button', { name: /\[1\]/ })[0];
    expect(citation).toBeInTheDocument();
    expect(citation.closest('[data-tour-anchor="source-analysis-citation"]')).not.toBeNull();

    fireEvent.click(citation);

    expect(screen.getByTestId('source-analysis-file-preview')).toHaveTextContent(
      'nova-source-analysis-policy-brief.md',
    );
  });

  it('adds web source hover affordance to matched Deep Research markdown links', () => {
    render(
      <RecoilRoot>
        <SearchContext.Provider
          value={{
            searchResults: {
              '0': {
                organic: [
                  {
                    attribution: 'www150.statcan.gc.ca',
                    link: 'https://www150.statcan.gc.ca/n1/pub/example',
                    snippet: 'Three in five workers in Canada have high AI exposure.',
                    title: 'Statistics Canada AI workforce exposure',
                  },
                ],
              },
            } satisfies Record<string, SearchResultData>,
          }}
        >
          <Markdown
            content="Statistics Canada reported this finding ([www150.statcan.gc.ca](https://www150.statcan.gc.ca/n1/pub/example))."
            isLatestMessage={false}
          />
        </SearchContext.Provider>
      </RecoilRoot>,
    );

    expect(screen.getByRole('link', { name: 'www150.statcan.gc.ca' })).toHaveAttribute(
      'href',
      'https://www150.statcan.gc.ca/n1/pub/example',
    );
    expect(
      screen.getByRole('button', { name: 'More details about www150.statcan.gc.ca' }),
    ).toBeInTheDocument();
  });

  it('infers Source Analysis citations from saved report tables', () => {
    const content = [
      'Selected source finding [1].',
      '',
      '## Source References',
      '',
      '| Citation | Source | Type | Identifier |',
      '| --- | --- | --- | --- |',
      '| [1] | nova-source-analysis-policy-brief.md | file | file-policy-1 |',
      '',
      '## Evidence',
      '',
      '| Source | Evidence |',
      '| --- | --- |',
      '| [1] nova-source-analysis-policy-brief.md | Pilot uses selected Protected B sources only. |',
    ].join('\n');

    render(
      <RecoilRoot>
        <Markdown content={content} isLatestMessage={false} sourceAnalysisCitationsEnabled={true} />
      </RecoilRoot>,
    );

    const citation = screen.getAllByRole('button', { name: /\[1\]/ })[0];
    expect(citation).toBeInTheDocument();

    fireEvent.click(citation);

    expect(screen.getByTestId('source-analysis-file-preview')).toHaveTextContent(
      'nova-source-analysis-policy-brief.md',
    );
  });

  it('does not infer Source Analysis citations for regular markdown tables', () => {
    const content = [
      'Public web finding [1].',
      '',
      '## Source References',
      '',
      '| Citation | Source | Type | Identifier |',
      '| --- | --- | --- | --- |',
      '| [1] | public-source.example | web | example-source-id |',
      '',
      '## Evidence',
      '',
      '| Source | Evidence |',
      '| --- | --- |',
      '| [1] public-source.example | Public source evidence. |',
    ].join('\n');

    render(
      <RecoilRoot>
        <Markdown content={content} isLatestMessage={false} />
      </RecoilRoot>,
    );

    expect(screen.queryByRole('button', { name: /\[1\]/ })).not.toBeInTheDocument();
    expect(screen.getByText('Public web finding [1].')).toBeInTheDocument();
    expect(screen.getByText('[1]')).toBeInTheDocument();
  });
});

describe('Markdown table rendering', () => {
  const tableMarkdown = [
    '| Alpha | Bravo | Charlie | Delta | Echo | Foxtrot | Golf | Hotel |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    '| one | two | three | four | five | six | seven | eight |',
  ].join('\n');

  it('wraps GFM tables in a horizontally scrollable container', () => {
    render(
      <RecoilRoot>
        <Markdown content={tableMarkdown} isLatestMessage={false} />
      </RecoilRoot>,
    );

    expect(screen.getByRole('table').parentElement).toHaveClass(
      'markdown-table-wrapper',
      'w-full',
      'max-w-full',
    );
  });

  it('wraps lightweight Markdown tables in a horizontally scrollable container', () => {
    render(<MarkdownLite content={tableMarkdown} />);

    expect(screen.getByRole('table').parentElement).toHaveClass(
      'markdown-table-wrapper',
      'w-full',
      'max-w-full',
    );
  });
});
