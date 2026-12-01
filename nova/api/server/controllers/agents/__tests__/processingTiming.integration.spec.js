const { z } = require('zod');
const { tool } = require('@langchain/core/tools');
const { HumanMessage } = require('@langchain/core/messages');
const { Run, Providers, FakeChatModel } = require('@librechat/agents');
const {
  measureProcessingSpan,
  runWithProcessingTiming,
  createProcessingTimingCallbacks,
  createProcessingTimingCollector,
} = require('@librechat/api');

const addTool = tool(async ({ a, b }) => String(a + b), {
  name: 'add',
  description: 'Add two numbers',
  schema: z.object({ a: z.number(), b: z.number() }),
});

/**
 * Fakes only the provider boundary: reports provider-style LangSmith params, as real chat models
 * do, and performs a measured check where the guarded transport would call the guardrail service.
 */
class ProviderFakeModel extends FakeChatModel {
  getLsParams(options) {
    return { ...super.getLsParams(options), ls_model_name: 'gpt-4o-mini' };
  }

  async *_streamResponseChunks(messages, options, runManager) {
    await measureProcessingSpan({ category: 'guardrail', stage: 'output' }, () => undefined);
    yield* super._streamResponseChunks(messages, options, runManager);
  }
}

/**
 * Drives the real @librechat/agents graph and LangChain callback manager with only the
 * provider boundary faked, using the same `config.callbacks` wiring as AgentClient.chatCompletion.
 */
async function runToolLoop(collector) {
  const run = await Run.create({
    runId: 'processing-timing-run',
    graphConfig: {
      type: 'standard',
      llmConfig: { provider: Providers.OPENAI, model: 'gpt-4o-mini', streaming: true },
      instructions: 'You are a helpful assistant.',
      tools: [addTool],
    },
    returnContent: true,
    customHandlers: {},
    tokenCounter: () => 1,
    indexTokenCountMap: {},
  });
  run.Graph.overrideModel = new ProviderFakeModel({
    responses: ['Let me calculate that.', 'The answer is 4.'],
    toolCalls: [{ name: 'add', args: { a: 2, b: 2 }, id: 'tc_1', type: 'tool_call' }],
  });

  const config = {
    configurable: { thread_id: 'processing-timing-thread', user_id: 'user-1' },
    streamMode: 'values',
    version: 'v2',
  };
  const callbacks = createProcessingTimingCallbacks(collector);
  if (callbacks.length > 0) {
    config.callbacks = callbacks;
  }
  const stream = () => run.processStream({ messages: [new HumanMessage('What is 2+2?')] }, config);
  // The chat route's middleware opens this scope before the controller starts the run.
  await (collector ? runWithProcessingTiming(collector, stream) : stream());
}

describe('processing timing through the real agents pipeline', () => {
  jest.setTimeout(30000);

  it('itemizes each model and graph tool call from the run config callbacks', async () => {
    const collector = createProcessingTimingCollector();
    await runToolLoop(collector);
    const timing = collector.finalize({ status: 'completed' });

    expect(timing.complete).toBe(true);
    expect(timing.droppedSpans).toBe(0);
    const calls = timing.spans.map(({ category, stage, label, outcome }) => ({
      category,
      ...(stage && { stage }),
      ...(label && { label }),
      outcome,
    }));
    // Spans are ordered by start; a guarded check begins during its model call.
    expect(calls).toEqual([
      { category: 'model', label: 'gpt-4o-mini', outcome: 'success' },
      { category: 'guardrail', stage: 'output', outcome: 'success' },
      { category: 'tool', label: 'add', outcome: 'success' },
      { category: 'model', label: 'gpt-4o-mini', outcome: 'success' },
      { category: 'guardrail', stage: 'output', outcome: 'success' },
    ]);
    for (const span of timing.spans) {
      expect(span.startMs + span.durationMs).toBeLessThanOrEqual(timing.totalMs);
    }
    const [firstModel, firstCheck] = timing.spans;
    expect(firstCheck.startMs).toBeGreaterThanOrEqual(firstModel.startMs);
    // Start and duration are rounded separately, so allow one millisecond of rounding.
    expect(firstCheck.startMs + firstCheck.durationMs).toBeLessThanOrEqual(
      firstModel.startMs + firstModel.durationMs + 1,
    );
    // Model spans come from LangChain callbacks, which do not open a timing parent scope for the
    // provider call, so checks inside a model call are overlap-only, never nested under it.
    for (const span of timing.spans) {
      expect(span.parentId).toBeUndefined();
    }
  });

  it('runs unchanged without a collector', async () => {
    await expect(runToolLoop(undefined)).resolves.toBeUndefined();
  });
});
