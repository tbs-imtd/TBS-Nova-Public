const { Tools } = require('librechat-data-provider');

// Mock all dependencies before requiring the module
jest.mock('nanoid', () => ({
  nanoid: jest.fn(() => 'mock-id'),
}));

jest.mock('@librechat/api', () => {
  /* Real guardrail event buffering; only the guardrail service (fetch) is spied. */
  const actual = jest.requireActual('@librechat/api');
  return {
    CodeArtifactGenerationStatuses: {
      complete: 'complete',
      incomplete: 'incomplete',
    },
    sendEvent: jest.fn(),
    HOST_FILE_AUTHORING_ARTIFACT_KEY: '__librechat_file_authoring',
    isCodeSessionToolName: jest.fn((name) =>
      ['execute_code', 'bash_tool', 'read_file'].includes(name),
    ),
    GuardrailError: actual.GuardrailError,
    guardrailsEnabled: actual.guardrailsEnabled,
    getGuardrailError: actual.getGuardrailError,
    deferGuardrailToolEvent: actual.deferGuardrailToolEvent,
    deferGuardrailToolCommit: actual.deferGuardrailToolCommit,
    generatedFileWithheldError: actual.generatedFileWithheldError,
    generatedFilesWithheldError: actual.generatedFilesWithheldError,
  };
});

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
  },
}));

jest.mock('@librechat/agents', () => ({
  ...jest.requireActual('@librechat/agents'),
  getMessageId: jest.fn(),
  ToolEndHandler: jest.fn(),
  handleToolCalls: jest.fn(),
}));

jest.mock('~/server/services/Files/Citations', () => ({
  processFileCitations: jest.fn(),
}));

jest.mock('~/server/services/Files/Code/process', () => ({
  processCodeOutput: jest.fn(),
  processCodeBufferOutput: jest.fn(),
  /* Guarded batches: each output's `pending` carries the result its commit resolves here.
   * The real commit is exercised against Mongo in guardedCodeOutputs.integration.spec.js. */
  commitCodeOutputs: jest.fn(async (pending) => pending.map(({ committed }) => committed)),
  /* `runPreviewFinalize` is the runtime pairing for `finalize` (defined
   * alongside processCodeOutput in process.js). The callback wires
   * the deferred render through it; reproduce the basic happy-path here so the
   * SSE-emit assertions still work. The catch/defensive-updateFile
   * branch is unit-tested directly against the real helper in
   * process.spec.js — exercising it here would add test coupling
   * without coverage benefit. */
  runPreviewFinalize: ({ finalize, onResolved }) => {
    if (typeof finalize !== 'function') {
      return;
    }
    finalize()
      .then((updated) => {
        if (!updated || !onResolved) {
          return;
        }
        onResolved(updated);
      })
      .catch(() => {
        /* swallowed in the mock — see process.spec.js for catch coverage */
      });
  },
}));

jest.mock('~/server/services/Tools/credentials', () => ({
  loadAuthValues: jest.fn(),
}));

jest.mock('~/server/services/Files/process', () => ({
  saveBase64Image: jest.fn(),
}));

describe('createToolEndCallback', () => {
  let req, res, artifactPromises, createToolEndCallback;
  let logger;

  beforeEach(() => {
    jest.clearAllMocks();

    // Get the mocked logger
    logger = require('@librechat/data-schemas').logger;

    // Now require the module after all mocks are set up
    const callbacks = require('../callbacks');
    createToolEndCallback = callbacks.createToolEndCallback;

    req = {
      user: { id: 'user123' },
    };
    res = {
      headersSent: false,
      write: jest.fn(),
    };
    artifactPromises = [];
  });

  describe('ui_resources artifact handling', () => {
    it('should process ui_resources artifact and return attachment when headers not sent', async () => {
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      const output = {
        tool_call_id: 'tool123',
        artifact: {
          [Tools.ui_resources]: {
            data: [
              { type: 'button', label: 'Click me' },
              { type: 'input', placeholder: 'Enter text' },
            ],
          },
        },
      };

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback({ output }, metadata);

      // Wait for all promises to resolve
      const results = await Promise.all(artifactPromises);

      // When headers are not sent, it returns attachment without writing
      expect(res.write).not.toHaveBeenCalled();

      const attachment = results[0];
      expect(attachment).toEqual({
        type: Tools.ui_resources,
        messageId: 'run456',
        toolCallId: 'tool123',
        conversationId: 'thread789',
        [Tools.ui_resources]: [
          { type: 'button', label: 'Click me' },
          { type: 'input', placeholder: 'Enter text' },
        ],
      });
    });

    it('should write to response when headers are already sent', async () => {
      res.headersSent = true;
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      const output = {
        tool_call_id: 'tool123',
        artifact: {
          [Tools.ui_resources]: {
            data: [{ type: 'carousel', items: [] }],
          },
        },
      };

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback({ output }, metadata);
      const results = await Promise.all(artifactPromises);

      expect(res.write).toHaveBeenCalled();
      expect(results[0]).toEqual({
        type: Tools.ui_resources,
        messageId: 'run456',
        toolCallId: 'tool123',
        conversationId: 'thread789',
        [Tools.ui_resources]: [{ type: 'carousel', items: [] }],
      });
    });

    it('should handle errors when processing ui_resources', async () => {
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      // Mock res.write to throw an error
      res.headersSent = true;
      res.write.mockImplementation(() => {
        throw new Error('Write failed');
      });

      const output = {
        tool_call_id: 'tool123',
        artifact: {
          [Tools.ui_resources]: {
            data: [{ type: 'test' }],
          },
        },
      };

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback({ output }, metadata);
      const results = await Promise.all(artifactPromises);

      expect(logger.error).toHaveBeenCalledWith(
        'Error processing artifact content:',
        expect.any(Error),
      );
      expect(results[0]).toBeNull();
    });

    it('should handle multiple artifacts including ui_resources', async () => {
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      const output = {
        tool_call_id: 'tool123',
        artifact: {
          [Tools.ui_resources]: {
            data: [{ type: 'chart', data: [] }],
          },
          [Tools.web_search]: {
            results: ['result1', 'result2'],
          },
        },
      };

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback({ output }, metadata);
      const results = await Promise.all(artifactPromises);

      // Both ui_resources and web_search should be processed
      expect(artifactPromises).toHaveLength(2);
      expect(results).toHaveLength(2);

      // Check ui_resources attachment
      const uiResourceAttachment = results.find((r) => r?.type === Tools.ui_resources);
      expect(uiResourceAttachment).toBeTruthy();
      expect(uiResourceAttachment[Tools.ui_resources]).toEqual([{ type: 'chart', data: [] }]);

      // Check web_search attachment
      const webSearchAttachment = results.find((r) => r?.type === Tools.web_search);
      expect(webSearchAttachment).toBeTruthy();
      expect(webSearchAttachment[Tools.web_search]).toEqual({
        results: ['result1', 'result2'],
      });
    });

    it('should not process artifacts when output has no artifacts', async () => {
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      const output = {
        tool_call_id: 'tool123',
        content: 'Some regular content',
        // No artifact property
      };

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback({ output }, metadata);

      expect(artifactPromises).toHaveLength(0);
      expect(res.write).not.toHaveBeenCalled();
    });
  });

  describe('edge cases', () => {
    it('should handle empty ui_resources data object', async () => {
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      const output = {
        tool_call_id: 'tool123',
        artifact: {
          [Tools.ui_resources]: {
            data: [],
          },
        },
      };

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback({ output }, metadata);
      const results = await Promise.all(artifactPromises);

      expect(results[0]).toEqual({
        type: Tools.ui_resources,
        messageId: 'run456',
        toolCallId: 'tool123',
        conversationId: 'thread789',
        [Tools.ui_resources]: [],
      });
    });

    it('should handle ui_resources with complex nested data', async () => {
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      const complexData = {
        0: {
          type: 'form',
          fields: [
            { name: 'field1', type: 'text', required: true },
            { name: 'field2', type: 'select', options: ['a', 'b', 'c'] },
          ],
          nested: {
            deep: {
              value: 123,
              array: [1, 2, 3],
            },
          },
        },
      };

      const output = {
        tool_call_id: 'tool123',
        artifact: {
          [Tools.ui_resources]: {
            data: complexData,
          },
        },
      };

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback({ output }, metadata);
      const results = await Promise.all(artifactPromises);

      expect(results[0][Tools.ui_resources]).toEqual(complexData);
    });

    it('should handle when output is undefined', async () => {
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback({ output: undefined }, metadata);

      expect(artifactPromises).toHaveLength(0);
      expect(res.write).not.toHaveBeenCalled();
    });

    it('should handle when data parameter is undefined', async () => {
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });

      const metadata = {
        run_id: 'run456',
        thread_id: 'thread789',
      };

      await toolEndCallback(undefined, metadata);

      expect(artifactPromises).toHaveLength(0);
      expect(res.write).not.toHaveBeenCalled();
    });
  });

  describe('code execution deferred-preview emit', () => {
    /* The deferred-preview code-execution flow emits the attachment twice over
     * SSE: the initial emit with `status: 'pending'` and the current run's
     * messageId, the deferred render with the resolved record. The preview update emit
     * must use the CURRENT run's messageId (not the persisted DB one)
     * because `processCodeOutput` intentionally preserves the original
     * `messageId` on cross-turn filename reuse — `getCodeGeneratedFiles`
     * needs that for prior-turn priming.
     *
     * Codex P1 review on PR #12957: shipping `updated.messageId`
     * straight from the DB record routed preview-update patches to the wrong
     * message slot, leaving the current turn's pending chip stuck. */

    const {
      processCodeOutput,
      commitCodeOutputs,
    } = require('~/server/services/Files/Code/process');

    function makeCodeExecutionEvent({
      runId,
      threadId,
      toolCallId,
      fileId,
      name,
      toolName = 'execute_code',
      hostFileAuthoring = false,
    }) {
      return {
        output: {
          name: toolName,
          tool_call_id: toolCallId,
          artifact: {
            ...(hostFileAuthoring ? { __librechat_file_authoring: true } : {}),
            session_id: 'sess-1',
            files: [{ id: fileId, name, session_id: 'sess-1' }],
          },
        },
        metadata: { run_id: runId, thread_id: threadId },
      };
    }

    /** Parse the SSE frame `res.write` produces back to a payload object. */
    function parseSseAttachment(call) {
      const frame = call[0];
      const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
      return JSON.parse(dataLine.slice('data: '.length));
    }

    it('the preview update emit uses the current run messageId, not the persisted DB messageId (cross-turn filename reuse)', async () => {
      /* Simulate turn-2 reusing `output.csv` from turn-1. The DB record
       * surfaced by `updateFile` carries the original `turn-1-msg`
       * messageId; the runtime emit must rewrite to `turn-2-msg`. */
      res.headersSent = true;
      const finalize = jest.fn().mockResolvedValue({
        file_id: 'fid-shared',
        filename: 'output.csv',
        filepath: '/uploads/output.csv',
        type: 'text/csv',
        conversationId: 'thread789',
        messageId: 'turn-1-original-msg', // persisted DB id (older turn)
        status: 'ready',
        text: '<table></table>',
        textFormat: 'html',
      });
      processCodeOutput.mockResolvedValue({
        file: {
          file_id: 'fid-shared',
          filename: 'output.csv',
          filepath: '/uploads/output.csv',
          type: 'text/csv',
          conversationId: 'thread789',
          messageId: 'turn-2-current-run', // runtime overlay (current turn)
          toolCallId: 'tool-2',
          status: 'pending',
          text: null,
          textFormat: null,
        },
        finalize,
      });

      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });
      const event = makeCodeExecutionEvent({
        runId: 'turn-2-current-run',
        threadId: 'thread789',
        toolCallId: 'tool-2',
        fileId: 'fid-shared',
        name: 'output.csv',
      });
      await toolEndCallback({ output: event.output }, event.metadata);
      await Promise.all(artifactPromises);
      // Wait one more tick so the fire-and-forget finalize() chain settles.
      await new Promise((resolve) => setImmediate(resolve));

      // Two SSE writes: the initial emit (pending) and the deferred render (ready).
      expect(res.write).toHaveBeenCalledTimes(2);
      const phase1 = parseSseAttachment(res.write.mock.calls[0]);
      const phase2 = parseSseAttachment(res.write.mock.calls[1]);

      // Initial emit already used the runtime messageId (sourced from result.file).
      expect(phase1.messageId).toBe('turn-2-current-run');
      expect(phase1.status).toBe('pending');

      /* The preview update MUST also route to the current run's messageId so the
       * frontend's `useAttachmentHandler` upserts under the same
       * messageAttachmentsMap slot as the initial emit. Routing to
       * `turn-1-original-msg` would land the patch on a stale message
       * and leave turn-2's pending chip stuck. */
      expect(phase2.messageId).toBe('turn-2-current-run');
      expect(phase2.file_id).toBe('fid-shared');
      expect(phase2.status).toBe('ready');
      expect(phase2.text).toBe('<table></table>');
      expect(phase2.toolCallId).toBe('tool-2');
      /* Wire-shape parity with the initial emit: preview update emits the full updated
       * record so the client doesn't see one shape on the initial emit and a
       * narrower projection on the deferred render. (Codex audit on PR #12957
       * Finding 1.) */
      expect(phase2.filename).toBe('output.csv');
      expect(phase2.filepath).toBe('/uploads/output.csv');
      expect(phase2.type).toBe('text/csv');
      expect(phase2.conversationId).toBe('thread789');
      expect(phase2.textFormat).toBe('html');
    });

    it('the preview update emit is skipped when finalize resolves to null (no DB update happened)', async () => {
      res.headersSent = true;
      processCodeOutput.mockResolvedValue({
        file: {
          file_id: 'fid-1',
          filename: 'data.xlsx',
          filepath: '/uploads/data.xlsx',
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          messageId: 'run-1',
          toolCallId: 'tool-1',
          status: 'pending',
        },
        finalize: jest.fn().mockResolvedValue(null),
      });

      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });
      const event = makeCodeExecutionEvent({
        runId: 'run-1',
        threadId: 'thread-1',
        toolCallId: 'tool-1',
        fileId: 'fid-1',
        name: 'data.xlsx',
      });
      await toolEndCallback({ output: event.output }, event.metadata);
      await Promise.all(artifactPromises);
      await new Promise((resolve) => setImmediate(resolve));

      // Only the initial emit fired; preview update noop'd because finalize returned null.
      expect(res.write).toHaveBeenCalledTimes(1);
    });

    it('the preview update emit is skipped when the response stream has already closed', async () => {
      res.headersSent = true;
      /* Hand-rolled deferred so we can hold finalize() open until
       * AFTER setting `res.writableEnded = true`. Otherwise the mock
       * resolves synchronously, the .then() runs in the same microtask
       * queue as the artifactPromises await, and writableEnded is set
       * too late. */
      let resolveFinalize;
      const finalizeDeferred = new Promise((resolve) => {
        resolveFinalize = resolve;
      });
      processCodeOutput.mockResolvedValue({
        file: {
          file_id: 'fid-1',
          filename: 'data.xlsx',
          filepath: '/uploads/data.xlsx',
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          messageId: 'run-1',
          toolCallId: 'tool-1',
          status: 'pending',
        },
        finalize: jest.fn().mockReturnValue(finalizeDeferred),
      });

      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });
      const event = makeCodeExecutionEvent({
        runId: 'run-1',
        threadId: 'thread-1',
        toolCallId: 'tool-1',
        fileId: 'fid-1',
        name: 'data.xlsx',
      });
      await toolEndCallback({ output: event.output }, event.metadata);
      await Promise.all(artifactPromises);
      // Simulate the response closing AFTER the initial emit fires but BEFORE
      // the deferred render lands. The frontend's polling path will catch the
      // resolved record on its next tick.
      res.writableEnded = true;
      // Now resolve finalize and let the .then() chain run.
      resolveFinalize({
        file_id: 'fid-1',
        filename: 'data.xlsx',
        messageId: 'run-1',
        status: 'ready',
        text: '<x/>',
        textFormat: 'html',
      });
      await new Promise((resolve) => setImmediate(resolve));

      // Initial emit wrote; preview update noop'd because writableEnded.
      expect(res.write).toHaveBeenCalledTimes(1);
    });

    it('does not call finalize for a non-office file (no preview expected)', async () => {
      res.headersSent = true;
      processCodeOutput.mockResolvedValue({
        file: {
          file_id: 'fid-txt',
          filename: 'note.txt',
          filepath: '/uploads/note.txt',
          type: 'text/plain',
          messageId: 'run-1',
          toolCallId: 'tool-1',
          // No status — non-office files skip the deferred render entirely.
        },
        // No finalize key — caller should not call anything.
      });

      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });
      const event = makeCodeExecutionEvent({
        runId: 'run-1',
        threadId: 'thread-1',
        toolCallId: 'tool-1',
        fileId: 'fid-txt',
        name: 'note.txt',
      });
      await toolEndCallback({ output: event.output }, event.metadata);
      await Promise.all(artifactPromises);
      await new Promise((resolve) => setImmediate(resolve));

      expect(res.write).toHaveBeenCalledTimes(1);
    });

    it('processes create_file sandbox artifacts like code execution outputs', async () => {
      res.headersSent = true;
      processCodeOutput.mockResolvedValue({
        file: {
          file_id: 'fid-created',
          filename: 'created.txt',
          filepath: '/uploads/created.txt',
          type: 'text/plain',
          conversationId: 'thread789',
          messageId: 'run-create',
          toolCallId: 'tool-create',
          status: 'ready',
        },
      });

      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });
      const event = makeCodeExecutionEvent({
        runId: 'run-create',
        threadId: 'thread789',
        toolCallId: 'tool-create',
        fileId: 'fid-created',
        name: 'created.txt',
        toolName: 'create_file',
        hostFileAuthoring: true,
      });
      await toolEndCallback({ output: event.output }, event.metadata);
      await Promise.all(artifactPromises);

      expect(processCodeOutput).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'fid-created',
          name: 'created.txt',
          messageId: 'run-create',
          toolCallId: 'tool-create',
          conversationId: 'thread789',
        }),
      );
      expect(res.write).toHaveBeenCalledTimes(1);
    });

    it('does not process arbitrary user tool artifacts named create_file as code outputs', async () => {
      res.headersSent = true;
      const toolEndCallback = createToolEndCallback({ req, res, artifactPromises });
      const event = makeCodeExecutionEvent({
        runId: 'run-user-create',
        threadId: 'thread789',
        toolCallId: 'tool-user-create',
        fileId: 'fid-user-created',
        name: 'created.txt',
        toolName: 'create_file',
      });

      await toolEndCallback({ output: event.output }, event.metadata);
      await Promise.all(artifactPromises);

      expect(processCodeOutput).not.toHaveBeenCalled();
      expect(res.write).not.toHaveBeenCalled();
    });

    describe('with guardrails on', () => {
      const { withGuardrailContext, withGuardedToolEvents, GuardrailError } =
        jest.requireActual('@librechat/api');
      const originalEnv = { ...process.env };
      const scope = {
        actor_id: 'synthetic-actor',
        tenant_id: 'synthetic-tenant',
        conversation_id: 'thread789',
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
      let detector;

      const output = (name, fileId) => ({
        file_id: fileId,
        filename: name,
        filepath: `/uploads/${name}`,
        type: 'text/csv',
        conversationId: 'thread789',
        messageId: 'run-g',
        toolCallId: 'tool-g',
        status: 'pending',
        text: null,
      });

      /** A screened output awaiting its batch commit, as `deferStorage` resolves it. */
      const pendingOutput = (name, fileId, extra = {}) => {
        const { file_id: _id, filepath: _path, ...inspection } = output(name, fileId);
        return {
          pending: {
            inspection,
            stage: jest.fn(),
            committed: { file: output(name, fileId), ...extra },
          },
        };
      };

      const twoFileEvent = () => {
        const event = makeCodeExecutionEvent({
          runId: 'run-g',
          threadId: 'thread789',
          toolCallId: 'tool-g',
          fileId: 'a',
          name: 'a.csv',
        });
        event.output.artifact.files.push({ id: 'b', name: 'b.csv', session_id: 'sess-1' });
        return event;
      };

      const runGuarded = (callback, event) =>
        withGuardrailContext(scope, () =>
          withGuardedToolEvents(() => callback({ output: event.output }, event.metadata)),
        );

      beforeEach(() => {
        process.env.GUARDRAILS_ENABLED = 'true';
        process.env.GUARDRAILS_LEDGER_SECRET = 'fake-callbacks-ledger-secret-0123456789';
        process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
        res.headersSent = true;
        detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
          const { text } = JSON.parse(String(init.body));
          const leak = /SECRET/.test(text);
          return Response.json({
            decision: leak ? 'block' : 'allow',
            findings: leak ? [{ policy: 'jailbreak', severity: 'high' }] : [],
            model: 'qwen3guard_gen_0_6b',
            policy_version: 'test',
            incident_id: leak ? '00000000-0000-4000-8000-000000000002' : null,
            message_key: leak ? 'guardrail_blocked' : null,
          });
        });
      });

      afterEach(() => {
        process.env = { ...originalEnv };
        detector.mockRestore();
      });

      it('releases approved outputs only after the whole tool call passed', async () => {
        const finalize = jest.fn().mockResolvedValue(null);
        processCodeOutput
          .mockResolvedValueOnce(pendingOutput('a.csv', 'a', { finalize }))
          .mockResolvedValueOnce(pendingOutput('b.csv', 'b'));
        const callback = createToolEndCallback({ req, res, artifactPromises });
        let writesBeforeRelease;

        await withGuardrailContext(scope, () =>
          withGuardedToolEvents(async () => {
            await callback({ output: twoFileEvent().output }, twoFileEvent().metadata);
            writesBeforeRelease = res.write.mock.calls.length;
            expect(commitCodeOutputs).not.toHaveBeenCalled();
            expect(artifactPromises).toHaveLength(0);
            expect(finalize).not.toHaveBeenCalled();
          }),
        );

        expect(processCodeOutput).toHaveBeenCalledWith(
          expect.objectContaining({ deferStorage: true }),
        );
        expect(commitCodeOutputs).toHaveBeenCalledTimes(1);
        expect(commitCodeOutputs.mock.calls[0][0]).toHaveLength(2);
        expect(writesBeforeRelease).toBe(0);
        expect(res.write).toHaveBeenCalledTimes(2);
        const attachments = await Promise.all(artifactPromises);
        expect(attachments.map((file) => file.file_id)).toEqual(['a', 'b']);
        expect(finalize).toHaveBeenCalledTimes(1);
      });

      it('a refused output fails the tool call with nothing attached, emitted or rendered', async () => {
        const finalize = jest.fn();
        const refusal = new GuardrailError('guardrail_blocked', {
          errorId: '00000000-0000-4000-8000-000000000003',
          ruleIds: ['jailbreak'],
          evaluationMs: 1,
        });
        processCodeOutput
          .mockResolvedValueOnce(pendingOutput('a.csv', 'a', { finalize }))
          .mockRejectedValueOnce(refusal);
        const callback = createToolEndCallback({ req, res, artifactPromises });

        await expect(runGuarded(callback, twoFileEvent())).rejects.toBe(refusal);

        expect(commitCodeOutputs).not.toHaveBeenCalled();
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
        expect(finalize).not.toHaveBeenCalled();
      });

      it('an unexpected processing error fails closed', async () => {
        processCodeOutput.mockRejectedValueOnce(new Error('storage exploded: SECRET'));
        const callback = createToolEndCallback({ req, res, artifactPromises });
        const event = makeCodeExecutionEvent({
          runId: 'run-g',
          threadId: 'thread789',
          toolCallId: 'tool-g',
          fileId: 'a',
          name: 'a.csv',
        });

        const failure = await runGuarded(callback, event).catch((error) => error);
        expect(failure).toBeInstanceOf(GuardrailError);
        expect(failure.code).toBe('guardrail_unavailable');
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
      });

      it('an unreadable output releases nothing of its call and is marked recoverable', async () => {
        const { RecoverableGeneratedFileWithheldError } = jest.requireActual('@librechat/api');
        const finalize = jest.fn();
        processCodeOutput
          .mockResolvedValueOnce({ file: null, withheld: true, withheldCategory: 'picture' })
          .mockResolvedValueOnce(pendingOutput('b.csv', 'b', { finalize }));
        const callback = createToolEndCallback({ req, res, artifactPromises });

        const failure = await runGuarded(callback, twoFileEvent()).catch((error) => error);

        // The tool executor turns this marker into a notice (or fails closed past its limit).
        expect(failure).toBeInstanceOf(RecoverableGeneratedFileWithheldError);
        expect(failure).toMatchObject({ outputs: 2, categories: ['picture'] });
        expect(failure.toJSON().guardrail.reason).toBe('file_withheld');
        // The readable sibling is not released either: the batch is all or nothing.
        expect(commitCodeOutputs).not.toHaveBeenCalled();
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
        expect(finalize).not.toHaveBeenCalled();
      });

      it('the Responses callback marks an unreadable output recoverable the same way', async () => {
        const { RecoverableGeneratedFileWithheldError } = jest.requireActual('@librechat/api');
        processCodeOutput
          .mockResolvedValueOnce({ file: null, withheld: true, withheldCategory: 'unreadable' })
          .mockResolvedValueOnce(pendingOutput('b.csv', 'b'));
        const { createResponsesToolEndCallback } = require('../callbacks');
        const callback = createResponsesToolEndCallback({
          req,
          res,
          tracker: { nextSequence: () => 1 },
          artifactPromises,
        });

        const failure = await runGuarded(callback, twoFileEvent()).catch((error) => error);

        expect(failure).toBeInstanceOf(RecoverableGeneratedFileWithheldError);
        expect(commitCodeOutputs).not.toHaveBeenCalled();
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
      });

      it('an output withheld for an unknown cause fails the call with its reason, so no File is claimed', async () => {
        const { RecoverableGeneratedFileWithheldError } = jest.requireActual('@librechat/api');
        const finalize = jest.fn();
        processCodeOutput
          .mockResolvedValueOnce({ file: null, withheld: true })
          .mockResolvedValueOnce(pendingOutput('b.csv', 'b', { finalize }));
        const callback = createToolEndCallback({ req, res, artifactPromises });

        const failure = await runGuarded(callback, twoFileEvent()).catch((error) => error);

        expect(failure).toBeInstanceOf(GuardrailError);
        expect(failure).not.toBeInstanceOf(RecoverableGeneratedFileWithheldError);
        expect(failure.code).toBe('guardrail_unavailable');
        expect(failure.toJSON().guardrail.reason).toBe('file_withheld');
        expect(logger.warn).toHaveBeenCalledWith(
          expect.stringContaining(
            `guardrails.generated_file.withheld_call cause=withheld_output outputs=2 withheld=1 details=unknown:1`,
          ),
        );
        expect(logger.warn).toHaveBeenCalledWith(
          expect.stringContaining(`error_reference=${failure.guardrail.errorId}`),
        );
        // Nothing of the call is stored or released: no attachment, event, preview or fallback URL.
        expect(commitCodeOutputs).not.toHaveBeenCalled();
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
        expect(finalize).not.toHaveBeenCalled();
      });

      it('a refusal outranks a withheld output in the same call', async () => {
        const refusal = new GuardrailError('guardrail_blocked', {
          errorId: '00000000-0000-4000-8000-000000000004',
          ruleIds: ['jailbreak'],
          evaluationMs: 1,
        });
        processCodeOutput
          .mockResolvedValueOnce({ file: null, withheld: true, withheldCategory: 'picture' })
          .mockRejectedValueOnce(refusal);
        const callback = createToolEndCallback({ req, res, artifactPromises });

        await expect(runGuarded(callback, twoFileEvent())).rejects.toBe(refusal);
      });

      it('attachment metadata refused at event inspection is never emitted', async () => {
        processCodeOutput.mockResolvedValueOnce(pendingOutput('SECRET.csv', 'a'));
        const callback = createToolEndCallback({ req, res, artifactPromises });
        const event = makeCodeExecutionEvent({
          runId: 'run-g',
          threadId: 'thread789',
          toolCallId: 'tool-g',
          fileId: 'a',
          name: 'SECRET.csv',
        });

        await expect(runGuarded(callback, event)).rejects.toMatchObject({
          code: 'guardrail_blocked',
        });
        // Refused before the batch is stored: no record, approval or object is written.
        expect(commitCodeOutputs).not.toHaveBeenCalled();
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
      });

      it('another event of the call refused after the outputs were prepared stores nothing', async () => {
        const { deferGuardrailToolEvent } = jest.requireActual('@librechat/api');
        processCodeOutput
          .mockResolvedValueOnce(pendingOutput('a.csv', 'a'))
          .mockResolvedValueOnce(pendingOutput('b.csv', 'b'));
        const callback = createToolEndCallback({ req, res, artifactPromises });

        await expect(
          withGuardrailContext(scope, () =>
            withGuardedToolEvents(async () => {
              await callback({ output: twoFileEvent().output }, twoFileEvent().metadata);
              deferGuardrailToolEvent({ content: 'SECRET' }, () => undefined);
            }),
          ),
        ).rejects.toMatchObject({ code: 'guardrail_blocked' });

        expect(commitCodeOutputs).not.toHaveBeenCalled();
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
      });

      it('a batch that cannot be committed releases none of its outputs', async () => {
        const finalize = jest.fn();
        const { generatedFileWithheldError } = jest.requireActual('@librechat/api');
        commitCodeOutputs.mockRejectedValueOnce(generatedFileWithheldError());
        processCodeOutput
          .mockResolvedValueOnce(pendingOutput('a.csv', 'a', { finalize }))
          .mockResolvedValueOnce(pendingOutput('b.csv', 'b'));
        const callback = createToolEndCallback({ req, res, artifactPromises });

        const failure = await runGuarded(callback, twoFileEvent()).catch((error) => error);

        expect(failure.toJSON().guardrail.reason).toBe('file_withheld');
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
        expect(finalize).not.toHaveBeenCalled();
      });

      it('outside a guarded tool scope nothing is released', async () => {
        processCodeOutput.mockResolvedValueOnce(pendingOutput('a.csv', 'a'));
        const callback = createToolEndCallback({ req, res, artifactPromises });
        const event = makeCodeExecutionEvent({
          runId: 'run-g',
          threadId: 'thread789',
          toolCallId: 'tool-g',
          fileId: 'a',
          name: 'a.csv',
        });

        await expect(callback({ output: event.output }, event.metadata)).rejects.toBeInstanceOf(
          GuardrailError,
        );
        expect(commitCodeOutputs).not.toHaveBeenCalled();
        expect(res.write).not.toHaveBeenCalled();
        expect(artifactPromises).toHaveLength(0);
      });
    });
  });
});

describe('isStreamWritable', () => {
  /* Direct parametric coverage of the predicate that gates SSE writes
   * in both the chat-completions and Open Responses callbacks. The
   * existing deferred-preview tests cover this indirectly via the
   * `writeAttachmentUpdate` writableEnded path; these tests pin down
   * each individual branch so a future modification (e.g. adding a
   * new condition) can't silently regress.
   * (Comprehensive review NIT on PR #12957.) */
  const { isStreamWritable } = require('../callbacks');

  it('returns true when streamId is truthy regardless of res state', () => {
    /* Resumable mode writes go to the job emitter; res state is
     * irrelevant. Even a closed res with no headers should not block. */
    expect(isStreamWritable(null, 'stream-1')).toBe(true);
    expect(isStreamWritable({ headersSent: false, writableEnded: true }, 'stream-1')).toBe(true);
    expect(isStreamWritable(undefined, 'stream-1')).toBe(true);
  });

  it('returns false when streamId is falsy and res is null/undefined', () => {
    expect(isStreamWritable(null, null)).toBe(false);
    expect(isStreamWritable(undefined, null)).toBe(false);
  });

  it('returns false when headers have not been sent yet', () => {
    expect(isStreamWritable({ headersSent: false, writableEnded: false }, null)).toBe(false);
  });

  it('returns false when the stream has already ended', () => {
    expect(isStreamWritable({ headersSent: true, writableEnded: true }, null)).toBe(false);
  });

  it('returns true on the happy path: headers sent, not ended, no streamId', () => {
    expect(isStreamWritable({ headersSent: true, writableEnded: false }, null)).toBe(true);
  });
});

describe('getCodeArtifactGenerationStatus', () => {
  const { getCodeArtifactGenerationStatus } = require('../callbacks');

  it.each([
    [{ exit_code: 0 }, 'complete'],
    [{}, 'complete'],
    [{ exit_code: 1 }, 'incomplete'],
    [{ exit_code: 124, timed_out: true }, 'incomplete'],
  ])('maps execution result %p to %s', (artifact, expected) => {
    expect(getCodeArtifactGenerationStatus(artifact)).toBe(expected);
  });
});
