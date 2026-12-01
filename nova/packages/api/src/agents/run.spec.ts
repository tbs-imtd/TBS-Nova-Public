import { Run, Providers } from '@librechat/agents';
import { ReasoningResponseKey } from 'librechat-data-provider';
import type { ChatModel } from '@librechat/agents';
import {
  ToolMessage,
  AIMessage,
  HumanMessage,
  AIMessageChunk,
} from '@librechat/agents/langchain/messages';
import {
  extractDiscoveredToolsFromHistory,
  getReasoningKey,
  isDeepSeekReasoningProvider,
  requireNativeWebSearchOnFirstCall,
  createRun,
  shouldReplayReasoningContent,
  collectCodeSessionToolNames,
  anyAgentReplaysReasoningContent,
} from './run';

describe('requireNativeWebSearchOnFirstCall', () => {
  it('forces native Web Search before resuming normal tools on the first streamed call', async () => {
    const calls: Array<{
      messages: Parameters<ChatModel['invoke']>[0];
      config: NonNullable<Parameters<ChatModel['invoke']>[1]>;
    }> = [];
    const model: ChatModel = {
      invoke: async () => new AIMessageChunk('unused'),
      stream: async (messages, config) => {
        calls.push({ messages, config: { ...(config ?? {}) } });
        const content = ['research', 'work', 'later'][calls.length - 1] ?? 'later';
        return (async function* () {
          yield new AIMessageChunk({
            content,
            ...(calls.length === 1 && {
              additional_kwargs: {
                search_annotations: [{ url: 'https://example.gc.ca' }],
                tool_outputs: [
                  {
                    id: 'ws-1',
                    type: 'web_search_call',
                    status: 'completed',
                    action: {
                      type: 'search',
                      query: 'current Government of Canada news',
                    },
                  },
                ],
              },
            }),
          });
        })();
      },
    };
    const wrapped = requireNativeWebSearchOnFirstCall(model, true);

    const firstOutput: string[] = [];
    const firstStream = await wrapped.stream?.([], { tags: ['first'] });
    for await (const chunk of firstStream ?? []) {
      firstOutput.push(chunk.text);
    }
    const secondOutput: string[] = [];
    const secondStream = await wrapped.stream?.([], { tags: ['second'] });
    for await (const chunk of secondStream ?? []) {
      secondOutput.push(chunk.text);
    }

    expect(calls[0].config).toMatchObject({
      tags: ['first'],
      tool_choice: {
        type: 'allowed_tools',
        mode: 'required',
        tools: [{ type: 'web_search' }],
      },
    });
    expect(calls[0].messages.at(-1)?.content).toContain('Perform only the web research');
    expect(calls[1].config).toEqual({ tags: ['first'] });
    expect(calls[1].messages.at(-2)?.content).toBe('research');
    expect(calls[1].messages.at(-2)?.additional_kwargs).toEqual({
      search_annotations: [{ url: 'https://example.gc.ca' }],
      tool_outputs: [
        {
          id: 'ws-1',
          type: 'web_search_call',
          status: 'completed',
          action: {
            type: 'search',
            query: 'current Government of Canada news',
          },
        },
      ],
    });
    expect(calls[1].messages.at(-1)?.content).toContain('Continue the original request now');
    expect(calls[2].config).toEqual({ tags: ['second'] });
    expect(firstOutput).toEqual(['', 'work']);
    expect(secondOutput).toEqual(['later']);
  });

  it('does not expose duplicate research prose while preserving native search evidence', async () => {
    let callCount = 0;
    const model: ChatModel = {
      invoke: async () => new AIMessageChunk('unused'),
      stream: async () => {
        callCount += 1;
        return (async function* () {
          if (callCount === 1) {
            yield new AIMessageChunk('research prose that should stay internal');
            yield new AIMessageChunk({
              content: 'research text delivered with evidence',
              additional_kwargs: {
                tool_outputs: [
                  {
                    id: 'ws-2',
                    type: 'web_search_call',
                    status: 'completed',
                  },
                  {
                    id: 'fs-1',
                    type: 'file_search_call',
                    status: 'completed',
                  },
                ],
              },
            });
            return;
          }
          yield new AIMessageChunk('final work response');
        })();
      },
    };
    const wrapped = requireNativeWebSearchOnFirstCall(model, true);

    const output: AIMessageChunk[] = [];
    const response = await wrapped.stream?.([]);
    for await (const chunk of response ?? []) {
      output.push(chunk);
    }

    expect(output.map((chunk) => chunk.text)).toEqual(['', 'final work response']);
    expect(output[0].additional_kwargs.tool_outputs).toEqual([
      {
        id: 'ws-2',
        type: 'web_search_call',
        status: 'completed',
      },
    ]);
  });

  it('returns the required search response directly when no Work continuation is needed', async () => {
    const calls: Array<NonNullable<Parameters<ChatModel['invoke']>[1]>> = [];
    const model: ChatModel = {
      invoke: async () => new AIMessageChunk('unused'),
      stream: async (_messages, config) => {
        calls.push({ ...(config ?? {}) });
        return (async function* () {
          yield new AIMessageChunk('sourced answer');
        })();
      },
    };
    const wrapped = requireNativeWebSearchOnFirstCall(model);

    const output: string[] = [];
    const response = await wrapped.stream?.([], { tags: ['search-only'] });
    for await (const chunk of response ?? []) {
      output.push(chunk.text);
    }

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      tags: ['search-only'],
      tool_choice: {
        type: 'allowed_tools',
        mode: 'required',
        tools: [{ type: 'web_search' }],
      },
    });
    expect(output).toEqual(['sourced answer']);
  });
});

describe('extractDiscoveredToolsFromHistory', () => {
  it('extracts tool names from tool_search JSON output', () => {
    const toolSearchOutput = JSON.stringify({
      found: 3,
      tools: [
        { name: 'tool_a', score: 1.0 },
        { name: 'tool_b', score: 0.8 },
        { name: 'tool_c', score: 0.5 },
      ],
    });

    const messages = [
      new HumanMessage('Find tools'),
      new AIMessage({ content: '', tool_calls: [{ id: 'call_1', name: 'tool_search', args: {} }] }),
      new ToolMessage({ content: toolSearchOutput, tool_call_id: 'call_1', name: 'tool_search' }),
    ];

    const discovered = extractDiscoveredToolsFromHistory(messages);

    expect(discovered.size).toBe(3);
    expect(discovered.has('tool_a')).toBe(true);
    expect(discovered.has('tool_b')).toBe(true);
    expect(discovered.has('tool_c')).toBe(true);
  });

  it('extracts tool names from legacy tool_search format', () => {
    const legacyOutput = `Found 2 tools:
- tool_x (score: 0.95)
- tool_y (score: 0.80)`;

    const messages = [
      new ToolMessage({ content: legacyOutput, tool_call_id: 'call_1', name: 'tool_search' }),
    ];

    const discovered = extractDiscoveredToolsFromHistory(messages);

    expect(discovered.size).toBe(2);
    expect(discovered.has('tool_x')).toBe(true);
    expect(discovered.has('tool_y')).toBe(true);
  });

  it('returns empty set when no tool_search messages exist', () => {
    const messages = [new HumanMessage('Hello'), new AIMessage('Hi there!')];

    const discovered = extractDiscoveredToolsFromHistory(messages);

    expect(discovered.size).toBe(0);
  });

  it('ignores non-tool_search ToolMessages', () => {
    const messages = [
      new ToolMessage({
        content: '[{"sha": "abc123"}]',
        tool_call_id: 'call_1',
        name: 'list_commits_mcp_github',
      }),
    ];

    const discovered = extractDiscoveredToolsFromHistory(messages);

    expect(discovered.size).toBe(0);
  });

  it('handles multiple tool_search calls in history', () => {
    const firstOutput = JSON.stringify({
      tools: [{ name: 'tool_1' }, { name: 'tool_2' }],
    });
    const secondOutput = JSON.stringify({
      tools: [{ name: 'tool_2' }, { name: 'tool_3' }],
    });

    const messages = [
      new ToolMessage({ content: firstOutput, tool_call_id: 'call_1', name: 'tool_search' }),
      new AIMessage('Using discovered tools'),
      new ToolMessage({ content: secondOutput, tool_call_id: 'call_2', name: 'tool_search' }),
    ];

    const discovered = extractDiscoveredToolsFromHistory(messages);

    expect(discovered.size).toBe(3);
    expect(discovered.has('tool_1')).toBe(true);
    expect(discovered.has('tool_2')).toBe(true);
    expect(discovered.has('tool_3')).toBe(true);
  });

  it('handles malformed JSON in tool_search output', () => {
    const messages = [
      new ToolMessage({
        content: 'This is not valid JSON',
        tool_call_id: 'call_1',
        name: 'tool_search',
      }),
    ];

    const discovered = extractDiscoveredToolsFromHistory(messages);

    // Should not throw, just return empty set
    expect(discovered.size).toBe(0);
  });

  it('handles tool_search output with empty tools array', () => {
    const output = JSON.stringify({
      found: 0,
      tools: [],
    });

    const messages = [
      new ToolMessage({ content: output, tool_call_id: 'call_1', name: 'tool_search' }),
    ];

    const discovered = extractDiscoveredToolsFromHistory(messages);

    expect(discovered.size).toBe(0);
  });

  it('handles non-string content in ToolMessage', () => {
    const messages = [
      new ToolMessage({
        content: [{ type: 'text', text: 'array content' }],
        tool_call_id: 'call_1',
        name: 'tool_search',
      }),
    ];

    const discovered = extractDiscoveredToolsFromHistory(messages);

    // Should handle gracefully
    expect(discovered.size).toBe(0);
  });
});

describe('getReasoningKey', () => {
  it('detects OpenRouter baseURL case-insensitively', () => {
    const llmConfig = {
      configuration: {
        baseURL: 'https://gateway.example/v1/OpenRouter',
      },
    } as Parameters<typeof getReasoningKey>[1];

    const reasoningKey = getReasoningKey(Providers.OPENAI, llmConfig);

    expect(reasoningKey).toBe('reasoning');
  });

  it('keeps Vercel AI Gateway on ChatOpenAI normalized reasoning_content', () => {
    const llmConfig = {
      configuration: {
        baseURL: 'https://ai-gateway.vercel.sh/v1',
      },
    } as Parameters<typeof getReasoningKey>[1];

    const reasoningKey = getReasoningKey(Providers.OPENAI, llmConfig);

    expect(reasoningKey).toBe('reasoning_content');
  });

  it('keeps Vercel custom endpoint names on ChatOpenAI normalized reasoning_content', () => {
    const llmConfig = {} as Parameters<typeof getReasoningKey>[1];

    const reasoningKey = getReasoningKey(Providers.OPENAI, llmConfig, 'Vercel');

    expect(reasoningKey).toBe('reasoning_content');
  });

  it('uses explicit reasoning response keys for Vercel when configured', () => {
    const llmConfig = {
      configuration: {
        baseURL: 'https://ai-gateway.vercel.sh/v1',
      },
    } as Parameters<typeof getReasoningKey>[1];

    const reasoningKey = getReasoningKey(
      Providers.OPENAI,
      llmConfig,
      'Vercel',
      ReasoningResponseKey.reasoning,
    );

    expect(reasoningKey).toBe('reasoning');
  });

  it('uses explicit reasoning response keys for otherwise default OpenAI-compatible endpoints', () => {
    const llmConfig = {} as Parameters<typeof getReasoningKey>[1];

    const reasoningKey = getReasoningKey(
      Providers.OPENAI,
      llmConfig,
      'Company Gateway',
      ReasoningResponseKey.reasoning,
    );

    expect(reasoningKey).toBe('reasoning');
  });
});

describe('isDeepSeekReasoningProvider', () => {
  it('returns true for the direct deepseek provider regardless of model', () => {
    expect(isDeepSeekReasoningProvider(Providers.DEEPSEEK)).toBe(true);
    expect(isDeepSeekReasoningProvider(Providers.DEEPSEEK, 'deepseek-chat')).toBe(true);
    expect(isDeepSeekReasoningProvider(Providers.DEEPSEEK, 'unrelated')).toBe(true);
  });

  it('returns true for openrouter when the model id is namespaced deepseek', () => {
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, 'deepseek/deepseek-v4-pro')).toBe(
      true,
    );
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, 'DeepSeek/DeepSeek-V4')).toBe(true);
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, 'deepseek-r1')).toBe(true);
  });

  it("strips OpenRouter's `~` latest-routing prefix before matching", () => {
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, '~deepseek/deepseek-v4')).toBe(true);
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, '~deepseek/r1')).toBe(true);
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, '~deepseek-chat')).toBe(true);
  });

  it('matches the provider string case-insensitively (custom endpoint names)', () => {
    expect(isDeepSeekReasoningProvider('OpenRouter', 'deepseek/deepseek-v4')).toBe(true);
    expect(isDeepSeekReasoningProvider('OPENROUTER', 'deepseek/deepseek-v4')).toBe(true);
    expect(isDeepSeekReasoningProvider('DeepSeek')).toBe(true);
  });

  it('matches custom-named endpoints and direct DeepSeek-compatible proxies via the fallback', () => {
    expect(isDeepSeekReasoningProvider('openai', 'deepseek/deepseek-v4')).toBe(true);
    expect(isDeepSeekReasoningProvider('MyCustomEndpoint', '~deepseek/r1')).toBe(true);
    expect(isDeepSeekReasoningProvider(undefined, 'deepseek/deepseek-chat')).toBe(true);
    expect(isDeepSeekReasoningProvider(null, 'deepseek/deepseek-v4')).toBe(true);
    expect(isDeepSeekReasoningProvider('', 'deepseek/deepseek-v4')).toBe(true);
    expect(isDeepSeekReasoningProvider('openai', 'deepseek-chat')).toBe(true);
    expect(isDeepSeekReasoningProvider('MyDeepSeekProxy', 'deepseek-reasoner')).toBe(true);
    expect(isDeepSeekReasoningProvider(undefined, 'deepseek-r1')).toBe(true);
    expect(isDeepSeekReasoningProvider(undefined, '~deepseek-chat')).toBe(true);
  });

  it('returns false for openrouter with non-deepseek models', () => {
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, 'anthropic/claude-opus-4-7')).toBe(
      false,
    );
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, 'openai/gpt-5')).toBe(false);
    expect(
      isDeepSeekReasoningProvider(Providers.OPENROUTER, 'meta-llama/llama-3.1-70b-instruct'),
    ).toBe(false);
  });

  it('returns false when the model is missing on openrouter', () => {
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER)).toBe(false);
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, null)).toBe(false);
    expect(isDeepSeekReasoningProvider(Providers.OPENROUTER, '')).toBe(false);
  });

  it('returns false for nullish provider input without a DeepSeek-prefixed model', () => {
    expect(isDeepSeekReasoningProvider(undefined, 'gpt-5')).toBe(false);
    expect(isDeepSeekReasoningProvider(null, 'claude-opus-4-7')).toBe(false);
    expect(isDeepSeekReasoningProvider('', 'gemini-2.5-pro')).toBe(false);
  });

  it('does not match cloned/distilled slugs that merely contain "deepseek" later in the id', () => {
    expect(
      isDeepSeekReasoningProvider(Providers.OPENROUTER, 'community/not-a-deepseek-clone'),
    ).toBe(false);
    expect(
      isDeepSeekReasoningProvider(Providers.OPENROUTER, 'mistral/deepseek-distilled-foo'),
    ).toBe(false);
    expect(isDeepSeekReasoningProvider(undefined, 'community/deepseek-r1')).toBe(false);
  });
});

describe('shouldReplayReasoningContent', () => {
  it('returns true when a custom endpoint opts in via includeReasoningHistory', () => {
    expect(
      shouldReplayReasoningContent({
        provider: Providers.OPENAI,
        model_parameters: { model: 'MiMo-V2.5' },
        includeReasoningHistory: true,
      }),
    ).toBe(true);
  });

  it('returns true for DeepSeek reasoning agents without the flag', () => {
    expect(
      shouldReplayReasoningContent({
        provider: Providers.DEEPSEEK,
        model_parameters: { model: 'deepseek-chat' },
      }),
    ).toBe(true);
    expect(
      shouldReplayReasoningContent({
        provider: Providers.OPENROUTER,
        model_parameters: { model: 'deepseek/deepseek-v4-pro' },
      }),
    ).toBe(true);
  });

  it('returns false for a non-DeepSeek agent that has not opted in', () => {
    expect(
      shouldReplayReasoningContent({
        provider: Providers.OPENAI,
        model_parameters: { model: 'MiMo-V2.5' },
      }),
    ).toBe(false);
    expect(
      shouldReplayReasoningContent({
        provider: Providers.OPENAI,
        model_parameters: { model: 'MiMo-V2.5' },
        includeReasoningHistory: false,
      }),
    ).toBe(false);
  });

  it('returns false for nullish agents', () => {
    expect(shouldReplayReasoningContent(null)).toBe(false);
    expect(shouldReplayReasoningContent(undefined)).toBe(false);
  });
});

describe('anyAgentReplaysReasoningContent', () => {
  const plainAgent = (id: string, extra = {}) =>
    ({
      id,
      provider: Providers.OPENAI,
      model_parameters: { model: 'MiMo-V2.5' },
      ...extra,
    }) as unknown as Parameters<typeof anyAgentReplaysReasoningContent>[0][number];

  it('returns true when the primary agent opts in', () => {
    expect(
      anyAgentReplaysReasoningContent([plainAgent('a', { includeReasoningHistory: true })]),
    ).toBe(true);
  });

  it('returns true when only a nested subagent opts in', () => {
    const subagent = plainAgent('child', { includeReasoningHistory: true });
    const primary = plainAgent('root', {
      subagentAgentConfigs: [plainAgent('mid', { subagentAgentConfigs: [subagent] })],
    });
    expect(anyAgentReplaysReasoningContent([primary])).toBe(true);
  });

  it('returns false when no reachable agent opts in', () => {
    const primary = plainAgent('root', {
      subagentAgentConfigs: [plainAgent('child')],
    });
    expect(anyAgentReplaysReasoningContent([primary, null, undefined])).toBe(false);
  });

  it('is cycle-safe across subagent references', () => {
    const a = plainAgent('a');
    const b = plainAgent('b', { includeReasoningHistory: true });
    (a as { subagentAgentConfigs?: unknown[] }).subagentAgentConfigs = [b];
    (b as { subagentAgentConfigs?: unknown[] }).subagentAgentConfigs = [a];
    expect(anyAgentReplaysReasoningContent([a])).toBe(true);

    const x = plainAgent('x');
    const y = plainAgent('y');
    (x as { subagentAgentConfigs?: unknown[] }).subagentAgentConfigs = [y];
    (y as { subagentAgentConfigs?: unknown[] }).subagentAgentConfigs = [x];
    expect(anyAgentReplaysReasoningContent([x])).toBe(false);
  });
});

describe('collectCodeSessionToolNames', () => {
  const agent = (id: string, extra = {}) =>
    ({ id, provider: Providers.OPENAI, ...extra }) as unknown as Parameters<
      typeof collectCodeSessionToolNames
    >[0][number];
  const authoring = new Set(['create_file', 'edit_file']);

  it('declares the file-authoring tools of agents with code execution, subagents included', () => {
    const child = agent('child', { codeEnvAvailable: true, fileAuthoringToolNames: authoring });
    const root = agent('root', { subagentAgentConfigs: [child] });
    expect(collectCodeSessionToolNames([root]).sort()).toEqual(['create_file', 'edit_file']);
  });

  it('leaves skill-only authoring out of the shared code session', () => {
    // Without code execution these tools only write skills/{name}/... files.
    expect(
      collectCodeSessionToolNames([agent('a', { fileAuthoringToolNames: authoring })]),
    ).toEqual([]);
    expect(collectCodeSessionToolNames([agent('b', { codeEnvAvailable: true })])).toEqual([]);
  });

  it('passes the declared tools to the run so their sandbox writes join the code session', async () => {
    const create = jest.spyOn(Run, 'create');
    const savedAgent = (extra: Record<string, unknown>) =>
      ({
        id: 'agent-code',
        name: 'Synthetic code agent',
        provider: Providers.OPENAI,
        model: 'gpt-5.1',
        model_parameters: { model: 'gpt-5.1', apiKey: 'synthetic-test-key' },
        tools: [],
        summarization: { enabled: false },
        ...extra,
      }) as unknown as Parameters<typeof createRun>[0]['agents'][number];

    await createRun({
      runId: 'code-session-run',
      signal: new AbortController().signal,
      agents: [savedAgent({ codeEnvAvailable: true, fileAuthoringToolNames: authoring })],
    });
    await createRun({
      runId: 'no-code-run',
      signal: new AbortController().signal,
      agents: [savedAgent({ fileAuthoringToolNames: authoring })],
    });

    expect(create.mock.calls[0][0]).toMatchObject({
      codeSessionToolNames: expect.arrayContaining(['create_file', 'edit_file']),
    });
    expect(create.mock.calls[1][0]).not.toHaveProperty('codeSessionToolNames');
    create.mockRestore();
  });
});
