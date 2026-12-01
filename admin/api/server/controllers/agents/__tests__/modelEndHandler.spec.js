jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn(), debug: jest.fn() },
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
  OpenAI: mockOpenAIConstructor,
}));
jest.mock('@librechat/api', () => ({
  sendEvent: jest.fn(),
  emitEvent: jest.fn(),
  createToolExecuteHandler: jest.fn(),
  markSummarizationUsage: (usage) => usage,
}));
jest.mock('~/server/services/Files/Citations', () => ({
  processFileCitations: jest.fn(),
}));
jest.mock('~/server/services/Files/Code/process', () => ({
  processCodeOutput: jest.fn(),
  processCodeBufferOutput: jest.fn(),
  runPreviewFinalize: jest.fn(),
}));
jest.mock('~/server/services/Files/process', () => ({
  saveBase64Image: jest.fn(),
}));

const { ModelEndHandler } = require('../callbacks');
const {
  processCodeBufferOutput,
  runPreviewFinalize,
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
