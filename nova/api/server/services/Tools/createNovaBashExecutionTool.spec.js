jest.mock('node-fetch', () => jest.fn());

const fetch = require('node-fetch');
const {
  getExecutionStatus,
  formatBashExecutionResult,
  createNovaBashExecutionTool,
  buildNovaCodeApiErrorMessage,
  findCommandControlCharacterProblem,
  MAX_TRACKED_OFFICE_ARTIFACTS,
  parseOfficeArtifactRetrySignal,
  createOfficeArtifactRetryState,
  updateOfficeArtifactRetryState,
} = require('./createNovaBashExecutionTool');

const officeRetryStdout =
  '[NOVA_ARTIFACT_RETRY] ' +
  JSON.stringify({
    version: 1,
    files: [
      {
        name: 'deck.pptx',
        format: 'pptx',
        reasons: ['notes master shares a slide-master theme'],
      },
    ],
  });

describe('createNovaBashExecutionTool', () => {
  describe('getExecutionStatus', () => {
    it('keeps successful executions unchanged', () => {
      expect(getExecutionStatus({ code: 0 })).toEqual({ code: 0, timedOut: false, output: '' });
    });

    it('preserves a non-zero exit code', () => {
      expect(getExecutionStatus({ code: 17 })).toEqual({
        code: 17,
        timedOut: false,
        output: 'exit_code: 17\n',
      });
    });

    it('classifies CodeAPI timeout exit code 124', () => {
      expect(getExecutionStatus({ code: 124 })).toEqual({
        code: 124,
        timedOut: true,
        output: 'timed_out: true\nexit_code: 124\n',
      });
    });
  });

  it('keeps stdout, stderr, and terminal status in the persisted output', () => {
    const { output, executionStatus } = formatBashExecutionResult(
      {
        stdout: 'before failure\n',
        stderr: 'bad command\n',
        code: 17,
        files: [],
      },
      'echo before failure; exit 17',
    );

    expect(output).toContain('stdout:\nbefore failure');
    expect(output).toContain('stderr:\nbad command');
    expect(output).toContain('exit_code: 17');
    expect(executionStatus).toEqual({ code: 17, timedOut: false, output: 'exit_code: 17\n' });
  });

  it('compacts an oversized stdout dump in the model-facing result', () => {
    /* Mirrors the observed worst case: a `df.to_string()` dump that only
     * stopped at the sandbox's 64KB output ceiling. */
    const dump = `${'0123456789'.repeat(6)}\n`.repeat(1050);
    expect(Buffer.byteLength(dump, 'utf8')).toBeGreaterThan(60 * 1024);

    const { output, omittedBytes } = formatBashExecutionResult(
      { stdout: dump, stderr: '', code: 0, files: [] },
      'python -c "print(df.to_string())"',
    );

    expect(output.startsWith('stdout:\n0123456789')).toBe(true);
    expect(output).toContain('lines omitted; do not re-print the whole output');
    expect(omittedBytes).toBeGreaterThan(50 * 1024);
    expect(Buffer.byteLength(output, 'utf8')).toBeLessThan(8 * 1024);
  });

  it('does not instruct the model to publish files from a failed execution', () => {
    const { output } = formatBashExecutionResult(
      {
        stdout: '',
        stderr: 'validation failed\n',
        code: 1,
        files: [{ name: 'partial.xlsx', id: 'partial-file' }],
      },
      'python build_report.py',
    );

    expect(output).not.toContain('publish_artifact');
  });

  it('accepts a retry marker only for an Office file returned by CodeAPI', () => {
    expect(
      parseOfficeArtifactRetrySignal(officeRetryStdout, [
        { name: 'deck.pptx', id: 'generated-deck' },
      ]),
    ).toEqual({
      version: 1,
      files: [
        {
          name: 'deck.pptx',
          format: 'pptx',
          reasons: ['notes master shares a slide-master theme'],
          findingsKey: expect.stringMatching(/^reasons:[0-9a-f]{64}$/),
        },
      ],
    });
    expect(
      parseOfficeArtifactRetrySignal(officeRetryStdout, [
        { name: 'different.pptx', id: 'generated-deck' },
      ]),
    ).toBeNull();
    expect(parseOfficeArtifactRetrySignal('[NOVA_ARTIFACT_RETRY] nope', [])).toBeNull();
  });

  describe('updateOfficeArtifactRetryState', () => {
    const initialState = createOfficeArtifactRetryState();
    const command = 'node /mnt/data/scripts/build.js';
    const failedResult = {
      stdout: '',
      stderr: 'SyntaxError',
      code: 1,
      files: [{ name: 'deck.pptx', id: 'generated-deck' }],
    };

    /** A successful result that generated `names` without any compatibility finding. */
    const clean = (...names) => ({
      stdout: 'generated',
      code: 0,
      files: names.map((name) => ({ name, id: `generated-${name}` })),
    });

    /**
     * A successful CodeAPI result whose retry marker lists `findings` by file name. Each value is
     * either a reasons array or `{ reasons, fingerprint, report }`, where `report` holds that
     * file's indented `[office-validation]` lines. `extraFiles` are generated without a finding.
     */
    const signalled = (findings, extraFiles = []) => {
      const names = Object.keys(findings);
      const entries = names.map((name) => {
        const value = findings[name];
        return Array.isArray(value) ? { reasons: value } : value;
      });
      const report = names.some((_name, index) => entries[index].report)
        ? [
            '[office-validation] The file(s) below were saved, but Office will prompt to repair them.',
            '[office-validation] Please fix the code and write them again.',
            ...names.flatMap((name, index) => [
              `[office-validation] ${name}`,
              ...(entries[index].report ?? []).map((line) => `[office-validation]   ${line}`),
            ]),
          ]
        : [];
      return {
        stdout: [
          'build complete',
          '[NOVA_ARTIFACT_RETRY] ' +
            JSON.stringify({
              version: 1,
              files: names.map((name, index) => ({
                name,
                format: name.split('.').pop(),
                reasons: entries[index].reasons,
                ...(entries[index].fingerprint !== undefined && {
                  fingerprint: entries[index].fingerprint,
                }),
              })),
            }),
          ...report,
        ].join('\n'),
        code: 0,
        files: [...names, ...extraFiles].map((name) => ({ name, id: `generated-${name}` })),
      };
    };

    /** Runs results through the transition in order, returning every intermediate state. */
    const run = (...results) => {
      const states = [];
      let state = initialState;
      for (const result of results) {
        state = updateOfficeArtifactRetryState(state, result);
        states.push(state);
      }
      return states;
    };

    const fileRetry = (state, name) => state.retry?.files.find((file) => file.name === name);

    it('counts changing compatibility failures up to three and resets after a valid result', () => {
      const [first, second, third, reset] = run(
        signalled({ 'deck.pptx': ['duplicate_shape_id'] }),
        signalled({ 'deck.pptx': ['duplicate_shape_id', 'notes_master_order'] }),
        signalled({ 'deck.pptx': ['notes_master_order'] }),
        clean('deck.pptx'),
      );
      expect([first, second, third].map((state) => fileRetry(state, 'deck.pptx').attempt)).toEqual([
        1, 2, 3,
      ]);
      expect(fileRetry(second, 'deck.pptx')).toMatchObject({ repeated: false, final: false });
      expect(fileRetry(third, 'deck.pptx')).toMatchObject({ repeated: false, final: true });
      expect(reset.retry).toBeNull();
      expect(reset.files.size).toBe(0);
    });

    it('treats identical findings on the second attempt as final, ignoring reason order', () => {
      const secondResult = signalled({
        'deck.pptx': ['notes_master_order', 'duplicate_shape_id'],
      });
      const [first, second] = run(
        signalled({ 'deck.pptx': ['duplicate_shape_id', 'notes_master_order'] }),
        secondResult,
      );
      expect(fileRetry(first, 'deck.pptx')).toMatchObject({ attempt: 1, repeated: false });
      expect(fileRetry(second, 'deck.pptx')).toMatchObject({
        attempt: 2,
        repeated: true,
        final: true,
      });

      const { output } = formatBashExecutionResult(secondResult, command, second.retry);
      expect(output).toContain('Call publish_artifact');
      expect(output).toContain(
        '[office-artifact-degraded] Compatibility still failed for: deck.pptx (after 2 ' +
          'attempts, with the same findings as the previous attempt).',
      );
      expect(output).not.toContain('[office-artifact-retry]');
    });

    it.each([
      [
        'different reasons',
        { 'deck.pptx': ['duplicate_shape_id'] },
        { 'deck.pptx': ['notes_master_order'] },
      ],
      [
        'the same rule in a different place',
        {
          'deck.pptx': {
            reasons: ['negative shape extents'],
            report: ['negative shape extents - 1 part(s)', '  ppt/slides/slide1.xml: cx="-1"'],
          },
        },
        {
          'deck.pptx': {
            reasons: ['negative shape extents'],
            report: ['negative shape extents - 1 part(s)', '  ppt/slides/slide2.xml: cx="-1"'],
          },
        },
      ],
      [
        'the same rule with a different fingerprint',
        { 'deck.pptx': { reasons: ['negative shape extents'], fingerprint: '0123456789abcdef' } },
        { 'deck.pptx': { reasons: ['negative shape extents'], fingerprint: 'fedcba9876543210' } },
      ],
    ])('still allows a third attempt after %s on the second', (_label, before, after) => {
      const afterResult = signalled(after);
      const [, second] = run(signalled(before), afterResult);
      expect(fileRetry(second, 'deck.pptx')).toMatchObject({ attempt: 2, repeated: false });

      const { output } = formatBashExecutionResult(afterResult, command, second.retry);
      expect(output).toContain(
        '[office-artifact-retry] Compatibility failed for: deck.pptx (attempt 2 of 3).',
      );
      expect(output).not.toContain('Call publish_artifact');
      expect(output).not.toContain('[office-artifact-degraded]');
    });

    it('stops on an identical fingerprint even when the report text differs', () => {
      const [, second] = run(
        signalled({
          'deck.pptx': {
            reasons: ['negative shape extents'],
            fingerprint: '0123456789abcdef',
            report: ['ppt/slides/slide1.xml: cx="-1"'],
          },
        }),
        signalled({
          'deck.pptx': {
            reasons: ['negative shape extents'],
            fingerprint: '0123456789abcdef',
            report: ['ppt/slides/slide1.xml: cx="-2"'],
          },
        }),
      );
      expect(fileRetry(second, 'deck.pptx')).toMatchObject({ attempt: 2, repeated: true });
    });

    it('stops on an identical per-file report section without a fingerprint', () => {
      const report = ['negative shape extents - 1 part(s)', '  ppt/slides/slide1.xml: cx="-1"'];
      const [, second] = run(
        signalled({
          'deck.pptx': { reasons: ['negative shape extents'], report },
          'book.xlsx': { reasons: ['shared strings'], report: ['xl/sharedStrings.xml: count=1'] },
        }),
        signalled({
          'deck.pptx': { reasons: ['negative shape extents'], report },
          'book.xlsx': { reasons: ['shared strings'], report: ['xl/sharedStrings.xml: count=2'] },
        }),
      );
      expect(fileRetry(second, 'deck.pptx')).toMatchObject({ repeated: true, final: true });
      expect(fileRetry(second, 'book.xlsx')).toMatchObject({ repeated: false, final: false });
    });

    it.each([
      ['uppercase hex', 'ABCDEF0123456789'],
      ['too short', 'abc123'],
      ['not hex', 'zzzzzzzzzzzzzzzz'],
      ['too long', 'a'.repeat(65)],
      ['not a string', 1234567890],
    ])('ignores a malformed fingerprint (%s) and compares the report instead', (_label, bad) => {
      const findings = (line) => ({
        'deck.pptx': { reasons: ['negative shape extents'], fingerprint: bad, report: [line] },
      });
      expect(
        parseOfficeArtifactRetrySignal(signalled(findings('x')).stdout, clean('deck.pptx').files)
          .files[0].findingsKey,
      ).toMatch(/^report:/);

      const [, second] = run(
        signalled(findings('ppt/slides/slide1.xml')),
        signalled(findings('ppt/slides/slide2.xml')),
      );
      expect(fileRetry(second, 'deck.pptx')).toMatchObject({ attempt: 2, repeated: false });
    });

    it('keeps independent histories for two files', () => {
      const [first, second, third] = run(
        signalled({ 'deck.pptx': ['duplicate_shape_id'] }),
        signalled({ 'book.xlsx': ['shared_strings'] }),
        signalled({ 'deck.pptx': ['notes_master_order'], 'book.xlsx': ['shared_strings'] }),
      );
      expect(fileRetry(first, 'deck.pptx')).toMatchObject({ attempt: 1, final: false });
      expect(fileRetry(second, 'book.xlsx')).toMatchObject({ attempt: 1, final: false });
      expect(fileRetry(third, 'deck.pptx')).toMatchObject({ attempt: 2, final: false });
      expect(fileRetry(third, 'book.xlsx')).toMatchObject({
        attempt: 2,
        repeated: true,
        final: true,
      });
    });

    it('gives a new workbook a first-attempt retry after a deck was published degraded', () => {
      const [, , degraded, workbook] = run(
        signalled({ 'deck.pptx': ['duplicate_shape_id'] }),
        signalled({ 'deck.pptx': ['notes_master_order'] }),
        signalled({ 'deck.pptx': ['slide_layout'] }),
        signalled({ 'book.xlsx': ['shared_strings'] }),
      );
      expect(fileRetry(degraded, 'deck.pptx')).toMatchObject({ attempt: 3, final: true });
      expect(workbook.retry.files).toEqual([
        expect.objectContaining({ name: 'book.xlsx', attempt: 1, final: false }),
      ]);

      const { output } = formatBashExecutionResult(
        signalled({ 'book.xlsx': ['shared_strings'] }),
        command,
        workbook.retry,
      );
      expect(output).toContain('Compatibility failed for: book.xlsx (attempt 1 of 3).');
      expect(output).not.toContain('Call publish_artifact');
    });

    it('asks for a retry of pending files and offers to publish only the others', () => {
      const result = signalled(
        { 'deck.pptx': ['duplicate_shape_id'], 'book.xlsx': ['shared_strings'] },
        ['chart.png'],
      );
      const [, second] = run(signalled({ 'book.xlsx': ['shared_strings'] }), result);
      expect(fileRetry(second, 'deck.pptx')).toMatchObject({ attempt: 1, final: false });
      expect(fileRetry(second, 'book.xlsx')).toMatchObject({ attempt: 2, final: true });

      const { output } = formatBashExecutionResult(result, command, second.retry);
      expect(output).toContain(
        '[office-artifact-retry] Compatibility failed for: deck.pptx (attempt 1 of 3).',
      );
      expect(output).toContain(
        '[office-artifact-degraded] Compatibility still failed for: book.xlsx (after 2 ' +
          'attempts, with the same findings as the previous attempt).',
      );
      const reminder = output.slice(output.indexOf('Call publish_artifact'));
      expect(reminder).toContain('- /mnt/data/book.xlsx');
      expect(reminder).toContain('- /mnt/data/chart.png');
      expect(reminder).not.toContain('deck.pptx\n');
      expect(reminder).not.toContain('- /mnt/data/deck.pptx');
    });

    it("clears only a clean file's state", () => {
      const [, cleaned, next] = run(
        signalled({ 'deck.pptx': ['duplicate_shape_id'], 'book.xlsx': ['shared_strings'] }),
        clean('deck.pptx'),
        signalled({ 'deck.pptx': ['duplicate_shape_id'], 'book.xlsx': ['shared_strings'] }),
      );
      expect([...cleaned.files.keys()]).toEqual(['book.xlsx']);
      expect(fileRetry(next, 'deck.pptx')).toMatchObject({ attempt: 1, repeated: false });
      expect(fileRetry(next, 'book.xlsx')).toMatchObject({ attempt: 2, repeated: true });
    });

    it('leaves the per-file state unchanged on failed and timed-out runs', () => {
      const findings = { 'deck.pptx': ['duplicate_shape_id'] };
      const [first, failed, timedOut, second] = run(
        signalled(findings),
        failedResult,
        { ...signalled(findings), code: 124 },
        signalled(findings),
      );
      expect(failed).toEqual({ files: first.files, retry: null });
      expect(timedOut).toEqual({ files: first.files, retry: null });
      expect(fileRetry(second, 'deck.pptx')).toMatchObject({ attempt: 2, repeated: true });
    });

    it('does not mutate the previous state', () => {
      const [first] = run(signalled({ 'deck.pptx': ['duplicate_shape_id'] }));
      const snapshot = [...first.files.entries()];
      updateOfficeArtifactRetryState(first, signalled({ 'book.xlsx': ['shared_strings'] }));
      updateOfficeArtifactRetryState(first, clean('deck.pptx'));
      expect([...first.files.entries()]).toEqual(snapshot);
    });

    it('keeps at most the most recent tracked file names', () => {
      const total = MAX_TRACKED_OFFICE_ARTIFACTS + 8;
      const results = Array.from({ length: total }, (_value, index) =>
        signalled({ [`deck-${index}.pptx`]: ['duplicate_shape_id'] }),
      );
      const states = run(...results);
      const last = states[states.length - 1];
      expect(last.files.size).toBe(MAX_TRACKED_OFFICE_ARTIFACTS);
      expect(last.files.has('deck-0.pptx')).toBe(false);
      expect(last.files.has(`deck-${total - 1}.pptx`)).toBe(true);

      const many = Object.fromEntries(
        Array.from({ length: total }, (_value, index) => [`book-${index}.xlsx`, ['x']]),
      );
      const [wide] = run(signalled(many));
      expect(wide.files.size).toBe(MAX_TRACKED_OFFICE_ARTIFACTS);
      expect(wide.retry.files).toHaveLength(MAX_TRACKED_OFFICE_ARTIFACTS);
    });
  });

  it('isolates each file section of the raw [office-validation] report', () => {
    const header = (name) => `[office-validation] ${name}`;
    const stdout = [
      '[NOVA_ARTIFACT_RETRY] ' +
        JSON.stringify({
          version: 1,
          files: [
            { name: 'a.pptx', format: 'pptx', reasons: ['r'] },
            { name: 'b.pptx', format: 'pptx', reasons: ['r'] },
          ],
        }),
      '[office-validation] The file(s) below were saved, but Office will prompt to repair them.',
      header('a.pptx'),
      '[office-validation]   r - 1 part(s)',
      '[office-validation]     ppt/slides/slide1.xml',
      header('b.pptx'),
      '[office-validation]   r - 1 part(s)',
      '[office-validation]     ppt/slides/slide1.xml',
    ].join('\n');
    const files = [{ name: 'a.pptx' }, { name: 'b.pptx' }];
    const [a, b] = parseOfficeArtifactRetrySignal(stdout, files).files;
    // Identical section bodies under different headers hash differently from the whole block.
    expect(a.findingsKey).toMatch(/^report:/);
    expect(a.findingsKey).not.toBe(b.findingsKey);

    const withoutB = parseOfficeArtifactRetrySignal(stdout.replace(header('b.pptx'), ''), files)
      .files[1];
    expect(withoutB.findingsKey).toMatch(/^report:/);
  });

  it('only scans a bounded tail of stdout for the retry marker', () => {
    const files = [{ name: 'deck.pptx', id: 'generated-deck' }];
    const filler = 'x'.repeat(200 * 1024);
    expect(parseOfficeArtifactRetrySignal(`${officeRetryStdout}\n${filler}`, files)).toBeNull();
    expect(parseOfficeArtifactRetrySignal(`${filler}\n${officeRetryStdout}`, files)).not.toBeNull();
  });

  it('preserves retry handling when the retry marker is omitted from oversized output', () => {
    const result = {
      stdout: `${'before\n'.repeat(6000)}${officeRetryStdout}\n${'after\n'.repeat(6000)}`,
      code: 0,
      files: [{ name: 'deck.pptx', id: 'generated-deck' }],
    };
    const retryState = updateOfficeArtifactRetryState(createOfficeArtifactRetryState(), result);
    const { output, omittedBytes } = formatBashExecutionResult(
      result,
      'python build_deck.py',
      retryState.retry,
    );

    expect(omittedBytes).toBeGreaterThan(0);
    expect(output).not.toContain('[NOVA_ARTIFACT_RETRY]');
    expect(output).toContain('Compatibility failed for: deck.pptx (attempt 1 of 3).');
    expect(output).toContain('regenerate these files with bash_tool now');
    expect(output).not.toContain('Call publish_artifact');
  });

  it('publishes the latest candidate with a repair warning after the third attempt', () => {
    const { output } = formatBashExecutionResult(
      {
        stdout: officeRetryStdout,
        code: 0,
        files: [{ name: 'deck.pptx', id: 'generated-deck' }],
      },
      'python build_deck.py',
      {
        maxAttempts: 3,
        files: [
          {
            name: 'deck.pptx',
            format: 'pptx',
            reasons: [],
            attempt: 3,
            repeated: false,
            final: true,
          },
        ],
      },
    );

    expect(output).toContain('Call publish_artifact');
    expect(output).toContain(
      'Compatibility still failed for: deck.pptx (after 3 attempts). Publish the latest candidate',
    );
    expect(output).toContain('may ask to repair them on first open');
  });

  it.each([
    ['en-CA', 'The number or size of files exceeds the Work mode limit.'],
    ['fr-CA', 'Le nombre ou la taille des fichiers dépasse la limite du mode Travail.'],
  ])('localizes oversized file-manifest guidance for %s', async (language, expected) => {
    const response = new Response(
      JSON.stringify({
        error: 'code_file_manifest_too_large',
        fileCount: 120,
        maxHeaderBytes: 114688,
      }),
      {
        status: 422,
        headers: { 'content-type': 'application/json' },
      },
    );

    await expect(
      buildNovaCodeApiErrorMessage(response, {
        cookies: { lang: language },
        headers: {},
      }),
    ).resolves.toContain(expected);
  });

  describe('control characters in a command', () => {
    /** The executor is the only faked boundary; each call answers with the next queued result. */
    const executorResults = [];
    const executorCommands = [];
    beforeEach(() => {
      executorResults.length = 0;
      executorCommands.length = 0;
      fetch.mockReset();
      fetch.mockImplementation(async (_url, options) => {
        executorCommands.push(JSON.parse(options.body).code);
        const result = executorResults.shift() ?? { stdout: 'ok\n', code: 0, files: [] };
        return { ok: true, json: async () => result };
      });
    });

    const invoke = (bashTool, command) =>
      bashTool.invoke({
        id: `call_${Math.random().toString(36).slice(2)}`,
        name: bashTool.name,
        args: { command },
        type: 'tool_call',
      });

    it('rejects a C0 control character with its code point, position, count and excerpt', () => {
      const command =
        "python3 - <<'PY'\ndoc.add_heading('Q3 Branch Budget Reconciliation \u001f Review " +
        "Summary')\ndoc.add_paragraph('Status \u0014 draft')\nPY";

      const message = findCommandControlCharacterProblem(command);

      expect(message).toContain('contains 2 control characters');
      expect(message).toContain('The first is U+001F at line 2, column 50');
      expect(message).toContain('Reconciliation <U+001F> Review');
      expect(message).not.toContain('\u001f');
      expect(message).toContain('Resend the same command with the intended character');
    });

    it.each([
      ['DEL', 'echo a\u007fb', 'U+007F'],
      ['ESC', "printf '\u001b[1mbold'", 'U+001B'],
      ['NUL', 'echo \u0000', 'U+0000'],
      ['form feed', 'echo a\u000cb', 'U+000C'],
    ])('rejects a raw %s', (_label, command, codePoint) => {
      expect(findCommandControlCharacterProblem(command)).toContain(
        `contains 1 control character that`,
      );
      expect(findCommandControlCharacterProblem(command)).toContain(`The first is ${codePoint}`);
    });

    it('lets tabs, line feeds, carriage returns and escaped control bytes through', () => {
      expect(
        findCommandControlCharacterProblem("printf 'a\\tb\\033[0m'\r\n\tcat <<'EOF'\nx – y\nEOF"),
      ).toBeNull();
    });

    it('makes no executor call and leaves the Office retry state untouched', async () => {
      const bashTool = createNovaBashExecutionTool();
      const deckResult = {
        stdout: officeRetryStdout,
        code: 0,
        files: [{ name: 'deck.pptx', id: 'generated-deck' }],
      };
      executorResults.push(deckResult, deckResult);

      const first = await invoke(bashTool, 'python build_deck.py');
      expect(first.content).toContain('deck.pptx (attempt 1 of 3)');

      const rejected = await invoke(bashTool, 'python -c "print(\'a \u001f b\')"');
      expect(rejected.content).toContain('Command not run');
      expect(rejected.artifact).toEqual({ rejected: 'control_characters' });
      expect(fetch).toHaveBeenCalledTimes(1);

      // The refusal neither reset nor advanced the deck's history: this is its second attempt.
      const second = await invoke(bashTool, 'python build_deck.py');
      expect(second.content).toContain(
        'deck.pptx (after 2 attempts, with the same findings as the previous attempt)',
      );
      expect(executorCommands).toEqual(['python build_deck.py', 'python build_deck.py']);
    });

    it('runs a command with tabs and newlines', async () => {
      const bashTool = createNovaBashExecutionTool();
      const result = await invoke(bashTool, 'echo a\tb\necho c');
      expect(result.content).toContain('stdout:\nok');
      expect(executorCommands).toEqual(['echo a\tb\necho c']);
    });
  });
});
