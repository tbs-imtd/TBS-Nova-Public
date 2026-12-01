import type { ObservedMessage } from './attribution';
import type { UsageMetadata } from '../stream/interfaces/IJobStore';
import type { RecordUsageDeps, RecordUsageParams } from './usage';
import type { BulkWriteDeps, PricingFns } from './transactions';
import type { BillingPolicy } from '@librechat/data-schemas';
import { EModelEndpoint, Providers } from 'librechat-data-provider';
import {
  createAttributionTracker,
  extractTriggeringTools,
  measureInputBytes,
  utf8ByteSize,
} from './attribution';
import {
  aggregateBillableUsage,
  aggregateEmittedUsage,
  getUsageInputTokenDetails,
  createSubagentUsageSink,
  normalizeOpenAIResponsesUsage,
  recordCollectedUsage,
} from './usage';

describe('getUsageInputTokenDetails', () => {
  it('clamps emitted writes to the billable prompt remainder without changing raw usage', () => {
    const usage = {
      provider: Providers.AZURE,
      input_tokens: 1000,
      output_tokens: 50,
      input_token_details: { cache_read: 900, cache_write: 500 },
    };
    const details = getUsageInputTokenDetails(usage);
    expect(details).toEqual({ cache_read: 900, cache_creation: 100 });
    expect(aggregateEmittedUsage([{ ...usage, input_token_details: details }])).toEqual({
      input: 0,
      output: 50,
      cacheRead: 900,
      cacheWrite: 100,
    });
    expect(usage.input_token_details.cache_write).toBe(500);
  });

  it('preserves additive provider creation counts and omits absent details', () => {
    expect(
      getUsageInputTokenDetails({
        provider: Providers.BEDROCK,
        input_tokens: 10,
        input_token_details: { cache_creation: 500, cache_read: 900 },
      }),
    ).toEqual({ cache_creation: 500, cache_read: 900 });
    expect(getUsageInputTokenDetails({ input_tokens: 100 })).toBeUndefined();
  });
});

const systemMessage = (content: string): ObservedMessage => ({
  _getType: () => 'system',
  content,
});
const humanMessage = (content: string): ObservedMessage => ({
  _getType: () => 'human',
  content,
});
const aiMessage = (content: string): ObservedMessage => ({
  _getType: () => 'ai',
  content,
});
const toolMessage = (name: string, content: string): ObservedMessage => ({
  _getType: () => 'tool',
  name,
  content,
});
const skillMessage = (content: string): ObservedMessage => ({
  _getType: () => 'human',
  content,
  additional_kwargs: { source: 'skill', isMeta: true, skillName: 'pptx' },
});
/** LangChain reports chat-model inputs as one array per generation. */
const asModelInput = (messages: ObservedMessage[]) => ({ messages: [messages] });
const callMetadata = (step: number, node = 'agent=primary') => ({
  run_id: 'run-1',
  thread_id: 'convo-123',
  langgraph_node: node,
  langgraph_step: step,
  checkpoint_ns: '',
});

describe('createAttributionTracker', () => {
  it('numbers every model call of the run from zero, in graph order', () => {
    const tracker = createAttributionTracker();

    for (let step = 1; step <= 3; step++) {
      tracker.recordModelStart({
        input: asModelInput([systemMessage('sys'), humanMessage('hi')]),
        metadata: callMetadata(step),
      });
    }
    expect(tracker.pendingCount()).toBe(3);

    const iterations = [1, 2, 3].map(
      (step) => tracker.takeModelCall(callMetadata(step))?.iteration,
    );

    expect(iterations).toEqual([0, 1, 2]);
    expect(tracker.pendingCount()).toBe(0);
  });

  it('matches each end event to its own call when agents finish out of order', () => {
    const tracker = createAttributionTracker();

    tracker.recordModelStart({
      input: asModelInput([humanMessage('a')]),
      metadata: callMetadata(1, 'agent=alpha'),
    });
    tracker.recordModelStart({
      input: asModelInput([humanMessage('b')]),
      metadata: callMetadata(1, 'agent=beta'),
    });

    expect(tracker.takeModelCall(callMetadata(1, 'agent=beta'))?.iteration).toBe(1);
    expect(tracker.takeModelCall(callMetadata(1, 'agent=alpha'))?.iteration).toBe(0);
    expect(tracker.takeModelCall(callMetadata(1, 'agent=alpha'))).toBeUndefined();
  });

  it('falls back to insertion order when the end event carries no matching key', () => {
    const tracker = createAttributionTracker();
    tracker.recordModelStart({
      input: asModelInput([humanMessage('a')]),
      metadata: callMetadata(1),
    });

    expect(tracker.takeModelCall(undefined)?.iteration).toBe(0);
  });

  it('captures the tool results that triggered the continuation', () => {
    const tracker = createAttributionTracker();

    const first = tracker.recordModelStart({
      input: asModelInput([systemMessage('sys'), humanMessage('find the deck')]),
      metadata: callMetadata(1),
    });
    const second = tracker.recordModelStart({
      input: asModelInput([
        systemMessage('sys'),
        humanMessage('find the deck'),
        aiMessage(''),
        toolMessage('file_search', 'result a'),
        toolMessage('execute_code', 'result b'),
      ]),
      metadata: callMetadata(2),
    });

    expect(first.iteration).toBe(0);
    expect(first.triggeringTools).toEqual([]);
    expect(second.iteration).toBe(1);
    expect(second.triggeringTools).toEqual(['file_search', 'execute_code']);
  });

  it('sizes tool definitions from the bound subset of the agent context', () => {
    const tracker = createAttributionTracker();
    const toolDefinitions = [
      { name: 'bound', description: 'kept', parameters: { type: 'object' } },
      { name: 'deferred', description: 'skipped', defer_loading: true },
      { name: 'programmatic', description: 'skipped', allowed_callers: ['code_execution'] },
    ];

    const attribution = tracker.recordModelStart({
      input: asModelInput([humanMessage('hi')]),
      agentContext: { toolDefinitions, discoveredToolNames: new Set<string>() },
      metadata: callMetadata(1),
    });

    expect(attribution.inputBytes.tools).toBe(
      utf8ByteSize([{ name: 'bound', description: 'kept', parameters: { type: 'object' } }]),
    );
  });
});

describe('measureInputBytes', () => {
  it('splits system, tools, skill bodies and history into UTF-8 byte buckets', () => {
    /** `é` is two UTF-8 bytes, so a char count would under-report here. */
    const system = 'you are Nova é';
    const skill = 'SKILL.md body';
    const user = 'bonjour';
    const toolResult = 'rows';
    const toolDefinitions = [{ name: 'search', description: 'find', parameters: {} }];

    const inputBytes = measureInputBytes({
      messages: [
        systemMessage(system),
        humanMessage(user),
        skillMessage(skill),
        aiMessage(''),
        toolMessage('search', toolResult),
      ],
      toolDefinitions,
    });

    expect(inputBytes).toEqual({
      system: 15,
      tools: utf8ByteSize(toolDefinitions),
      skills: Buffer.byteLength(skill, 'utf8'),
      history: Buffer.byteLength(user + toolResult, 'utf8'),
      total:
        15 +
        utf8ByteSize(toolDefinitions) +
        Buffer.byteLength(skill, 'utf8') +
        Buffer.byteLength(user + toolResult, 'utf8'),
    });
  });

  it('measures structured content blocks and tolerates a missing tool list', () => {
    const content = [{ type: 'text', text: 'hello' }];

    const inputBytes = measureInputBytes({
      messages: [{ _getType: () => 'human', content }],
    });

    expect(inputBytes).toEqual({
      system: 0,
      tools: 0,
      skills: 0,
      history: utf8ByteSize(content),
      total: utf8ByteSize(content),
    });
  });
});

describe('extractTriggeringTools', () => {
  it('ignores skill bodies spliced in after a tool result', () => {
    expect(
      extractTriggeringTools([
        humanMessage('hi'),
        toolMessage('skill', 'loaded'),
        skillMessage('SKILL.md body'),
      ]),
    ).toEqual(['skill']);
  });

  it('stops at the last non-tool message', () => {
    expect(
      extractTriggeringTools([toolMessage('search', 'rows'), humanMessage('follow up')]),
    ).toEqual([]);
  });

  it('labels an unnamed tool result rather than dropping it', () => {
    expect(extractTriggeringTools([{ _getType: () => 'tool', content: 'rows' }])).toEqual([
      'unknown',
    ]);
  });
});

describe('createSubagentUsageSink', () => {
  it('collects child usage once with authoritative model, provider, and agent attribution', () => {
    const collectedUsage: UsageMetadata[] = [];
    const sink = createSubagentUsageSink(collectedUsage);

    sink({
      usage: { input_tokens: 120, output_tokens: 30, model: 'configured-model' },
      model: 'fallback-model',
      provider: Providers.ANTHROPIC,
      subagentType: 'researcher',
      subagentRunId: 'child-run',
      subagentAgentId: 'child-agent',
      runId: 'root-run',
    });

    expect(collectedUsage).toEqual([
      {
        input_tokens: 120,
        output_tokens: 30,
        model: 'fallback-model',
        provider: Providers.ANTHROPIC,
        usage_type: 'subagent',
        agentId: 'child-agent',
      },
    ]);
  });

  it('rejects a non-array sink target', () => {
    expect(() => createSubagentUsageSink(null as never)).toThrow('collectedUsage must be an array');
  });
});

describe('normalizeOpenAIResponsesUsage', () => {
  it('maps cached input and reasoning details into Nova usage metadata', () => {
    expect(
      normalizeOpenAIResponsesUsage(
        {
          input_tokens: 1_000,
          output_tokens: 300,
          total_tokens: 1_300,
          input_tokens_details: { cached_tokens: 400 },
          output_tokens_details: { reasoning_tokens: 200 },
        },
        { model: 'gpt-5.6-sol', endpoint: 'agents', provider: EModelEndpoint.azureOpenAI },
      ),
    ).toEqual({
      input_tokens: 1_000,
      output_tokens: 300,
      total_tokens: 1_300,
      model: 'gpt-5.6-sol',
      endpoint: 'agents',
      provider: EModelEndpoint.azureOpenAI,
      input_token_details: { cache_read: 400 },
      output_token_details: { reasoning: 200 },
    });
  });

  it('carries Azure cache-write tokens through for attribution', () => {
    expect(
      normalizeOpenAIResponsesUsage({
        input_tokens: 1_000,
        output_tokens: 300,
        input_tokens_details: { cached_tokens: 400, cache_write_tokens: 600 },
      }),
    ).toMatchObject({
      input_token_details: { cache_read: 400, cache_write: 600 },
    });
  });

  it('omits cache-write when the deployment does not report it', () => {
    expect(
      normalizeOpenAIResponsesUsage({
        input_tokens: 1_000,
        output_tokens: 300,
        input_tokens_details: { cached_tokens: 400 },
      }),
    ).toMatchObject({ input_token_details: { cache_read: 400 } });
  });

  it('drops a malformed cache-write value without rejecting billable usage', () => {
    expect(
      normalizeOpenAIResponsesUsage({
        input_tokens: 1_000,
        output_tokens: 300,
        input_tokens_details: { cached_tokens: 400, cache_write_tokens: -5 },
      }),
    ).toMatchObject({ input_token_details: { cache_read: 400 } });
  });

  it('derives total tokens when the provider omits the total', () => {
    expect(normalizeOpenAIResponsesUsage({ input_tokens: 20, output_tokens: 5 })).toMatchObject({
      total_tokens: 25,
    });
  });

  it.each([
    null,
    {},
    { input_tokens: -1, output_tokens: 5 },
    { input_tokens: 1.5, output_tokens: 5 },
    { input_tokens: 5, output_tokens: Number.NaN },
    { input_tokens: 5, output_tokens: 2, input_tokens_details: { cached_tokens: 6 } },
    { input_tokens: 5, output_tokens: 2, output_tokens_details: { reasoning_tokens: 3 } },
  ])('rejects missing or malformed usage without fabricating counts', (usage) => {
    expect(normalizeOpenAIResponsesUsage(usage)).toBeUndefined();
  });
});

describe('aggregateBillableUsage', () => {
  it('sums every model call while keeping cached reads separate', () => {
    expect(
      aggregateBillableUsage([
        {
          input_tokens: 100,
          output_tokens: 10,
          provider: Providers.OPENAI,
          input_token_details: { cache_creation: 20, cache_read: 30 },
        },
        {
          input_tokens: 200,
          output_tokens: 25,
          provider: Providers.OPENAI,
          input_token_details: { cache_read: 80 },
        },
      ]),
    ).toEqual({ input_tokens: 190, cached_input_tokens: 110, output_tokens: 35 });
  });

  it('excludes summarization calls from message billing metadata', () => {
    expect(
      aggregateBillableUsage([
        { input_tokens: 120, output_tokens: 15 },
        { input_tokens: 500, output_tokens: 30, usage_type: 'summarization' },
      ]),
    ).toEqual({ input_tokens: 120, cached_input_tokens: 0, output_tokens: 15 });
  });
});

describe('recordCollectedUsage', () => {
  let mockSpendTokens: jest.Mock;
  let mockSpendStructuredTokens: jest.Mock;
  let deps: RecordUsageDeps;

  const baseParams: Omit<RecordUsageParams, 'collectedUsage'> = {
    user: 'user-123',
    conversationId: 'convo-123',
    model: 'gpt-4',
    context: 'message',
    balance: { enabled: true },
    transactions: { enabled: true },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockSpendTokens = jest.fn().mockResolvedValue(undefined);
    mockSpendStructuredTokens = jest.fn().mockResolvedValue(undefined);
    deps = {
      spendTokens: mockSpendTokens,
      spendStructuredTokens: mockSpendStructuredTokens,
    };
  });

  describe('basic functionality', () => {
    it('should return undefined if collectedUsage is empty', async () => {
      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage: [],
      });

      expect(result).toBeUndefined();
      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).not.toHaveBeenCalled();
    });

    it('should return undefined if collectedUsage is null-ish', async () => {
      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage: null as unknown as UsageMetadata[],
      });

      expect(result).toBeUndefined();
      expect(mockSpendTokens).not.toHaveBeenCalled();
    });

    it('should handle single usage entry correctly', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(1);
      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          user: 'user-123',
          conversationId: 'convo-123',
          model: 'gpt-4',
          context: 'message',
        }),
        { promptTokens: 100, completionTokens: 50 },
      );
      expect(result).toEqual({ input_tokens: 100, output_tokens: 50 });
    });

    it('normalizes Azure OpenAI accounting when runtime usage reports the OpenAI SDK provider', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'gpt-5.4',
          provider: Providers.OPENAI,
        },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        provider: EModelEndpoint.azureOpenAI,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
        }),
        { promptTokens: 100, completionTokens: 50 },
      );
    });

    it('carries the request-time billing policy snapshot into every spend record', async () => {
      const billingPolicy: BillingPolicy = {
        source: 'model_policy',
        policyVersion: 12,
        catalogueVersion: 'b'.repeat(64),
        assignmentRole: 'work_default',
        modelId: 'azureOpenAI:gpt-5.6-sol',
        pricing: { inputCadPerMillion: 2.25, outputCadPerMillion: 18 },
        isPtuBacked: false,
        userMultiplier: 1,
        finopsMultiplier: 1,
      };

      await recordCollectedUsage(deps, {
        ...baseParams,
        model: 'gpt-5.6-sol',
        billingPolicy,
        collectedUsage: [{ input_tokens: 100, output_tokens: 50, model: 'gpt-5.6-sol' }],
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(expect.objectContaining({ billingPolicy }), {
        promptTokens: 100,
        completionTokens: 50,
      });
    });

    it('should skip null entries in collectedUsage', async () => {
      const collectedUsage = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        null,
        { input_tokens: 200, output_tokens: 60, model: 'gpt-4' },
      ] as UsageMetadata[];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(2);
      expect(result).toEqual({ input_tokens: 100, output_tokens: 110 });
    });
  });

  describe('sequential execution (tool calls)', () => {
    it('should calculate tokens correctly for sequential tool calls', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        { input_tokens: 150, output_tokens: 30, model: 'gpt-4' },
        { input_tokens: 180, output_tokens: 20, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(3);
      expect(result?.output_tokens).toBe(100); // 50 + 30 + 20
      expect(result?.input_tokens).toBe(100); // First entry's input
    });
  });

  describe('summarization usage segregation', () => {
    it('includes summarization output tokens in total while billing under separate context', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          usage_type: 'message',
          input_tokens: 120,
          output_tokens: 40,
          model: 'gpt-4',
        },
        {
          usage_type: 'summarization',
          input_tokens: 30,
          output_tokens: 12,
          model: 'gpt-4.1-mini',
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(result).toEqual({ input_tokens: 120, output_tokens: 52 });
      expect(mockSpendTokens).toHaveBeenCalledTimes(2);
      expect(mockSpendTokens).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ context: 'message', model: 'gpt-4' }),
        expect.any(Object),
      );
      expect(mockSpendTokens).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          context: 'summarization',
          model: 'gpt-4.1-mini',
        }),
        expect.any(Object),
      );
    });

    it('awaits and propagates transaction failures for confirmed charging', async () => {
      mockSpendTokens.mockRejectedValueOnce(new Error('transaction unavailable'));

      await expect(
        recordCollectedUsage(deps, {
          ...baseParams,
          awaitWrites: true,
          collectedUsage: [{ input_tokens: 100, output_tokens: 50, model: 'gpt-4' }],
        }),
      ).rejects.toThrow('transaction unavailable');
      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ throwOnError: true }),
        { promptTokens: 100, completionTokens: 50 },
      );
    });
  });

  describe('parallel execution (multiple agents)', () => {
    it('should handle parallel agents with independent input tokens', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        { input_tokens: 80, output_tokens: 40, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(2);
      expect(result?.output_tokens).toBe(90); // 50 + 40
      expect(result?.output_tokens).toBeGreaterThan(0);
    });

    it('should NOT produce negative output_tokens for parallel execution', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 200, output_tokens: 100, model: 'gpt-4' },
        { input_tokens: 50, output_tokens: 30, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(result?.output_tokens).toBeGreaterThan(0);
      expect(result?.output_tokens).toBe(130); // 100 + 30
    });

    it('should calculate correct total output for multiple parallel agents', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        { input_tokens: 120, output_tokens: 60, model: 'gpt-4-turbo' },
        { input_tokens: 80, output_tokens: 40, model: 'claude-3' },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(3);
      expect(result?.output_tokens).toBe(150); // 50 + 60 + 40
    });
  });

  describe('cache token handling - subset providers (input_tokens already includes cache)', () => {
    it('subtracts cache from input_tokens for OpenAI to avoid double-counting', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'gpt-4',
          provider: 'openAI',
          input_token_details: {
            cache_creation: 20,
            cache_read: 10,
          },
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledTimes(1);
      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-4' }),
        {
          promptTokens: { input: 70, write: 20, read: 10 },
          completionTokens: 50,
        },
      );
      expect(result?.input_tokens).toBe(100);
    });

    it('does not double-count cache_read for Gemini — issue #12855', async () => {
      // Real numbers from the issue report
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 11125,
          output_tokens: 20,
          model: 'gemini-3-flash-preview',
          provider: 'google',
          input_token_details: { cache_read: 7441 },
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledTimes(1);
      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-3-flash-preview' }),
        {
          promptTokens: { input: 3684, write: 0, read: 7441 },
          completionTokens: 20,
        },
      );
      expect(result?.input_tokens).toBe(11125);
    });

    it('also applies to Vertex AI', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 5000,
          output_tokens: 100,
          model: 'gemini-2.5-pro',
          provider: 'vertexai',
          input_token_details: { cache_read: 4000 },
        },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-2.5-pro' }),
        {
          promptTokens: { input: 1000, write: 0, read: 4000 },
          completionTokens: 100,
        },
      );
    });

    it('handles cache_read >= input_tokens defensively (clamps inputOnly to 0)', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 1000,
          output_tokens: 30,
          model: 'gemini-2.5-pro',
          provider: 'google',
          input_token_details: { cache_read: 1000 },
        },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-2.5-pro' }),
        {
          promptTokens: { input: 0, write: 0, read: 1000 },
          completionTokens: 30,
        },
      );
    });

    it('bills Azure cache_write tokens at the write rate without double counting', async () => {
      /** Real Azure Responses shape: input_tokens already contains read + write. */
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 14004,
          output_tokens: 900,
          model: 'gpt-5.6-sol',
          provider: Providers.AZURE,
          input_token_details: { cache_read: 12942, cache_write: 1019 },
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).toHaveBeenCalledTimes(1);
      const [, tokenUsage] = mockSpendStructuredTokens.mock.calls[0];
      expect(tokenUsage).toEqual({
        promptTokens: { input: 43, write: 1019, read: 12942 },
        completionTokens: 900,
      });
      const { input, write, read } = tokenUsage.promptTokens;
      expect(input + write + read).toBe(14004);
      expect(result?.input_tokens).toBe(14004);
    });

    it('leaves the split untouched when the provider reports no cache_write', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 14004,
          output_tokens: 900,
          model: 'gpt-5.6-sol',
          provider: Providers.AZURE,
          input_token_details: { cache_read: 12942 },
        },
      ];

      await recordCollectedUsage(deps, { ...baseParams, collectedUsage });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-5.6-sol' }),
        {
          promptTokens: { input: 1062, write: 0, read: 12942 },
          completionTokens: 900,
        },
      );
    });

    it('clamps an over-reported cache_write so the prompt total still matches input_tokens', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 1000,
          output_tokens: 10,
          model: 'gpt-5.6-terra',
          provider: Providers.AZURE,
          input_token_details: { cache_read: 900, cache_write: 500 },
        },
      ];

      await recordCollectedUsage(deps, { ...baseParams, collectedUsage });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-5.6-terra' }),
        {
          promptTokens: { input: 0, write: 100, read: 900 },
          completionTokens: 10,
        },
      );
    });

    it('prefers an explicit cache_creation over cache_write when a provider sends both', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 5,
          model: 'gpt-4o',
          provider: Providers.OPENAI,
          input_token_details: { cache_creation: 20, cache_read: 10, cache_write: 20 },
        },
      ];

      await recordCollectedUsage(deps, { ...baseParams, collectedUsage });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-4o' }),
        {
          promptTokens: { input: 70, write: 20, read: 10 },
          completionTokens: 5,
        },
      );
    });

    it('keeps additive providers additive: cache_write is attribution-only there', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 43,
          output_tokens: 900,
          model: 'anthropic.claude-opus-4-6',
          provider: Providers.BEDROCK,
          cache_creation_input_tokens: 1019,
          cache_read_input_tokens: 12942,
          input_token_details: { cache_write: 1019 },
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'anthropic.claude-opus-4-6' }),
        {
          promptTokens: { input: 43, write: 1019, read: 12942 },
          completionTokens: 900,
        },
      );
      /** Additive provider: totalInput adds the cache counts back on. */
      expect(result?.input_tokens).toBe(14004);
    });

    it('falls through to additive (historical default) when provider is missing', async () => {
      // Defensive: an unclassified or pre-this-PR usage entry should keep old behavior
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'gpt-4',
          input_token_details: { cache_creation: 20, cache_read: 10 },
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-4' }),
        {
          promptTokens: { input: 100, write: 20, read: 10 },
          completionTokens: 50,
        },
      );
      expect(result?.input_tokens).toBe(130);
    });
  });

  describe('cache token handling - Anthropic format', () => {
    it('should use spendStructuredTokens for cache tokens (cache_*_input_tokens)', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'claude-3',
          cache_creation_input_tokens: 25,
          cache_read_input_tokens: 15,
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledTimes(1);
      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'claude-3' }),
        {
          promptTokens: { input: 100, write: 25, read: 15 },
          completionTokens: 50,
        },
      );
      expect(result?.input_tokens).toBe(140); // 100 + 25 + 15
    });
  });

  describe('per-call attribution', () => {
    const inputBytes = { system: 120, tools: 340, skills: 60, history: 80, total: 600 };

    it('persists the observed attribution plus the provider token details', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          total_tokens: 150,
          model: 'gpt-5.6-sol',
          provider: Providers.OPENAI,
          input_token_details: { cache_write: 40 },
          output_token_details: { reasoning: 20 },
          attribution: { iteration: 2, triggeringTools: ['execute_code'], inputBytes },
        },
      ];

      await recordCollectedUsage(deps, { ...baseParams, collectedUsage });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          attribution: {
            iteration: 2,
            triggeringTools: ['execute_code'],
            inputBytes,
            cacheWriteTokens: 40,
            reasoningTokens: 20,
          },
        }),
        /** `cache_write` is carved out of `input_tokens` and billed as a write. */
        { promptTokens: { input: 60, write: 40, read: 0 }, completionTokens: 50 },
      );
    });

    it('records nulls when the provider omits cache-write and reasoning details', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'gpt-4',
          attribution: { iteration: 0, triggeringTools: [], inputBytes },
        },
      ];

      await recordCollectedUsage(deps, { ...baseParams, collectedUsage });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          attribution: {
            iteration: 0,
            triggeringTools: [],
            inputBytes,
            cacheWriteTokens: null,
            reasoningTokens: null,
          },
        }),
        { promptTokens: 100, completionTokens: 50 },
      );
    });

    it('leaves the transaction untouched when no model call was observed', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      await recordCollectedUsage(deps, { ...baseParams, collectedUsage });

      expect(mockSpendTokens.mock.calls[0][0].attribution).toBeUndefined();
    });

    it('marks the iteration unknown when only the provider details are known', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          total_tokens: 150,
          model: 'o5-deep-research',
          output_token_details: { reasoning: 30 },
        },
      ];

      await recordCollectedUsage(deps, { ...baseParams, collectedUsage });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          attribution: {
            iteration: -1,
            triggeringTools: [],
            inputBytes: { system: 0, tools: 0, skills: 0, history: 0, total: 0 },
            cacheWriteTokens: null,
            reasoningTokens: 30,
          },
        }),
        { promptTokens: 100, completionTokens: 50 },
      );
    });

    it('keeps attribution on structured cache spends and on bulk-prepared docs', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'claude-3',
          cache_creation_input_tokens: 25,
          cache_read_input_tokens: 15,
          input_token_details: { cache_write: 25 },
          attribution: { iteration: 1, triggeringTools: ['file_search'], inputBytes },
        },
      ];

      await recordCollectedUsage(deps, { ...baseParams, collectedUsage });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          attribution: expect.objectContaining({ iteration: 1, cacheWriteTokens: 25 }),
        }),
        { promptTokens: { input: 100, write: 25, read: 15 }, completionTokens: 50 },
      );
    });
  });

  describe('reasoning token handling - issue #13006', () => {
    it('uses total - input when output_tokens undercounts (Vertex stream undercount with details present)', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 80657,
          output_tokens: 766,
          total_tokens: 83265,
          output_token_details: { reasoning: 1842 },
          model: 'gemini-3-flash-preview',
          provider: 'vertexai',
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-3-flash-preview' }),
        { promptTokens: 80657, completionTokens: 2608 },
      );
      expect(result?.output_tokens).toBe(2608);
    });

    it('uses total - input even when output_token_details is missing (raw langchain google-common path)', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 12,
          output_tokens: 135,
          total_tokens: 309,
          model: 'gemini-3-flash-preview',
          provider: 'vertexai',
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-3-flash-preview' }),
        { promptTokens: 12, completionTokens: 297 },
      );
      expect(result?.output_tokens).toBe(297);
    });

    it('does not change output when invariant already holds (OpenAI o-series, reasoning already a subset)', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 500,
          total_tokens: 600,
          output_token_details: { reasoning: 200 },
          model: 'o1-preview',
          provider: 'openAI',
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'o1-preview' }),
        { promptTokens: 100, completionTokens: 500 },
      );
      expect(result?.output_tokens).toBe(500);
    });

    it('routes correction through structured spend when cache tokens are present', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 80657,
          output_tokens: 766,
          total_tokens: 83265,
          output_token_details: { reasoning: 1842 },
          input_token_details: { cache_read: 30000 },
          model: 'gemini-3-flash-preview',
          provider: 'vertexai',
        },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-3-flash-preview' }),
        {
          promptTokens: { input: 50657, write: 0, read: 30000 },
          completionTokens: 2608,
        },
      );
    });

    it('no-op when total_tokens is absent or zero', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'gpt-4',
          provider: 'openAI',
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(expect.anything(), {
        promptTokens: 100,
        completionTokens: 50,
      });
      expect(result?.output_tokens).toBe(50);
    });
  });

  describe('mixed cache and non-cache entries', () => {
    it('should handle mixed entries correctly', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        {
          input_tokens: 150,
          output_tokens: 30,
          model: 'gpt-4',
          input_token_details: { cache_creation: 10, cache_read: 5 },
        },
        { input_tokens: 200, output_tokens: 20, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(2);
      expect(mockSpendStructuredTokens).toHaveBeenCalledTimes(1);
      expect(result?.output_tokens).toBe(100); // 50 + 30 + 20
    });
  });

  describe('model fallback', () => {
    it('should use usage.model when available', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4-turbo' },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        model: 'fallback-model',
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-4-turbo' }),
        expect.any(Object),
      );
    });

    it('should fallback to param model when usage.model is missing', async () => {
      const collectedUsage: UsageMetadata[] = [{ input_tokens: 100, output_tokens: 50 }];

      await recordCollectedUsage(deps, {
        ...baseParams,
        model: 'param-model',
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'param-model' }),
        expect.any(Object),
      );
    });
  });

  describe('real-world scenarios', () => {
    it('should correctly sum output tokens for sequential tool calls with growing context', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 31596, output_tokens: 151, model: 'claude-opus' },
        { input_tokens: 35368, output_tokens: 150, model: 'claude-opus' },
        { input_tokens: 58362, output_tokens: 295, model: 'claude-opus' },
        { input_tokens: 112604, output_tokens: 193, model: 'claude-opus' },
        { input_tokens: 257440, output_tokens: 2217, model: 'claude-opus' },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(result?.input_tokens).toBe(31596);
      expect(result?.output_tokens).toBe(3006); // 151 + 150 + 295 + 193 + 2217
      expect(mockSpendTokens).toHaveBeenCalledTimes(5);
    });

    it('should handle cache tokens with multiple tool calls', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 788,
          output_tokens: 163,
          model: 'claude-opus',
          input_token_details: { cache_read: 0, cache_creation: 30808 },
        },
        {
          input_tokens: 3802,
          output_tokens: 149,
          model: 'claude-opus',
          input_token_details: { cache_read: 30808, cache_creation: 768 },
        },
        {
          input_tokens: 26808,
          output_tokens: 225,
          model: 'claude-opus',
          input_token_details: { cache_read: 31576, cache_creation: 0 },
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      // input_tokens = 788 + 30808 + 0 = 31596
      expect(result?.input_tokens).toBe(31596);
      // output_tokens = 163 + 149 + 225 = 537
      expect(result?.output_tokens).toBe(537);
      expect(mockSpendStructuredTokens).toHaveBeenCalledTimes(3);
      expect(mockSpendTokens).not.toHaveBeenCalled();
    });
  });

  describe('error handling', () => {
    it('should catch and log errors from spendTokens without throwing', async () => {
      mockSpendTokens.mockRejectedValue(new Error('DB error'));

      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      expect(result).toEqual({ input_tokens: 100, output_tokens: 50 });
    });

    it('should catch and log errors from spendStructuredTokens without throwing', async () => {
      mockSpendStructuredTokens.mockRejectedValue(new Error('DB error'));

      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'gpt-4',
          provider: 'openAI',
          input_token_details: { cache_creation: 20, cache_read: 10 },
        },
      ];

      const result = await recordCollectedUsage(deps, {
        ...baseParams,
        collectedUsage,
      });

      // openAI is a subset provider → input_tokens already includes cache
      expect(result).toEqual({ input_tokens: 100, output_tokens: 50 });
    });
  });

  describe('transaction metadata', () => {
    it('should pass all metadata fields to spend functions', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      const endpointTokenConfig = { 'gpt-4': { prompt: 0.01, completion: 0.03, context: 8192 } };

      await recordCollectedUsage(deps, {
        ...baseParams,
        messageId: 'msg-123',
        endpointTokenConfig,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        {
          user: 'user-123',
          conversationId: 'convo-123',
          model: 'gpt-4',
          context: 'message',
          messageId: 'msg-123',
          balance: { enabled: true },
          transactions: { enabled: true },
          endpointTokenConfig,
        },
        { promptTokens: 100, completionTokens: 50 },
      );
    });

    it('should use default context "message" when not provided', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      await recordCollectedUsage(deps, {
        user: 'user-123',
        conversationId: 'convo-123',
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ context: 'message' }),
        expect.any(Object),
      );
    });

    it('should allow custom context like "title"', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        context: 'title',
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ context: 'title' }),
        expect.any(Object),
      );
    });

    it('should not reuse the outer billing policy for usage reported by another model', async () => {
      const billingPolicy: BillingPolicy = {
        source: 'model_policy',
        policyVersion: 2,
        catalogueVersion: 'a'.repeat(64),
        assignmentRole: 'protected_b_default_agent',
        modelId: 'azureOpenAI:gpt-5.1',
        pricing: { inputCadPerMillion: 3, outputCadPerMillion: 12 },
        isPtuBacked: true,
        userMultiplier: 0,
        finopsMultiplier: 0,
      };

      await recordCollectedUsage(deps, {
        ...baseParams,
        model: 'gpt-5.1',
        billingPolicy,
        collectedUsage: [
          { input_tokens: 100, output_tokens: 50, model: 'physical-sol-deployment' },
        ],
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(expect.not.objectContaining({ billingPolicy }), {
        promptTokens: 100,
        completionTokens: 50,
      });
      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'physical-sol-deployment' }),
        { promptTokens: 100, completionTokens: 50 },
      );
    });

    it('should not reuse the outer billing policy for usage reported by another provider', async () => {
      const billingPolicy: BillingPolicy = {
        source: 'model_policy',
        policyVersion: 2,
        catalogueVersion: 'a'.repeat(64),
        assignmentRole: 'work_default',
        modelId: 'azureOpenAI:gpt-5.6-sol',
        pricing: { inputCadPerMillion: 3, outputCadPerMillion: 12 },
        isPtuBacked: false,
        userMultiplier: 1,
        finopsMultiplier: 1,
      };

      await recordCollectedUsage(deps, {
        ...baseParams,
        provider: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-sol',
        billingPolicy,
        collectedUsage: [
          {
            input_tokens: 100,
            output_tokens: 50,
            model: 'gpt-5.6-sol',
            provider: Providers.ANTHROPIC,
          },
        ],
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(expect.not.objectContaining({ billingPolicy }), {
        promptTokens: 100,
        completionTokens: 50,
      });
      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ provider: Providers.ANTHROPIC, model: 'gpt-5.6-sol' }),
        { promptTokens: 100, completionTokens: 50 },
      );
    });

    it('should not reuse a model policy that identifies another request model', async () => {
      const billingPolicy: BillingPolicy = {
        source: 'model_policy',
        policyVersion: 2,
        catalogueVersion: 'a'.repeat(64),
        assignmentRole: 'work_default',
        modelId: 'azureOpenAI:gpt-5.6-sol',
        pricing: { inputCadPerMillion: 3, outputCadPerMillion: 12 },
        isPtuBacked: false,
        userMultiplier: 1,
        finopsMultiplier: 1,
      };

      await recordCollectedUsage(deps, {
        ...baseParams,
        provider: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.1',
        billingPolicy,
        collectedUsage: [
          {
            input_tokens: 100,
            output_tokens: 50,
            model: 'gpt-5.1',
            provider: Providers.OPENAI,
          },
        ],
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(expect.not.objectContaining({ billingPolicy }), {
        promptTokens: 100,
        completionTokens: 50,
      });
    });

    it('should not reuse the message billing policy for summarization usage', async () => {
      const billingPolicy: BillingPolicy = {
        source: 'model_policy',
        policyVersion: 2,
        catalogueVersion: 'a'.repeat(64),
        assignmentRole: 'work_default',
        modelId: 'azureOpenAI:gpt-5.6-sol',
        pricing: { inputCadPerMillion: 3, outputCadPerMillion: 12 },
        isPtuBacked: false,
        userMultiplier: 1,
        finopsMultiplier: 1,
      };

      await recordCollectedUsage(deps, {
        ...baseParams,
        model: 'gpt-5.6-sol',
        billingPolicy,
        collectedUsage: [
          {
            input_tokens: 100,
            output_tokens: 50,
            model: 'gpt-5.1',
            usage_type: 'summarization',
          },
        ],
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(expect.not.objectContaining({ billingPolicy }), {
        promptTokens: 100,
        completionTokens: 50,
      });
      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ context: 'summarization', model: 'gpt-5.1' }),
        { promptTokens: 100, completionTokens: 50 },
      );
    });

    it('should preserve legacy billing policy inheritance for collected usage', async () => {
      const billingPolicy: BillingPolicy = {
        source: 'legacy',
        policyVersion: null,
        catalogueVersion: null,
        isPtuBacked: false,
        userMultiplier: 1,
        finopsMultiplier: 1,
      };

      await recordCollectedUsage(deps, {
        ...baseParams,
        model: 'outer-model',
        billingPolicy,
        collectedUsage: [
          {
            input_tokens: 100,
            output_tokens: 50,
            model: 'summarizer-model',
            provider: Providers.ANTHROPIC,
            usage_type: 'summarization',
          },
        ],
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(expect.objectContaining({ billingPolicy }), {
        promptTokens: 100,
        completionTokens: 50,
      });
    });
  });

  describe('messageId propagation', () => {
    it('should pass messageId to spendTokens', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 10, output_tokens: 5, model: 'gpt-4' },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        messageId: 'msg-1',
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ messageId: 'msg-1' }),
        expect.any(Object),
      );
    });

    it('should pass messageId to spendStructuredTokens for cache paths', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'claude-3',
          cache_creation_input_tokens: 25,
          cache_read_input_tokens: 15,
        },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        messageId: 'msg-cache-1',
        collectedUsage,
      });

      expect(mockSpendStructuredTokens).toHaveBeenCalledWith(
        expect.objectContaining({ messageId: 'msg-cache-1' }),
        expect.any(Object),
      );
      expect(mockSpendTokens).not.toHaveBeenCalled();
    });

    it('should pass undefined messageId when not provided', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 10, output_tokens: 5, model: 'gpt-4' },
      ];

      await recordCollectedUsage(deps, {
        user: 'user-123',
        conversationId: 'convo-123',
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledWith(
        expect.objectContaining({ messageId: undefined }),
        expect.any(Object),
      );
    });

    it('should propagate messageId across multiple usage entries', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        { input_tokens: 200, output_tokens: 60, model: 'gpt-4' },
        {
          input_tokens: 150,
          output_tokens: 30,
          model: 'gpt-4',
          input_token_details: { cache_creation: 10, cache_read: 5 },
        },
      ];

      await recordCollectedUsage(deps, {
        ...baseParams,
        messageId: 'msg-multi',
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(2);
      expect(mockSpendStructuredTokens).toHaveBeenCalledTimes(1);

      for (const call of mockSpendTokens.mock.calls) {
        expect(call[0]).toEqual(expect.objectContaining({ messageId: 'msg-multi' }));
      }
      expect(mockSpendStructuredTokens.mock.calls[0][0]).toEqual(
        expect.objectContaining({ messageId: 'msg-multi' }),
      );
    });
  });

  describe('bulk write path', () => {
    let mockInsertMany: jest.Mock;
    let mockUpdateBalance: jest.Mock;
    let mockPricing: PricingFns;
    let mockBulkWriteOps: BulkWriteDeps;
    let bulkDeps: RecordUsageDeps;

    beforeEach(() => {
      mockInsertMany = jest.fn().mockResolvedValue(undefined);
      mockUpdateBalance = jest.fn().mockResolvedValue({});
      mockPricing = {
        getMultiplier: jest.fn().mockReturnValue(1),
        getCacheMultiplier: jest.fn().mockReturnValue(null),
      };
      mockBulkWriteOps = {
        insertMany: mockInsertMany,
        updateBalance: mockUpdateBalance,
      };
      bulkDeps = {
        spendTokens: mockSpendTokens,
        spendStructuredTokens: mockSpendStructuredTokens,
        pricing: mockPricing,
        bulkWriteOps: mockBulkWriteOps,
      };
    });

    it('should use bulk path when pricing and bulkWriteOps are provided', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockInsertMany).toHaveBeenCalledTimes(1);
      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).not.toHaveBeenCalled();
      expect(result).toEqual({ input_tokens: 100, output_tokens: 50 });
    });

    it('should batch all entries into a single insertMany call', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        { input_tokens: 200, output_tokens: 60, model: 'gpt-4' },
        { input_tokens: 300, output_tokens: 70, model: 'gpt-4' },
      ];

      await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockInsertMany).toHaveBeenCalledTimes(1);
      const insertedDocs = mockInsertMany.mock.calls[0][0];
      expect(insertedDocs.length).toBe(6); // 2 per entry (prompt + completion)
    });

    it('should call updateBalance once when balance is enabled', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        { input_tokens: 200, output_tokens: 60, model: 'gpt-4' },
      ];

      await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        balance: { enabled: true },
        collectedUsage,
      });

      expect(mockUpdateBalance).toHaveBeenCalledTimes(1);
      expect(mockUpdateBalance).toHaveBeenCalledWith(
        expect.objectContaining({
          user: 'user-123',
          incrementValue: expect.any(Number),
        }),
      );
    });

    it('should not call updateBalance when balance is disabled', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        balance: { enabled: false },
        collectedUsage,
      });

      expect(mockInsertMany).toHaveBeenCalledTimes(1);
      expect(mockUpdateBalance).not.toHaveBeenCalled();
    });

    it('should handle cache tokens via bulk path', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          input_tokens: 100,
          output_tokens: 50,
          model: 'gpt-4',
          input_token_details: { cache_creation: 20, cache_read: 10 },
        },
      ];

      const result = await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockInsertMany).toHaveBeenCalledTimes(1);
      expect(mockSpendStructuredTokens).not.toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    it('should handle mixed cache and non-cache entries in bulk', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        {
          input_tokens: 150,
          output_tokens: 30,
          model: 'gpt-4',
          input_token_details: { cache_creation: 10, cache_read: 5 },
        },
      ];

      const result = await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockInsertMany).toHaveBeenCalledTimes(1);
      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).not.toHaveBeenCalled();
      expect(result?.output_tokens).toBe(80);
    });

    it('should fall back to legacy path when pricing is missing', async () => {
      const legacyDeps: RecordUsageDeps = {
        spendTokens: mockSpendTokens,
        spendStructuredTokens: mockSpendStructuredTokens,
        bulkWriteOps: mockBulkWriteOps,
        // no pricing
      };

      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      await recordCollectedUsage(legacyDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(1);
      expect(mockInsertMany).not.toHaveBeenCalled();
    });

    it('should fall back to legacy path when bulkWriteOps is missing', async () => {
      const legacyDeps: RecordUsageDeps = {
        spendTokens: mockSpendTokens,
        spendStructuredTokens: mockSpendStructuredTokens,
        pricing: mockPricing,
        // no bulkWriteOps
      };

      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      await recordCollectedUsage(legacyDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockSpendTokens).toHaveBeenCalledTimes(1);
      expect(mockInsertMany).not.toHaveBeenCalled();
    });

    it('should handle errors in bulk write gracefully', async () => {
      mockInsertMany.mockRejectedValue(new Error('DB error'));

      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(result).toEqual({ input_tokens: 100, output_tokens: 50 });
    });
  });

  describe('bulk write with summarization usage', () => {
    let mockInsertMany: jest.Mock;
    let mockUpdateBalance: jest.Mock;
    let mockPricing: PricingFns;
    let mockBulkWriteOps: BulkWriteDeps;
    let bulkDeps: RecordUsageDeps;

    beforeEach(() => {
      mockInsertMany = jest.fn().mockResolvedValue(undefined);
      mockUpdateBalance = jest.fn().mockResolvedValue({});
      mockPricing = {
        getMultiplier: jest.fn().mockReturnValue(1),
        getCacheMultiplier: jest.fn().mockReturnValue(null),
      };
      mockBulkWriteOps = {
        insertMany: mockInsertMany,
        updateBalance: mockUpdateBalance,
      };
      bulkDeps = {
        spendTokens: mockSpendTokens,
        spendStructuredTokens: mockSpendStructuredTokens,
        pricing: mockPricing,
        bulkWriteOps: mockBulkWriteOps,
      };
    });

    it('combines message and summarization docs into a single bulk write', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          usage_type: 'message',
          input_tokens: 200,
          output_tokens: 80,
          model: 'gpt-4',
        },
        {
          usage_type: 'summarization',
          input_tokens: 50,
          output_tokens: 20,
          model: 'gpt-4.1-mini',
        },
      ];

      const result = await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockInsertMany).toHaveBeenCalledTimes(1);
      expect(mockUpdateBalance).toHaveBeenCalledTimes(1);
      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).not.toHaveBeenCalled();

      const insertedDocs = mockInsertMany.mock.calls[0][0];
      // 2 docs per entry (prompt + completion) x 2 entries = 4 docs
      expect(insertedDocs).toHaveLength(4);

      const messageContextDocs = insertedDocs.filter(
        (d: Record<string, unknown>) => d.context === 'message',
      );
      const summarizationContextDocs = insertedDocs.filter(
        (d: Record<string, unknown>) => d.context === 'summarization',
      );
      expect(messageContextDocs).toHaveLength(2);
      expect(summarizationContextDocs).toHaveLength(2);

      expect(result).toEqual({ input_tokens: 200, output_tokens: 100 });
    });

    it('handles summarization-only usage in bulk mode', async () => {
      const collectedUsage: UsageMetadata[] = [
        {
          usage_type: 'summarization',
          input_tokens: 60,
          output_tokens: 25,
          model: 'gpt-4.1-mini',
        },
      ];

      const result = await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockInsertMany).toHaveBeenCalledTimes(1);
      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).not.toHaveBeenCalled();

      const insertedDocs = mockInsertMany.mock.calls[0][0];
      expect(insertedDocs).toHaveLength(2);

      const summarizationContextDocs = insertedDocs.filter(
        (d: Record<string, unknown>) => d.context === 'summarization',
      );
      expect(summarizationContextDocs).toHaveLength(2);

      expect(result).toEqual({ input_tokens: 0, output_tokens: 25 });
    });

    it('handles message-only usage in bulk mode', async () => {
      const collectedUsage: UsageMetadata[] = [
        { input_tokens: 100, output_tokens: 50, model: 'gpt-4' },
        { input_tokens: 200, output_tokens: 60, model: 'gpt-4' },
      ];

      const result = await recordCollectedUsage(bulkDeps, {
        ...baseParams,
        collectedUsage,
      });

      expect(mockInsertMany).toHaveBeenCalledTimes(1);
      expect(mockSpendTokens).not.toHaveBeenCalled();
      expect(mockSpendStructuredTokens).not.toHaveBeenCalled();

      const insertedDocs = mockInsertMany.mock.calls[0][0];
      // 2 docs per entry x 2 entries = 4 docs
      expect(insertedDocs).toHaveLength(4);

      const messageContextDocs = insertedDocs.filter(
        (d: Record<string, unknown>) => d.context === 'message',
      );
      expect(messageContextDocs).toHaveLength(4);

      expect(result).toEqual({ input_tokens: 100, output_tokens: 110 });
    });
  });
});
