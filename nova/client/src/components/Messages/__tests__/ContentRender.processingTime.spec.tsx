import { render, screen } from 'test/layout-test-utils';
import type { ProcessingTiming, TMessage } from 'librechat-data-provider';
import type { TMessageChatContext } from '~/common';
import ContentRender from '../ContentRender';

jest.mock('~/hooks', () => ({
  useLocalize: jest.requireActual('~/hooks/useLocalize').default,
  useAttachments: () => ({ attachments: undefined, searchResults: undefined }),
  useContentMetadata: () => ({ hasParallelContent: false }),
  useMessageActions: () => ({
    edit: false,
    index: 0,
    conversation: null,
    messageLabel: 'Nova',
    latestMessageId: 'assistant',
    latestMessageDepth: 1,
    enterEdit: jest.fn(),
    handleContinue: jest.fn(),
    handleFeedback: jest.fn(),
    copyToClipboard: jest.fn(),
    regenerateMessage: jest.fn(),
  }),
}));
jest.mock('~/components/Chat/Messages/Content/ContentParts', () => ({
  __esModule: true,
  default: () => <div data-testid="content-parts" />,
}));
jest.mock('~/components/Chat/Messages/HoverButtons', () => ({
  __esModule: true,
  default: () => <div data-testid="hover-buttons" />,
}));
jest.mock('~/components/Chat/Messages/MessageIcon', () => ({
  __esModule: true,
  default: () => null,
}));

const processingTiming: ProcessingTiming = {
  version: 1,
  totalMs: 1_234,
  status: 'completed',
  mode: 'response',
  complete: true,
  droppedSpans: 0,
  spans: [],
};
const content = [{ type: 'text', text: 'Answer' }] as TMessage['content'];
const assistant = {
  messageId: 'assistant',
  conversationId: 'conversation',
  parentMessageId: 'user',
  text: '',
  content,
  depth: 1,
  isCreatedByUser: false,
} as TMessage;
const chatContext = { isSubmitting: false } as TMessageChatContext;
const rowProps = { chatContext, currentEditId: null, setCurrentEditId: jest.fn() };

describe('ContentRender processing time', () => {
  it('shows timing once it arrives on an otherwise unchanged final assistant message', () => {
    const { rerender } = render(<ContentRender message={assistant} {...rowProps} />);
    expect(screen.queryByTestId('processing-time')).not.toBeInTheDocument();

    rerender(<ContentRender message={{ ...assistant, processingTiming }} {...rowProps} />);

    expect(screen.getByTestId('processing-time')).toHaveTextContent('Processed in 1.2 s');
  });

  it('never shows timing on user messages', () => {
    render(
      <ContentRender
        message={{ ...assistant, isCreatedByUser: true, processingTiming }}
        {...rowProps}
      />,
    );
    expect(screen.queryByTestId('processing-time')).not.toBeInTheDocument();
  });
});

describe('ContentRender AI review approval', () => {
  it('re-renders a live approval on an otherwise unchanged user turn, and only on user turns', () => {
    const user = { ...assistant, messageId: 'user', isCreatedByUser: true } as TMessage;
    const { rerender } = render(<ContentRender message={user} {...rowProps} />);
    expect(screen.queryByTestId('guardrail-review-caption')).not.toBeInTheDocument();

    const approved = { guardrailReview: { decision: 'approved' as const, count: 2 } };
    rerender(<ContentRender message={{ ...user, metadata: approved }} {...rowProps} />);
    expect(screen.getByTestId('guardrail-review-caption')).toHaveTextContent(
      'AI review approved 2 safety flags on this request',
    );

    rerender(<ContentRender message={{ ...assistant, metadata: approved }} {...rowProps} />);
    expect(screen.queryByTestId('guardrail-review-caption')).not.toBeInTheDocument();
  });
});
