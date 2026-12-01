import React from 'react';
import { RecoilRoot } from 'recoil';
import { Tools, Constants, ContentTypes, ToolCallTypes } from 'librechat-data-provider';
import type { TAttachment, TMessageContentParts } from 'librechat-data-provider';
import { render, screen, waitFor } from '@testing-library/react';
import ToolCallGroup from '../ToolCallGroup';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string | number, string>) => {
    if (key === 'com_ui_used_n_tools') {
      return `Used ${values?.[0]} tools`;
    }
    if (key === 'com_ui_via_server') {
      return `via ${values?.[0]}`;
    }
    if (key === 'com_ui_running') {
      return 'Running';
    }
    if (key === 'com_ui_command_finished') {
      return 'Finished running';
    }
    if (key === 'com_ui_cancelled') {
      return 'Cancelled';
    }
    if (key === 'com_ui_tool_failed') {
      return 'failed';
    }
    if (key === 'com_ui_tool_timed_out') {
      return 'Timed out';
    }
    return key;
  },
  useExpandCollapse: (isExpanded: boolean) => ({
    style: {
      display: 'grid',
      gridTemplateRows: isExpanded ? '1fr' : '0fr',
    },
    ref: { current: null },
  }),
}));

jest.mock('~/hooks/MCP', () => ({
  useMCPIconMap: () => new Map(),
}));

jest.mock('../ToolOutput', () => ({
  StackedToolIcons: ({ toolNames }: { toolNames: string[] }) => (
    <span data-testid="stacked-icons" data-tool-names={toolNames.join(',')} />
  ),
  getCodeInterpreterOutputText: (outputs?: readonly object[]) =>
    outputs?.reduce((logs, output) => {
      const value = (output as { logs?: unknown }).logs;
      return typeof value === 'string' ? `${logs}${value}\n` : logs;
    }, '') ?? '',
  getMCPServerName: () => '',
  isError: (text: string) => text.startsWith('Error: tool call failed:'),
  isTerminalToolOutputError: (text: string) =>
    text.startsWith('Error: tool call failed:') ||
    text.startsWith('Traceback') ||
    text.includes('exit_code:') ||
    text.includes('timed_out: true'),
  isTimedOutToolOutput: (text: string) => text.includes('timed_out: true'),
}));

jest.mock('lucide-react', () => ({
  ChevronDown: () => <span>{'chevron'}</span>,
  Users: () => <span>{'users'}</span>,
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
  getToolDisplayLabel: (name: string) =>
    ['execute_code', 'bash_tool', 'run_tools_with_code', 'run_tools_with_bash'].includes(name)
      ? 'Code'
      : name,
}));

jest.mock('../Parts', () => ({
  AttachmentGroup: ({ attachments }: { attachments?: TAttachment[] }) => (
    <div data-testid="attachment-group" data-count={attachments?.length ?? 0} />
  ),
}));

const makePart = (
  id: string,
  output = 'done',
  name = 'fetch_image',
  args: string | Record<string, unknown> = '{}',
): TMessageContentParts =>
  ({
    type: ContentTypes.TOOL_CALL,
    [ContentTypes.TOOL_CALL]: {
      id,
      name,
      args,
      output,
    },
  }) as unknown as TMessageContentParts;

const makeCodeInterpreterPart = (logs: string): TMessageContentParts =>
  ({
    type: ContentTypes.TOOL_CALL,
    [ContentTypes.TOOL_CALL]: {
      id: 'ci-1',
      type: ToolCallTypes.CODE_INTERPRETER,
      code_interpreter: {
        input: 'print("hello")',
        outputs: [{ type: 'logs', logs }],
      },
    },
  }) as unknown as TMessageContentParts;

const imageAttachment: TAttachment = {
  filename: 'foo.png',
  filepath: '/files/foo.png',
  width: 128,
  height: 128,
  messageId: 'm1',
  toolCallId: 't1',
  conversationId: 'c1',
} as unknown as TAttachment;

const fileAttachment: TAttachment = {
  filename: 'bar.pdf',
  filepath: '/files/bar.pdf',
  messageId: 'm1',
  toolCallId: 't2',
  conversationId: 'c1',
} as unknown as TAttachment;

const renderGroup = (props: React.ComponentProps<typeof ToolCallGroup>) =>
  render(
    <RecoilRoot>
      <ToolCallGroup {...props} />
    </RecoilRoot>,
  );

describe('ToolCallGroup image hoisting', () => {
  const parts = [
    { part: makePart('t1'), idx: 0 },
    { part: makePart('t2'), idx: 1 },
  ];

  const baseProps = {
    parts,
    isSubmitting: false,
    isLast: false,
    lastContentIdx: 1,
    renderPart: (_p: TMessageContentParts, idx: number) => (
      <div data-testid={`inner-${idx}`} key={idx}>
        {'inner'}
      </div>
    ),
  } satisfies React.ComponentProps<typeof ToolCallGroup>;

  it('renders an AttachmentGroup outside the collapsible container with all attachments', () => {
    renderGroup({
      ...baseProps,
      groupAttachments: [imageAttachment, fileAttachment],
    });

    const group = screen.getByTestId('attachment-group');
    expect(group).toBeInTheDocument();
    expect(group.getAttribute('data-count')).toBe('2');
  });

  it('hoists non-image attachments so they survive collapse', () => {
    renderGroup({
      ...baseProps,
      groupAttachments: [fileAttachment],
    });

    const group = screen.getByTestId('attachment-group');
    expect(group).toBeInTheDocument();
    expect(group.getAttribute('data-count')).toBe('1');
  });

  it('does not render an AttachmentGroup when there are no group attachments', () => {
    renderGroup(baseProps);
    expect(screen.queryByTestId('attachment-group')).not.toBeInTheDocument();
  });

  it('renders the image AttachmentGroup as a sibling of the collapsible panel, not a child', () => {
    const { container } = renderGroup({
      ...baseProps,
      groupAttachments: [imageAttachment],
    });

    const outer = container.firstChild as HTMLElement;
    const attachmentGroup = screen.getByTestId('attachment-group');
    expect(attachmentGroup.parentElement).toBe(outer);

    const collapsible = outer.querySelector('[style]');
    expect(collapsible?.contains(attachmentGroup)).toBe(false);
  });

  it('summarizes mixed bash PTC and bash_tool calls as one Code tool family', () => {
    renderGroup({
      ...baseProps,
      parts: [
        {
          part: makePart('t1', 'ptc done', Constants.PROGRAMMATIC_TOOL_CALLING, {
            code: 'echo via ptc',
          }),
          idx: 0,
        },
        {
          part: makePart('t2', 'bash done', Tools.bash_tool, {
            command: 'echo via bash',
          }),
          idx: 1,
        },
      ],
    });

    expect(screen.getByText('— Code')).toBeInTheDocument();
    expect(screen.queryByText(/Code, bash_tool/)).not.toBeInTheDocument();
    expect(screen.getByTestId('stacked-icons')).toHaveAttribute(
      'data-tool-names',
      'bash_tool,bash_tool',
    );
  });

  it('shows the completed status in the group summary row', () => {
    renderGroup(baseProps);

    expect(screen.getByText('Finished running')).toBeInTheDocument();
  });

  it('shows failed status when a grouped tool output is an error', () => {
    renderGroup({
      ...baseProps,
      parts: [
        { part: makePart('t1', 'Traceback (most recent call last):', Tools.execute_code), idx: 0 },
        { part: makePart('t2', 'done'), idx: 1 },
      ],
    });

    expect(screen.getByText('failed')).toBeInTheDocument();
    expect(screen.queryByText('Finished running')).not.toBeInTheDocument();
  });

  it('shows timeout status distinctly from a general failure', () => {
    renderGroup({
      ...baseProps,
      parts: [
        {
          part: makePart(
            't1',
            'stdout:\nstarted\ntimed_out: true\nexit_code: 124',
            Tools.bash_tool,
          ),
          idx: 0,
        },
        { part: makePart('t2', 'done'), idx: 1 },
      ],
    });

    expect(screen.getByText('Timed out')).toBeInTheDocument();
    expect(screen.queryByText('failed')).not.toBeInTheDocument();
  });

  it('shows failed status for code interpreter traceback logs', () => {
    renderGroup({
      ...baseProps,
      parts: [
        {
          part: makeCodeInterpreterPart('Traceback (most recent call last):\nNameError: bad'),
          idx: 0,
        },
        { part: makePart('t2', 'done'), idx: 1 },
      ],
    });

    expect(screen.getByText('failed')).toBeInTheDocument();
    expect(screen.queryByText('Finished running')).not.toBeInTheDocument();
  });

  it('keeps failed status above running status for mixed grouped tools', () => {
    renderGroup({
      ...baseProps,
      isSubmitting: true,
      parts: [
        { part: makePart('t1', 'Traceback (most recent call last):', Tools.execute_code), idx: 0 },
        { part: makePart('t2', ''), idx: 1 },
      ],
    });

    expect(screen.getByText('failed')).toBeInTheDocument();
    expect(screen.queryByText('Running')).not.toBeInTheDocument();
  });

  it('does not show failed status for successful output containing handled error text', () => {
    renderGroup({
      ...baseProps,
      parts: [
        { part: makePart('t1', 'No Error: 0\nValueError: handled', Tools.execute_code), idx: 0 },
        { part: makePart('t2', 'done'), idx: 1 },
      ],
    });

    expect(screen.getByText('Finished running')).toBeInTheDocument();
    expect(screen.queryByText('failed')).not.toBeInTheDocument();
  });

  it('syncs grouped tool visibility with message-level expand and collapse controls', async () => {
    const renderWithBulkState = (expanded: boolean, version: number) => (
      <RecoilRoot>
        <ToolCallGroup
          {...baseProps}
          toolCallsExpanded={expanded}
          toolCallsExpandVersion={version}
        />
      </RecoilRoot>
    );

    const { rerender } = render(renderWithBulkState(true, 1));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Used 2 tools' })).toHaveAttribute(
        'aria-expanded',
        'true',
      ),
    );

    rerender(renderWithBulkState(false, 2));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Used 2 tools' })).toHaveAttribute(
        'aria-expanded',
        'false',
      ),
    );
  });
});
