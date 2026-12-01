const researchRouter = require('./research');

const {
  createConversation,
  createErrorResponseMessage,
  createResponseMessage,
  resolveRunSearchProvider,
} = researchRouter._private;

describe('research route persistence helpers', () => {
  it('preserves agent identity on research-created conversations', () => {
    const conversation = createConversation({
      body: {
        endpoint: 'agents',
        agent_id: 'agent_NOVA_v1_2026',
        text: 'Research this',
      },
      conversationId: 'conversation-1',
      requestMessageId: 'request-1',
      responseMessageId: 'response-1',
      existingConversation: null,
    });

    expect(conversation).toMatchObject({
      endpoint: 'agents',
      agent_id: 'agent_NOVA_v1_2026',
      conversationId: 'conversation-1',
    });
  });

  it('keeps existing assistant or agent identity when a follow-up omits it', () => {
    const conversation = createConversation({
      body: {
        endpoint: 'agents',
        text: 'Follow up',
      },
      conversationId: 'conversation-1',
      requestMessageId: 'request-2',
      responseMessageId: 'response-2',
      existingConversation: {
        conversationId: 'conversation-1',
        endpoint: 'agents',
        agent_id: 'agent_NOVA_v1_2026',
        messages: ['request-1', 'response-1'],
      },
    });

    expect(conversation.agent_id).toBe('agent_NOVA_v1_2026');
    expect(conversation.messages).toEqual(['request-1', 'response-1', 'request-2', 'response-2']);
  });

  it('preserves agent identity on saved Deep Research responses', () => {
    const responseMessage = createResponseMessage({
      body: {
        endpoint: 'agents',
        agent_id: 'agent_NOVA_v1_2026',
      },
      markdown: 'Done',
      result: { steps: [] },
      conversationId: 'conversation-1',
      requestMessageId: 'request-1',
      responseMessageId: 'response-1',
    });

    expect(responseMessage).toMatchObject({
      endpoint: 'agents',
      model: 'agent_NOVA_v1_2026',
      agent_id: 'agent_NOVA_v1_2026',
      sender: 'Deep Research',
    });
  });

  it('preserves agent identity on saved Deep Research errors', () => {
    const responseMessage = createErrorResponseMessage({
      body: {
        endpoint: 'agents',
        agent_id: 'agent_NOVA_v1_2026',
      },
      error: new Error('Timed out'),
      conversationId: 'conversation-1',
      requestMessageId: 'request-1',
      responseMessageId: 'response-1',
    });

    expect(responseMessage).toMatchObject({
      endpoint: 'agents',
      model: 'agent_NOVA_v1_2026',
      agent_id: 'agent_NOVA_v1_2026',
      sender: 'Deep Research',
      error: true,
    });
  });

  it('resolves the run provider from server config for unclassified Deep Research', () => {
    expect(
      resolveRunSearchProvider({
        isSourceAnalysis: false,
        researchEnv: { DEEP_RESEARCH_DEFAULT_SEARCH_PROVIDER: 'azure_deep_research' },
      }),
    ).toBe('azure_deep_research');

    expect(
      resolveRunSearchProvider({
        isSourceAnalysis: false,
        researchEnv: { DEEP_RESEARCH_DEFAULT_SEARCH_PROVIDER: 'nova_searxng' },
      }),
    ).toBe('nova_searxng');
  });

  it('forces Source Analysis runs through Azure Deep Research', () => {
    expect(
      resolveRunSearchProvider({
        isSourceAnalysis: true,
        researchEnv: { DEEP_RESEARCH_DEFAULT_SEARCH_PROVIDER: 'nova_searxng' },
      }),
    ).toBe('azure_deep_research');
  });
});
