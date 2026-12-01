import { createAgentChatCompletion } from './service';
import type { ChatCompletionDependencies } from './service';
import { isGuardedToolHandler, withGuardrailContext } from '~/guardrails';

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    debug: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  },
}));

type CreateRunArgs = { user?: Record<string, unknown> };
type ProcessStreamConfig = { configurable?: Record<string, unknown> };

function createMockReq(user?: Record<string, unknown>) {
  return {
    body: {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
    },
    user,
    on: jest.fn(),
  } as unknown as Parameters<typeof createAgentChatCompletion>[0];
}

function createMockRes() {
  const res: Record<string, unknown> = {
    setHeader: jest.fn(),
    flushHeaders: jest.fn(),
    write: jest.fn(),
    end: jest.fn(),
    headersSent: false,
  };
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res as unknown as Parameters<typeof createAgentChatCompletion>[1];
}

describe('createAgentChatCompletion - MCP permission user propagation', () => {
  let createRun: jest.Mock;
  let processStream: jest.Mock;
  let deps: ChatCompletionDependencies;

  beforeEach(() => {
    processStream = jest.fn().mockResolvedValue(undefined);
    createRun = jest.fn().mockResolvedValue({ processStream, getHaltReason: () => undefined });

    deps = {
      getAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
      }),
      initializeAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
        attachments: [],
        toolContextMap: {},
        maxContextTokens: 1000,
        model_parameters: {},
      }),
      createRun: createRun as unknown as ChatCompletionDependencies['createRun'],
    };
  });

  it('forwards the role-bearing safe user to createRun and configurable.user', async () => {
    const req = createMockReq({
      id: 'user-123',
      role: 'ADMIN',
      email: 'admin@example.com',
      password: 'secret',
    });

    await createAgentChatCompletion(req, createMockRes(), deps);

    expect(createRun).toHaveBeenCalledTimes(1);
    const runArgs = createRun.mock.calls[0][0] as CreateRunArgs;
    expect(runArgs.user).toMatchObject({ id: 'user-123', role: 'ADMIN' });
    // createSafeUser must strip sensitive fields.
    expect(runArgs.user).not.toHaveProperty('password');

    expect(processStream).toHaveBeenCalledTimes(1);
    const streamConfig = processStream.mock.calls[0][1] as ProcessStreamConfig;
    expect(streamConfig.configurable?.user).toMatchObject({ id: 'user-123', role: 'ADMIN' });
    expect(streamConfig.configurable?.user_id).toBe('user-123');
  });

  it('falls back to a bare id when no authenticated user is attached', async () => {
    const req = createMockReq(undefined);

    await createAgentChatCompletion(req, createMockRes(), deps);

    expect(createRun).toHaveBeenCalledTimes(1);
    const runArgs = createRun.mock.calls[0][0] as CreateRunArgs;
    expect(runArgs.user).toEqual({ id: 'api-user' });

    const streamConfig = processStream.mock.calls[0][1] as ProcessStreamConfig;
    // No role present → the runtime MCP check fails closed.
    expect(streamConfig.configurable?.user).toEqual({ id: 'api-user' });
    expect(streamConfig.configurable?.user).not.toHaveProperty('role');
  });

  it.each([false, true])('executes guarded tools when disableStreaming is %s', async (disabled) => {
    const previous = process.env.GUARDRAILS_ENABLED;
    const previousToken = process.env.GUARDRAILS_SERVICE_TOKEN;
    process.env.GUARDRAILS_ENABLED = 'true';
    process.env.GUARDRAILS_LEDGER_SECRET = 'fake-service-ledger-secret-0123456789';
    process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
    const invoke = jest.fn().mockResolvedValue('synthetic tool result');
    const loadTools = jest.fn().mockResolvedValue({
      loadedTools: [{ name: 'synthetic_tool', invoke }],
    });
    deps.toolExecuteOptions = { loadTools };
    deps.initializeAgent = jest.fn().mockResolvedValue({
      id: 'agent_test',
      provider: 'openai',
      tools: [],
      attachments: [],
      toolContextMap: {},
      maxContextTokens: 1000,
      model_parameters: { disableStreaming: disabled },
    });
    const req = createMockReq({ id: 'actor' });
    req.body.stream = disabled;
    const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({
        decision: 'allow',
        findings: [],
        policy_version: 'nova-v1',
        model: 'qwen3guard_gen_0_6b',
        incident_id: null,
        message_key: null,
      }),
    );
    const res = createMockRes();
    try {
      createRun.mockImplementation(async ({ customHandlers }) => {
        const handler = customHandlers.on_tool_execute;
        expect(isGuardedToolHandler(handler)).toBe(true);
        return {
          getHaltReason: () => undefined,
          processStream: async () => {
            await new Promise((resolve, reject) => {
              handler.handle('on_tool_execute', {
                toolCalls: [{ id: 'call-1', name: 'synthetic_tool', args: { query: 'hi' } }],
                agentId: 'agent_test',
                configurable: {},
                metadata: {},
                resolve,
                reject,
              });
            });
          },
        };
      });
      await withGuardrailContext(
        {
          actor_id: 'actor',
          tenant_id: 'tenant',
          conversation_id: 'conversation',
          correlation_id: 'correlation',
          classification: 'unclassified',
          language: 'en',
          source_ip: '',
          forwarded_ip: '',
          content_safety_thresholds: {
            hate: 'medium',
            sexual: 'medium',
            violence: 'medium',
            self_harm: 'medium',
          } as const,
        },
        () => createAgentChatCompletion(req, res, deps),
      );
      expect(invoke).toHaveBeenCalledTimes(1);
      // Only the result: model-requested arguments were screened in the provider response.
      expect(detector).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(detector.mock.calls[0][1]?.body))).toMatchObject({
        stage: 'tool_output',
      });
      expect(res.status).not.toHaveBeenCalledWith(500);
    } finally {
      detector.mockRestore();
      if (previousToken == null) {
        delete process.env.GUARDRAILS_SERVICE_TOKEN;
      } else {
        process.env.GUARDRAILS_SERVICE_TOKEN = previousToken;
      }
      if (previous == null) {
        delete process.env.GUARDRAILS_ENABLED;
      } else {
        process.env.GUARDRAILS_ENABLED = previous;
      }
    }
  });

  it('returns a guardrail error rather than success after a halted run', async () => {
    const previous = process.env.GUARDRAILS_ENABLED;
    process.env.GUARDRAILS_ENABLED = 'true';
    process.env.GUARDRAILS_LEDGER_SECRET = 'fake-service-ledger-secret-0123456789';
    createRun.mockResolvedValue({ processStream, getHaltReason: () => 'guardrail_harm' });
    const res = createMockRes();
    try {
      await createAgentChatCompletion(createMockReq(), res, deps);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        error: expect.objectContaining({ message: 'guardrail_harm' }),
      });
    } finally {
      if (previous == null) {
        delete process.env.GUARDRAILS_ENABLED;
      } else {
        process.env.GUARDRAILS_ENABLED = previous;
      }
    }
  });
});
