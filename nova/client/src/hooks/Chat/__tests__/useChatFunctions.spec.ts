import { ClassificationMode, DataClassification, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation, TMessage } from 'librechat-data-provider';
import {
  getRegenerateSubmissionMessages,
  getPreliminaryRegenerateResponseMessageId,
  getRegenerateTargetResponseMessage,
  resolveUnorphanedParentMessageId,
  resolveRejectedGuardrailParent,
  getNewConversationSubmissionPath,
  getSourceAnalysisConversation,
} from '../useChatFunctions';

const userMessage = (messageId: string, parentMessageId = '00000000-0000-0000-0000-000000000000') =>
  ({
    messageId,
    parentMessageId,
    isCreatedByUser: true,
    sender: 'User',
    text: messageId,
  }) as TMessage;

const assistantMessage = (messageId: string, parentMessageId: string) =>
  ({
    messageId,
    parentMessageId,
    isCreatedByUser: false,
    sender: 'Assistant',
    text: messageId,
  }) as TMessage;

describe('pre-generation guardrail rejection recovery', () => {
  it('returns to the persisted branch without using the rejected request or response', () => {
    const messages = [
      userMessage('saved-user'),
      assistantMessage('saved-answer', 'saved-user'),
      {
        ...userMessage('rejected-user', 'saved-answer'),
        metadata: { guardrailRejectedBeforeGeneration: true },
      },
      {
        ...assistantMessage('rejected-answer', 'rejected-user'),
        metadata: { guardrailRejectedBeforeGeneration: true },
      },
    ];
    expect(resolveRejectedGuardrailParent('rejected-answer', messages)).toBe('saved-answer');
    expect(resolveRejectedGuardrailParent('saved-answer', messages)).toBe('saved-answer');
  });

  it('preserves persisted errors and terminates malformed local cycles', () => {
    const persisted = { ...assistantMessage('persisted-error', 'user'), error: true };
    expect(resolveRejectedGuardrailParent('persisted-error', [persisted])).toBe('persisted-error');
    const cyclic = {
      ...assistantMessage('cycle', 'cycle'),
      metadata: { guardrailRejectedBeforeGeneration: true },
    };
    expect(resolveRejectedGuardrailParent('cycle', [cyclic])).toBe(
      '00000000-0000-0000-0000-000000000000',
    );
  });
});

describe('regenerate response targeting', () => {
  it('uses the clicked assistant response instead of the conversation tail', () => {
    const messages = [
      userMessage('user-1'),
      assistantMessage('assistant-1', 'user-1'),
      userMessage('user-2', 'assistant-1'),
      assistantMessage('assistant-2', 'user-2'),
      userMessage('user-3', 'assistant-2'),
      assistantMessage('assistant-3', 'user-3'),
    ];

    const targetResponse = getRegenerateTargetResponseMessage({
      messages,
      parentMessageId: 'user-1',
      targetResponseMessageId: 'assistant-1',
      latestMessage: messages[5],
    });

    expect(targetResponse?.messageId).toBe('assistant-1');
    expect(getPreliminaryRegenerateResponseMessageId(targetResponse?.messageId)).toBe(
      'assistant-1_',
    );
  });

  it('only falls back to latestMessage when it belongs to the regenerated user turn', () => {
    const messages = [
      userMessage('user-1'),
      assistantMessage('assistant-1', 'user-1'),
      userMessage('user-2', 'assistant-1'),
      assistantMessage('assistant-2', 'user-2'),
    ];

    expect(
      getRegenerateTargetResponseMessage({
        messages,
        parentMessageId: 'user-1',
        latestMessage: messages[3],
      })?.messageId,
    ).toBe('assistant-1');

    expect(
      getRegenerateTargetResponseMessage({
        messages,
        parentMessageId: 'user-2',
        latestMessage: messages[3],
      })?.messageId,
    ).toBe('assistant-2');
  });

  it('truncates regenerate history before the targeted assistant response', () => {
    const messages = [
      userMessage('user-1'),
      assistantMessage('assistant-1', 'user-1'),
      userMessage('user-2', 'assistant-1'),
      assistantMessage('assistant-2', 'user-2'),
      userMessage('user-3', 'assistant-2'),
      assistantMessage('assistant-3', 'user-3'),
    ];

    expect(
      getRegenerateSubmissionMessages({
        messages,
        targetResponseMessage: messages[1],
        initialResponseId: 'assistant-1_',
      }).map((message) => message.messageId),
    ).toEqual(['user-1']);
  });

  it('keeps unrelated sibling branches when regenerating (no flat-array drop)', () => {
    // user-1 has two responses: the original chain (assistant-1 -> ... ) and a
    // regenerated sibling (assistant-1b) that sits LATER in the flat array.
    const messages = [
      userMessage('user-1'),
      assistantMessage('assistant-1', 'user-1'),
      userMessage('user-2', 'assistant-1'),
      assistantMessage('assistant-2', 'user-2'),
      assistantMessage('assistant-1b', 'user-1'),
    ];

    // Regenerating the latest response on the original branch must drop only
    // that response, NOT the unrelated assistant-1b branch.
    expect(
      getRegenerateSubmissionMessages({
        messages,
        targetResponseMessage: messages[3],
        initialResponseId: 'assistant-2_',
      })
        .map((message) => message.messageId)
        .sort(),
    ).toEqual(['assistant-1', 'assistant-1b', 'user-1', 'user-2']);

    // Regenerating an earlier response drops its subtree (user-2, assistant-2)
    // but still keeps the unrelated assistant-1b branch.
    expect(
      getRegenerateSubmissionMessages({
        messages,
        targetResponseMessage: messages[1],
        initialResponseId: 'assistant-1_',
      })
        .map((message) => message.messageId)
        .sort(),
    ).toEqual(['assistant-1b', 'user-1']);
  });

  it('removes the target subtree when descendants precede their parents in the flat array', () => {
    const root = userMessage('user-1');
    const target = assistantMessage('assistant-1', root.messageId);
    const followUp = userMessage('user-2', target.messageId);
    const tail = assistantMessage('assistant-2', followUp.messageId);

    expect(
      getRegenerateSubmissionMessages({
        messages: [tail, followUp, target, root],
        targetResponseMessage: target,
        initialResponseId: 'assistant-1_',
      }).map((message) => message.messageId),
    ).toEqual(['user-1']);
  });
});

describe('resolveUnorphanedParentMessageId', () => {
  const withCreatedAt = (message: TMessage, createdAt: string) =>
    ({ ...message, createdAt }) as TMessage;

  it('walks to the branch tail when the cache is several turns behind', () => {
    const parentMessageId = resolveUnorphanedParentMessageId({
      parentMessageId: 'user-1',
      messageSets: [
        [userMessage('user-1')],
        [
          userMessage('user-1'),
          assistantMessage('assistant-1', 'user-1'),
          userMessage('user-2', 'assistant-1'),
          assistantMessage('assistant-2', 'user-2'),
        ],
      ],
    });

    expect(parentMessageId).toBe('assistant-2');
  });

  it('prefers the newest sibling reply rather than the last one listed', () => {
    const parentMessageId = resolveUnorphanedParentMessageId({
      parentMessageId: 'user-1',
      messageSets: [
        [
          userMessage('user-1'),
          withCreatedAt(assistantMessage('assistant-newest', 'user-1'), '2026-09-02T10:00:00.000Z'),
          withCreatedAt(assistantMessage('assistant-older', 'user-1'), '2026-09-02T09:00:00.000Z'),
        ],
      ],
    });

    expect(parentMessageId).toBe('assistant-newest');
  });

  it('keeps the derived parent when the only reply is an unpersisted placeholder', () => {
    expect(
      resolveUnorphanedParentMessageId({
        parentMessageId: 'user-1',
        messageSets: [[userMessage('user-1'), assistantMessage('user-1_', 'user-1')]],
      }),
    ).toBe('user-1');
  });

  it('keeps the derived parent when the reply is an error message', () => {
    const errorReply = { ...assistantMessage('assistant-1', 'user-1'), error: true } as TMessage;
    expect(
      resolveUnorphanedParentMessageId({
        parentMessageId: 'user-1',
        messageSets: [[userMessage('user-1'), errorReply]],
      }),
    ).toBe('user-1');
  });

  it('leaves an assistant parent and an unknown parent untouched', () => {
    const messages = [userMessage('user-1'), assistantMessage('assistant-1', 'user-1')];
    expect(
      resolveUnorphanedParentMessageId({ parentMessageId: 'assistant-1', messageSets: [messages] }),
    ).toBe('assistant-1');
    expect(
      resolveUnorphanedParentMessageId({
        parentMessageId: 'user-missing',
        messageSets: [messages],
      }),
    ).toBe('user-missing');
  });

  it('stops instead of looping when the tree contains a cycle', () => {
    const cyclicUser = userMessage('user-1', 'assistant-1');
    const cyclicAssistant = assistantMessage('assistant-1', 'user-1');
    expect(
      resolveUnorphanedParentMessageId({
        parentMessageId: 'user-1',
        messageSets: [[cyclicUser, cyclicAssistant]],
      }),
    ).toBe('assistant-1');
  });
});

const protectedBAgentId = 'agent_NOVA_PROTECTED_B_v1_2026';

const buildConversation = (): TConversation => ({
  conversationId: 'new',
  title: 'New Chat',
  endpoint: EModelEndpoint.agents,
  endpointType: EModelEndpoint.agents,
  agent_id: protectedBAgentId,
  model: '',
  assistant_id: '',
  spec: null,
  iconURL: null,
  modelLabel: null,
  classificationMode: ClassificationMode.protected_b,
  classification: DataClassification.unclassified,
  dataClassification: DataClassification.unclassified,
  createdAt: '',
  updatedAt: '',
});

describe('getSourceAnalysisConversation', () => {
  it('commits pending Protected B state for Source Analysis submissions', () => {
    const conversation = buildConversation();

    const result = getSourceAnalysisConversation({
      conversation,
      sourceAnalysisEnabled: true,
    });

    expect(result).toEqual(
      expect.objectContaining({
        endpoint: EModelEndpoint.agents,
        agent_id: protectedBAgentId,
        classificationMode: ClassificationMode.protected_b,
        classification: DataClassification.protected_b,
        dataClassification: DataClassification.protected_b,
      }),
    );
  });

  it('leaves normal submissions unchanged', () => {
    const conversation = buildConversation();

    const result = getSourceAnalysisConversation({
      conversation,
      sourceAnalysisEnabled: false,
    });

    expect(result).toBe(conversation);
  });
});

describe('getNewConversationSubmissionPath', () => {
  it('preserves the selected agent on new-chat submissions', () => {
    expect(getNewConversationSubmissionPath(buildConversation())).toBe(
      `/c/new?agent_id=${protectedBAgentId}`,
    );
  });

  it('uses the plain new-chat path when no agent is selected', () => {
    expect(getNewConversationSubmissionPath({ ...buildConversation(), agent_id: '' })).toBe(
      '/c/new',
    );
  });
});
