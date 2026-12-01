import { z } from 'zod';
import { Run, Providers, GraphEvents } from '@librechat/agents';
import { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { GenericTool, LCTool } from '@librechat/agents';
import {
  GuardrailError,
  withGuardrailScreeningOff,
  registerGuardedToolHandler,
} from '~/guardrails';
import { createRun } from './run';

describe('guarded agent startup', () => {
  const originalEnv = process.env;
  // initializeAgent returns native JSON provider definitions in this runtime tools list.
  const nativeSearch = JSON.parse('[{"type":"web_search"}]') as GenericTool[];
  const savedAgent = () => ({
    id: 'agent-native-search',
    name: 'Synthetic search agent',
    description: null,
    created_at: 0,
    avatar: null,
    provider: Providers.OPENAI,
    model: 'gpt-5.1',
    model_parameters: {
      model: 'gpt-5.1',
      apiKey: 'synthetic-test-key',
      useResponsesApi: true,
      temperature: null,
      maxContextTokens: null,
      max_context_tokens: null,
      max_output_tokens: null,
      top_p: null,
      frequency_penalty: null,
      presence_penalty: null,
    },
    tools: nativeSearch,
    summarization: { enabled: false },
  });
  const localTool = () =>
    new DynamicStructuredTool({
      name: 'qa_echo',
      description: 'Echo synthetic text',
      schema: z.object({ text: z.string() }),
      func: async ({ text }) => text,
    });

  beforeEach(() => {
    process.env = { ...originalEnv, GUARDRAILS_ENABLED: 'true' };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('starts a saved agent with only provider-native Web Search', async () => {
    const create = jest.spyOn(Run, 'create');

    await createRun({
      runId: 'native-search-startup',
      signal: new AbortController().signal,
      agents: [savedAgent()],
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        hooks: expect.anything(),
        eagerEventToolExecution: { enabled: false },
        graphConfig: expect.objectContaining({
          agents: [
            expect.objectContaining({
              tools: nativeSearch,
              clientOptions: expect.objectContaining({
                maxRetries: 0,
                configuration: expect.objectContaining({ fetch: expect.any(Function) }),
              }),
            }),
          ],
        }),
      }),
    );
  });

  it.each(['local tool', 'mixed tools', 'runnable claiming native search'])(
    'still refuses %s without guarded local execution',
    async (scenario) => {
      const tool = localTool();
      const tools =
        scenario === 'mixed tools'
          ? [...nativeSearch, tool]
          : [scenario === 'local tool' ? tool : Object.assign(tool, { type: 'web_search' })];

      await expect(
        createRun({
          runId: 'unguarded-local-tool',
          signal: new AbortController().signal,
          agents: [{ ...savedAgent(), tools }],
        }),
      ).rejects.toBeInstanceOf(GuardrailError);
    },
  );

  it.each(['code_interpreter', 'file_search', 'computer_use_preview'])(
    'does not treat native %s as Web Search',
    async (type) => {
      const tools = JSON.parse(JSON.stringify([{ type }])) as GenericTool[];
      await expect(
        createRun({
          runId: 'unsupported-native-tool',
          signal: new AbortController().signal,
          agents: [{ ...savedAgent(), tools }],
        }),
      ).rejects.toBeInstanceOf(GuardrailError);
    },
  );

  it('still requires a guarded handler for event-driven tools beside native Web Search', async () => {
    const agent = {
      ...savedAgent(),
      toolDefinitions: [
        {
          name: 'qa_echo',
          description: 'Echo synthetic text',
          parameters: { type: 'object', properties: { text: { type: 'string' } } },
        } satisfies LCTool,
      ],
    };
    const options = {
      runId: 'mixed-native-and-local-tools',
      signal: new AbortController().signal,
      agents: [agent],
    };
    await expect(createRun(options)).rejects.toBeInstanceOf(GuardrailError);
    await expect(
      createRun({
        ...options,
        customHandlers: {
          [GraphEvents.ON_TOOL_EXECUTE]: registerGuardedToolHandler({
            handle: async () => undefined,
          }),
        },
      }),
    ).resolves.toBeInstanceOf(Run);
  });

  it('still refuses an unsupported model adapter', async () => {
    await expect(
      createRun({
        runId: 'unsupported-provider',
        signal: new AbortController().signal,
        agents: [{ ...savedAgent(), provider: Providers.ANTHROPIC }],
      }),
    ).rejects.toBeInstanceOf(GuardrailError);
  });

  describe('with screening off for the request classification', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it.each(['unclassified', 'protected_b'] as const)(
      'keeps deployment-wide controls for %s: no prompt tracing, no eager tools, buffered transport',
      async (classification) => {
        const create = jest.spyOn(Run, 'create');

        await withGuardrailScreeningOff(classification, () =>
          createRun({
            runId: `screening-off-${classification}`,
            signal: new AbortController().signal,
            agents: [savedAgent()],
            tenantId: 'tenant-1',
          }),
        );

        const config = create.mock.calls[0][0] as unknown as Record<string, unknown>;
        // Langfuse would otherwise receive prompts: it stays off in a guarded deployment.
        expect(config.langfuse).toBeUndefined();
        expect(config.eagerEventToolExecution).toEqual({ enabled: false });
        // No subagent screening hook: nothing is screened for this request.
        expect(config.hooks).toBeUndefined();
        expect(config.graphConfig).toEqual(
          expect.objectContaining({
            agents: [
              expect.objectContaining({
                clientOptions: expect.objectContaining({
                  maxRetries: 0,
                  configuration: expect.objectContaining({ fetch: expect.any(Function) }),
                }),
              }),
            ],
          }),
        );
      },
    );

    it('does not open providers outside the buffered allowlist', async () => {
      await expect(
        withGuardrailScreeningOff('unclassified', () =>
          createRun({
            runId: 'screening-off-unsupported-provider',
            signal: new AbortController().signal,
            agents: [{ ...savedAgent(), provider: Providers.ANTHROPIC }],
          }),
        ),
      ).rejects.toBeInstanceOf(GuardrailError);
    });

    it('enables prompt tracing only when the deployment runs no guardrails', async () => {
      process.env = { ...originalEnv, GUARDRAILS_ENABLED: 'false' };
      const create = jest.spyOn(Run, 'create');

      await createRun({
        runId: 'deployment-off',
        signal: new AbortController().signal,
        agents: [savedAgent()],
      });

      const config = create.mock.calls[0][0] as unknown as Record<string, unknown>;
      expect(config.langfuse).toEqual({ deterministicTraceId: true });
    });
  });
});
