/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  AGENT_BUILDER_CLARIFICATION_TOOL,
  AGENT_BUILDER_PLAN_TOOL,
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  AGENT_DRAFT_V1_EXAMPLE,
  Constants,
  request,
} from 'librechat-data-provider';
import type { TMessage, TSubmission } from 'librechat-data-provider';
import type { ResumableSSEOptions } from '~/hooks/SSE/useResumableSSE';
import { useAgentCreatorChat } from '../ChatCreator/useAgentCreatorChat';

type ChatHelpers = {
  getMessages: () => TMessage[];
  setMessages: (messages: TMessage[]) => void;
  setIsSubmitting: (value: boolean) => void;
};

let capturedSubmission: TSubmission | null = null;
let capturedHelpers: ChatHelpers | null = null;
let capturedOptions: ResumableSSEOptions | undefined;
let mockStreamId: string | null = null;

jest.mock('~/hooks/SSE', () => ({
  useResumableSSE: jest.fn(
    (
      submission: TSubmission | null,
      helpers: ChatHelpers,
      _isAddedRequest: boolean,
      _runIndex: number,
      options?: ResumableSSEOptions,
    ) => {
      capturedSubmission = submission;
      capturedHelpers = helpers;
      capturedOptions = options;
      return { streamId: mockStreamId };
    },
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const renderCreator = (
  overrides: Partial<{
    provider: string;
    model: string;
    dataClassification: 'unclassified' | 'protected_b';
  }> = {},
) =>
  renderHook(() =>
    useAgentCreatorChat({
      provider: 'azureOpenAI',
      model: 'gpt-5.4',
      dataClassification: 'unclassified',
      ...overrides,
    }),
  );

describe('useAgentCreatorChat', () => {
  beforeEach(() => {
    capturedSubmission = null;
    capturedHelpers = null;
    capturedOptions = undefined;
    mockStreamId = null;
    jest.clearAllMocks();
  });

  it('submits a temporary governed builder request through the shared stream engine', async () => {
    const { result } = renderCreator({ dataClassification: 'protected_b' });

    await act(async () => {
      await result.current.sendMessage('Build a policy agent');
    });

    expect(capturedSubmission).toEqual(
      expect.objectContaining({
        builder: true,
        isTemporary: true,
        conversation: expect.objectContaining({
          classification: 'protected_b',
          classificationMode: 'protected_b',
          dataClassification: 'protected_b',
        }),
        endpointOption: expect.objectContaining({
          endpoint: 'azureOpenAI',
          model: 'gpt-5.4',
          classification: 'protected_b',
        }),
      }),
    );
    expect(capturedSubmission?.userMessage).toEqual(
      expect.objectContaining({
        text: 'Build a policy agent',
        conversationId: Constants.NEW_CONVO,
        isCreatedByUser: true,
      }),
    );
    expect(capturedOptions).toEqual(
      expect.objectContaining({
        embedded: true,
        onConversationStarted: expect.any(Function),
      }),
    );
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.isStreaming).toBe(true);
  });

  it('maps the shared stream messages into a readable typed Agent Plan', async () => {
    const bundle = {
      schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
      data_classification: 'unclassified' as const,
      root_draft_key: AGENT_DRAFT_V1_EXAMPLE.draft_key,
      drafts: [AGENT_DRAFT_V1_EXAMPLE],
      relationships: [],
    };
    const { result } = renderCreator();

    await act(async () => {
      await result.current.sendMessage('Build an agent');
    });

    act(() => {
      capturedHelpers?.setMessages([
        ...(capturedSubmission?.messages ?? []),
        capturedSubmission?.userMessage as TMessage,
        {
          ...(capturedSubmission?.initialResponse as TMessage),
          messageId: 'assistant-plan',
          text: 'I prepared an Agent Plan for your review.',
          content: [
            {
              type: 'tool_call',
              tool_call: {
                name: AGENT_BUILDER_PLAN_TOOL,
                args: JSON.stringify({ bundle }),
              },
            },
          ],
        },
      ]);
      capturedHelpers?.setIsSubmitting(false);
    });

    expect(result.current.messages.at(-1)).toEqual(
      expect.objectContaining({
        content: 'I prepared an Agent Plan for your review.',
        agentPlan: bundle,
      }),
    );
    expect(result.current.messages.at(-1)?.content).not.toContain(AGENT_DRAFT_BUNDLE_V1_VERSION);
    expect(result.current.isStreaming).toBe(false);
  });

  it('maps a typed clarification request without exposing its payload as message text', async () => {
    const clarification = {
      questions: [
        {
          id: 'audience',
          question: 'Who will use this agent?',
          selection_type: 'single' as const,
          options: [
            { id: 'team', label: 'One internal team', recommended: true },
            { id: 'organization', label: 'The whole organization' },
          ],
          allow_other: true,
        },
      ],
    };
    const { result } = renderCreator();

    await act(async () => {
      await result.current.sendMessage('Build an agent');
    });

    act(() => {
      capturedHelpers?.setMessages([
        ...(capturedSubmission?.messages ?? []),
        capturedSubmission?.userMessage as TMessage,
        {
          ...(capturedSubmission?.initialResponse as TMessage),
          messageId: 'assistant-clarification',
          text: '',
          content: [
            {
              type: 'tool_call',
              tool_call: {
                name: AGENT_BUILDER_CLARIFICATION_TOOL,
                args: JSON.stringify(clarification),
              },
            },
          ],
        },
      ]);
      capturedHelpers?.setIsSubmitting(false);
    });

    expect(result.current.messages.at(-1)).toEqual(
      expect.objectContaining({
        content: '',
        clarification,
      }),
    );
  });

  it('continues the embedded conversation after the server assigns its id', async () => {
    const { result } = renderCreator();

    await act(async () => {
      await result.current.sendMessage('First request');
    });
    act(() => {
      capturedOptions?.onConversationStarted?.('builder-conversation');
      capturedHelpers?.setIsSubmitting(false);
    });
    await act(async () => {
      await result.current.sendMessage('Refine it');
    });

    expect(capturedSubmission?.conversation?.conversationId).toBe('builder-conversation');
    expect(capturedSubmission?.userMessage.conversationId).toBe('builder-conversation');
  });

  it('aborts the active embedded run and clears local state when reset', async () => {
    const postSpy = jest.spyOn(request, 'post').mockResolvedValue({ success: true });
    mockStreamId = 'builder-stream';
    const { result, rerender } = renderCreator();

    await act(async () => {
      await result.current.sendMessage('Build an agent');
    });
    act(() => {
      capturedOptions?.onConversationStarted?.('builder-conversation');
    });
    rerender();
    await act(async () => {
      await result.current.clearChat();
    });

    expect(postSpy).toHaveBeenCalledWith(expect.stringContaining('/api/agents/chat/abort'), {
      streamId: 'builder-stream',
      conversationId: 'builder-conversation',
      isTemporary: true,
    });
    expect(result.current.messages).toEqual([]);
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.error).toBeNull();
    postSpy.mockRestore();
  });

  it('clears a completed builder conversation without sending a stale abort request', async () => {
    const postSpy = jest.spyOn(request, 'post').mockResolvedValue({ success: true });
    mockStreamId = 'completed-builder-stream';
    const { result, rerender } = renderCreator();

    await act(async () => {
      await result.current.sendMessage('Build an agent');
    });
    act(() => {
      capturedOptions?.onConversationStarted?.('completed-builder-conversation');
      capturedHelpers?.setIsSubmitting(false);
    });
    rerender();
    await act(async () => {
      await result.current.clearChat();
    });

    expect(postSpy).not.toHaveBeenCalled();
    expect(result.current.messages).toEqual([]);
    expect(result.current.isStreaming).toBe(false);
    postSpy.mockRestore();
  });

  it('uses the standard stop action while preserving the current transcript', async () => {
    const postSpy = jest.spyOn(request, 'post').mockResolvedValue({ success: true });
    mockStreamId = 'builder-stream';
    const { result, rerender } = renderCreator();

    await act(async () => {
      await result.current.sendMessage('Build an agent');
    });
    act(() => {
      capturedOptions?.onConversationStarted?.('builder-conversation');
      capturedHelpers?.setMessages([
        capturedSubmission?.userMessage as TMessage,
        {
          ...(capturedSubmission?.initialResponse as TMessage),
          text: 'Partial plan',
        },
      ]);
    });
    rerender();
    await act(async () => {
      await result.current.stopGeneration();
    });

    expect(postSpy).toHaveBeenCalledWith(expect.stringContaining('/api/agents/chat/abort'), {
      streamId: 'builder-stream',
      conversationId: 'builder-conversation',
      isTemporary: true,
    });
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages.at(-1)).toEqual(
      expect.objectContaining({
        content: 'Partial plan',
        isIncomplete: true,
      }),
    );
    expect(result.current.isStreaming).toBe(false);
    postSpy.mockRestore();
  });

  it('removes an empty assistant placeholder when generation stops before content arrives', async () => {
    const postSpy = jest.spyOn(request, 'post').mockResolvedValue({ success: true });
    mockStreamId = 'builder-stream';
    const { result, rerender } = renderCreator();

    await act(async () => {
      await result.current.sendMessage('Build an agent');
    });
    act(() => {
      capturedOptions?.onConversationStarted?.('builder-conversation');
    });
    rerender();
    await act(async () => {
      await result.current.stopGeneration();
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toEqual(expect.objectContaining({ role: 'user' }));
    postSpy.mockRestore();
  });

  it('returns false and explains when no model is selected', async () => {
    const { result } = renderCreator({ provider: '', model: '' });

    let sent = true;
    await act(async () => {
      sent = await result.current.sendMessage('Build an agent');
    });

    expect(sent).toBe(false);
    expect(result.current.error).toBe('com_agents_builder_chat_no_model_selected');
    expect(capturedSubmission).toBeNull();
  });

  it('aborts an active embedded run when the builder unmounts', async () => {
    const postSpy = jest.spyOn(request, 'post').mockResolvedValue({ success: true });
    mockStreamId = 'builder-stream';
    const { result, rerender, unmount } = renderCreator();

    await act(async () => {
      await result.current.sendMessage('Build an agent');
    });
    act(() => {
      capturedOptions?.onConversationStarted?.('builder-conversation');
    });
    rerender();
    unmount();

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(expect.stringContaining('/api/agents/chat/abort'), {
        streamId: 'builder-stream',
        conversationId: 'builder-conversation',
        isTemporary: true,
      });
    });
    postSpy.mockRestore();
  });
});
