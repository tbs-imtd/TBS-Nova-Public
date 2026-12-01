import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import { Tools } from 'librechat-data-provider';
import type { TAttachment, UIResource } from 'librechat-data-provider';
import { MessageContext } from '~/Providers';
import ToolCall from '../ToolCall';

// Mock dependencies
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: any) => {
    const translations: Record<string, string> = {
      com_assistants_function_use: `Used ${values?.[0]}`,
      com_assistants_completed_function: `Completed ${values?.[0]}`,
      com_assistants_completed_action: `Completed action on ${values?.[0]}`,
      com_assistants_running_var: `Running ${values?.[0]}`,
      com_assistants_running_action: 'Running action',
      com_ui_sign_in_to_domain: `Sign in to ${values?.[0]}`,
      com_ui_cancelled: 'Cancelled',
      com_ui_requires_auth: 'Requires authentication',
      com_ui_tool_failed: 'failed',
      com_ui_running: 'Running',
      com_ui_command_finished: 'Finished running',
      com_ui_via_server: `in ${values?.[0]}`,
      com_ui_status: 'Status',
      com_ui_result: 'Result',
      com_ui_parameters: 'Parameters',
      com_assistants_allow_sites_you_trust: 'Only allow sites you trust',
    };
    return translations[key] || key;
  },
  useProgress: (initialProgress: number) => (initialProgress >= 1 ? 1 : initialProgress),
}));

jest.mock('~/hooks/MCP', () => ({
  useMCPIconMap: () => new Map(),
}));

jest.mock('~/components/Chat/Messages/Content/MessageContent', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <div data-testid="message-content">{content}</div>,
}));

jest.mock('../ToolCallInfo', () => ({
  __esModule: true,
  default: ({ attachments, ...props }: any) => (
    <div data-testid="tool-call-info" data-attachments={JSON.stringify(attachments)}>
      {JSON.stringify(props)}
    </div>
  ),
}));

jest.mock('../ProgressText', () => ({
  __esModule: true,
  default: ({
    onClick,
    inProgressText,
    finishedText,
    density,
    buttonClassName,
    textClassName,
    iconClassName,
    chevronClassName,
  }: any) => (
    <div
      data-testid="mock-progress-text"
      data-density={density ?? ''}
      data-button-class={buttonClassName ?? ''}
      data-text-class={textClassName ?? ''}
      data-icon-class={iconClassName ?? ''}
      data-chevron-class={chevronClassName ?? ''}
      onClick={onClick}
    >
      {finishedText || inProgressText}
    </div>
  ),
}));

jest.mock('../Parts', () => ({
  AttachmentGroup: ({ attachments }: any) => (
    <div data-testid="attachment-group">{JSON.stringify(attachments)}</div>
  ),
}));

jest.mock('~/components/ui', () => ({
  Button: ({ children, onClick, ...props }: any) => (
    <button onClick={onClick} {...props}>
      {children}
    </button>
  ),
}));

jest.mock('lucide-react', () => ({
  ChevronDown: () => <span>{'ChevronDown'}</span>,
  ChevronUp: () => <span>{'ChevronUp'}</span>,
  TriangleAlert: () => <span>{'TriangleAlert'}</span>,
}));

jest.mock('~/utils', () => ({
  logger: {
    error: jest.fn(),
  },
  cn: (...classes: any[]) => classes.filter(Boolean).join(' '),
}));

let uiResourceId = 0;
const createUIResource = (resource: Omit<UIResource, 'resourceId' | 'uri'>): UIResource => {
  uiResourceId += 1;
  return {
    resourceId: `resource-${uiResourceId}`,
    uri: `ui://resource-${uiResourceId}`,
    ...resource,
  };
};

const createUIAttachment = ({
  conversationId = 'conv789',
  messageId = 'msg123',
  resources,
  toolCallId = 'tool456',
}: {
  conversationId?: string;
  messageId?: string;
  resources: Array<Omit<UIResource, 'resourceId' | 'uri'>>;
  toolCallId?: string;
}): TAttachment => ({
  type: Tools.ui_resources,
  messageId,
  toolCallId,
  conversationId,
  [Tools.ui_resources]: resources.map(createUIResource),
});

describe('ToolCall', () => {
  const mockProps = {
    args: '{"test": "input"}',
    name: 'testFunction',
    output: 'Test output',
    initialProgress: 1,
    isSubmitting: false,
  };

  const renderWithRecoil = (component: React.ReactElement) => {
    return render(<RecoilRoot>{component}</RecoilRoot>);
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('attachments prop passing', () => {
    it('should pass attachments to ToolCallInfo when provided', () => {
      const attachments = [
        createUIAttachment({
          resources: [{ type: 'button', label: 'Click me' }],
        }),
      ];

      renderWithRecoil(<ToolCall {...mockProps} attachments={attachments} />);

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      expect(toolCallInfo).toBeInTheDocument();

      const attachmentsData = toolCallInfo.getAttribute('data-attachments');
      expect(attachmentsData).toBe(JSON.stringify(attachments));
    });

    it('should pass empty array when no attachments', () => {
      renderWithRecoil(<ToolCall {...mockProps} />);

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      const attachmentsData = toolCallInfo.getAttribute('data-attachments');
      expect(attachmentsData).toBeNull(); // JSON.stringify(undefined) returns undefined, so attribute is not set
    });

    it('should pass multiple attachments of different types', () => {
      const attachments = [
        createUIAttachment({
          messageId: 'msg1',
          conversationId: 'conv1',
          resources: [{ type: 'form', fields: [] }],
          toolCallId: 'tool1',
        }),
        {
          type: Tools.web_search,
          messageId: 'msg2',
          toolCallId: 'tool2',
          conversationId: 'conv2',
          [Tools.web_search]: {
            organic: [],
          },
        },
      ] satisfies TAttachment[];

      renderWithRecoil(<ToolCall {...mockProps} attachments={attachments} />);

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      const attachmentsData = toolCallInfo.getAttribute('data-attachments');
      expect(JSON.parse(attachmentsData!)).toEqual(attachments);
    });
  });

  describe('attachment group rendering', () => {
    it('should render AttachmentGroup when attachments are provided', () => {
      const attachments = [
        createUIAttachment({
          resources: [{ type: 'chart', data: [] }],
        }),
      ];

      renderWithRecoil(<ToolCall {...mockProps} attachments={attachments} />);

      const attachmentGroup = screen.getByTestId('attachment-group');
      expect(attachmentGroup).toBeInTheDocument();
      expect(attachmentGroup.textContent).toBe(JSON.stringify(attachments));
    });

    it('should not render AttachmentGroup when no attachments', () => {
      renderWithRecoil(<ToolCall {...mockProps} />);

      expect(screen.queryByTestId('attachment-group')).not.toBeInTheDocument();
    });

    it('should not render AttachmentGroup when attachments is empty array', () => {
      renderWithRecoil(<ToolCall {...mockProps} attachments={[]} />);

      expect(screen.queryByTestId('attachment-group')).not.toBeInTheDocument();
    });

    it('should not render AttachmentGroup when hideAttachments is true (grouped path)', () => {
      const attachments = [
        createUIAttachment({
          conversationId: 'conv-hide',
          messageId: 'msg-hide',
          resources: [{ type: 'chart', data: [] }],
          toolCallId: 'tool-hide',
        }),
      ];

      renderWithRecoil(<ToolCall {...mockProps} attachments={attachments} hideAttachments />);

      expect(screen.queryByTestId('attachment-group')).not.toBeInTheDocument();
    });

    it('should render AttachmentGroup when hideAttachments is false explicitly', () => {
      const attachments = [
        createUIAttachment({
          conversationId: 'conv-show',
          messageId: 'msg-show',
          resources: [{ type: 'chart', data: [] }],
          toolCallId: 'tool-show',
        }),
      ];

      renderWithRecoil(
        <ToolCall {...mockProps} attachments={attachments} hideAttachments={false} />,
      );

      expect(screen.getByTestId('attachment-group')).toBeInTheDocument();
    });
  });

  describe('tool call info visibility', () => {
    it('auto-opens a successful persisted calendar result once', () => {
      renderWithRecoil(
        <ToolCall
          {...mockProps}
          name="get-calendar-view"
          args={JSON.stringify({
            startDateTime: '2026-08-24T00:00:00Z',
            endDateTime: '2026-08-31T00:00:00Z',
          })}
          output={JSON.stringify({
            value: [
              {
                id: 'event-1',
                subject: 'Review',
                start: { dateTime: '2026-08-26T09:00:00', timeZone: 'UTC' },
                end: { dateTime: '2026-08-26T10:00:00', timeZone: 'UTC' },
              },
            ],
          })}
        />,
      );

      expect(screen.getByTestId('tool-call-info')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('mock-progress-text'));
      expect(screen.queryByTestId('tool-call-info')).not.toBeInTheDocument();
    });

    it('should toggle tool call info when clicking header', () => {
      renderWithRecoil(<ToolCall {...mockProps} />);

      // Initially closed
      expect(screen.queryByTestId('tool-call-info')).not.toBeInTheDocument();

      // Click to open
      fireEvent.click(screen.getByTestId('mock-progress-text'));
      expect(screen.getByTestId('tool-call-info')).toBeInTheDocument();

      // Click to close
      fireEvent.click(screen.getByTestId('mock-progress-text'));
      expect(screen.queryByTestId('tool-call-info')).not.toBeInTheDocument();
    });

    it('should pass all required props to ToolCallInfo', () => {
      const attachments = [
        createUIAttachment({
          resources: [{ type: 'button', label: 'Test' }],
        }),
      ];

      // Use a name with domain separator (_action_) and domain separator (---)
      const propsWithDomain = {
        ...mockProps,
        name: 'testFunction_action_test---domain---com', // domain will be extracted and --- replaced with dots
        attachments,
      };

      renderWithRecoil(<ToolCall {...propsWithDomain} />);

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      const props = JSON.parse(toolCallInfo.textContent!);

      expect(props.input).toBe('{"test": "input"}');
      expect(props.output).toBe('Test output');
      expect(props.function_name).toBe('testFunction');
      // Domain is extracted from name and --- are replaced with dots
      expect(props.domain).toBe('test.domain.com');
      expect(props.pendingAuth).toBe(false);
      expect(props.statusLabel).toBe('Finished running');
    });
  });

  describe('compact progress row wiring', () => {
    it('passes compact variant hooks to ProgressText', () => {
      renderWithRecoil(<ToolCall {...mockProps} />);

      const progressText = screen.getByTestId('mock-progress-text');
      expect(progressText.getAttribute('data-density')).toBe('compact');
      expect(progressText.getAttribute('data-button-class')).toContain('rounded-md');
      expect(progressText.getAttribute('data-text-class')).toContain('text-[13px]');
      expect(progressText.getAttribute('data-icon-class')).toContain('text-text-tertiary');
      expect(progressText.getAttribute('data-chevron-class')).toContain('text-text-tertiary');
    });
  });

  describe('bulk expansion sync', () => {
    it('syncs tool call visibility with message-level expand/collapse signals', () => {
      const renderWithContext = (expanded: boolean, version: number) => (
        <RecoilRoot>
          <MessageContext.Provider
            value={{
              messageId: 'message-1',
              isExpanded: true,
              toolCallsExpanded: expanded,
              toolCallsExpandVersion: version,
            }}
          >
            <ToolCall {...mockProps} />
          </MessageContext.Provider>
        </RecoilRoot>
      );

      const { rerender } = render(renderWithContext(false, 0));
      expect(screen.queryByTestId('tool-call-info')).not.toBeInTheDocument();

      rerender(renderWithContext(true, 1));
      expect(screen.getByTestId('tool-call-info')).toBeInTheDocument();

      rerender(renderWithContext(false, 2));
      expect(screen.queryByTestId('tool-call-info')).not.toBeInTheDocument();
    });
  });

  describe('authentication flow', () => {
    it('should show sign-in button when auth URL is provided', () => {
      const originalOpen = window.open;
      window.open = jest.fn();

      renderWithRecoil(
        <ToolCall
          {...mockProps}
          initialProgress={0.5} // Less than 1 so it's not complete
          auth="https://auth.example.com"
          isSubmitting={true} // Should be submitting for auth to show
        />,
      );

      const signInButton = screen.getByText('Sign in to auth.example.com');
      expect(signInButton).toBeInTheDocument();

      fireEvent.click(signInButton);
      expect(window.open).toHaveBeenCalledWith(
        'https://auth.example.com',
        '_blank',
        'noopener,noreferrer',
      );

      window.open = originalOpen;
    });

    it('should pass pendingAuth as true when auth is pending', () => {
      renderWithRecoil(
        <ToolCall
          {...mockProps}
          auth="https://auth.example.com" // Need auth URL to extract domain
          initialProgress={0.5} // Less than 1
          isSubmitting={true} // Still submitting
        />,
      );

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      const props = JSON.parse(toolCallInfo.textContent!);
      expect(props.pendingAuth).toBe(true);
    });

    it('should not show auth section when cancelled', () => {
      renderWithRecoil(
        <ToolCall
          {...mockProps}
          auth="https://auth.example.com"
          initialProgress={0.5}
          isSubmitting={false}
        />,
      );

      expect(screen.queryByText('Sign in to example.com')).not.toBeInTheDocument();
    });

    it('should not show auth section when progress is complete', () => {
      renderWithRecoil(
        <ToolCall
          {...mockProps}
          auth="https://auth.example.com"
          initialProgress={1}
          isSubmitting={false}
        />,
      );

      expect(screen.queryByText('Sign in to example.com')).not.toBeInTheDocument();
    });
  });

  describe('edge cases', () => {
    it('should handle undefined args', () => {
      renderWithRecoil(<ToolCall {...mockProps} args="" />);

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      const props = JSON.parse(toolCallInfo.textContent!);
      expect(props.input).toBe('');
    });

    it('should handle null output', () => {
      renderWithRecoil(<ToolCall {...mockProps} output={null} />);

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      const props = JSON.parse(toolCallInfo.textContent!);
      expect(props.output).toBeNull();
    });

    it('should handle missing domain', () => {
      renderWithRecoil(<ToolCall {...mockProps} />);

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      const props = JSON.parse(toolCallInfo.textContent!);
      expect(props.domain).toBe('');
    });

    it('should handle complex nested attachments', () => {
      const complexAttachments = [
        createUIAttachment({
          resources: [
            {
              type: 'nested',
              data: {
                deep: {
                  value: 'test',
                  array: [1, 2, 3],
                  object: { key: 'value' },
                },
              },
            },
          ],
        }),
      ];

      renderWithRecoil(<ToolCall {...mockProps} attachments={complexAttachments} />);

      fireEvent.click(screen.getByTestId('mock-progress-text'));

      const toolCallInfo = screen.getByTestId('tool-call-info');
      const attachmentsData = toolCallInfo.getAttribute('data-attachments');
      expect(JSON.parse(attachmentsData!)).toEqual(complexAttachments);

      const attachmentGroup = screen.getByTestId('attachment-group');
      expect(JSON.parse(attachmentGroup.textContent!)).toEqual(complexAttachments);
    });
  });
});
