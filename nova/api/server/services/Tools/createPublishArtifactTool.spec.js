jest.mock('~/models', () => ({
  getFiles: jest.fn(),
  updateFile: jest.fn(),
}));

const {
  FileContext,
  PublishArtifactToolResultStatus,
  parsePublishArtifactToolResult,
} = require('librechat-data-provider');
const { getFiles, updateFile } = require('~/models');
const { logger } = require('@librechat/data-schemas');
const { createPublishArtifactTool } = require('./createPublishArtifactTool');
const {
  withGuardrailContext,
  withGuardedToolEvents,
  hydrateConversationCodeAttachments,
} = require('@librechat/api');

const SYNTHETIC_HASH = 'a'.repeat(64);

/** A record whose stored content passed screening (see `screenGeneratedFile`). */
function approved(file, { contentHash = SYNTHETIC_HASH } = {}) {
  return {
    ...file,
    bytes: 42,
    metadata: {
      ...file.metadata,
      contentHash,
      guardrailRelease: {
        version: 1,
        contentHash: SYNTHETIC_HASH,
        sourceHash: SYNTHETIC_HASH,
        bytes: 42,
        classification: 'unclassified',
        screenedAt: '2026-10-10T00:00:00.000Z',
      },
    },
  };
}

const guardrailScope = {
  actor_id: 'synthetic-actor',
  tenant_id: 'synthetic-tenant',
  conversation_id: 'convo-1',
  correlation_id: '11111111-1111-4111-8111-111111111111',
  classification: 'unclassified',
  language: 'en',
  content_safety_thresholds: {
    hate: 'medium',
    sexual: 'medium',
    violence: 'medium',
    self_harm: 'medium',
  },
};

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function executeCodeFile({ fileId, runId, path = 'report.xlsx' }) {
  return {
    file_id: fileId,
    messageId: runId,
    context: FileContext.execute_code,
    filename: path,
    metadata: {
      artifactPath: path,
      workspacePath: path,
      fileRole: 'supporting',
    },
  };
}

async function invokePublish(tool, paths, metadata, toolCall = { id: 'publish-call' }) {
  const result = await tool.invoke({ paths }, { metadata, toolCall });
  return typeof result === 'string' ? result : result.content;
}

describe('createPublishArtifactTool', () => {
  const req = { user: { id: 'user-1' }, body: {} };

  beforeEach(() => {
    getFiles.mockReset();
    updateFile.mockReset();
    updateFile.mockImplementation(async ({ file_id, metadata }) => ({
      file_id,
      metadata,
      context: FileContext.execute_code,
    }));
  });

  it('rejects unsafe publication metadata before updating files or emitting attachments', async () => {
    const warn = jest.spyOn(logger, 'warn').mockReturnValue(logger);
    const originalEnabled = process.env.GUARDRAILS_ENABLED;
    const originalToken = process.env.GUARDRAILS_SERVICE_TOKEN;
    process.env.GUARDRAILS_ENABLED = 'true';
    process.env.GUARDRAILS_LEDGER_SECRET =
      'fake-createpublishartifacttool-ledger-secret-0123456789';
    process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
    const detector = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        decision: 'block',
        findings: [{ policy: 'harmful_assistance', severity: 'high' }],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: '00000000-0000-4000-8000-000000000001',
        message_key: 'guardrail_blocked',
      }),
    );
    try {
      getFiles.mockResolvedValue([
        approved(executeCodeFile({ fileId: 'synthetic-file', runId: 'run-2' })),
      ]);
      const res = { headersSent: true, writableEnded: false, write: jest.fn() };
      const tool = createPublishArtifactTool({ req, res, artifactPromises: [] });
      await expect(
        withGuardrailContext(
          {
            actor_id: 'synthetic-actor',
            tenant_id: 'synthetic-tenant',
            conversation_id: 'convo-1',
            correlation_id: 'synthetic-correlation',
            classification: 'unclassified',
            language: 'en',
            content_safety_thresholds: {
              hate: 'medium',
              sexual: 'medium',
              violence: 'medium',
              self_harm: 'medium',
            },
          },
          () =>
            withGuardedToolEvents(() =>
              invokePublish(tool, ['/mnt/data/report.xlsx'], {
                thread_id: 'convo-1',
                run_id: 'run-2',
              }),
            ),
        ),
      ).rejects.toMatchObject({ code: 'guardrail_blocked' });
      expect(updateFile).not.toHaveBeenCalled();
      expect(res.write).not.toHaveBeenCalled();
      const line = warn.mock.calls.find(([message]) =>
        String(message).startsWith('guardrails.request.blocked'),
      )?.[0];
      expect(line).toContain('tool=publish_artifact');
      expect(line).toContain('boundary=artifact_publication');
      expect(JSON.stringify(warn.mock.calls)).not.toContain('report.xlsx');
    } finally {
      warn.mockRestore();
      detector.mockRestore();
      if (originalEnabled === undefined) delete process.env.GUARDRAILS_ENABLED;
      else process.env.GUARDRAILS_ENABLED = originalEnabled;
      if (originalToken === undefined) delete process.env.GUARDRAILS_SERVICE_TOKEN;
      else process.env.GUARDRAILS_SERVICE_TOKEN = originalToken;
    }
  });

  describe('with guardrails on', () => {
    const originalEnv = { ...process.env };
    let detector;

    beforeEach(() => {
      process.env.GUARDRAILS_ENABLED = 'true';
      process.env.GUARDRAILS_LEDGER_SECRET =
        'fake-createpublishartifacttool-ledger-secret-0123456789';
      process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
      detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
        Response.json({
          decision: 'allow',
          findings: [],
          model: 'qwen3guard_gen_0_6b',
          policy_version: 'test',
          incident_id: null,
          message_key: null,
        }),
      );
    });

    afterEach(() => {
      process.env = { ...originalEnv };
      detector.mockRestore();
    });

    const publish = (tool, paths) =>
      withGuardrailContext(guardrailScope, () =>
        withGuardedToolEvents(() =>
          invokePublish(tool, paths, { thread_id: 'convo-1', run_id: 'run-2' }),
        ),
      );

    it.each([
      ['an unscreened legacy record', executeCodeFile({ fileId: 'legacy', runId: 'run-1' })],
      [
        'a record rewritten after its approval',
        approved(executeCodeFile({ fileId: 'reused', runId: 'run-1' }), {
          contentHash: 'b'.repeat(64),
        }),
      ],
    ])('withholds %s: no deliverable, no attachment', async (_case, file) => {
      const info = jest.spyOn(logger, 'info').mockReturnValue(logger);
      getFiles.mockResolvedValue([file]);
      const res = { headersSent: true, writableEnded: false, write: jest.fn() };
      const artifactPromises = [];
      const tool = createPublishArtifactTool({ req, res, artifactPromises });

      const output = await publish(tool, ['/mnt/data/report.xlsx']);
      const publication = info.mock.calls.find(([message]) =>
        String(message).startsWith('artifacts.publication.result'),
      )?.[0];
      expect(publication).toContain('status=failure');
      expect(publication).toContain('published=0 missing=0 withheld=1');
      expect(publication).toContain('correlation_id=11111111-1111-4111-8111-111111111111');
      expect(JSON.stringify(info.mock.calls)).not.toContain('report.xlsx');
      info.mockRestore();

      expect(parsePublishArtifactToolResult(output)).toEqual(
        expect.objectContaining({
          status: PublishArtifactToolResultStatus.failure,
          published: 0,
          missing: 1,
        }),
      );
      expect(output).toContain('withheld');
      expect(updateFile).not.toHaveBeenCalled();
      expect(res.write).not.toHaveBeenCalled();
      expect(artifactPromises).toHaveLength(0);
    });

    it('publishes an approved record and releases its attachment after the call', async () => {
      getFiles.mockResolvedValue([approved(executeCodeFile({ fileId: 'ready', runId: 'run-2' }))]);
      const res = { headersSent: true, writableEnded: false, write: jest.fn() };
      const artifactPromises = [];
      const tool = createPublishArtifactTool({ req, res, artifactPromises });

      const output = await publish(tool, ['/mnt/data/report.xlsx']);

      expect(parsePublishArtifactToolResult(output).published).toBe(1);
      expect(updateFile).toHaveBeenCalledTimes(1);
      expect(res.write).toHaveBeenCalledTimes(1);
    });

    const inspected = () =>
      detector.mock.calls.map(([, init]) => String(init?.body ?? '')).join('\n');

    it('announces an approved record without inspecting its screened text again', async () => {
      const file = approved(executeCodeFile({ fileId: 'ready', runId: 'run-2' }));
      getFiles.mockResolvedValue([file]);
      // The stored record carries the text extracted from the approved bytes.
      updateFile.mockImplementation(async ({ metadata }) => ({
        ...file,
        metadata,
        text: 'SYNTHETIC-APPROVED-TEXT',
        textFormat: 'text',
      }));
      const res = { headersSent: true, writableEnded: false, write: jest.fn() };
      const tool = createPublishArtifactTool({ req, res, artifactPromises: [] });

      const output = await publish(tool, ['/mnt/data/report.xlsx']);

      expect(parsePublishArtifactToolResult(output).published).toBe(1);
      // The name and publication metadata are still inspected; the approved text is not.
      expect(inspected()).toContain('report.xlsx');
      expect(inspected()).not.toContain('SYNTHETIC-APPROVED-TEXT');
      expect(res.write).toHaveBeenCalledTimes(1);
      expect(String(res.write.mock.calls[0][0])).toContain('SYNTHETIC-APPROVED-TEXT');
    });

    it('inspects the text of a record whose approval is no longer current', async () => {
      const file = approved(executeCodeFile({ fileId: 'ready', runId: 'run-2' }));
      getFiles.mockResolvedValue([file]);
      // Rewritten between the release check and the update: its text is not the approved one.
      updateFile.mockImplementation(async ({ metadata }) => ({
        ...file,
        metadata: { ...metadata, contentHash: 'b'.repeat(64) },
        text: 'SYNTHETIC-UNAPPROVED-TEXT',
        textFormat: 'text',
      }));
      const res = { headersSent: true, writableEnded: false, write: jest.fn() };
      const tool = createPublishArtifactTool({ req, res, artifactPromises: [] });

      await publish(tool, ['/mnt/data/report.xlsx']);

      expect(inspected()).toContain('SYNTHETIC-UNAPPROVED-TEXT');
    });
  });

  it('waits for in-flight generation before querying persisted files', async () => {
    let persisted = [];
    getFiles.mockImplementation(async () => persisted);
    const generated = executeCodeFile({ fileId: 'fresh', runId: 'run-2' });
    const artifactPromises = [
      delay(30).then(() => {
        persisted = [generated];
        return generated;
      }),
    ];

    const tool = createPublishArtifactTool({ req, artifactPromises });
    const output = await invokePublish(tool, ['/mnt/data/report.xlsx'], {
      thread_id: 'convo-1',
      run_id: 'run-2',
    });

    expect(output).toContain('Published deliverables:');
    expect(output).toContain('/mnt/data/report.xlsx');
    expect(parsePublishArtifactToolResult(output)).toEqual(
      expect.objectContaining({
        status: PublishArtifactToolResultStatus.success,
        requested: 1,
        published: 1,
      }),
    );
    expect(updateFile).toHaveBeenCalledWith({
      file_id: 'fresh',
      metadata: expect.objectContaining({
        fileRole: 'deliverable',
        publishedMessageId: 'run-2',
        publishedToolCallId: 'publish-call',
      }),
    });
    await expect(artifactPromises.at(-1)).resolves.toEqual(
      expect.objectContaining({
        file_id: 'fresh',
        messageId: 'run-2',
        conversationId: 'convo-1',
        toolCallId: 'publish-call',
      }),
    );
  });

  it('prefers the current run when two files share a sandbox path', async () => {
    getFiles.mockResolvedValue([
      executeCodeFile({ fileId: 'sibling', runId: 'run-1' }),
      executeCodeFile({ fileId: 'current', runId: 'run-2' }),
    ]);

    const tool = createPublishArtifactTool({ req, artifactPromises: [] });
    const output = await invokePublish(tool, ['/mnt/data/report.xlsx'], {
      thread_id: 'convo-1',
      run_id: 'run-2',
    });

    expect(updateFile).toHaveBeenCalledWith({
      file_id: 'current',
      metadata: expect.objectContaining({ fileRole: 'deliverable' }),
    });
    expect(output).toContain('/mnt/data/report.xlsx');
  });

  it('can still publish a file generated on an earlier turn', async () => {
    getFiles.mockResolvedValue([executeCodeFile({ fileId: 'earlier', runId: 'run-1' })]);

    const tool = createPublishArtifactTool({ req, artifactPromises: [] });
    const output = await invokePublish(tool, ['/mnt/data/report.xlsx'], {
      thread_id: 'convo-1',
      run_id: 'run-3',
    });

    expect(updateFile).toHaveBeenCalledWith({
      file_id: 'earlier',
      metadata: expect.objectContaining({ fileRole: 'deliverable' }),
    });
    expect(output).toContain('/mnt/data/report.xlsx');
  });

  it('moves an existing deliverable to its new publish turn after history reload', async () => {
    const file = executeCodeFile({ fileId: 'earlier', runId: 'run-1' });
    file.metadata = {
      ...file.metadata,
      fileRole: 'deliverable',
      publishedMessageId: 'run-1',
      publishedToolCallId: 'earlier-publish',
    };
    getFiles.mockResolvedValue([file]);
    updateFile.mockImplementation(async ({ metadata }) => ({ ...file, metadata }));
    const res = { headersSent: true, writableEnded: false, write: jest.fn() };
    const artifactPromises = [];
    const tool = createPublishArtifactTool({ req, res, artifactPromises });

    const output = await invokePublish(tool, ['/mnt/data/report.xlsx'], {
      thread_id: 'convo-1',
      run_id: 'run-2',
    });

    const nextMetadata = {
      ...file.metadata,
      publishedMessageId: 'run-2',
      publishedToolCallId: 'publish-call',
    };
    expect(parsePublishArtifactToolResult(output).published).toBe(1);
    expect(updateFile).toHaveBeenCalledWith({ file_id: file.file_id, metadata: nextMetadata });
    const record = await updateFile.mock.results[0].value;
    const attachment = await artifactPromises.at(-1);
    expect(attachment).toEqual({
      ...record,
      metadata: nextMetadata,
      messageId: 'run-2',
      conversationId: 'convo-1',
      toolCallId: 'publish-call',
    });
    expect(res.write).toHaveBeenCalledWith(
      `event: attachment\ndata: ${JSON.stringify(attachment)}\n\n`,
    );
    const history = hydrateConversationCodeAttachments(
      [
        { messageId: 'run-1', attachments: [file] },
        { messageId: 'run-2', attachments: [attachment] },
      ],
      [record],
    );
    expect(history[0].attachments).toEqual([]);
    expect(history[1].attachments).toEqual([attachment]);
  });

  it.each([
    ['an earlier call', 'earlier-publish', true],
    ['the same call', 'publish-call', false],
  ])(
    'republishes from %s without changing the turn owner',
    async (_case, previousCall, changes) => {
      const file = executeCodeFile({ fileId: 'ready', runId: 'run-2' });
      file.metadata = {
        ...file.metadata,
        fileRole: 'deliverable',
        publishedMessageId: 'run-2',
        publishedToolCallId: previousCall,
      };
      getFiles.mockResolvedValue([file]);
      updateFile.mockImplementation(async ({ metadata }) => ({ ...file, metadata }));
      const artifactPromises = [];
      const tool = createPublishArtifactTool({ req, artifactPromises });

      const output = await invokePublish(tool, ['/mnt/data/report.xlsx'], {
        thread_id: 'convo-1',
        run_id: 'run-2',
      });

      expect(parsePublishArtifactToolResult(output).published).toBe(1);
      expect(updateFile).toHaveBeenCalledTimes(changes ? 1 : 0);
      await expect(artifactPromises.at(-1)).resolves.toMatchObject({
        metadata: { publishedMessageId: 'run-2', publishedToolCallId: 'publish-call' },
      });
    },
  );

  it('refuses to publish files produced by an incomplete execution', async () => {
    const incomplete = executeCodeFile({ fileId: 'partial', runId: 'run-2' });
    incomplete.metadata.generationStatus = 'incomplete';
    getFiles.mockResolvedValue([incomplete]);

    const tool = createPublishArtifactTool({ req, artifactPromises: [] });
    const output = await invokePublish(tool, ['/mnt/data/report.xlsx'], {
      thread_id: 'convo-1',
      run_id: 'run-2',
    });

    expect(updateFile).not.toHaveBeenCalled();
    expect(output).toContain('incomplete and cannot be published');
    expect(output).toContain('Run the generating or validation step successfully');
    expect(parsePublishArtifactToolResult(output)).toEqual(
      expect.objectContaining({
        status: PublishArtifactToolResultStatus.failure,
        incomplete: 1,
        published: 0,
      }),
    );
  });

  it('refuses to publish temporary scratch paths even without lifecycle metadata', async () => {
    const scratch = executeCodeFile({
      fileId: 'scratch',
      runId: 'run-2',
      path: '.nova-tmp/chart.png',
    });
    delete scratch.metadata.fileRole;
    getFiles.mockResolvedValue([scratch]);

    const tool = createPublishArtifactTool({ req, artifactPromises: [] });
    const output = await invokePublish(tool, ['/mnt/data/.nova-tmp/chart.png'], {
      thread_id: 'convo-1',
      run_id: 'run-2',
    });

    expect(updateFile).not.toHaveBeenCalled();
    expect(output).toContain('temporary scratch files cannot be published');
    expect(output).toContain('Move the completed deliverable outside /tmp');
    expect(parsePublishArtifactToolResult(output)).toEqual(
      expect.objectContaining({
        status: PublishArtifactToolResultStatus.failure,
        temporary: 1,
        published: 0,
      }),
    );
  });

  it('reports partial publication when only some requested paths are available', async () => {
    getFiles.mockResolvedValue([executeCodeFile({ fileId: 'ready', runId: 'run-2' })]);

    const tool = createPublishArtifactTool({ req, artifactPromises: [] });
    const output = await invokePublish(tool, ['/mnt/data/report.xlsx', '/mnt/data/missing.docx'], {
      thread_id: 'convo-1',
      run_id: 'run-2',
    });

    expect(parsePublishArtifactToolResult(output)).toEqual(
      expect.objectContaining({
        status: PublishArtifactToolResultStatus.partial,
        requested: 2,
        published: 1,
        missing: 1,
      }),
    );
  });

  it('returns a structured failure when the conversation is unavailable', async () => {
    const tool = createPublishArtifactTool({ req, artifactPromises: [] });
    const output = await invokePublish(tool, ['/mnt/data/report.xlsx'], { run_id: 'run-2' });

    expect(parsePublishArtifactToolResult(output)).toEqual(
      expect.objectContaining({
        status: PublishArtifactToolResultStatus.failure,
        requested: 1,
        published: 0,
      }),
    );
  });
});
