/**
 * Bounded head/tail compaction for code-execution tool output.
 *
 * A tool result is re-sent to the model as uncached input on every later
 * turn (and re-billed as a cache write on GPT-5.6), so one unbounded
 * `df.to_string()` dump is paid for repeatedly. This module keeps a
 * byte-bounded head and tail of a stream, states how much was dropped,
 * and re-surfaces the first causal error line that fell inside the
 * dropped middle so a mid-output traceback is never lost.
 *
 * Pure and dependency-free: no I/O, no logging, no persistence. The
 * budget governs the retained head + tail bytes; the marker line and the
 * optional error excerpt are overhead, and the tail is shrunk by that
 * overhead so the compacted string stays at or near the budget.
 */

/** Default byte budget for a compacted stdout stream. */
const DEFAULT_STDOUT_MAX_BYTES = 5120;
/** Default byte budget for a compacted stderr stream. */
const DEFAULT_STDERR_MAX_BYTES = 3072;
/** Fraction of the budget kept from the head; the rest is the tail. */
const DEFAULT_HEAD_RATIO = 0.6;
/** Hard ceiling on the error excerpt rescued from the omitted middle. */
const ERROR_EXCERPT_MAX_BYTES = 600;
/** Bytes of leading context kept before the matched error line. */
const ERROR_EXCERPT_LEAD_BYTES = 120;
/** Floor for the tail slice so overhead can never erase it entirely. */
const MIN_TAIL_BYTES = 64;
/**
 * Outputs that exceed the budget by less than this fraction of it pass through
 * untouched: eliding a few hundred bytes costs the model a re-fetch call that
 * re-sends the whole output, which is worse than the overage.
 */
const PASSTHROUGH_GRACE_RATIO = 0.5;
/** Slack covering marker digits growing when the tail is shrunk. */
const MARKER_DIGIT_SLACK = 8;
/** First line matching this in the omitted middle is re-surfaced. */
const ERROR_LINE_PATTERN = /Traceback|Error:|Exception|FAILED/;
const NEWLINE_BYTE = 0x0a;

/**
 * @typedef {Object} CompactToolOutputOptions
 * @property {number} [maxBytes] Retained head + tail byte budget.
 * @property {number} [headRatio] Share of the budget kept from the head.
 */

/**
 * @typedef {Object} CompactToolOutputResult
 * @property {string} text Compacted text, or the input when under budget.
 * @property {number} omittedBytes Bytes dropped from the middle.
 * @property {number} omittedLines Newlines contained in the dropped middle.
 * @property {boolean} truncated Whether anything was dropped.
 */

/**
 * Parses a positive-integer byte budget, falling back on anything else.
 *
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function normalizeByteBudget(value, fallback) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : fallback;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) {
    return fallback;
  }
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Moves an index down to the start of the UTF-8 character covering it, so
 * a head slice never ends mid-character.
 *
 * @param {Buffer} buf
 * @param {number} index
 * @returns {number}
 */
function alignToCharStart(buf, index) {
  let aligned = Math.max(0, Math.min(index, buf.length));
  while (aligned > 0 && aligned < buf.length && (buf[aligned] & 0xc0) === 0x80) {
    aligned -= 1;
  }
  return aligned;
}

/**
 * Moves an index up to the next UTF-8 character boundary, so a tail slice
 * never begins mid-character.
 *
 * @param {Buffer} buf
 * @param {number} index
 * @returns {number}
 */
function alignToNextCharStart(buf, index) {
  let aligned = Math.max(0, Math.min(index, buf.length));
  while (aligned < buf.length && (buf[aligned] & 0xc0) === 0x80) {
    aligned += 1;
  }
  return aligned;
}

/**
 * @param {Buffer} buf
 * @returns {number} Count of newline bytes in the buffer.
 */
function countNewlines(buf) {
  let count = 0;
  for (let index = 0; index < buf.length; index += 1) {
    if (buf[index] === NEWLINE_BYTE) {
      count += 1;
    }
  }
  return count;
}

/**
 * @param {number} omittedBytes
 * @param {number} omittedLines
 * @returns {string} The single marker line inserted between head and tail.
 */
function buildMarker(omittedBytes, omittedLines) {
  return `[... ${omittedBytes} bytes / ${omittedLines} lines omitted; do not re-print the whole output - query a narrower slice or a summary (shape, head, describe) instead ...]`;
}

/**
 * Rescues a bounded excerpt around the first causal error line inside the
 * omitted middle, so a mid-output traceback survives compaction.
 *
 * @param {Buffer} middle
 * @returns {string} The excerpt, or '' when the middle holds no error line.
 */
function buildErrorExcerpt(middle) {
  if (middle.length === 0) {
    return '';
  }
  const middleText = middle.toString('utf8');
  const match = ERROR_LINE_PATTERN.exec(middleText);
  if (match == null) {
    return '';
  }

  const matchByteIndex = Buffer.byteLength(middleText.slice(0, match.index), 'utf8');
  const previousNewline = middle.lastIndexOf(NEWLINE_BYTE, matchByteIndex);
  const lineStart = previousNewline === -1 ? 0 : previousNewline + 1;
  const start = alignToNextCharStart(middle, Math.max(0, lineStart - ERROR_EXCERPT_LEAD_BYTES));
  const end = alignToCharStart(middle, Math.min(middle.length, start + ERROR_EXCERPT_MAX_BYTES));
  if (end <= start) {
    return '';
  }
  return middle
    .subarray(start, end)
    .toString('utf8')
    .replace(/^\n+|\n+$/g, '');
}

/**
 * Keeps a bounded head and tail of `text`, replacing the middle with one
 * marker line plus an optional error excerpt.
 *
 * Output at or under the budget is returned byte-identical, with
 * `truncated: false` and no marker.
 *
 * @param {string | null | undefined} text
 * @param {CompactToolOutputOptions} [options]
 * @returns {CompactToolOutputResult}
 */
function compactToolOutput(text, options = {}) {
  const source = typeof text === 'string' ? text : '';
  const maxBytes = normalizeByteBudget(options.maxBytes, DEFAULT_STDOUT_MAX_BYTES);
  const rawRatio = typeof options.headRatio === 'number' ? options.headRatio : DEFAULT_HEAD_RATIO;
  const headRatio =
    Number.isFinite(rawRatio) && rawRatio > 0 && rawRatio < 1 ? rawRatio : DEFAULT_HEAD_RATIO;

  if (source === '') {
    return { text: source, omittedBytes: 0, omittedLines: 0, truncated: false };
  }

  const buf = Buffer.from(source, 'utf8');
  if (buf.length <= Math.floor(maxBytes * (1 + PASSTHROUGH_GRACE_RATIO))) {
    return { text: source, omittedBytes: 0, omittedLines: 0, truncated: false };
  }

  const headBudget = Math.max(1, Math.floor(maxBytes * headRatio));
  const tailBudget = Math.max(1, maxBytes - headBudget);
  const headEnd = alignToCharStart(buf, headBudget);

  /* First pass: provisional middle, used only to size the overhead. */
  const provisionalTailStart = Math.max(
    headEnd,
    alignToNextCharStart(buf, buf.length - tailBudget),
  );
  const provisionalMiddle = buf.subarray(headEnd, provisionalTailStart);
  const overhead =
    buildMarker(provisionalMiddle.length, countNewlines(provisionalMiddle)).length +
    MARKER_DIGIT_SLACK +
    Buffer.byteLength(buildErrorExcerpt(provisionalMiddle), 'utf8') +
    3;

  /* Second pass: charge the overhead to the tail so the compacted string
   * stays within the caller's budget. */
  const effectiveTailBudget = Math.max(MIN_TAIL_BYTES, Math.min(tailBudget, tailBudget - overhead));
  const tailStart = Math.max(headEnd, alignToNextCharStart(buf, buf.length - effectiveTailBudget));

  const middle = buf.subarray(headEnd, tailStart);
  const omittedBytes = middle.length;
  if (omittedBytes === 0) {
    return { text: source, omittedBytes: 0, omittedLines: 0, truncated: false };
  }

  const omittedLines = countNewlines(middle);
  const head = buf.subarray(0, headEnd).toString('utf8');
  const tail = buf.subarray(tailStart).toString('utf8');
  const excerpt = buildErrorExcerpt(middle);

  const parts = [head === '' || head.endsWith('\n') ? head : `${head}\n`];
  parts.push(`${buildMarker(omittedBytes, omittedLines)}\n`);
  if (excerpt !== '') {
    parts.push(`${excerpt}\n`);
  }
  parts.push(tail);

  return { text: parts.join(''), omittedBytes, omittedLines, truncated: true };
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {number} Configured stdout budget, or the default.
 */
function getStdoutMaxBytes(env = process.env) {
  return normalizeByteBudget(env?.CODE_TOOL_STDOUT_MAX_BYTES, DEFAULT_STDOUT_MAX_BYTES);
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {number} Configured stderr budget, or the default.
 */
function getStderrMaxBytes(env = process.env) {
  return normalizeByteBudget(env?.CODE_TOOL_STDERR_MAX_BYTES, DEFAULT_STDERR_MAX_BYTES);
}

module.exports = {
  DEFAULT_HEAD_RATIO,
  DEFAULT_STDOUT_MAX_BYTES,
  DEFAULT_STDERR_MAX_BYTES,
  ERROR_EXCERPT_MAX_BYTES,
  compactToolOutput,
  getStdoutMaxBytes,
  getStderrMaxBytes,
};
