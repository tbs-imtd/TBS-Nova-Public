import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import {
  Constants,
  ContentTypes,
  DataClassification,
  InteractionMode,
  Tools,
  ToolCallTypes,
} from 'librechat-data-provider';
import type { TAttachment, TMessageContentParts } from 'librechat-data-provider';
import ContentParts from '../ContentParts';
import type { M365CalendarView } from '../ToolOutput/m365Calendar';
import store from '~/store';

const mockCreateObjectURL = jest.fn(() => 'blob:deep-research-export');
const mockRevokeObjectURL = jest.fn();
const mockOfferTour = jest.fn(() => true);
const mockSetTourAvailability = jest.fn();

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({
    offerTour: mockOfferTour,
    setTourAvailability: mockSetTourAvailability,
  }),
}));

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
      com_ui_tool_activity_code_failed: 'Code failed',
      com_ui_tool_activity_created_file_var: `Created ${values?.[0]} file`,
      com_ui_tool_activity_created_files_var: `Created ${values?.[0]} files`,
      com_ui_tool_activity_ran_code: 'Ran code',
      com_ui_tool_activity_ran_tool_var: `Ran ${values?.[0]} tool`,
      com_ui_tool_activity_ran_tools_var: `Ran ${values?.[0]} tools`,
      com_ui_tool_activity_running_code: 'Running code',
      com_ui_tool_activity_running_tool_var: `Running ${values?.[0]} tool`,
      com_ui_tool_activity_running_tools_var: `Running ${values?.[0]} tools`,
      com_ui_tool_activity_tool_failed_var: `${values?.[0]} tool failed`,
      com_ui_tool_activity_tools_failed_var: `${values?.[0]} tools failed`,
      com_ui_cancelled: 'Cancelled',
      com_ui_view_details: 'View details',
      com_ui_hide_details: 'Hide details',
      com_ui_work_process_title_running: 'Working',
      com_ui_work_process_title_complete: 'Work complete',
      com_ui_work_process_title_failed: "Couldn't finish",
      com_ui_work_process_title_cancelled: 'Stopped',
      com_ui_work_process_artifact_file: 'file',
      com_ui_work_process_artifact_files: 'files',
      com_ui_work_process_artifact_presentation: 'presentation',
      com_ui_work_process_assembling_artifact_var: `Putting your ${values?.[0]} together`,
      com_ui_work_process_creating_artifact_var: `Creating your ${values?.[0]}`,
      com_ui_work_process_gathering_information: 'Gathering information',
      com_ui_work_process_in_progress: 'In progress',
      com_ui_work_process_making_progress: 'Making progress',
      com_ui_work_process_planning: 'Planning the work',
      com_ui_work_process_preparing: 'Preparing',
      com_ui_work_process_preparing_artifact_var: `Preparing your ${values?.[0]}`,
      com_ui_work_process_publishing: 'Publishing',
      com_ui_work_process_putting_together: 'Putting it together',
      com_ui_work_process_reviewing_guidance: 'Reviewing the guidance',
      com_ui_work_process_reviewing_sources: 'Reviewing source material',
      com_ui_work_process_shaping_artifact_var: `Shaping your ${values?.[0]}`,
      com_ui_work_process_working_details: 'Working through the details',
      com_ui_work_process_done: 'Done',
      com_ui_work_process_failed_hint: "Nova couldn't finish. You can try again.",
      com_ui_work_process_show_earlier_var: `Show ${values?.[0]} earlier steps`,
      com_ui_work_process_toggle_details_var: `${values?.[0]}. ${values?.[1]}. ${values?.[2]}`,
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
  mapAttachments: (attachments: TAttachment[] = []) => {
    const result: Record<string, TAttachment[]> = {};
    for (const attachment of attachments) {
      if (!attachment.toolCallId) {
        continue;
      }
      result[attachment.toolCallId] = [...(result[attachment.toolCallId] ?? []), attachment];
    }
    return result;
  },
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
  AttachmentGroup: ({ attachments }: { attachments?: TAttachment[] }) => (
    <div data-testid="attachment-group" data-count={attachments?.length ?? 0} />
  ),
  getRenderableAttachmentCounts: (attachments?: readonly TAttachment[]) => {
    const renderable =
      attachments?.filter(
        (attachment) => attachment.type !== 'web_search' && attachment.filepath,
      ) ?? [];
    return {
      all: renderable.length,
      deliverables: renderable.filter(
        (attachment) => attachment.metadata?.fileRole === 'deliverable',
      ).length,
    };
  },
  EditTextPart: () => <div data-testid="edit-text-part" />,
  EmptyText: () => <div data-testid="empty-text" />,
}));

jest.mock('../MemoryArtifacts', () => ({
  __esModule: true,
  default: () => <div data-testid="memory-artifacts" />,
}));

jest.mock('~/components/Web/Sources', () => ({
  __esModule: true,
  default: ({ variant = 'default' }: { variant?: 'default' | 'work' }) => (
    <div data-testid={`sources-${variant}`} />
  ),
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

jest.mock('../ToolOutput/M365CalendarResult', () => ({
  __esModule: true,
  default: ({ view }: { view: M365CalendarView }) => (
    <div
      data-testid="standalone-calendar"
      data-calendar-events={view.events.length}
      data-calendar-subjects={view.events.map((event) => event.subject).join('|')}
    />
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

type ToolPartInput = {
  id: string;
  name: string;
  args?: string | object;
  output?: string;
  progress?: number;
};

type PublishPartInput = {
  id: string;
  status: 'failure' | 'partial' | 'success';
  paths?: string[];
  message?: string;
  published?: number;
  missing?: number;
};

const toolPart = ({
  id,
  name,
  args = '{}',
  output,
  progress = 1,
}: ToolPartInput): TMessageContentParts =>
  ({
    type: ContentTypes.TOOL_CALL,
    [ContentTypes.TOOL_CALL]: { id, name, args, output, progress },
  }) as TMessageContentParts;

const publishPart = ({
  id,
  status,
  paths,
  message = status === 'success' ? 'Published' : 'Path not found',
  published = status === 'success' ? (paths?.length ?? 0) : 0,
  missing = status === 'success' ? 0 : Math.max(0, (paths?.length ?? 0) - published),
}: PublishPartInput): TMessageContentParts =>
  toolPart({
    id,
    name: Tools.publish_artifact,
    args: JSON.stringify(paths ? { paths } : {}),
    output: JSON.stringify({
      type: 'nova.publish_artifact.result',
      status,
      requested: paths?.length ?? 0,
      published,
      missing,
      incomplete: 0,
      temporary: 0,
      message,
    }),
  });

const recoveredCodeContent = [
  toolPart({
    id: 'tool-code-fail',
    name: Tools.execute_code,
    output: 'Error: tool call failed: RuntimeError: Intentional test failure',
  }),
  toolPart({ id: 'tool-code-success', name: Tools.execute_code, output: '338350' }),
];

beforeEach(() => {
  mockOfferTour.mockClear();
  mockSetTourAvailability.mockClear();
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

const createContentPartsElement = (
  props: Partial<React.ComponentProps<typeof ContentParts>> = {},
) => (
  <RecoilRoot>
    <ContentParts {...baseProps} {...props} />
  </RecoilRoot>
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

  it('summarizes and restores tool-call rows from one details control', () => {
    renderContentParts({ props: { content } });

    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
    expect(screen.getByText('Ran 1 tool')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide details' }));

    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
    expect(screen.getByText('Ran 1 tool')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
  });

  it('uses a single summary toggle instead of separate hide and expand controls', () => {
    renderContentParts({ props: { content } });

    expect(screen.getByRole('button', { name: 'Hide details' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide Tool Calls' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Expand' })).not.toBeInTheDocument();
  });

  it('respects persisted hide and expand defaults when a message first renders', () => {
    renderContentParts({ props: { content }, hideByDefault: true, expandByDefault: true });

    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
    expect(screen.getByText('Ran 1 tool')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide details' })).toBeInTheDocument();
  });

  it('renders a successful calendar outside tool details', () => {
    const calendarContent = [
      toolPart({
        id: 'calendar-tool',
        name: `classified-calendar-view${Constants.mcp_delimiter}classified-m365`,
        args: JSON.stringify({
          startDateTime: '2026-08-24T00:00:00-04:00',
          endDateTime: '2026-08-31T00:00:00-04:00',
        }),
        output: JSON.stringify({
          value: [
            {
              id: 'event-1',
              subject: 'Weekly review',
              start: {
                dateTime: '2026-08-26T09:00:00',
                timeZone: 'Eastern Standard Time',
              },
              end: {
                dateTime: '2026-08-26T09:30:00',
                timeZone: 'Eastern Standard Time',
              },
            },
          ],
        }),
      }),
    ];

    renderContentParts({ props: { content: calendarContent }, hideByDefault: true });

    expect(screen.getByTestId('standalone-calendar')).toBeInTheDocument();
    expect(screen.queryByText('Ran 1 tool')).not.toBeInTheDocument();
    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
  });

  it('consolidates repeated calendar calls into one deduplicated calendar', () => {
    const calendarArgs = JSON.stringify({
      startDateTime: '2026-08-24T00:00:00-04:00',
      endDateTime: '2026-08-31T00:00:00-04:00',
    });
    const calendarEvent = {
      id: 'event-1',
      subject: 'Initial review',
      start: { dateTime: '2026-08-26T09:00:00', timeZone: 'Eastern Standard Time' },
      end: { dateTime: '2026-08-26T09:30:00', timeZone: 'Eastern Standard Time' },
    };
    const calendarContent = [
      toolPart({
        id: 'calendar-tool-1',
        name: `classified-calendar-view${Constants.mcp_delimiter}classified-m365`,
        args: calendarArgs,
        output: JSON.stringify({ value: [calendarEvent] }),
      }),
      toolPart({
        id: 'calendar-tool-2',
        name: `classified-calendar-view${Constants.mcp_delimiter}classified-m365`,
        args: calendarArgs,
        output: JSON.stringify({
          value: [
            { ...calendarEvent, subject: 'Updated review' },
            {
              ...calendarEvent,
              id: 'event-2',
              subject: 'Planning',
              start: { ...calendarEvent.start, dateTime: '2026-08-27T10:00:00' },
              end: { ...calendarEvent.end, dateTime: '2026-08-27T10:30:00' },
            },
          ],
        }),
      }),
    ];

    renderContentParts({ props: { content: calendarContent }, hideByDefault: true });

    const calendar = screen.getByTestId('standalone-calendar');
    expect(calendar).toHaveAttribute('data-calendar-events', '2');
    expect(calendar).toHaveAttribute('data-calendar-subjects', 'Updated review|Planning');
    expect(screen.queryByText('Ran 2 tools')).not.toBeInTheDocument();
    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
  });

  it('keeps running tool calls visible even when hidden by default', () => {
    renderContentParts({
      props: {
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'tool-1',
              name: 'file_search',
              args: '{}',
              progress: 0.4,
            },
          },
        ] as TMessageContentParts[],
        isSubmitting: true,
        isLatestMessage: true,
      },
      hideByDefault: true,
    });

    expect(screen.getByText('Running 1 tool')).toBeInTheDocument();
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
  });

  it('summarizes a running non-code tool correctly after completed code', () => {
    renderContentParts({
      props: {
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'tool-code',
              name: Tools.execute_code,
              args: '{}',
              output: 'done',
              progress: 1,
            },
          },
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'tool-search',
              name: 'file_search',
              args: '{}',
              progress: 0.4,
            },
          },
        ] as TMessageContentParts[],
        isSubmitting: true,
        isLatestMessage: true,
      },
    });

    expect(screen.getByText('Running 1 tool')).toBeInTheDocument();
    expect(screen.queryByText('Running code')).not.toBeInTheDocument();
  });

  it('summarizes a failed non-code tool correctly after completed code', () => {
    renderContentParts({
      props: {
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'tool-code',
              name: Tools.execute_code,
              args: '{}',
              output: 'done',
              progress: 1,
            },
          },
          {
            type: ContentTypes.TOOL_CALL,
            [ContentTypes.TOOL_CALL]: {
              id: 'tool-search',
              name: 'file_search',
              args: '{}',
              output: 'Error: tool call failed: bad search',
              progress: 1,
            },
          },
        ] as TMessageContentParts[],
      },
    });

    expect(screen.getByText('1 tool failed')).toBeInTheDocument();
    expect(screen.queryByText('Code failed')).not.toBeInTheDocument();
  });

  it('summarizes code interpreter traceback logs as failed code', () => {
    const codeInterpreterContent = [
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'tool-code-interpreter',
          type: ToolCallTypes.CODE_INTERPRETER,
          code_interpreter: {
            input: 'print("hello")',
            outputs: [
              {
                type: 'logs',
                logs: 'Traceback (most recent call last):\nNameError: bad',
              },
            ],
          },
          progress: 1,
        },
      },
    ] as TMessageContentParts[];

    renderContentParts({ props: { content: codeInterpreterContent }, hideByDefault: true });

    expect(screen.getByText('Code failed')).toBeInTheDocument();
    expect(screen.queryByText('Ran code')).not.toBeInTheDocument();
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
  });

  it('summarizes recovered code failures as ran code when a later script succeeds', () => {
    renderContentParts({ props: { content: recoveredCodeContent }, hideByDefault: true });

    expect(screen.getByText('Ran code')).toBeInTheDocument();
    expect(screen.queryByText('Code failed')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View details' })).toBeInTheDocument();
    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
  });

  it('re-hides streamed tool calls after they complete when hidden by default', async () => {
    const runningContent = [
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'tool-1',
          name: 'file_search',
          args: '{}',
          progress: 0.4,
        },
      },
    ] as TMessageContentParts[];
    const completedContent = [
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
    const renderStreamingContent = (
      nextContent: TMessageContentParts[],
      nextIsSubmitting: boolean,
    ) => (
      <RecoilRoot
        initializeState={({ set }) => {
          set(store.hideToolCalls, true);
          set(store.expandToolCalls, false);
        }}
      >
        <ContentParts
          {...baseProps}
          content={nextContent}
          isSubmitting={nextIsSubmitting}
          isLatestMessage
        />
      </RecoilRoot>
    );
    const { rerender } = render(renderStreamingContent(runningContent, true));

    expect(screen.getByText('Running 1 tool')).toBeInTheDocument();
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();

    rerender(renderStreamingContent(completedContent, false));

    expect(screen.getByText('Ran 1 tool')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'View details' })).toBeInTheDocument();
  });

  it('keeps cancelled tool calls visible when hidden by default', () => {
    const cancelledContent = [
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'tool-1',
          name: 'file_search',
          args: '{}',
          progress: 0.4,
        },
      },
    ] as TMessageContentParts[];

    renderContentParts({ props: { content: cancelledContent }, hideByDefault: true });

    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    expect(screen.queryByText('Ran 1 tool')).not.toBeInTheDocument();
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide details' })).toBeInTheDocument();
  });
});

describe('ContentParts work process rail', () => {
  const runningCodeContent = [
    toolPart({ id: 'tool-code', name: Tools.execute_code, progress: 0.4 }),
  ];
  const completedCodeContent = [
    toolPart({ id: 'tool-code', name: Tools.execute_code, output: 'wrote deck.pptx' }),
  ];

  it('keeps the Work rail collapsed while tools are running', () => {
    renderContentParts({
      props: {
        content: runningCodeContent,
        interactionMode: InteractionMode.work,
        isSubmitting: true,
        isLatestMessage: true,
      },
    });

    expect(screen.getByTestId('work-process-rail')).toBeInTheDocument();
    expect(screen.getByText('Working through the details')).toBeInTheDocument();
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
    expect(screen.queryByText('Running 1 tool')).not.toBeInTheDocument();
    expect(screen.getByTestId('sources-work')).toBeInTheDocument();
    expect(screen.queryByTestId('sources-default')).not.toBeInTheDocument();
  });

  it('does not open details between sequential work-mode tool steps', () => {
    const firstStep = runningCodeContent;
    const secondStep = [
      toolPart({
        id: 'tool-code',
        name: Tools.execute_code,
        output: 'Error: tool call failed: RuntimeError: python not found',
      }),
      toolPart({ id: 'tool-code-2', name: Tools.bash_tool, progress: 0.4 }),
    ];

    const renderWork = (nextContent: TMessageContentParts[]) => (
      <RecoilRoot>
        <ContentParts
          {...baseProps}
          content={nextContent}
          interactionMode={InteractionMode.work}
          isSubmitting
          isLatestMessage
        />
      </RecoilRoot>
    );

    const { rerender } = render(renderWork(firstStep));
    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();

    rerender(renderWork(secondStep));
    expect(screen.getByText('Working through the details')).toBeInTheDocument();
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.queryByText('Code failed')).not.toBeInTheDocument();
    expect(screen.queryByText("Couldn't finish")).not.toBeInTheDocument();
    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
  });

  it('lets the user open details and keeps that choice while the turn continues', () => {
    const renderWork = (nextContent: TMessageContentParts[]) => (
      <RecoilRoot>
        <ContentParts
          {...baseProps}
          content={nextContent}
          interactionMode={InteractionMode.work}
          isSubmitting
          isLatestMessage
        />
      </RecoilRoot>
    );

    const { rerender } = render(renderWork(runningCodeContent));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Working through the details. In progress. View details',
      }),
    );
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();

    rerender(
      renderWork([
        ...runningCodeContent,
        toolPart({ id: 'tool-code-2', name: Tools.bash_tool, progress: 0.4 }),
      ]),
    );

    expect(screen.getAllByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Hide details/ })).toBeInTheDocument();
  });

  it('summarizes recovered work-mode code failures without a failed rail', () => {
    renderContentParts({
      props: { content: recoveredCodeContent, interactionMode: InteractionMode.work },
    });

    expect(screen.getByText('Work complete')).toBeInTheDocument();
    expect(screen.getByText('Done')).toBeInTheDocument();
    expect(screen.queryByText('Code failed')).not.toBeInTheDocument();
    expect(screen.queryByText("Couldn't finish")).not.toBeInTheDocument();
    expect(screen.queryByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).not.toBeInTheDocument();
  });

  it('omits recovered failures from work details', () => {
    renderContentParts({
      props: { content: recoveredCodeContent, interactionMode: InteractionMode.work },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Work complete. Done. View details' }));
    expect(screen.getAllByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toHaveLength(1);
  });

  it.each([
    {
      name: 'structured failure',
      content: [
        publishPart({
          id: 'publish-fail',
          status: 'failure',
          paths: ['/mnt/data/missing.xlsx'],
        }),
        publishPart({
          id: 'publish-success',
          status: 'success',
          paths: ['/mnt/data/missing.xlsx'],
        }),
      ],
    },
    {
      name: 'partial publication',
      content: [
        publishPart({
          id: 'publish-partial',
          status: 'partial',
          paths: ['/mnt/data/report.xlsx', '/mnt/data/missing.pdf'],
          published: 1,
          message:
            'Published deliverables:\n- /mnt/data/report.xlsx\nThese paths were not found among generated conversation files:\n- /mnt/data/missing.pdf',
        }),
        publishPart({
          id: 'publish-success',
          status: 'success',
          paths: ['/mnt/data/missing.pdf'],
        }),
      ],
    },
  ])('omits a recovered $name after a successful retry', ({ content }) => {
    renderContentParts({
      props: { content, interactionMode: InteractionMode.work },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Work complete. Done. View details' }));
    expect(screen.getAllByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toHaveLength(1);
  });

  it('reconciles paths published by a partial retry', () => {
    const recoveredPublishContent = [
      publishPart({
        id: 'publish-fail',
        status: 'failure',
        paths: ['/mnt/data/report.pdf'],
      }),
      publishPart({
        id: 'publish-partial',
        status: 'partial',
        paths: ['/mnt/data/report.pdf', '/mnt/data/summary.xlsx'],
        published: 1,
        message:
          'Published deliverables:\n- /mnt/data/report.pdf\nThese paths were not found among generated conversation files:\n- /mnt/data/summary.xlsx',
      }),
      publishPart({
        id: 'publish-success',
        status: 'success',
        paths: ['/mnt/data/summary.xlsx'],
      }),
    ];

    renderContentParts({
      props: { content: recoveredPublishContent, interactionMode: InteractionMode.work },
    });

    expect(screen.getByText('Work complete')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't finish")).not.toBeInTheDocument();
  });

  it('recovers an unscoped publication failure after a valid publication', () => {
    const recoveredPublishContent = [
      publishPart({ id: 'publish-fail', status: 'failure', message: 'No paths were provided' }),
      publishPart({
        id: 'publish-success',
        status: 'success',
        paths: ['/mnt/data/report.pdf'],
      }),
    ];

    renderContentParts({
      props: { content: recoveredPublishContent, interactionMode: InteractionMode.work },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Work complete. Done. View details' }));
    expect(screen.getAllByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toHaveLength(1);
  });

  it('does not recover an earlier publication failure with an unrelated success', () => {
    const unresolvedPublishContent = [
      publishPart({
        id: 'publish-fail',
        status: 'failure',
        paths: ['/mnt/data/report.pdf'],
      }),
      publishPart({
        id: 'publish-success',
        status: 'success',
        paths: ['/mnt/data/summary.xlsx'],
        message: 'Published deliverables:\n- /mnt/data/summary.xlsx',
      }),
    ];

    renderContentParts({
      props: { content: unresolvedPublishContent, interactionMode: InteractionMode.work },
    });

    expect(screen.getByText("Couldn't finish")).toBeInTheDocument();
    expect(screen.queryByText('Work complete')).not.toBeInTheDocument();
  });

  it('folds pending work-mode skills into the rail instead of extra cards', () => {
    renderContentParts({
      props: {
        interactionMode: InteractionMode.work,
        manualSkills: ['pptx'],
        isSubmitting: true,
        isLatestMessage: true,
      },
    });

    expect(screen.getByTestId('work-process-rail')).toBeInTheDocument();
    expect(screen.getByText('Reviewing the guidance')).toBeInTheDocument();
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.queryByTestId('pending-skill-call')).toBeNull();
  });

  it('leaves chat-mode tool controls unchanged', () => {
    renderContentParts({
      props: {
        content: runningCodeContent,
        interactionMode: InteractionMode.chat,
        isSubmitting: true,
        isLatestMessage: true,
      },
    });

    expect(screen.queryByTestId('work-process-rail')).not.toBeInTheDocument();
    expect(screen.getByText('Running code')).toBeInTheDocument();
    expect(screen.getByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toBeInTheDocument();
    expect(screen.getByTestId('sources-default')).toBeInTheDocument();
    expect(screen.queryByTestId('sources-work')).not.toBeInTheDocument();
  });

  it('keeps showing meaningful activity between finished tool calls while submitting', () => {
    renderContentParts({
      props: {
        content: completedCodeContent,
        interactionMode: InteractionMode.work,
        isSubmitting: true,
        isLatestMessage: true,
      },
    });

    expect(screen.getByText('Creating your presentation')).toBeInTheDocument();
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.queryByText('Work complete')).not.toBeInTheDocument();
    expect(screen.queryByTestId('empty-text')).not.toBeInTheDocument();
  });

  it('only says Work complete after the turn has finished submitting', () => {
    renderContentParts({
      props: {
        content: completedCodeContent,
        interactionMode: InteractionMode.work,
        isSubmitting: false,
        isLatestMessage: true,
      },
    });

    expect(screen.getByText('Work complete')).toBeInTheDocument();
    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('does not mark a zero-publication tool result as Work complete', () => {
    const failedPublishContent = [
      publishPart({
        id: 'publish-call',
        status: 'failure',
        paths: ['/mnt/data/missing.xlsx'],
      }),
    ];

    renderContentParts({
      props: { content: failedPublishContent, interactionMode: InteractionMode.work },
    });

    expect(screen.getByText("Couldn't finish")).toBeInTheDocument();
    expect(screen.getByText("Nova couldn't finish. You can try again.")).toBeInTheDocument();
    expect(screen.queryByText('Work complete')).not.toBeInTheDocument();
  });

  it('keeps partial publication unresolved while preserving published attachments', () => {
    const partialPublishContent = [
      publishPart({
        id: 'publish-call',
        status: 'partial',
        paths: ['/mnt/data/report.xlsx', '/mnt/data/missing.pdf'],
        published: 1,
        message:
          'Published deliverables:\n- /mnt/data/report.xlsx\nThese paths were not found among generated conversation files:\n- /mnt/data/missing.pdf',
      }),
    ];
    const attachments = [
      {
        filename: 'report.xlsx',
        filepath: '/files/report.xlsx',
        toolCallId: 'publish-call',
        metadata: { fileRole: 'deliverable' },
      },
    ] as TAttachment[];

    renderContentParts({
      props: {
        content: partialPublishContent,
        attachments,
        interactionMode: InteractionMode.work,
      },
    });

    expect(screen.getByText("Couldn't finish")).toBeInTheDocument();
    expect(screen.queryByText('Work complete')).not.toBeInTheDocument();
    expect(screen.getByTestId('attachment-group')).toHaveAttribute('data-count', '1');
  });

  it('counts deliverables rather than collapsed supporting files in the Work badge', () => {
    const publishContent = [
      publishPart({
        id: 'publish-call',
        status: 'success',
        paths: ['/mnt/data/report.xlsx'],
      }),
    ];
    const attachments = [
      {
        filename: 'source.txt',
        filepath: '/files/source.txt',
        toolCallId: 'publish-call',
        metadata: { fileRole: 'supporting' },
      },
      {
        filename: 'report.xlsx',
        filepath: '/files/report.xlsx',
        toolCallId: 'publish-call',
        metadata: { fileRole: 'deliverable' },
      },
    ] as TAttachment[];

    renderContentParts({
      props: {
        content: publishContent,
        attachments,
        interactionMode: InteractionMode.work,
      },
    });

    expect(screen.getByText('Work complete')).toBeInTheDocument();
    expect(screen.getByText('Created 1 file')).toBeInTheDocument();
    expect(screen.queryByText('Created 2 files')).not.toBeInTheDocument();
    expect(screen.getByTestId('attachment-group')).toHaveAttribute('data-count', '2');
  });
});

describe('ContentParts agent workflow and research controls', () => {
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

  it('leaves agent orchestration out of the generic tool summary', () => {
    const agentWorkflowContent = [
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'subagent-1',
          name: Constants.SUBAGENT,
          args: '{}',
          progress: 1,
        },
      },
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'handoff-1',
          name: `${Constants.LC_TRANSFER_TO_}agent-2`,
          args: '{}',
          progress: 0.1,
        },
      },
    ] as TMessageContentParts[];

    renderContentParts({ props: { content: agentWorkflowContent }, hideByDefault: true });

    expect(screen.queryByText(/Ran \d+ tools?/)).not.toBeInTheDocument();
    expect(screen.queryByText('Cancelled')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide details' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toHaveLength(2);
  });

  it('summarizes and hides ordinary tools without hiding agent workflow rows', () => {
    const mixedWorkflowContent = [
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'tool-1',
          name: 'file_search',
          args: '{}',
          progress: 1,
        },
      },
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'subagent-1',
          name: Constants.SUBAGENT,
          args: '{}',
          progress: 1,
        },
      },
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'handoff-1',
          name: `${Constants.LC_TRANSFER_TO_}agent-2`,
          args: '{}',
          progress: 0.1,
        },
      },
    ] as TMessageContentParts[];

    renderContentParts({ props: { content: mixedWorkflowContent }, hideByDefault: true });

    expect(screen.getByText('Ran 1 tool')).toBeInTheDocument();
    expect(screen.queryByText('Ran 3 tools')).not.toBeInTheDocument();
    expect(screen.getAllByTestId(`real-part-${ContentTypes.TOOL_CALL}`)).toHaveLength(2);
  });

  it('shows generated files beside the summary when completed details are hidden', () => {
    const attachments = [
      {
        filename: 'report.csv',
        toolCallId: 'tool-1',
        filepath: '/files/report.csv',
      } as TAttachment,
    ];

    renderContentParts({ props: { content, attachments }, hideByDefault: true });

    expect(screen.getByText('Ran 1 tool')).toBeInTheDocument();
    expect(screen.getByText('Created 1 file')).toBeInTheDocument();
    expect(screen.getByTestId('attachment-group')).toHaveAttribute('data-count', '1');
  });

  it('does not count filtered web-search attachments as created files', () => {
    const attachments = [
      {
        type: Tools.web_search,
        filename: 'search-results.json',
        toolCallId: 'tool-1',
        filepath: '/files/search-results.json',
      } as TAttachment,
    ];

    renderContentParts({ props: { content, attachments }, hideByDefault: true });

    expect(screen.getByText('Ran 1 tool')).toBeInTheDocument();
    expect(screen.queryByText('Created 1 file')).not.toBeInTheDocument();
    expect(screen.queryByTestId('attachment-group')).not.toBeInTheDocument();
  });

  it('does not mark successful output with handled error text as failed', () => {
    const handledErrorContent = [
      {
        type: ContentTypes.TOOL_CALL,
        [ContentTypes.TOOL_CALL]: {
          id: 'tool-1',
          name: 'file_search',
          args: '{}',
          output: 'No Error: 0\nValueError: handled',
          progress: 1,
        },
      },
    ] as TMessageContentParts[];

    renderContentParts({ props: { content: handledErrorContent } });

    expect(screen.getByText('Ran 1 tool')).toBeInTheDocument();
    expect(screen.queryByText('1 tool failed')).not.toBeInTheDocument();
    expect(screen.queryByText('Code failed')).not.toBeInTheDocument();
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

  it('offers the Deep Research results tour for the newest genuine completed report', async () => {
    const { rerender } = render(
      createContentPartsElement({
        isLast: true,
        isLatestMessage: true,
        isSubmitting: true,
        content: [],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            researchKind: 'unclassified_web',
            steps: [
              { id: 'prepare', status: 'completed' },
              { id: 'final_report', status: 'running' },
            ],
          },
        },
      }),
    );

    rerender(
      createContentPartsElement({
        isLast: true,
        isLatestMessage: true,
        content: [{ type: ContentTypes.TEXT, text: 'Final research report' }],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            researchKind: 'unclassified_web',
            steps: [
              { id: 'prepare', status: 'completed' },
              { id: 'final_report', status: 'completed' },
            ],
          },
        },
      }),
    );

    await waitFor(() => {
      expect(mockOfferTour).toHaveBeenCalledWith('deep-research-results');
    });
    expect(mockSetTourAvailability).toHaveBeenCalledWith('deep-research-results', {
      available: true,
    });
    expect(document.querySelector('[data-tour-anchor="deep-research-result"]')).toHaveAttribute(
      'data-research-kind',
      'unclassified_web',
    );
  });

  it('offers the Source Analysis results tour for the newest genuine completed report', async () => {
    const { rerender } = render(
      createContentPartsElement({
        isLast: true,
        isLatestMessage: true,
        isSubmitting: true,
        content: [],
        metadata: {
          classification: DataClassification.protected_b,
          deepResearch: {
            researchKind: 'protected_b_sources',
            sourceAnalysis: true,
            steps: [
              { id: 'prepare', status: 'completed' },
              { id: 'final_report', status: 'running' },
            ],
          },
        },
      }),
    );

    rerender(
      createContentPartsElement({
        isLast: true,
        isLatestMessage: true,
        content: [{ type: ContentTypes.TEXT, text: 'Protected B source-grounded report' }],
        metadata: {
          classification: DataClassification.protected_b,
          deepResearch: {
            researchKind: 'protected_b_sources',
            sourceAnalysis: true,
            steps: [
              { id: 'prepare', status: 'completed' },
              { id: 'final_report', status: 'completed' },
            ],
          },
        },
      }),
    );

    await waitFor(() => {
      expect(mockOfferTour).toHaveBeenCalledWith('source-analysis-results');
    });
    expect(mockSetTourAvailability).toHaveBeenCalledWith('source-analysis-results', {
      available: true,
    });
    expect(document.querySelector('[data-tour-anchor="source-analysis-result"]')).toHaveAttribute(
      'data-research-kind',
      'protected_b_sources',
    );
  });

  it.each([
    ['an older report', { isLatestMessage: false }],
    ['an in-progress report', { isLatestMessage: true, isSubmitting: true }],
  ])('does not offer a results tour for %s', async (_, state) => {
    renderContentParts({
      props: {
        isLast: true,
        ...state,
        content: [{ type: ContentTypes.TEXT, text: 'Final research report' }],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            researchKind: 'unclassified_web',
            steps: [{ id: 'final_report', status: 'completed' }],
          },
        },
      },
    });

    await act(async () => undefined);
    expect(mockOfferTour).not.toHaveBeenCalled();
    expect(document.querySelector('[data-tour-anchor="deep-research-result"]')).toBeNull();
  });

  it('does not infer a results tour from completed legacy metadata without an explicit kind', async () => {
    renderContentParts({
      props: {
        isLast: true,
        isLatestMessage: true,
        content: [{ type: ContentTypes.TEXT, text: 'Final research report' }],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            steps: [{ id: 'final_report', status: 'completed' }],
          },
        },
      },
    });

    await act(async () => undefined);
    expect(mockOfferTour).not.toHaveBeenCalled();
  });

  it('keeps manual replay available without auto-offering a completed report loaded from history', async () => {
    renderContentParts({
      props: {
        isLast: true,
        isLatestMessage: true,
        content: [{ type: ContentTypes.TEXT, text: 'Previously completed research report' }],
        metadata: {
          classification: DataClassification.unclassified,
          deepResearch: {
            researchKind: 'unclassified_web',
            steps: [
              { id: 'prepare', status: 'completed' },
              { id: 'final_report', status: 'completed' },
            ],
          },
        },
      },
    });

    await act(async () => undefined);
    expect(mockOfferTour).not.toHaveBeenCalled();
    expect(mockSetTourAvailability).toHaveBeenCalledWith('deep-research-results', {
      available: true,
    });
    expect(document.querySelector('[data-tour-anchor="deep-research-result"]')).not.toBeNull();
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
