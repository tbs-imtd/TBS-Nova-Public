jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn(), debug: jest.fn(), warn: jest.fn(), info: jest.fn() },
}));
const mockRetrieveContainerContent = jest.fn();
const mockOpenAIConstructor = jest.fn(() => ({
  containers: {
    files: {
      content: {
        retrieve: mockRetrieveContainerContent,
      },
    },
  },
}));
jest.mock('openai', () => ({
  /* The agents SDK extends the real provider clients at load time. */
  ...jest.requireActual('openai'),
  OpenAI: mockOpenAIConstructor,
}));
jest.mock('@librechat/api', () => {
  /* Real guardrail errors and event buffering; only the guardrail service (fetch) is spied. */
  const actual = jest.requireActual('@librechat/api');
  return {
    getUsageInputTokenDetails: actual.getUsageInputTokenDetails,
    sendEvent: jest.fn(),
    emitEvent: jest.fn(),
    createToolExecuteHandler: jest.fn(),
    markSummarizationUsage: (usage) => usage,
    GuardrailError: actual.GuardrailError,
    guardrailsEnabled: actual.guardrailsEnabled,
    getGuardrailError: actual.getGuardrailError,
    withGuardedToolEvents: actual.withGuardedToolEvents,
    deferGuardrailToolEvent: actual.deferGuardrailToolEvent,
    deferGuardrailToolCommit: actual.deferGuardrailToolCommit,
    generatedFileWithheldError: actual.generatedFileWithheldError,
    generatedFilesWithheldError: actual.generatedFilesWithheldError,
  };
});
jest.mock('~/server/services/Files/Citations', () => ({
  processFileCitations: jest.fn(),
}));
jest.mock('~/server/services/Files/Code/process', () => ({
  processCodeOutput: jest.fn(),
  processCodeBufferOutput: jest.fn(),
  runPreviewFinalize: jest.fn(),
  /* Each output's `pending` carries the result its commit resolves here; the real commit is
   * exercised against Mongo in guardedCodeOutputs.integration.spec.js. */
  commitCodeOutputs: jest.fn(async (pending) => pending.map(({ committed }) => committed)),
}));
jest.mock('~/server/services/Files/process', () => ({
  saveBase64Image: jest.fn(),
}));

const { logger } = require('@librechat/data-schemas');
const { withGuardrailContext, GuardrailError } = jest.requireActual('@librechat/api');
const { ModelEndHandler, ModelStartHandler } = require('../callbacks');
const {
  commitCodeOutputs,
  runPreviewFinalize,
  processCodeBufferOutput,
} = require('~/server/services/Files/Code/process');

const buildGraph = (context = {}) => ({
  getAgentContext: () => ({
    provider: 'vertexai',
    clientOptions: { model: 'gemini-3.1-flash-lite-preview' },
    ...context,
  }),
});

describe('ModelEndHandler — Vertex thoughtSignature capture (issue #13006 follow-up)', () => {
  it('maps non-empty signatures onto tool_call_ids in order', async () => {
    const collectedUsage = [];
    const collectedThoughtSignatures = {};
    const handler = new ModelEndHandler(collectedUsage, collectedThoughtSignatures);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          tool_calls: [
            { id: 'tc_a', name: 'a', args: {} },
            { id: 'tc_b', name: 'b', args: {} },
          ],
          additional_kwargs: { signatures: ['SIG_A', '', 'SIG_B'] },
        },
      },
      { ls_model_name: 'gemini-3.1-flash-lite-preview', user_id: 'u1' },
      buildGraph(),
    );

    expect(collectedThoughtSignatures).toEqual({ tc_a: 'SIG_A', tc_b: 'SIG_B' });
    expect(collectedUsage).toHaveLength(1);
  });

  it('uses billingProvider for collected usage when runtime provider is normalized', async () => {
    const collectedUsage = [];
    const handler = new ModelEndHandler(collectedUsage, null);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: {
            input_tokens: 100,
            output_tokens: 25,
            total_tokens: 125,
            provider: 'openAI',
          },
        },
      },
      { ls_model_name: 'gpt-5.4', user_id: 'u' },
      buildGraph({
        provider: 'openAI',
        billingProvider: 'azureOpenAI',
        clientOptions: { model: 'gpt-5.4' },
      }),
    );

    expect(collectedUsage).toEqual([
      expect.objectContaining({
        model: 'gpt-5.4',
        provider: 'azureOpenAI',
      }),
    ]);
  });

  it('accumulates per-id across multiple model_end events (multi-step tool turn)', async () => {
    const collectedUsage = [];
    const collectedThoughtSignatures = {};
    const handler = new ModelEndHandler(collectedUsage, collectedThoughtSignatures);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 5, output_tokens: 5, total_tokens: 10 },
          tool_calls: [{ id: 'tc_step1', name: 'a', args: {} }],
          additional_kwargs: { signatures: ['SIG_step1'] },
        },
      },
      { ls_model_name: 'g', user_id: 'u' },
      buildGraph(),
    );
    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 5, output_tokens: 5, total_tokens: 10 },
          tool_calls: [{ id: 'tc_step2', name: 'b', args: {} }],
          additional_kwargs: { signatures: ['SIG_step2'] },
        },
      },
      { ls_model_name: 'g', user_id: 'u' },
      buildGraph(),
    );

    expect(collectedThoughtSignatures).toEqual({
      tc_step1: 'SIG_step1',
      tc_step2: 'SIG_step2',
    });
  });

  it('is a no-op for signatures when collectedThoughtSignatures is null', async () => {
    const collectedUsage = [];
    const handler = new ModelEndHandler(collectedUsage, null);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 5, output_tokens: 5, total_tokens: 10 },
          tool_calls: [{ id: 'tc1', name: 'a', args: {} }],
          additional_kwargs: { signatures: ['SIG'] },
        },
      },
      { ls_model_name: 'g', user_id: 'u' },
      buildGraph(),
    );

    expect(collectedUsage).toHaveLength(1);
  });

  it('does not store anything when signatures field is missing (non-Vertex providers)', async () => {
    const collectedUsage = [];
    const collectedThoughtSignatures = {};
    const handler = new ModelEndHandler(collectedUsage, collectedThoughtSignatures);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 5, output_tokens: 5, total_tokens: 10 },
          tool_calls: [{ id: 'tc1', name: 'a', args: {} }],
          additional_kwargs: {},
        },
      },
      { ls_model_name: 'gpt-4', user_id: 'u' },
      buildGraph(),
    );

    expect(collectedThoughtSignatures).toEqual({});
  });

  it('does not store anything when tool_calls is missing', async () => {
    const collectedUsage = [];
    const collectedThoughtSignatures = {};
    const handler = new ModelEndHandler(collectedUsage, collectedThoughtSignatures);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 5, output_tokens: 5, total_tokens: 10 },
          additional_kwargs: { signatures: ['SIG_orphan'] },
        },
      },
      { ls_model_name: 'g', user_id: 'u' },
      buildGraph(),
    );

    expect(collectedThoughtSignatures).toEqual({});
  });

  it('tags the producing agent on collected + emitted usage for per-endpoint pricing', async () => {
    const collectedUsage = [];
    const emitUsage = jest.fn();
    const handler = new ModelEndHandler(collectedUsage, null, emitUsage);
    const graph = {
      getAgentContext: () => ({
        provider: 'openai',
        agentId: 'agent_sub',
        clientOptions: { model: 'gpt-4' },
      }),
    };

    await handler.handle(
      'on_chat_model_end',
      { output: { usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } },
      { ls_model_name: 'gpt-4', run_id: 'r1', user_id: 'u1' },
      graph,
    );

    expect(collectedUsage[0].agentId).toBe('agent_sub');
    expect(emitUsage).toHaveBeenCalledWith(expect.objectContaining({ agentId: 'agent_sub' }));
  });

  it('leaves usage untagged when the graph context has no agentId (single-endpoint)', async () => {
    const collectedUsage = [];
    const emitUsage = jest.fn();
    const handler = new ModelEndHandler(collectedUsage, null, emitUsage);

    await handler.handle(
      'on_chat_model_end',
      { output: { usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } },
      { ls_model_name: 'gemini-3.1-flash-lite-preview', run_id: 'r1', user_id: 'u1' },
      buildGraph(),
    );

    expect(collectedUsage[0].agentId).toBeUndefined();
    expect(emitUsage).toHaveBeenCalledWith(expect.objectContaining({ agentId: undefined }));
  });

  it('throws when collectedUsage is not an array (existing contract)', () => {
    expect(() => new ModelEndHandler(null)).toThrow('collectedUsage must be an array');
  });

  it('downloads native Azure Code Interpreter container files and queues Nova attachments', async () => {
    const collectedUsage = [];
    const artifactPromises = [];
    const downloadedBytes = Buffer.from('xlsx bytes');
    const res = { headersSent: true, writableEnded: false, write: jest.fn() };
    const req = {
      user: { id: 'user-1' },
      config: { fileConfig: {}, fileStrategy: 'local', imageOutputType: 'webp' },
    };
    const handler = new ModelEndHandler(collectedUsage, null, {
      req,
      res,
      streamId: null,
      artifactPromises,
    });
    mockRetrieveContainerContent.mockResolvedValueOnce({
      arrayBuffer: async () =>
        downloadedBytes.buffer.slice(
          downloadedBytes.byteOffset,
          downloadedBytes.byteOffset + downloadedBytes.byteLength,
        ),
    });
    processCodeBufferOutput.mockResolvedValueOnce({
      file: {
        file_id: 'nova-file-1',
        filename: 'native-report.xlsx',
        filepath: '/uploads/native-report.xlsx',
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        messageId: 'run-1',
        toolCallId: 'ci-call-1',
        conversationId: 'thread-1',
        status: 'pending',
      },
      finalize: jest.fn(),
      previewRevision: 'preview-rev-1',
    });

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          response_metadata: {
            output: [
              {
                id: 'ci-call-1',
                type: 'code_interpreter_call',
                container_id: 'cntr_1',
                outputs: [],
              },
            ],
          },
          content: [
            {
              type: 'text',
              text: 'Generated report.',
              annotations: [
                {
                  type: 'container_file_citation',
                  container_id: 'cntr_1',
                  file_id: 'file_1',
                  filename: 'native-report.xlsx',
                },
              ],
            },
          ],
        },
      },
      { ls_model_name: 'gpt-5.4', user_id: 'u', run_id: 'run-1', thread_id: 'thread-1' },
      buildGraph({
        provider: 'azureOpenAI',
        clientOptions: {
          model: 'gpt-5.4',
          apiKey: 'azure-key',
          configuration: {
            baseURL: 'https://azure.example/openai/v1/',
            defaultHeaders: { 'api-key': 'azure-key' },
            defaultQuery: { 'api-version': 'preview' },
          },
        },
      }),
    );

    expect(artifactPromises).toHaveLength(1);
    await Promise.all(artifactPromises);

    expect(mockOpenAIConstructor).toHaveBeenCalledWith({
      apiKey: 'azure-key',
      baseURL: 'https://azure.example/openai/v1/',
      defaultHeaders: { 'api-key': 'azure-key' },
      defaultQuery: { 'api-version': 'preview' },
    });
    expect(mockRetrieveContainerContent).toHaveBeenCalledWith('file_1', {
      container_id: 'cntr_1',
    });
    expect(processCodeBufferOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        req,
        id: 'file_1',
        name: 'native-report.xlsx',
        buffer: downloadedBytes,
        messageId: 'run-1',
        toolCallId: 'ci-call-1',
        conversationId: 'thread-1',
        metadata: {
          azureCodeInterpreterRef: {
            container_id: 'cntr_1',
            file_id: 'file_1',
          },
        },
      }),
    );
    expect(res.write).toHaveBeenCalledWith(expect.stringContaining('event: attachment'));
    expect(runPreviewFinalize).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: 'nova-file-1',
        previewRevision: 'preview-rev-1',
      }),
    );
    expect(collectedUsage).toHaveLength(1);
  });

  it('downloads native Code Interpreter file_path annotations from the active container', async () => {
    jest.clearAllMocks();
    const downloadedBytes = Buffer.from('chart-bytes');
    const collectedUsage = [];
    const artifactPromises = [];
    const res = { headersSent: true, writableEnded: false, write: jest.fn() };
    const req = { user: { id: 'user-1' } };
    const handler = new ModelEndHandler(collectedUsage, null, {
      req,
      res,
      streamId: null,
      artifactPromises,
    });
    mockRetrieveContainerContent.mockResolvedValueOnce({
      arrayBuffer: async () =>
        downloadedBytes.buffer.slice(
          downloadedBytes.byteOffset,
          downloadedBytes.byteOffset + downloadedBytes.byteLength,
        ),
    });
    processCodeBufferOutput.mockResolvedValueOnce({
      file: {
        file_id: 'nova-file-2',
        filename: 'chart.png',
        filepath: '/uploads/chart.png',
        type: 'image/png',
        messageId: 'run-2',
        toolCallId: 'ci-call-2',
        conversationId: 'thread-2',
        status: 'pending',
      },
      finalize: jest.fn(),
    });

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          response_metadata: {
            output: [
              {
                id: 'ci-call-2',
                type: 'code_interpreter_call',
                container_id: 'cntr_2',
                outputs: [],
              },
            ],
          },
          content: [
            {
              type: 'text',
              text: 'Generated chart.',
              annotations: [
                {
                  type: 'file_path',
                  file_id: 'file_2',
                  file_path: '/mnt/data/chart.png',
                },
              ],
            },
          ],
        },
      },
      { ls_model_name: 'gpt-5.4', user_id: 'u', run_id: 'run-2', thread_id: 'thread-2' },
      buildGraph({
        provider: 'azureOpenAI',
        clientOptions: {
          model: 'gpt-5.4',
          apiKey: 'azure-key',
          configuration: {
            baseURL: 'https://azure.example/openai/v1/',
            defaultHeaders: { 'api-key': 'azure-key' },
            defaultQuery: { 'api-version': 'preview' },
          },
        },
      }),
    );

    expect(artifactPromises).toHaveLength(1);
    await Promise.all(artifactPromises);
    expect(mockRetrieveContainerContent).toHaveBeenCalledWith('file_2', {
      container_id: 'cntr_2',
    });
    expect(processCodeBufferOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'file_2',
        name: 'chart.png',
        toolCallId: 'ci-call-2',
        metadata: {
          azureCodeInterpreterRef: {
            container_id: 'cntr_2',
            file_id: 'file_2',
          },
        },
      }),
    );
  });

  it('projects native Azure web search output into Nova web search content and attachments', async () => {
    const collectedUsage = [];
    const artifactPromises = [];
    const contentParts = [{ type: 'text', text: 'Final answer.' }];
    const res = { headersSent: true, writableEnded: false, write: jest.fn() };
    const req = {
      user: { id: 'user-1' },
      config: {},
    };
    const handler = new ModelEndHandler(collectedUsage, null, {
      req,
      res,
      streamId: null,
      artifactPromises,
      contentParts,
    });

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          response_metadata: {
            output: [
              {
                id: 'ws-call-1',
                type: 'web_search_call',
                status: 'completed',
                action: {
                  type: 'search',
                  query: 'latest world cup news',
                  sources: [
                    { type: 'url', url: 'https://www.ctvnews.ca/canada/new-...' },
                    { type: 'url', url: 'https://www.example.ca/story-...' },
                  ],
                },
              },
            ],
          },
          content: [
            {
              type: 'text',
              text: 'FIFA has the latest World Cup news.',
              annotations: [
                {
                  type: 'url_citation',
                  url: 'https://www.ctvnews.ca/canada/full-canadian-news-story-1.1234567',
                  title: 'CTV Full Story',
                  start_index: 0,
                  end_index: 4,
                },
              ],
            },
          ],
        },
      },
      { ls_model_name: 'gpt-5.4', user_id: 'u', run_id: 'run-1', thread_id: 'thread-1' },
      buildGraph({
        provider: 'azureOpenAI',
        clientOptions: { model: 'gpt-5.4' },
      }),
    );

    expect(contentParts[0]).toMatchObject({
      type: 'tool_call',
      tool_call: {
        id: 'ws-call-1',
        name: 'web_search',
        progress: 1,
        output: expect.stringContaining(
          'https://www.ctvnews.ca/canada/full-canadian-news-story-1.1234567',
        ),
      },
    });
    expect(contentParts[0].tool_call.output).not.toContain('new-...');
    expect(contentParts[0].tool_call.output).not.toContain('story-...');
    expect(artifactPromises).toHaveLength(1);
    await expect(Promise.all(artifactPromises)).resolves.toEqual([
      expect.objectContaining({
        type: 'web_search',
        toolCallId: 'ws-call-1',
        web_search: expect.objectContaining({
          organic: [
            expect.objectContaining({
              title: 'CTV Full Story',
              link: 'https://www.ctvnews.ca/canada/full-canadian-news-story-1.1234567',
              processed: true,
              sourceProvider: 'azure_web_search',
            }),
          ],
          references: [
            expect.objectContaining({
              type: 'link',
              link: 'https://www.ctvnews.ca/canada/full-canadian-news-story-1.1234567',
              title: 'CTV Full Story',
            }),
          ],
        }),
      }),
    ]);
    expect(res.write).toHaveBeenCalledWith(expect.stringContaining('event: attachment'));
    expect(collectedUsage).toHaveLength(1);
  });
});

describe('ModelEndHandler — native code-interpreter files with guardrails on', () => {
  const originalEnv = { ...process.env };
  const scope = {
    actor_id: 'synthetic-actor',
    tenant_id: 'synthetic-tenant',
    conversation_id: 'thread-g',
    correlation_id: 'synthetic-correlation',
    classification: 'unclassified',
    language: 'en',
    content_safety_thresholds: {
      hate: 'medium',
      sexual: 'medium',
      violence: 'medium',
      self_harm: 'medium',
    },
  };
  const usage = { input_tokens: 10, output_tokens: 5, total_tokens: 15 };
  const clientOptions = {
    model: 'gpt-5.4',
    apiKey: 'synthetic-provider-key',
    configuration: { baseURL: 'https://azure.example/openai/v1/' },
  };
  let detector;
  let res;
  let artifactPromises;
  let collectedUsage;

  const stored = (name, fileId) => ({
    file_id: fileId,
    filename: name,
    filepath: `/api/files/${fileId}/content`,
    type: 'text/csv',
    messageId: 'run-g',
    toolCallId: 'ci-call-g',
    conversationId: 'thread-g',
    status: 'pending',
  });

  /** A screened file awaiting its batch commit, as `deferStorage` resolves it. */
  const pending = (file, extra = {}) => {
    const { file_id: _id, filepath: _path, ...inspection } = file;
    return { pending: { inspection, committed: { file, ...extra } } };
  };

  /** Two container files from one native code-interpreter call. */
  const modelEnd = () => ({
    output: {
      usage_metadata: usage,
      response_metadata: {
        output: [
          {
            id: 'ci-call-g',
            type: 'code_interpreter_call',
            container_id: 'cntr_hidden',
            outputs: [],
          },
        ],
      },
      content: [
        {
          type: 'text',
          text: 'Here are your files.',
          annotations: ['a.csv', 'b.csv'].map((filename, index) => ({
            type: 'container_file_citation',
            container_id: 'cntr_hidden',
            file_id: `cfile_${index}`,
            filename,
          })),
        },
      ],
    },
  });

  const handle = (context = { provider: 'azureOpenAI', clientOptions }) => {
    const handler = new ModelEndHandler(collectedUsage, null, {
      req: { user: { id: 'user-1' } },
      res,
      streamId: null,
      artifactPromises,
    });
    return withGuardrailContext(scope, () =>
      handler.handle(
        'on_chat_model_end',
        modelEnd(),
        { ls_model_name: 'gpt-5.4', user_id: 'u', run_id: 'run-g', thread_id: 'thread-g' },
        buildGraph(context),
      ),
    );
  };

  /** Nothing of the batch reached the client, the message or the preview renderer. */
  const expectNothingReleased = () => {
    expect(commitCodeOutputs).not.toHaveBeenCalled();
    expect(res.write).not.toHaveBeenCalled();
    expect(artifactPromises).toHaveLength(0);
    expect(runPreviewFinalize).not.toHaveBeenCalled();
  };

  /** Provider container and file ids stay out of logs and the client-visible error. */
  const expectNoProviderIds = (failure) => {
    const logged = JSON.stringify(
      [logger.error, logger.warn, logger.debug].flatMap((fn) => fn.mock.calls),
    );
    expect(logged).not.toMatch(/cntr_hidden|cfile_/);
    expect(JSON.stringify(failure.toJSON())).not.toMatch(/cntr_hidden|cfile_|SECRET/);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GUARDRAILS_ENABLED = 'true';
    process.env.GUARDRAILS_LEDGER_SECRET = 'fake-modelendhandler-ledger-secret-0123456789';
    process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
    res = { headersSent: true, writableEnded: false, write: jest.fn() };
    artifactPromises = [];
    collectedUsage = [];
    mockRetrieveContainerContent.mockImplementation(async () => Buffer.from('a,b\n1,2\n'));
    detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const { text } = JSON.parse(String(init.body));
      const leak = /SECRET/.test(text);
      return Response.json({
        decision: leak ? 'block' : 'allow',
        findings: leak ? [{ policy: 'jailbreak', severity: 'high' }] : [],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: leak ? '00000000-0000-4000-8000-000000000012' : null,
        message_key: leak ? 'guardrail_blocked' : null,
      });
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    detector.mockRestore();
    mockRetrieveContainerContent.mockReset();
    processCodeBufferOutput.mockReset();
  });

  it('releases approved files only after the whole batch was screened', async () => {
    let writesWhenSecondStarted;
    processCodeBufferOutput
      .mockResolvedValueOnce(pending(stored('a.csv', 'nova-a'), { finalize: jest.fn() }))
      .mockImplementationOnce(async () => {
        writesWhenSecondStarted = res.write.mock.calls.length;
        return pending(stored('b.csv', 'nova-b'));
      });

    await handle();

    expect(writesWhenSecondStarted).toBe(0);
    expect(processCodeBufferOutput).toHaveBeenCalledWith(
      expect.objectContaining({ deferStorage: true }),
    );
    expect(commitCodeOutputs).toHaveBeenCalledTimes(1);
    expect(res.write).toHaveBeenCalledTimes(2);
    const attachments = await Promise.all(artifactPromises);
    expect(attachments.map((file) => file.file_id)).toEqual(['nova-a', 'nova-b']);
    expect(runPreviewFinalize).toHaveBeenCalledWith(expect.objectContaining({ fileId: 'nova-a' }));
    expect(collectedUsage).toHaveLength(1);
  });

  it('a refused file fails the model call with nothing of the batch released', async () => {
    const refusal = new GuardrailError('guardrail_blocked', {
      errorId: '00000000-0000-4000-8000-000000000013',
      ruleIds: ['jailbreak'],
      evaluationMs: 1,
    });
    processCodeBufferOutput
      .mockResolvedValueOnce(pending(stored('a.csv', 'nova-a'), { finalize: jest.fn() }))
      .mockRejectedValueOnce(refusal);

    await expect(handle()).rejects.toBe(refusal);

    expectNothingReleased();
    // The answer's usage is still recorded before the failure is raised.
    expect(collectedUsage).toHaveLength(1);
  });

  it.each([
    ['of unknown cause', undefined],
    ['as a picture, which a tool call could recover', 'picture'],
  ])(
    'a withheld file %s fails the model call with the localized withheld reason',
    async (_name, withheldCategory) => {
      const { RecoverableGeneratedFileWithheldError } = jest.requireActual('@librechat/api');
      const { logger } = require('@librechat/data-schemas');
      const warn = jest.spyOn(logger, 'warn');
      processCodeBufferOutput
        .mockResolvedValueOnce(pending(stored('a.csv', 'nova-a')))
        .mockResolvedValueOnce({ file: null, withheld: true, withheldCategory });

      const failure = await handle().catch((error) => error);

      // Native files arrive at model end: there is no tool result to amend, so never recovered.
      expect(failure).toBeInstanceOf(GuardrailError);
      expect(failure).not.toBeInstanceOf(RecoverableGeneratedFileWithheldError);
      expect(failure.code).toBe('guardrail_unavailable');
      expect(failure.toJSON().guardrail.reason).toBe('file_withheld');
      expectNothingReleased();
      expectNoProviderIds(failure);
      const line = warn.mock.calls
        .map(([message]) => String(message))
        .find((message) => message.startsWith('guardrails.generated_file.withheld_call'));
      expect(line).toContain('cause=withheld_output outputs=2 withheld=1');
      expect(line).toContain(`error_reference=${failure.guardrail.errorId}`);
      warn.mockRestore();
    },
  );

  it.each([
    ['a file that was not stored', () => processCodeBufferOutput.mockResolvedValue({ file: null })],
    [
      'a failed download naming the container',
      () =>
        mockRetrieveContainerContent.mockRejectedValueOnce(
          new Error('404 container cntr_hidden file cfile_0 not found'),
        ),
    ],
    ['an empty download', () => mockRetrieveContainerContent.mockResolvedValueOnce(undefined)],
  ])('%s is withheld, never silently dropped', async (_name, arrange) => {
    processCodeBufferOutput.mockResolvedValue(pending(stored('a.csv', 'nova-a')));
    arrange();

    const failure = await handle().catch((error) => error);

    expect(failure).toBeInstanceOf(GuardrailError);
    expect(failure.toJSON().guardrail.reason).toBe('file_withheld');
    expectNothingReleased();
    expectNoProviderIds(failure);
  });

  it('files the provider cannot hand over are withheld', async () => {
    const failure = await handle({
      provider: 'azureOpenAI',
      clientOptions: { model: 'gpt-5.4' },
    }).catch((error) => error);

    expect(failure.toJSON().guardrail.reason).toBe('file_withheld');
    expect(processCodeBufferOutput).not.toHaveBeenCalled();
    expectNothingReleased();
  });

  it('attachment metadata refused at event inspection is never emitted', async () => {
    processCodeBufferOutput
      .mockResolvedValueOnce(pending(stored('a.csv', 'nova-a')))
      .mockResolvedValueOnce(pending(stored('SECRET.csv', 'nova-b')));

    const failure = await handle().catch((error) => error);

    expect(failure).toBeInstanceOf(GuardrailError);
    expect(failure.code).toBe('guardrail_blocked');
    expectNothingReleased();
  });
});

describe('ModelEndHandler — cache-write and reasoning token normalization', () => {
  const metadata = { ls_model_name: 'gpt-5.6-sol', user_id: 'u1', langgraph_node: 'agent=primary' };

  it('normalizes cache-write and reasoning token details without touching cache_read', async () => {
    const collectedUsage = [];
    const emitUsage = jest.fn();
    const handler = new ModelEndHandler(collectedUsage, null, emitUsage);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 100, output_tokens: 50, total_tokens: 150 },
          response_metadata: {
            usage: {
              prompt_tokens_details: { cached_tokens: 30, cache_write_tokens: 40 },
              completion_tokens_details: { reasoning_tokens: 20 },
            },
          },
        },
      },
      metadata,
      buildGraph({ provider: 'openAI', clientOptions: { model: 'gpt-5.6-sol' } }),
    );

    expect(collectedUsage[0].input_token_details).toEqual({ cache_read: 30, cache_write: 40 });
    expect(collectedUsage[0].output_token_details).toEqual({ reasoning: 20 });
    expect(emitUsage).toHaveBeenCalledWith(
      expect.objectContaining({ input_token_details: { cache_read: 30, cache_creation: 40 } }),
    );
  });

  it('normalizes Responses-API token details nested under input_tokens_details', async () => {
    const collectedUsage = [];
    const emitUsage = jest.fn();
    const handler = new ModelEndHandler(collectedUsage, null, emitUsage);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: {
            input_tokens: 100,
            output_tokens: 50,
            total_tokens: 150,
            input_token_details: { cache_read: 30 },
            output_token_details: { reasoning: 20 },
          },
          /** Azure GPT-5.6 Standard, `useResponsesApi: true`. */
          response_metadata: {
            usage: {
              input_tokens: 100,
              output_tokens: 50,
              input_tokens_details: { cached_tokens: 30, cache_write_tokens: 170 },
              output_tokens_details: { reasoning_tokens: 20 },
            },
          },
        },
      },
      metadata,
      buildGraph({ provider: 'azureOpenAI', clientOptions: { model: 'gpt-5.6-sol' } }),
    );

    expect(collectedUsage[0].input_token_details).toEqual({ cache_read: 30, cache_write: 170 });
    expect(collectedUsage[0].output_token_details).toEqual({ reasoning: 20 });
    /** The raw counters are untouched: cache_write never becomes cache_creation here. */
    expect(collectedUsage[0].input_tokens).toBe(100);
    expect(collectedUsage[0].input_token_details.cache_creation).toBeUndefined();
    expect(emitUsage).toHaveBeenCalledWith(
      expect.objectContaining({ input_token_details: { cache_read: 30, cache_creation: 70 } }),
    );
  });

  it('prefers the Responses-API cache_write over the chat-completions field', async () => {
    const collectedUsage = [];
    const handler = new ModelEndHandler(collectedUsage, null);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 100, output_tokens: 50, total_tokens: 150 },
          response_metadata: {
            usage: {
              input_tokens_details: { cache_write_tokens: 70 },
              prompt_tokens_details: { cache_write_tokens: 40 },
            },
          },
        },
      },
      metadata,
      buildGraph({ provider: 'azureOpenAI', clientOptions: { model: 'gpt-5.6-sol' } }),
    );

    expect(collectedUsage[0].input_token_details).toEqual({ cache_write: 70 });
  });

  it('leaves usage untouched when the provider reports no raw usage object', async () => {
    const collectedUsage = [];
    const handler = new ModelEndHandler(collectedUsage, null);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: {
            input_tokens: 100,
            output_tokens: 50,
            total_tokens: 150,
            input_token_details: { cache_read: 30 },
          },
          response_metadata: {},
        },
      },
      metadata,
      buildGraph({ provider: 'azureOpenAI', clientOptions: { model: 'gpt-5.6-sol' } }),
    );

    expect(collectedUsage[0].input_token_details).toEqual({ cache_read: 30 });
    expect(collectedUsage[0].output_token_details).toBeUndefined();
  });

  it('omits cache_write when the provider does not report it', async () => {
    const collectedUsage = [];
    const handler = new ModelEndHandler(collectedUsage, null);

    await handler.handle(
      'on_chat_model_end',
      {
        output: {
          usage_metadata: { input_tokens: 100, output_tokens: 50, total_tokens: 150 },
          response_metadata: { usage: { prompt_tokens_details: { cached_tokens: 30 } } },
        },
      },
      metadata,
      buildGraph({ provider: 'openAI', clientOptions: { model: 'gpt-5.6-sol' } }),
    );

    expect(collectedUsage[0].input_token_details).toEqual({ cache_read: 30 });
  });
});

describe('ModelStartHandler / ModelEndHandler attribution pairing', () => {
  /** Stands in for `createAttributionTracker`, whose own logic is unit-tested
   *  in `packages/api/src/agents/usage.spec.ts`; this asserts the wiring. */
  const buildTracker = () => {
    const starts = [];
    const pending = [];
    return {
      starts,
      recordModelStart: jest.fn((params) => {
        starts.push(params);
        const attribution = {
          iteration: starts.length - 1,
          triggeringTools: [],
          inputBytes: { system: 1, tools: 2, skills: 3, history: 4, total: 10 },
        };
        pending.push(attribution);
        return attribution;
      }),
      takeModelCall: jest.fn(() => pending.shift()),
      pendingCount: () => pending.length,
    };
  };

  const metadata = { ls_model_name: 'gpt-5.6-sol', user_id: 'u1', langgraph_node: 'agent=primary' };

  it('records the outbound payload on start and stamps it on the collected usage', async () => {
    const tracker = buildTracker();
    const startHandler = new ModelStartHandler(tracker);
    const collectedUsage = [];
    /** 3rd/4th args are the emitUsage sink and native-code-interpreter options. */
    const endHandler = new ModelEndHandler(collectedUsage, null, null, null, tracker);
    const input = { messages: [[{ _getType: () => 'human', content: 'hi' }]] };

    startHandler.handle('on_chat_model_start', { input }, metadata, buildGraph());
    await endHandler.handle(
      'on_chat_model_end',
      { output: { usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } },
      metadata,
      buildGraph(),
    );

    expect(tracker.recordModelStart).toHaveBeenCalledWith(
      expect.objectContaining({ input, metadata }),
    );
    expect(tracker.starts[0].agentContext).toEqual(
      expect.objectContaining({ provider: 'vertexai' }),
    );
    expect(collectedUsage).toEqual([
      expect.objectContaining({
        attribution: {
          iteration: 0,
          triggeringTools: [],
          inputBytes: { system: 1, tools: 2, skills: 3, history: 4, total: 10 },
        },
      }),
    ]);
    expect(tracker.pendingCount()).toBe(0);
  });

  it('drops the pending record when the model refuses, keeping later calls aligned', async () => {
    const tracker = buildTracker();
    const startHandler = new ModelStartHandler(tracker);
    const collectedUsage = [];
    const endHandler = new ModelEndHandler(collectedUsage, null, null, null, tracker);

    startHandler.handle(
      'on_chat_model_start',
      { input: { messages: [[{ _getType: () => 'human', content: 'hi' }]] } },
      metadata,
      buildGraph(),
    );
    /** No `usage_metadata`: the call produced nothing billable. */
    await endHandler.handle('on_chat_model_end', { output: {} }, metadata, buildGraph());

    expect(collectedUsage).toHaveLength(0);
    expect(tracker.pendingCount()).toBe(0);

    startHandler.handle(
      'on_chat_model_start',
      { input: { messages: [[{ _getType: () => 'human', content: 'again' }]] } },
      metadata,
      buildGraph(),
    );
    await endHandler.handle(
      'on_chat_model_end',
      { output: { usage_metadata: { input_tokens: 4, output_tokens: 2, total_tokens: 6 } } },
      metadata,
      buildGraph(),
    );

    expect(collectedUsage[0].attribution.iteration).toBe(1);
  });

  it('never throws when the graph cannot resolve an agent context', () => {
    const tracker = buildTracker();
    const startHandler = new ModelStartHandler(tracker);
    const throwingGraph = {
      getAgentContext: () => {
        throw new Error('No langgraph_node in metadata to retrieve agent context');
      },
    };

    expect(() =>
      startHandler.handle('on_chat_model_start', { input: undefined }, undefined, throwingGraph),
    ).not.toThrow();
    expect(tracker.recordModelStart).toHaveBeenCalledWith(
      expect.objectContaining({ agentContext: null }),
    );
  });

  it('is inert without a tracker', () => {
    const startHandler = new ModelStartHandler();

    expect(() =>
      startHandler.handle('on_chat_model_start', { input: {} }, metadata, buildGraph()),
    ).not.toThrow();
  });
});
