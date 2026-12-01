import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import { ContentTypes, DataClassification } from 'librechat-data-provider';
import type { TMessageContentParts } from 'librechat-data-provider';
import ContentParts from '../ContentParts';
import store from '~/store';

const mockCreateObjectURL = jest.fn(() => 'blob:deep-research-export');
const mockRevokeObjectURL = jest.fn();

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');

  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getResearchRunExport: jest.fn(),
    },
  };
});

const mockGetResearchRunExport = jest.requireMock('librechat-data-provider').dataService
  .getResearchRunExport as jest.Mock;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<number, string | number>) => {
    const translations: Record<string, string> = {
      com_ui_hide_tool_calls: 'Hide Tool Calls',
      com_ui_show_all: 'Show All',
      com_ui_expand: 'Expand',
      com_ui_collapse: 'Collapse',
      com_ui_tool_calls_hidden_var: `${values?.[0]} tool calls hidden`,
      com_ui_tool_calls_var: `Tool Calls (${values?.[0]})`,
      com_ui_deep_research_plan_title: 'Research process',
      com_ui_deep_research_export_label: 'Export report',
      com_ui_deep_research_export_markdown: 'Markdown',
      com_ui_deep_research_export_word: 'Word',
      com_ui_deep_research_export_pdf: 'PDF',
      com_ui_deep_research_export_aria_var: `Export Deep Research report as ${values?.[0]}`,
      com_ui_deep_research_export_failed: 'Download failed. Please try again.',
      com_ui_deep_research_provider_nova_searxng: 'Nova SearXNG',
      com_ui_deep_research_provider_azure_web_search: 'Azure web search',
      com_ui_deep_research_provider_azure_deep_research: 'Azure Deep Research',
      com_ui_deep_research_plan_progress_var: `${values?.[0]} of ${values?.[1]} complete`,
      com_ui_deep_research_plan_progress_active_var: `${values?.[0]} of ${values?.[1]} complete • ${values?.[2]}`,
      com_ui_deep_research_plan_completed_elapsed_var: `Completed in ${values?.[0]}`,
      com_ui_deep_research_plan_status_pending: 'Pending',
      com_ui_deep_research_plan_status_running: 'Running',
      com_ui_deep_research_plan_status_completed: 'Completed',
      com_ui_deep_research_plan_status_failed: 'Failed',
      com_ui_deep_research_plan_status_cancelled: 'Cancelled',
      com_ui_deep_research_plan_provider_var: `Provider: ${values?.[0]}`,
      com_ui_deep_research_plan_depth_var: `Depth: ${values?.[0]}`,
      com_ui_deep_research_plan_planned_queries_var: `${values?.[0]} planned queries`,
      com_ui_deep_research_plan_executed_queries_var: `${values?.[0]} executed queries`,
      com_ui_deep_research_plan_results_var: `${values?.[0]} results`,
      com_ui_deep_research_plan_excerpts_var: `${values?.[0]} excerpts read`,
      com_ui_deep_research_plan_selected_sources_var: `${values?.[0]} selected sources`,
      com_ui_deep_research_plan_selected_file_kb_var: `${values?.[0]} selected file or knowledge base sources`,
      com_ui_deep_research_plan_content_sources_var: `${values?.[0]} sources with resolved content`,
      com_ui_deep_research_plan_evidence_var: `${values?.[0]} evidence items`,
      com_ui_deep_research_plan_sources_var: `${values?.[0]} sources`,
      com_ui_deep_research_plan_elapsed_var: `Elapsed time: ${values?.[0]}`,
      com_ui_deep_research_plan_elapsed_minutes_seconds_var: `${values?.[0]} min ${values?.[1]} sec`,
      com_ui_deep_research_plan_elapsed_seconds_var: `${values?.[0]} sec`,
      com_ui_deep_research_plan_question_var: `Question: ${values?.[0]}`,
      com_ui_deep_research_plan_summary_var: `${values?.[0]} report with web search ${values?.[1]} using ${values?.[2]}.`,
      com_ui_deep_research_plan_depth_brief: 'Brief',
      com_ui_deep_research_plan_depth_standard: 'Standard',
      com_ui_deep_research_plan_depth_deep: 'Deep',
      com_ui_deep_research_plan_web_enabled: 'enabled',
      com_ui_deep_research_plan_web_disabled: 'disabled',
      com_ui_deep_research_plan_search_summary_var: `${values?.[0]} kept ${values?.[1]} of ${values?.[2]} candidate sources; ${values?.[3]} excerpts read.`,
      com_ui_deep_research_plan_no_selected_file_kb:
        'No selected files or knowledge bases were included.',
      com_ui_deep_research_plan_file_kb_summary_var: `${values?.[0]} selected file or knowledge base sources; ${values?.[1]} had resolved content.`,
      com_ui_deep_research_plan_evidence_summary_var: `${values?.[0]} evidence items across ${values?.[1]} sources.`,
      com_ui_deep_research_plan_stage_working: 'Working through this step...',
      com_ui_deep_research_plan_source_gathering_working:
        'Searching, reading sources, and collecting citations...',
      com_ui_deep_research_plan_evidence_working:
        'Reviewing sources, comparing evidence, and preparing findings...',
      com_ui_deep_research_plan_report_working:
        'Drafting the report and organizing the final answer...',
      com_ui_deep_research_plan_long_running_hint:
        'Still working. Deep synthesis can take longer for larger source sets.',
      com_ui_deep_research_stage_prepare: 'Preparing research',
      com_ui_deep_research_stage_source_gathering: 'Searching and reading sources',
      com_ui_deep_research_stage_brief: 'Defining the brief',
      com_ui_deep_research_stage_plan: 'Planning research',
      com_ui_deep_research_stage_search: 'Searching sources',
      com_ui_deep_research_stage_file_kb_assessment: 'Assessing selected files and knowledge bases',
      com_ui_deep_research_stage_evidence_synthesis: 'Synthesizing evidence',
      com_ui_deep_research_stage_final_report: 'Writing the report',
      com_ui_source_analysis_plan_title: 'Source Analysis process',
      com_ui_source_analysis_export_aria_var: `Export Source Analysis report as ${values?.[0]}`,
      com_ui_source_analysis_stage_prepare: 'Checking source scope',
      com_ui_source_analysis_stage_source_gathering: 'Reading selected sources',
      com_ui_source_analysis_stage_evidence_synthesis: 'Mapping evidence',
      com_ui_source_analysis_stage_final_report: 'Writing source-grounded report',
      com_ui_source_analysis_plan_prepare_summary_var: `${values?.[0]} selected Protected B sources verified; ${values?.[1]} had resolved content; web search disabled.`,
      com_ui_source_analysis_plan_source_gathering:
        'Only selected Protected B files and knowledge bases were read. Public web search and external URLs were not used.',
      com_ui_source_analysis_plan_evidence_summary_var: `${values?.[0]} source references mapped across ${values?.[1]} selected sources.`,
      com_ui_source_analysis_plan_source_gathering_working:
        'Reading selected files and knowledge bases...',
      com_ui_source_analysis_plan_evidence_working:
        'Comparing selected sources and mapping citations...',
      com_ui_source_analysis_plan_report_working: 'Drafting the source-grounded report...',
    };
    return translations[key] ?? key;
  },
}));

jest.mock('~/utils', () => ({
  mapAttachments: () => ({}),
  cn: (...classes: Array<string | boolean | null | undefined>) =>
    classes
      .filter(
        (className): className is string => typeof className === 'string' && className.length > 0,
      )
      .join(' '),
  groupSequentialToolCalls: (parts: Array<{ part: TMessageContentParts; idx: number }>) =>
    parts.map((part) => ({ type: 'single' as const, part })),
}));

jest.mock('../Parts', () => ({
  EditTextPart: () => <div data-testid="edit-text-part" />,
  EmptyText: () => <div data-testid="empty-text" />,
}));

jest.mock('../MemoryArtifacts', () => ({
  __esModule: true,
  default: () => <div data-testid="memory-artifacts" />,
}));

jest.mock('~/components/Web/Sources', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../Parts/PendingSkillCall', () => ({
  __esModule: true,
  default: ({ skillName, loaded }: { skillName: string; loaded: boolean }) => (
    <div data-testid="pending-skill-call" data-skill={skillName} data-loaded={String(loaded)} />
  ),
}));

jest.mock('../ToolCallGroup', () => ({
  __esModule: true,
  default: () => <div data-testid="tool-call-group" />,
}));

jest.mock('../Container', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="container">{children}</div>
  ),
}));

jest.mock('../Part', () => ({
  __esModule: true,
  default: ({ part }: { part: TMessageContentParts }) => (
    <div data-testid={`real-part-${part.type}`}>{part.type}</div>
  ),
}));

jest.mock('../ParallelContent', () => ({
  ParallelContentRenderer: () => <div data-testid="parallel-renderer" />,
}));

const baseProps = {
  messageId: 'msg-1',
  isLast: false,
  isSubmitting: false,
  isLatestMessage: false,
  isCreatedByUser: false,
  content: [] as TMessageContentParts[],
};

beforeEach(() => {
  mockGetResearchRunExport.mockResolvedValue({
    data: new Blob(['# Report'], { type: 'text/markdown' }),
    headers: {
      'content-disposition': 'attachment; filename="deep-research-report.md"',
      'content-type': 'text/markdown',
    },
  });
  mockCreateObjectURL.mockClear();
  mockRevokeObjectURL.mockClear();
  Object.defineProperty(window.URL, 'createObjectURL', {
    configurable: true,
    value: mockCreateObjectURL,
  });
  Object.defineProperty(window.URL, 'revokeObjectURL', {
    configurable: true,
    value: mockRevokeObjectURL,
  });
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const renderContentParts = ({
  props = {},
  hideByDefault = false,
  expandByDefault = false,
}: {
  props?: Partial<React.ComponentProps<typeof ContentParts>>;
  hideByDefault?: boolean;
  expandByDefault?: boolean;
} = {}) =>
  render(
    <RecoilRoot
      initializeState={({ set }) => {
        set(store.hideToolCalls, hideByDefault);
        set(store.expandToolCalls, expandByDefault);
      }}
    >
      <ContentParts {...baseProps} {...props} />
    </RecoilRoot>,
  );

describe('ContentParts interim skill cards', () => {
  it('renders a PendingSkillCall per manual skill on assistant messages', () => {
    renderContentParts({ props: { manualSkills: ['brand-guidelines', 'pptx'] } });
    const cards = screen.getAllByTestId('pending-skill-call');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute('data-skill', 'brand-guidelines');
    expect(cards[1]).toHaveAttribute('data-skill', 'pptx');
  });

  it('starts pending skill cards in the not-loaded state', () => {
    renderContentParts({ props: { manualSkills: ['pptx'] } });
    expect(screen.getByTestId('pending-skill-call')).toHaveAttribute('data-loaded', 'false');
  });

  it('flips pending cards to loaded once any real content part arrives', () => {
    const content: TMessageContentParts[] = [
      { type: ContentTypes.TEXT, text: 'streamed' } as unknown as TMessageContentParts,
    ];
    renderContentParts({ props: { content, manualSkills: ['pptx'] } });
    expect(screen.getByTestId('pending-skill-call')).toHaveAttribute('data-loaded', 'true');
  });

  it('does not render skill cards on user messages', () => {
    renderContentParts({ props: { isCreatedByUser: true, manualSkills: ['pptx'] } });
    expect(screen.queryByTestId('pending-skill-call')).toBeNull();
  });

  it('renders nothing when manualSkills is empty and content is undefined', () => {
    const { container } = renderContentParts({
      props: { content: undefined, manualSkills: [] },
    });
    expect(container.firstChild).toBeNull();
  });

  it('renders pending skill cards above parallel content', () => {
    const content: TMessageContentParts[] = [
      {
        type: ContentTypes.TEXT,
        text: 'parallel',
        groupId: 'group-1',
      } as unknown as TMessageContentParts,
    ];
    renderContentParts({ props: { content, manualSkills: ['pptx'] } });
    const skillCard = screen.getByTestId('pending-skill-call');
    const parallelRenderer = screen.getByTestId('parallel-renderer');
    expect(skillCard.compareDocumentPosition(parallelRenderer)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
});

describe('ContentParts tool-call controls', () => {
  const content = [
    {
      type: ContentTypes.TEXT,
      text: 'Assistant text',
    },
    {
      type: ContentTypes.TOOL_CALL,
      [ContentTypes.TOOL_CALL]: {
        id: 'tool-1',
        name: 'file_search',
        args: '{}',
        progress: 1,
      },
    },
  ] as TMessageContentParts[];

  it('hides and restores tool-call rows from inline controls', () => {
    renderContentParts({ props: { content } });

    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide Tool Calls' }));

    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
    expect(screen.getByText('1 tool calls hidden')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show All' }));
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
  });

  it('propagates expand/collapse all state through message context', () => {
    renderContentParts({ props: { content } });

    expect(screen.getByRole('button', { name: 'Expand' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
    expect(screen.getByRole('button', { name: 'Collapse' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }));
    expect(screen.getByRole('button', { name: 'Expand' })).toBeInTheDocument();
  });

  it('respects persisted hide and expand defaults when a message first renders', () => {
    renderContentParts({ props: { content }, hideByDefault: true, expandByDefault: true });

    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
    expect(screen.getByText('1 tool calls hidden')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show All' }));
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Collapse' })).toBeInTheDocument();
  });

  it('groups Deep Research tool calls into a single process timeline', () => {
    renderContentParts({
      props: {
        isSubmitting: true,
        isLatestMessage: true,
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'research-prepare',
              name: 'deep_research_prepare',
              args: JSON.stringify({ stage: 'prepare', label: 'Preparing research' }),
              output: JSON.stringify({
                status: 'completed',
                searchProvider: 'nova_searxng',
                reportDepth: 'deep',
                includeWeb: true,
                plannedSearchQueries: ['one', 'two'],
              }),
              progress: 1,
            },
          },
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'research-source-gathering',
              name: 'deep_research_source_gathering',
              args: JSON.stringify({
                stage: 'source_gathering',
                label: 'Searching and reading sources',
              }),
              progress: 0.5,
            },
          },
        ] as TMessageContentParts[],
      },
    });

    expect(screen.getByText('Research process')).toBeInTheDocument();
    expect(screen.getByText('1 of 4 complete • Searching and reading sources')).toBeInTheDocument();
    expect(screen.getByText('Preparing research')).toBeInTheDocument();
    expect(screen.getByText('Searching and reading sources')).toBeInTheDocument();
    expect(
      screen.getByText('Searching, reading sources, and collecting citations...'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Deep report with web search enabled using Nova SearXNG.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
    expect(screen.queryByText('Tool Calls (')).not.toBeInTheDocument();
  });

  it('renders completed Deep Research metadata as a collapsed audit trail', () => {
    renderContentParts({
      props: {
        content: [
          {
            type: ContentTypes.TEXT,
            text: 'Final report',
          },
        ] as TMessageContentParts[],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            steps: [
              {
                id: 'search',
                status: 'completed',
                output: {
                  provider: 'nova_searxng',
                  results: 8,
                },
              },
            ],
          },
        },
      },
    });

    expect(screen.getByText('Research process')).toBeInTheDocument();
    expect(screen.getByText('1 of 1 complete')).toBeInTheDocument();
    expect(screen.queryByText('Searching sources')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Research process/ }));
    expect(screen.getByText('Searching sources')).toBeInTheDocument();
    expect(screen.getByText('Provider: Nova SearXNG')).toBeInTheDocument();
    expect(screen.getByText('8 results')).toBeInTheDocument();
  });

  it('formats elapsed Deep Research time as minutes and seconds', () => {
    renderContentParts({
      props: {
        content: [
          {
            type: ContentTypes.TEXT,
            text: 'Final report',
          },
        ] as TMessageContentParts[],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            steps: [
              {
                id: 'final_report',
                status: 'completed',
                detail: 'Elapsed time: 389029ms.',
                output: {
                  elapsedMs: 389029,
                },
              },
            ],
          },
        },
      },
    });

    expect(screen.getByText('Completed in 6 min 29 sec')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Research process/ }));

    expect(screen.getByText('Elapsed time: 6 min 29 sec')).toBeInTheDocument();
    expect(screen.queryByText(/389029ms/)).not.toBeInTheDocument();
  });

  it('downloads completed Deep Research reports with authenticated API calls', async () => {
    renderContentParts({
      props: {
        conversationId: 'convo-123',
        content: [
          {
            type: ContentTypes.TEXT,
            text: 'Final report',
          },
        ] as TMessageContentParts[],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            steps: [
              {
                id: 'final_report',
                status: 'completed',
                output: {
                  elapsedMs: 1200,
                },
              },
            ],
          },
        },
      },
    });

    expect(screen.getByText('Export report')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Export Deep Research report as Markdown' }),
    );

    await waitFor(() => {
      expect(mockGetResearchRunExport).toHaveBeenCalledWith('msg-1', 'md');
    });
    expect(mockCreateObjectURL).toHaveBeenCalledTimes(1);
    expect(mockRevokeObjectURL).toHaveBeenCalledWith('blob:deep-research-export');
  });

  it('renders completed Deep Research steps as one polished summary row each', () => {
    renderContentParts({
      props: {
        content: [
          {
            type: ContentTypes.TEXT,
            text: 'Final report',
          },
        ] as TMessageContentParts[],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            steps: [
              {
                id: 'brief',
                status: 'completed',
                detail: 'Question: can you run a full analysis on the best agent framework in 2026',
                output: {
                  query: 'can you run a full analysis on the best agent framework in 2026',
                },
              },
              {
                id: 'plan',
                status: 'completed',
                detail:
                  'Report depth: deep; web search: enabled; search provider: nova_searxng; selected file/KB sources: 0',
                output: {
                  reportDepth: 'deep',
                  includeWeb: true,
                  searchProvider: 'nova_searxng',
                  selectedFileKbSources: 0,
                },
              },
              {
                id: 'search',
                status: 'completed',
                detail:
                  'nova_searxng kept 20 of 35 candidate sources after relevance filtering; fetched 16 page excerpts.',
                output: {
                  provider: 'nova_searxng',
                  resultCount: 20,
                  candidateResultCount: 35,
                  excerptCount: 16,
                },
              },
              {
                id: 'file_kb_assessment',
                status: 'completed',
                detail:
                  '0 selected file/KB sources were included in the worker scope; 0 had extracted content.',
                output: {
                  selectedFileKbSources: 0,
                  selectedFileKbContentSources: 0,
                },
              },
              {
                id: 'evidence_synthesis',
                status: 'completed',
                detail: '20 evidence items across 20 sources.',
                output: {
                  evidenceCount: 20,
                  sourceCount: 20,
                },
              },
              {
                id: 'final_report',
                status: 'completed',
                detail: 'Elapsed time: 389029ms.',
                output: {
                  elapsedMs: 389029,
                },
              },
            ],
          },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Research process/ }));

    expect(screen.getByText('Completed in 6 min 29 sec')).toBeInTheDocument();
    expect(
      screen.getByText('Question: can you run a full analysis on the best agent framework in 2026'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Deep report with web search enabled using Nova SearXNG.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Nova SearXNG kept 20 of 35 candidate sources; 16 excerpts read.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('No selected files or knowledge bases were included.'),
    ).toBeInTheDocument();
    expect(screen.getByText('20 evidence items across 20 sources.')).toBeInTheDocument();
    expect(screen.getByText('Elapsed time: 6 min 29 sec')).toBeInTheDocument();
    expect(screen.queryByText(/Report depth: deep/)).not.toBeInTheDocument();
    expect(screen.queryByText(/389029ms/)).not.toBeInTheDocument();
    expect(
      screen.getAllByText(
        'Question: can you run a full analysis on the best agent framework in 2026',
      ),
    ).toHaveLength(1);
  });

  it('renders Source Analysis process steps with source-restricted wording', () => {
    renderContentParts({
      props: {
        conversationId: 'conversation-1',
        metadata: {
          classification: DataClassification.protected_b,
          deepResearch: {
            researchKind: 'protected_b_sources',
            sourceAnalysis: true,
            steps: [
              {
                id: 'prepare',
                status: 'completed',
                detail:
                  '3 selected Protected B source(s) verified; 3 had resolved content; web search disabled.',
                output: {
                  status: 'completed',
                  researchKind: 'protected_b_sources',
                  sourceAnalysis: true,
                  query: 'Review selected sources',
                  selectedFileKbSources: 3,
                  selectedFileKbContentSources: 3,
                },
              },
              {
                id: 'source_gathering',
                status: 'completed',
                output: {
                  status: 'completed',
                  researchKind: 'protected_b_sources',
                  sourceAnalysis: true,
                },
              },
              {
                id: 'evidence_synthesis',
                status: 'completed',
                output: {
                  status: 'completed',
                  researchKind: 'protected_b_sources',
                  sourceAnalysis: true,
                  evidenceCount: 3,
                  sourceCount: 3,
                },
              },
              {
                id: 'final_report',
                status: 'completed',
                detail: 'Elapsed time: 18000ms.',
                output: {
                  status: 'completed',
                  researchKind: 'protected_b_sources',
                  sourceAnalysis: true,
                  elapsedMs: 18000,
                },
              },
            ],
          },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Source Analysis process/ }));

    expect(screen.getByText('Source Analysis process')).toBeInTheDocument();
    expect(screen.getByText('Checking source scope')).toBeInTheDocument();
    expect(screen.getByText('Reading selected sources')).toBeInTheDocument();
    expect(screen.getByText('Mapping evidence')).toBeInTheDocument();
    expect(screen.getByText('Writing source-grounded report')).toBeInTheDocument();
    expect(
      screen.getByText(
        '3 selected Protected B sources verified; 3 had resolved content; web search disabled.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Only selected Protected B files and knowledge bases were read. Public web search and external URLs were not used.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('3 source references mapped across 3 selected sources.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('No selected files or knowledge bases were included.'),
    ).not.toBeInTheDocument();
  });

  it('infers Source Analysis process display from protected selected sources', () => {
    renderContentParts({
      props: {
        conversationId: 'conversation-1',
        metadata: {
          classification: DataClassification.protected_b,
          deepResearch: {
            sources: [
              {
                id: 'file-1',
                type: 'file',
                title: 'policy.md',
                metadata: {
                  protectedBSource: true,
                },
              },
            ],
            steps: [
              {
                id: 'prepare',
                status: 'completed',
                output: {
                  status: 'completed',
                  query: 'Review selected sources',
                  selectedFileKbSources: 1,
                  selectedFileKbContentSources: 1,
                },
              },
              {
                id: 'final_report',
                status: 'completed',
                output: {
                  status: 'completed',
                  elapsedMs: 1000,
                },
              },
            ],
          },
        },
      },
    });

    expect(screen.getByText('Source Analysis process')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Source Analysis process/ }));
    expect(screen.getByText('Checking source scope')).toBeInTheDocument();
  });

  it('infers Source Analysis process display from saved step wording', () => {
    renderContentParts({
      props: {
        conversationId: 'conversation-1',
        metadata: {
          classification: DataClassification.protected_b,
          deepResearch: {
            steps: [
              {
                id: 'prepare',
                status: 'completed',
                detail: 'Protected B Source Analysis; web search disabled.',
                output: {
                  status: 'completed',
                  query: 'Review selected sources',
                },
              },
              {
                id: 'source_gathering',
                status: 'completed',
                output: {
                  status: 'completed',
                },
              },
              {
                id: 'final_report',
                status: 'completed',
                output: {
                  status: 'completed',
                  elapsedMs: 1000,
                },
              },
            ],
          },
        },
      },
    });

    expect(screen.getByText('Source Analysis process')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Source Analysis process/ }));
    expect(screen.getByText('Checking source scope')).toBeInTheDocument();
    expect(screen.getByText('Reading selected sources')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Only selected Protected B files and knowledge bases were read. Public web search and external URLs were not used.',
      ),
    ).toBeInTheDocument();
  });

  it('falls back safely when Deep Research stage output is malformed', () => {
    renderContentParts({
      props: {
        isSubmitting: true,
        isLatestMessage: true,
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'research-search',
              name: 'deep_research_search',
              args: JSON.stringify({ stage: 'search' }),
              output: '{not-json',
              progress: 0.5,
            },
          },
        ] as TMessageContentParts[],
      },
    });

    expect(screen.getByText('Research process')).toBeInTheDocument();
    expect(screen.getByText('Searching sources')).toBeInTheDocument();
    expect(screen.getByText('Running')).toBeInTheDocument();
  });

  it('explains long-running evidence synthesis and shows a delayed still-working hint', () => {
    jest.useFakeTimers();

    renderContentParts({
      props: {
        isSubmitting: true,
        isLatestMessage: true,
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'research-prepare',
              name: 'deep_research_prepare',
              args: JSON.stringify({ stage: 'prepare' }),
              output: JSON.stringify({ status: 'completed' }),
              progress: 1,
            },
          },
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'research-source-gathering',
              name: 'deep_research_source_gathering',
              args: JSON.stringify({ stage: 'source_gathering' }),
              output: JSON.stringify({ status: 'completed' }),
              progress: 1,
            },
          },
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'research-evidence',
              name: 'deep_research_evidence_synthesis',
              args: JSON.stringify({ stage: 'evidence_synthesis' }),
              progress: 0.5,
            },
          },
        ] as TMessageContentParts[],
      },
    });

    expect(screen.getByText('2 of 4 complete • Synthesizing evidence')).toBeInTheDocument();
    expect(
      screen.getByText('Reviewing sources, comparing evidence, and preparing findings...'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Still working. Deep synthesis can take longer for larger source sets.'),
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(10000);
    });

    expect(
      screen.getByText('Still working. Deep synthesis can take longer for larger source sets.'),
    ).toBeInTheDocument();

    jest.useRealTimers();
  });
});
