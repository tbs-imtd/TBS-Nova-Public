import { EModelEndpoint, ClassificationMode, DataClassification } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import buildDefaultConvo from '../buildDefaultConvo';

jest.mock('../localStorage', () => ({
  getLocalStorageItems: jest.fn(() => ({
    lastSelectedModel: {},
    lastSelectedTools: [],
    lastConversationSetup: {},
  })),
}));

const baseConversation: TConversation = {
  conversationId: 'test-convo-id',
  title: 'Test Conversation',
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: '2024-01-01T00:00:00Z',
  endpoint: null,
};

describe('buildDefaultConvo - defaultParamsEndpoint', () => {
  describe('custom endpoint with defaultParamsEndpoint: anthropic', () => {
    const models = ['anthropic/claude-opus-4.5', 'anthropic/claude-sonnet-4'];

    it('should preserve maxOutputTokens from model spec preset', () => {
      const preset: TConversation = {
        ...baseConversation,
        endpoint: 'AnthropicClaude' as EModelEndpoint,
        endpointType: EModelEndpoint.custom,
        model: 'anthropic/claude-opus-4.5',
        temperature: 0.7,
        maxOutputTokens: 8192,
        topP: 0.9,
        maxContextTokens: 50000,
      };

      const result = buildDefaultConvo({
        models,
        conversation: baseConversation,
        endpoint: 'AnthropicClaude' as EModelEndpoint,
        lastConversationSetup: preset,
        defaultParamsEndpoint: EModelEndpoint.anthropic,
      });

      expect(result.maxOutputTokens).toBe(8192);
      expect(result.topP).toBe(0.9);
      expect(result.temperature).toBe(0.7);
      expect(result.maxContextTokens).toBe(50000);
      expect(result.model).toBe('anthropic/claude-opus-4.5');
    });

    it('should strip maxOutputTokens without defaultParamsEndpoint', () => {
      const preset: TConversation = {
        ...baseConversation,
        endpoint: 'AnthropicClaude' as EModelEndpoint,
        endpointType: EModelEndpoint.custom,
        model: 'anthropic/claude-opus-4.5',
        temperature: 0.7,
        maxOutputTokens: 8192,
      };

      const result = buildDefaultConvo({
        models,
        conversation: baseConversation,
        endpoint: 'AnthropicClaude' as EModelEndpoint,
        lastConversationSetup: preset,
      });

      expect(result.maxOutputTokens).toBeUndefined();
      expect(result.temperature).toBe(0.7);
    });

    it('should strip OpenAI-specific fields when using anthropic params', () => {
      const preset: TConversation = {
        ...baseConversation,
        endpoint: 'AnthropicClaude' as EModelEndpoint,
        endpointType: EModelEndpoint.custom,
        model: 'anthropic/claude-opus-4.5',
        max_tokens: 4096,
        top_p: 0.9,
        presence_penalty: 0.5,
        frequency_penalty: 0.3,
      };

      const result = buildDefaultConvo({
        models,
        conversation: baseConversation,
        endpoint: 'AnthropicClaude' as EModelEndpoint,
        lastConversationSetup: preset,
        defaultParamsEndpoint: EModelEndpoint.anthropic,
      });

      expect(result.max_tokens).toBeUndefined();
      expect(result.top_p).toBeUndefined();
      expect(result.presence_penalty).toBeUndefined();
      expect(result.frequency_penalty).toBeUndefined();
    });
  });

  describe('custom endpoint without defaultParamsEndpoint (OpenAI default)', () => {
    const models = ['gpt-4o', 'gpt-4.1'];

    it('should preserve OpenAI fields and strip anthropic fields', () => {
      const preset: TConversation = {
        ...baseConversation,
        endpoint: 'MyOpenRouterEndpoint' as EModelEndpoint,
        endpointType: EModelEndpoint.custom,
        model: 'gpt-4o',
        temperature: 0.7,
        max_tokens: 4096,
        top_p: 0.9,
        maxOutputTokens: 8192,
      };

      const result = buildDefaultConvo({
        models,
        conversation: baseConversation,
        endpoint: 'MyOpenRouterEndpoint' as EModelEndpoint,
        lastConversationSetup: preset,
      });

      expect(result.max_tokens).toBe(4096);
      expect(result.top_p).toBe(0.9);
      expect(result.temperature).toBe(0.7);
      expect(result.maxOutputTokens).toBeUndefined();
    });
  });

  describe('custom endpoint with defaultParamsEndpoint: google', () => {
    const models = ['gemini-pro', 'gemini-1.5-pro'];

    it('should preserve Google-specific fields', () => {
      const preset: TConversation = {
        ...baseConversation,
        endpoint: 'MyGoogleEndpoint' as EModelEndpoint,
        endpointType: EModelEndpoint.custom,
        model: 'gemini-pro',
        temperature: 0.7,
        maxOutputTokens: 8192,
        topP: 0.9,
        topK: 40,
      };

      const result = buildDefaultConvo({
        models,
        conversation: baseConversation,
        endpoint: 'MyGoogleEndpoint' as EModelEndpoint,
        lastConversationSetup: preset,
        defaultParamsEndpoint: EModelEndpoint.google,
      });

      expect(result.maxOutputTokens).toBe(8192);
      expect(result.topP).toBe(0.9);
      expect(result.topK).toBe(40);
    });
  });

  describe('cross-endpoint field isolation', () => {
    it('should not carry bedrock region to a custom endpoint', () => {
      const preset: TConversation = {
        ...baseConversation,
        endpoint: 'MyChatEndpoint' as EModelEndpoint,
        endpointType: EModelEndpoint.custom,
        model: 'gpt-4o',
        temperature: 0.7,
        region: 'us-east-1',
      };

      const result = buildDefaultConvo({
        models: ['gpt-4o'],
        conversation: baseConversation,
        endpoint: 'MyChatEndpoint' as EModelEndpoint,
        lastConversationSetup: preset,
      });

      expect(result.region).toBeUndefined();
      expect(result.temperature).toBe(0.7);
    });

    it('should not carry bedrock region even with anthropic defaultParamsEndpoint', () => {
      const preset: TConversation = {
        ...baseConversation,
        endpoint: 'MyChatEndpoint' as EModelEndpoint,
        endpointType: EModelEndpoint.custom,
        model: 'claude-3-opus',
        region: 'us-east-1',
        maxOutputTokens: 8192,
      };

      const result = buildDefaultConvo({
        models: ['claude-3-opus'],
        conversation: baseConversation,
        endpoint: 'MyChatEndpoint' as EModelEndpoint,
        lastConversationSetup: preset,
        defaultParamsEndpoint: EModelEndpoint.anthropic,
      });

      expect(result.region).toBeUndefined();
      expect(result.maxOutputTokens).toBe(8192);
    });
  });

  describe('classification defaults', () => {
    it('defaults new conversations to unclassified', () => {
      const result = buildDefaultConvo({
        models: ['gpt-4o'],
        conversation: baseConversation,
        endpoint: EModelEndpoint.openAI,
        lastConversationSetup: null,
      });

      expect(result.classificationMode).toBe('unclassified');
      expect(result.classification).toBe('unclassified');
      expect(result.dataClassification).toBe('unclassified');
    });

    it('preserves an existing protected b classification', () => {
      const protectedBConversation: TConversation = {
        ...baseConversation,
        endpoint: EModelEndpoint.agents,
        classificationMode: ClassificationMode.protected_b,
        dataClassification: DataClassification.protected_b,
      };

      const result = buildDefaultConvo({
        models: ['gpt-4o'],
        conversation: protectedBConversation,
        endpoint: EModelEndpoint.agents,
        lastConversationSetup: null,
      });

      expect(result.classificationMode).toBe('protected_b');
      expect(result.classification).toBe('protected_b');
      expect(result.dataClassification).toBe('protected_b');
    });
  });

  describe('endpoint identity isolation', () => {
    it('clears a stale agent id when an Azure model spec replaces an agent draft', () => {
      const result = buildDefaultConvo({
        models: ['gpt-5.6-terra'],
        conversation: {
          ...baseConversation,
          endpoint: EModelEndpoint.agents,
          agent_id: 'agent_NOVA_v1_2026',
        },
        endpoint: EModelEndpoint.azureOpenAI,
        lastConversationSetup: {
          ...baseConversation,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-terra',
          spec: 'tbs-nova-terra',
        },
      });

      expect(result.endpoint).toBe(EModelEndpoint.azureOpenAI);
      expect(result.agent_id).toBe('');
      expect(result.model).toBe('gpt-5.6-terra');
      expect(result.spec).toBe('tbs-nova-terra');
    });

    it('clears a stale assistant id when an agent replaces an assistant draft', () => {
      const result = buildDefaultConvo({
        models: [],
        conversation: {
          ...baseConversation,
          endpoint: EModelEndpoint.assistants,
          assistant_id: 'assistant-1',
        },
        endpoint: EModelEndpoint.agents,
        lastConversationSetup: {
          ...baseConversation,
          endpoint: EModelEndpoint.agents,
          agent_id: 'agent-1',
        },
      });

      expect(result.endpoint).toBe(EModelEndpoint.agents);
      expect(result.agent_id).toBe('agent-1');
      expect(result.assistant_id).toBe('');
    });
  });
});
