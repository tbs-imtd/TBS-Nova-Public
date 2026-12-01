const crypto = require('crypto');
const fetch = require('node-fetch');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { tool } = require('@librechat/agents/langchain/tools');
const {
  createCodeInterpreterMeteringRequest,
  recordCodeInterpreterServiceUsage,
} = require('../ServiceUsageService');
const {
  Constants,
  BashExecutionToolName,
  getCodeBaseURL,
  emptyOutputMessage,
  resolveCodeApiAuthHeaders,
  appendTmpScratchReminder,
  buildCodeApiHttpErrorMessage,
  buildBashExecutionToolSchema,
  appendCodeSessionFileSummary,
  appendFailedExecutionFileReminder,
  buildBashExecutionToolDescription,
} = require('@librechat/agents');
const { isFrenchLocale } = require('~/server/utils/locale');

const CODE_FILE_MANIFEST_TOO_LARGE = 'code_file_manifest_too_large';
const OFFICE_ARTIFACT_RETRY_PREFIX = '[NOVA_ARTIFACT_RETRY] ';
const MAX_OFFICE_ARTIFACT_ATTEMPTS = 3;
/** Bounds the per-run retry state; file names are model-chosen. */
const MAX_TRACKED_OFFICE_ARTIFACTS = 32;
const OFFICE_VALIDATION_PREFIX = '[office-validation] ';
/** Executor contract: a short lowercase hex SHA-256 prefix over one file's findings. */
const OFFICE_FINDINGS_FINGERPRINT = /^[0-9a-f]{8,64}$/;
const MAX_OFFICE_VALIDATION_SCAN_CHARS = 128 * 1024;
const MAX_OFFICE_VALIDATION_REPORT_CHARS = 64 * 1024;
const MAX_OFFICE_VALIDATION_LINE_CHARS = 2048;
const OFFICE_ARTIFACT_EXTENSIONS = new Set([
  'pptx',
  'pptm',
  'potx',
  'potm',
  'xlsx',
  'xlsm',
  'xltx',
  'xltm',
]);
const OFFICE_ARTIFACT_RETRY_DESCRIPTION =
  'If CodeAPI reports an [office-validation] failure, fix the generation code and call this ' +
  'tool again. Do not publish a file while Nova asks for another attempt for it. After a ' +
  "file's third failed compatibility attempt, or earlier when it repeats its previous " +
  'findings, publish its latest version and warn that Office may repair it on first open.';

async function buildNovaCodeApiErrorMessage(response, req) {
  try {
    const payload = await response.clone().json();
    if (payload?.error === CODE_FILE_MANIFEST_TOO_LARGE) {
      return isFrenchLocale(req)
        ? 'Le nombre ou la taille des fichiers dépasse la limite du mode Travail. Réduisez les fichiers joints et réessayez.'
        : 'The number or size of files exceeds the Work mode limit. Reduce the attached files and try again.';
    }
  } catch {
    // Fall through to the existing bounded CodeAPI diagnostic.
  }
  return buildCodeApiHttpErrorMessage('POST', response.url, response);
}
const { compactToolOutput, getStdoutMaxBytes, getStderrMaxBytes } = require('./compactToolOutput');

/**
 * Appended to the SDK-built `bash_tool` description so the model knows the
 * per-stream cap before it decides to dump a whole dataset.
 */
const OUTPUT_CAP_GUIDANCE =
  'Output is capped at about 8 KB per stream (head and tail kept); print shapes, heads, counts and summaries rather than whole datasets.';

/**
 * C0 controls other than tab, line feed and carriage return, plus DEL. Models sometimes emit
 * one where they mean punctuation (U+001F or U+0014 for a dash), and the bad byte then fails
 * far from its cause (python-docx: "All strings must be XML compatible"). A command that really
 * needs such a byte can spell it as an escape (`\x1b`, `\033`), which stays plain text here.
 */
// eslint-disable-next-line no-control-regex
const DISALLOWED_COMMAND_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const CONTROL_CHAR_EXCERPT_RADIUS = 24;

function formatCodePoint(char) {
  return `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
}

/** Renders every control character in an excerpt visibly so the model can see what it sent. */
function makeControlCharsVisible(text) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001F\u007F]/g, (char) => {
    if (char === '\n') {
      return '\\n';
    }
    if (char === '\r') {
      return '\\r';
    }
    if (char === '\t') {
      return '\\t';
    }
    return `<${formatCodePoint(char)}>`;
  });
}

/**
 * Returns a model-facing refusal when `command` contains a disallowed control character, or
 * null when it may run. Pure: no executor call and no retry-state change happen on refusal.
 *
 * @param {unknown} command
 * @returns {string | null}
 */
function findCommandControlCharacterProblem(command) {
  if (typeof command !== 'string') {
    return null;
  }
  const matches = command.match(DISALLOWED_COMMAND_CONTROL_CHARS);
  if (!matches) {
    return null;
  }
  const index = command.search(DISALLOWED_COMMAND_CONTROL_CHARS);
  const before = command.slice(0, index);
  const line = before.split('\n').length;
  const column = index - before.lastIndexOf('\n');
  const start = Math.max(0, index - CONTROL_CHAR_EXCERPT_RADIUS);
  const end = Math.min(command.length, index + 1 + CONTROL_CHAR_EXCERPT_RADIUS);
  const excerpt =
    (start > 0 ? '…' : '') +
    makeControlCharsVisible(command.slice(start, end)) +
    (end < command.length ? '…' : '');
  const count = matches.length;
  return (
    `Command not run: it contains ${count} control character${count === 1 ? '' : 's'} ` +
    `that cannot appear in a command. The first is ${formatCodePoint(command[index])} at line ` +
    `${line}, column ${column}: ${excerpt}\n` +
    'This is usually a dash or other punctuation that was encoded wrongly. Resend the same ' +
    'command with the intended character (for example "-" or "–"). If a control byte is really ' +
    'needed, write it as an escape such as \\x1b or \\033 instead of the raw character.'
  );
}

function getExecutionStatus(result) {
  const code = Number.isInteger(result.code) ? result.code : null;
  const statusText = `${result.status ?? ''} ${result.message ?? ''}`;
  const timedOut = code === 124 || /timed?\s*out|timeout/i.test(statusText);

  if (!timedOut && (code == null || code === 0)) {
    return { code, timedOut: false, output: '' };
  }

  const lines = [];
  if (timedOut) {
    lines.push('timed_out: true');
  }
  if (code != null) {
    lines.push(`exit_code: ${code}`);
  }
  return { code, timedOut, output: `${lines.join('\n')}\n` };
}

function appendPublishArtifactReminder(output, files) {
  const generated = (files ?? []).filter((file) => file && file.inherited !== true && file.name);
  if (generated.length === 0) {
    return output;
  }

  const paths = generated.map((file) =>
    file.name.startsWith('/') ? file.name : `/mnt/data/${file.name}`,
  );
  return `${output}\n\nGenerated files stay supporting until published. Call publish_artifact with their exact sandbox paths when a file is the completed deliverable:\n${paths
    .map((filePath) => `- ${filePath}`)
    .join('\n')}`;
}

function generatedOfficeFileNames(files) {
  return new Set(
    (files ?? [])
      .filter((file) => file && file.inherited !== true && typeof file.name === 'string')
      .map((file) => file.name)
      .filter((name) => {
        const extension = name.split('.').pop()?.toLowerCase() ?? '';
        return OFFICE_ARTIFACT_EXTENSIONS.has(extension);
      }),
  );
}

/**
 * Raw stdout is model-influenced and may be large, so the retry parser only looks at its tail.
 * CodeAPI appends the marker and report after the program's own output, and the sandbox caps
 * stdout well below this window.
 */
function officeValidationScanLines(stdout) {
  if (stdout.length <= MAX_OFFICE_VALIDATION_SCAN_CHARS) {
    return stdout.split(/\r?\n/);
  }
  const lines = stdout.slice(-MAX_OFFICE_VALIDATION_SCAN_CHARS).split(/\r?\n/);
  // The first line of a truncated window is partial; never treat it as a marker or report line.
  return lines.slice(1);
}

function hashText(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Collects the `[office-validation]` report lines (bounded) and, per payload file name, the
 * section introduced by a line that is exactly `[office-validation] <name>`.
 *
 * @param {string[]} lines
 * @param {Set<string>} payloadNames every file name listed in the retry payload
 * @returns {{ block: string, sections: Map<string, string> }}
 */
function collectOfficeValidationReport(lines, payloadNames) {
  const reportLines = [];
  const sections = new Map();
  let reportChars = 0;
  let currentName = null;
  for (const rawLine of lines) {
    if (!rawLine.startsWith(OFFICE_VALIDATION_PREFIX)) {
      continue;
    }
    const line = rawLine.slice(0, MAX_OFFICE_VALIDATION_LINE_CHARS).trimEnd();
    reportChars += line.length + 1;
    if (reportChars > MAX_OFFICE_VALIDATION_REPORT_CHARS) {
      break;
    }
    reportLines.push(line);

    const headerName = line.slice(OFFICE_VALIDATION_PREFIX.length);
    if (payloadNames.has(headerName)) {
      currentName = headerName;
      // A repeated header (another report in the window) starts that file's section afresh.
      sections.set(currentName, [line]);
      continue;
    }
    if (currentName != null && /^\s/.test(headerName)) {
      sections.get(currentName).push(line);
      continue;
    }
    currentName = null;
  }

  const sectionText = new Map();
  for (const [name, sectionLines] of sections) {
    sectionText.set(name, sectionLines.join('\n'));
  }
  return { block: reportLines.join('\n'), sections: sectionText };
}

/**
 * The comparison key for one file's findings, from the most to the least exact source: the
 * executor's fingerprint, then the file's own `[office-validation]` section (or the whole block
 * when the section cannot be isolated), then the set of reasons. Locations are part of the
 * report, so the same rule in a different place does not compare equal unless only reasons are
 * available. Raw stdout is hashed, never stored or logged.
 */
function officeArtifactFindingsKey(file, reasons, report) {
  if (typeof file.fingerprint === 'string' && OFFICE_FINDINGS_FINGERPRINT.test(file.fingerprint)) {
    return `fingerprint:${file.fingerprint}`;
  }
  const section = report.sections.get(file.name);
  if (section) {
    return `report:${hashText(section)}`;
  }
  if (report.block) {
    return `report:${hashText(report.block)}`;
  }
  return `reasons:${hashText(JSON.stringify([...new Set(reasons)].sort()))}`;
}

function parseOfficeArtifactRetrySignal(stdout, files) {
  if (typeof stdout !== 'string' || stdout === '') {
    return null;
  }

  const generatedNames = generatedOfficeFileNames(files);
  if (generatedNames.size === 0) {
    return null;
  }

  const lines = officeValidationScanLines(stdout);
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index];
    if (!line.startsWith(OFFICE_ARTIFACT_RETRY_PREFIX)) {
      continue;
    }
    let payload;
    try {
      payload = JSON.parse(line.slice(OFFICE_ARTIFACT_RETRY_PREFIX.length));
    } catch {
      // Ignore malformed stdout that merely resembles CodeAPI's internal marker.
      continue;
    }
    if (payload?.version !== 1 || !Array.isArray(payload.files)) {
      continue;
    }
    const signalled = payload.files
      .filter(
        (file) =>
          file &&
          typeof file.name === 'string' &&
          generatedNames.has(file.name) &&
          typeof file.format === 'string' &&
          OFFICE_ARTIFACT_EXTENSIONS.has(file.format.toLowerCase()),
      )
      .slice(0, MAX_TRACKED_OFFICE_ARTIFACTS);
    if (signalled.length === 0) {
      return null;
    }

    const payloadNames = new Set(
      payload.files
        .filter((file) => file && typeof file.name === 'string')
        .map((file) => file.name),
    );
    const report = collectOfficeValidationReport(lines, payloadNames);
    return {
      version: 1,
      files: signalled.map((file) => {
        const reasons = Array.isArray(file.reasons)
          ? file.reasons
              .filter((reason) => typeof reason === 'string')
              .slice(0, 8)
              .map((reason) => reason.slice(0, 160))
          : [];
        return {
          name: file.name,
          format: file.format.toLowerCase(),
          reasons,
          findingsKey: officeArtifactFindingsKey(file, reasons, report),
        };
      }),
    };
  }
  return null;
}

function createOfficeArtifactRetryState() {
  return { files: new Map() };
}

/**
 * Inserts or refreshes one file's entry as the most recent, keeping at most
 * MAX_TRACKED_OFFICE_ARTIFACTS names: file names are model-chosen, so the map must stay bounded.
 */
function rememberOfficeArtifact(files, name, entry) {
  files.delete(name);
  files.set(name, entry);
  while (files.size > MAX_TRACKED_OFFICE_ARTIFACTS) {
    files.delete(files.keys().next().value);
  }
}

/**
 * Pure transition for the Office compatibility retry loop of one tool instance (one agent run).
 * State is kept per file name, so one file's history never decides another file's outcome.
 *
 * - Failed or timed-out runs change nothing.
 * - Each signalled file's attempts increment (capped at MAX_OFFICE_ARTIFACT_ATTEMPTS). It is
 *   final when it reaches the cap or repeats its previous findings, pending otherwise.
 * - A generated Office file that comes back without a signal clears only its own state.
 *
 * @param {{ files: Map<string, { attempts: number, findingsKey: string }> } | undefined} state
 * @param {Record<string, unknown>} result CodeAPI execution result
 * @returns {{ files: Map<string, { attempts: number, findingsKey: string }>,
 *   retry: { maxAttempts: number, files: Array<{ name: string, format: string,
 *   reasons: string[], attempt: number, repeated: boolean, final: boolean }> } | null }}
 */
function updateOfficeArtifactRetryState(state, result) {
  const previousFiles = state?.files ?? new Map();
  const executionStatus = getExecutionStatus(result);
  const failed =
    executionStatus.timedOut || (executionStatus.code != null && executionStatus.code !== 0);
  if (failed) {
    return { files: previousFiles, retry: null };
  }

  const generatedNames = generatedOfficeFileNames(result.files);
  if (generatedNames.size === 0) {
    return { files: previousFiles, retry: null };
  }

  const signal = parseOfficeArtifactRetrySignal(result.stdout, result.files);
  const files = new Map(previousFiles);
  const signalledNames = new Set(signal ? signal.files.map((file) => file.name) : []);
  for (const name of generatedNames) {
    if (!signalledNames.has(name)) {
      files.delete(name);
    }
  }
  if (!signal) {
    return { files, retry: null };
  }

  const retryFiles = signal.files.map((file) => {
    const previous = previousFiles.get(file.name);
    const attempt = Math.min((previous?.attempts ?? 0) + 1, MAX_OFFICE_ARTIFACT_ATTEMPTS);
    const repeated = previous != null && previous.findingsKey === file.findingsKey;
    rememberOfficeArtifact(files, file.name, { attempts: attempt, findingsKey: file.findingsKey });
    return {
      name: file.name,
      format: file.format,
      reasons: file.reasons,
      attempt,
      repeated,
      final: repeated || attempt >= MAX_OFFICE_ARTIFACT_ATTEMPTS,
    };
  });
  return {
    files,
    retry: { maxAttempts: MAX_OFFICE_ARTIFACT_ATTEMPTS, files: retryFiles },
  };
}

function appendOfficeArtifactRetryInstruction(output, retry) {
  const pending = retry.files.filter((file) => !file.final);
  const final = retry.files.filter((file) => file.final);
  let finalOutput = output;

  if (pending.length > 0) {
    const pendingList = pending
      .map((file) => `${file.name} (attempt ${file.attempt} of ${retry.maxAttempts})`)
      .join(', ');
    finalOutput +=
      `\n\n[office-artifact-retry] Compatibility failed for: ${pendingList}. Fix the ` +
      'generating code using the [office-validation] diagnostics and regenerate these files ' +
      'with bash_tool now. Do not call publish_artifact for them, and do not ask the user ' +
      'to retry.';
  }

  if (final.length > 0) {
    // A repeat needs a previous attempt, so it can only stop the loop from attempt 2 on.
    const finalList = final
      .map((file) =>
        file.repeated && file.attempt < retry.maxAttempts
          ? `${file.name} (after ${file.attempt} attempts, with the same findings as the ` +
            'previous attempt)'
          : `${file.name} (after ${file.attempt} attempts)`,
      )
      .join(', ');
    finalOutput +=
      `\n\n[office-artifact-degraded] Compatibility still failed for: ${finalList}. Publish ` +
      'the latest candidate of these files now so the user still receives them. In the final ' +
      "response, warn in the user's language that PowerPoint or Office may ask to repair " +
      'them on first open.';
  }
  return finalOutput;
}

/**
 * Builds the single model-facing (and UI-persisted) string for one bash
 * execution. Each stream is compacted independently to a byte budget, so a
 * 64KB `df.to_string()` dump no longer rides along in every later turn.
 *
 * @param {{ stdout?: string, stderr?: string, code?: number, status?: string,
 *   message?: string, files?: Array<Record<string, unknown>> }} result
 * @param {string} command
 * @returns {{ output: string, executionStatus: { code: number | null,
 *   timedOut: boolean, output: string }, omittedBytes: number }}
 */
function formatBashExecutionResult(result, command, officeArtifactRetry = null) {
  const stdout = compactToolOutput(result.stdout, { maxBytes: getStdoutMaxBytes() });
  const stderr = compactToolOutput(result.stderr, { maxBytes: getStderrMaxBytes() });
  const omittedBytes = stdout.omittedBytes + stderr.omittedBytes;

  let output = stdout.text ? `stdout:\n${stdout.text}\n` : emptyOutputMessage;
  if (stderr.text) {
    output += `stderr:\n${stderr.text}\n`;
  }

  const executionStatus = getExecutionStatus(result);
  output += executionStatus.output;
  const failed =
    executionStatus.timedOut || (executionStatus.code != null && executionStatus.code !== 0);
  if (failed) {
    output = appendFailedExecutionFileReminder(output, command);
  }

  const decoratedOutput = appendCodeSessionFileSummary(
    appendTmpScratchReminder(output, command),
    result.files,
  );
  let finalOutput = decoratedOutput;
  if (!failed) {
    // Never invite publishing a file that still has a compatibility retry pending.
    const pendingNames = new Set(
      (officeArtifactRetry?.files ?? []).filter((file) => !file.final).map((file) => file.name),
    );
    const publishable =
      pendingNames.size === 0
        ? result.files
        : (result.files ?? []).filter((file) => !pendingNames.has(file?.name));
    finalOutput = appendPublishArtifactReminder(finalOutput, publishable);
    if (officeArtifactRetry) {
      finalOutput = appendOfficeArtifactRetryInstruction(finalOutput, officeArtifactRetry);
    }
  }

  return {
    output: finalOutput,
    executionStatus,
    omittedBytes,
  };
}

function createNovaBashExecutionTool(params = {}) {
  const endpoint = `${getCodeBaseURL()}/exec`;
  let officeArtifactRetryState = createOfficeArtifactRetryState();

  return tool(
    async (rawInput, config) => {
      const {
        req,
        authHeaders,
        statefulSessions: _statefulSessions,
        ...executionParams
      } = params ?? {};
      void _statefulSessions;

      const { command, runtime_session_hint: _ignoredModelHint, ...rest } = rawInput;
      void _ignoredModelHint;
      const { session_id, _injected_files, _runtime_session_hint } = config.toolCall ?? {};

      // Refuse before any executor call; no session, file or retry state changes on this path.
      const controlCharacterProblem = findCommandControlCharacterProblem(command);
      if (controlCharacterProblem) {
        return [controlCharacterProblem, { rejected: 'control_characters' }];
      }

      const postData = {
        lang: 'bash',
        code: command,
        ...rest,
        ...executionParams,
      };
      if (typeof _runtime_session_hint === 'string' && _runtime_session_hint !== '') {
        postData.runtime_session_hint = _runtime_session_hint;
      }
      if (Array.isArray(_injected_files) && _injected_files.length > 0) {
        postData.files = _injected_files;
      }

      const meteringRequest = req
        ? createCodeInterpreterMeteringRequest(req, 'execute_code')
        : null;
      let response;
      let result;
      let usageRecorded = false;

      try {
        const resolvedAuthHeaders = await resolveCodeApiAuthHeaders(authHeaders);
        const fetchOptions = {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'LibreChat/1.0',
            ...meteringRequest?.headers,
            ...resolvedAuthHeaders,
          },
          body: JSON.stringify(postData),
        };
        if (process.env.PROXY) {
          fetchOptions.agent = new HttpsProxyAgent(process.env.PROXY);
        }

        response = await fetch(endpoint, fetchOptions);
        if (!response.ok) {
          if (meteringRequest) {
            await recordCodeInterpreterServiceUsage({ req, response, meteringRequest });
            usageRecorded = true;
          }
          throw new Error(await buildNovaCodeApiErrorMessage(response, req));
        }

        result = await response.json();
        if (meteringRequest) {
          await recordCodeInterpreterServiceUsage({ req, response, result, meteringRequest });
          usageRecorded = true;
        }
        const retryState = updateOfficeArtifactRetryState(officeArtifactRetryState, result);
        officeArtifactRetryState = { files: retryState.files };
        const { output, executionStatus, omittedBytes } = formatBashExecutionResult(
          result,
          command,
          retryState.retry,
        );
        const runtime =
          result.runtime_session_id == null
            ? {}
            : {
                runtime_session_id: result.runtime_session_id,
                runtime_status: result.runtime_status,
              };
        const artifact = {
          session_id: result.session_id ?? session_id,
          ...(Array.isArray(result.files) && result.files.length > 0 && { files: result.files }),
          ...runtime,
          ...(executionStatus.code != null && { exit_code: executionStatus.code }),
          ...(executionStatus.timedOut && { timed_out: true }),
          ...(omittedBytes > 0 && { output_omitted_bytes: omittedBytes }),
        };
        return [output, artifact];
      } catch (error) {
        if (meteringRequest && !usageRecorded) {
          await recordCodeInterpreterServiceUsage({
            req,
            response: response ?? { status: 500, headers: {} },
            result,
            meteringRequest,
          });
        }
        const message = appendFailedExecutionFileReminder(error?.message ?? '', command);
        throw new Error(`Execution error:\n\n${message}`);
      }
    },
    {
      name: BashExecutionToolName,
      description: `${buildBashExecutionToolDescription({
        statefulSessions: params?.statefulSessions,
      })}\n\n${OUTPUT_CAP_GUIDANCE}\n\n${OFFICE_ARTIFACT_RETRY_DESCRIPTION}`,
      schema: buildBashExecutionToolSchema(params ?? undefined),
      responseFormat: Constants.CONTENT_AND_ARTIFACT,
    },
  );
}

module.exports = {
  OUTPUT_CAP_GUIDANCE,
  getExecutionStatus,
  formatBashExecutionResult,
  findCommandControlCharacterProblem,
  parseOfficeArtifactRetrySignal,
  createOfficeArtifactRetryState,
  updateOfficeArtifactRetryState,
  appendPublishArtifactReminder,
  MAX_TRACKED_OFFICE_ARTIFACTS,
  buildNovaCodeApiErrorMessage,
  createNovaBashExecutionTool,
};
