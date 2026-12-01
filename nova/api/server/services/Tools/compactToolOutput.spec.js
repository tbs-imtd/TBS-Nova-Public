const {
  DEFAULT_STDOUT_MAX_BYTES,
  DEFAULT_STDERR_MAX_BYTES,
  compactToolOutput,
  getStdoutMaxBytes,
  getStderrMaxBytes,
} = require('./compactToolOutput');

const MARKER_PREFIX = '[... ';

/** Splits a compacted string into its head, marker line, and tail. */
function splitCompacted(text) {
  const markerStart = text.indexOf(MARKER_PREFIX);
  const markerEnd = text.indexOf('\n', markerStart);
  return {
    head: text.slice(0, markerStart),
    marker: text.slice(markerStart, markerEnd),
    tail: text.slice(markerEnd + 1),
  };
}

describe('compactToolOutput', () => {
  describe('output under budget', () => {
    it('returns text byte-identical with no marker', () => {
      const text = 'shape: (2400, 18)\nhead:\n  a  b  c\n';

      expect(compactToolOutput(text, { maxBytes: 5120 })).toEqual({
        text,
        omittedBytes: 0,
        omittedLines: 0,
        truncated: false,
      });
    });

    it('passes through output that exceeds the budget by less than half of it', () => {
      const text = `${'a'.repeat(1400)}\nTraceback (most recent call last):\n${'b'.repeat(30)}`;

      const result = compactToolOutput(text, { maxBytes: 1024 });

      expect(result.text).toBe(text);
      expect(result.truncated).toBe(false);
      expect(result.omittedBytes).toBe(0);
    });

    it('compacts once the overage reaches half of the budget', () => {
      const text = 'a'.repeat(1600);

      const result = compactToolOutput(text, { maxBytes: 1024 });

      expect(result.truncated).toBe(true);
      expect(result.text).toContain(MARKER_PREFIX);
      expect(result.text).toContain('do not re-print the whole output');
    });

    it('leaves output sitting exactly on the budget untouched', () => {
      const text = 'a'.repeat(1024);

      const result = compactToolOutput(text, { maxBytes: 1024 });

      expect(result.text).toBe(text);
      expect(result.truncated).toBe(false);
      expect(result.text).not.toContain(MARKER_PREFIX);
    });

    it('treats empty and missing streams as untruncated', () => {
      expect(compactToolOutput('', { maxBytes: 64 })).toEqual({
        text: '',
        omittedBytes: 0,
        omittedLines: 0,
        truncated: false,
      });
      expect(compactToolOutput(undefined, { maxBytes: 64 }).text).toBe('');
      expect(compactToolOutput(null, { maxBytes: 64 }).truncated).toBe(false);
    });
  });

  describe('multibyte boundaries', () => {
    /**
     * A 2-byte character with an odd head budget (603) and a 4-byte
     * character with a head budget that is not a multiple of 4 both force
     * the slice points to land mid-character.
     */
    it.each([
      ['é', 1005],
      ['🙂', 1005],
      ['é', 999],
      ['🙂', 1001],
    ])('never splits %s at a budget of %i bytes', (char, maxBytes) => {
      const source = char.repeat(2000);

      const result = compactToolOutput(source, { maxBytes });

      expect(result.truncated).toBe(true);
      expect(result.text).not.toContain('�');
      const { head, tail } = splitCompacted(result.text);
      expect(head.replace(/\n$/, '')).toBe(
        char.repeat(head.replace(/\n$/, '').length / char.length),
      );
      expect(source.endsWith(tail)).toBe(true);
      expect(Buffer.byteLength(result.text, 'utf8')).toBeLessThanOrEqual(maxBytes);
    });
  });

  describe('marker counts', () => {
    it('reports the omitted bytes and lines that the head and tail exclude', () => {
      /* ASCII only, so character offsets equal byte offsets. */
      const source = Array.from({ length: 2400 }, (_, index) => `row ${index} value`).join('\n');
      const maxBytes = 4096;

      const result = compactToolOutput(source, { maxBytes });

      expect(result.truncated).toBe(true);
      const { head, marker, tail } = splitCompacted(result.text);
      /* The head is reproduced verbatim, plus at most one appended newline. */
      const headSlice = source.startsWith(head) ? head : head.slice(0, -1);
      expect(source.startsWith(headSlice)).toBe(true);
      expect(source.endsWith(tail)).toBe(true);

      const middle = source.slice(headSlice.length, source.length - tail.length);
      expect(result.omittedBytes).toBe(Buffer.byteLength(middle, 'utf8'));
      expect(result.omittedLines).toBe((middle.match(/\n/g) ?? []).length);
      expect(marker).toBe(
        `[... ${result.omittedBytes} bytes / ${result.omittedLines} lines omitted; do not re-print the whole output - query a narrower slice or a summary (shape, head, describe) instead ...]`,
      );
      expect(result.omittedBytes).toBe(source.length - headSlice.length - tail.length);
    });

    it('keeps roughly 60% of the budget as head and stays within budget', () => {
      const maxBytes = 5120;

      const result = compactToolOutput('z'.repeat(200000), { maxBytes });

      const { head } = splitCompacted(result.text);
      expect(Buffer.byteLength(head, 'utf8')).toBeGreaterThanOrEqual(3000);
      expect(Buffer.byteLength(head, 'utf8')).toBeLessThanOrEqual(3080);
      expect(Buffer.byteLength(result.text, 'utf8')).toBeLessThanOrEqual(maxBytes);
    });

    it('honours an explicit headRatio', () => {
      const result = compactToolOutput('q'.repeat(100000), { maxBytes: 4000, headRatio: 0.25 });

      const { head } = splitCompacted(result.text);
      expect(Buffer.byteLength(head, 'utf8')).toBeGreaterThanOrEqual(900);
      expect(Buffer.byteLength(head, 'utf8')).toBeLessThanOrEqual(1010);
    });
  });

  describe('causal error rescue', () => {
    it('preserves a Traceback that falls inside the omitted middle', () => {
      const source = [
        'loading rows\n',
        'x'.repeat(40000),
        '\nTraceback (most recent call last):\n',
        '  File "/mnt/data/build.py", line 42, in <module>\n',
        "ValueError: cannot convert 'n/a' to float\n",
        'y'.repeat(40000),
        '\ndone\n',
      ].join('');

      const result = compactToolOutput(source, { maxBytes: 5120 });

      expect(result.truncated).toBe(true);
      expect(result.text).toContain('Traceback (most recent call last):');
      expect(result.text).toContain("ValueError: cannot convert 'n/a' to float");
      /* The excerpt sits after the marker, ahead of the retained tail. */
      expect(result.text.indexOf(MARKER_PREFIX)).toBeLessThan(
        result.text.indexOf('Traceback (most recent call last):'),
      );
      expect(result.text).toContain('done\n');
      expect(Buffer.byteLength(result.text, 'utf8')).toBeLessThanOrEqual(5120);
    });

    it.each(['Error: ENOENT missing file', 'Exception in worker', 'FAILED tests/test_x.py'])(
      'rescues the "%s" line from the omitted middle',
      (errorLine) => {
        const source = `head\n${'a'.repeat(20000)}\n${errorLine}\n${'b'.repeat(20000)}\ntail\n`;

        const result = compactToolOutput(source, { maxBytes: 2048 });

        expect(result.text).toContain(errorLine);
      },
    );

    it('adds no excerpt when the omitted middle holds no error line', () => {
      const result = compactToolOutput('c'.repeat(60000), { maxBytes: 2048 });

      const { tail } = splitCompacted(result.text);
      expect(tail).toBe('c'.repeat(tail.length));
    });
  });

  describe('per-stream budgets', () => {
    it('applies the stderr budget independently of the stdout budget', () => {
      const text = 'w'.repeat(5000);

      const asStdout = compactToolOutput(text, { maxBytes: getStdoutMaxBytes({}) });
      const asStderr = compactToolOutput(text, { maxBytes: getStderrMaxBytes({}) });

      expect(getStdoutMaxBytes({})).toBe(DEFAULT_STDOUT_MAX_BYTES);
      expect(getStderrMaxBytes({})).toBe(DEFAULT_STDERR_MAX_BYTES);
      expect(asStdout.truncated).toBe(false);
      expect(asStdout.text).toBe(text);
      expect(asStderr.truncated).toBe(true);
      expect(Buffer.byteLength(asStderr.text, 'utf8')).toBeLessThanOrEqual(
        DEFAULT_STDERR_MAX_BYTES,
      );
    });

    it('accepts valid positive-integer env overrides', () => {
      expect(getStdoutMaxBytes({ CODE_TOOL_STDOUT_MAX_BYTES: '2048' })).toBe(2048);
      expect(getStderrMaxBytes({ CODE_TOOL_STDERR_MAX_BYTES: ' 512 ' })).toBe(512);
    });

    it.each(['0', '-1', 'abc', '1.5', '', '1e4', '  '])(
      'falls back to the default for the invalid override %p',
      (value) => {
        expect(getStdoutMaxBytes({ CODE_TOOL_STDOUT_MAX_BYTES: value })).toBe(
          DEFAULT_STDOUT_MAX_BYTES,
        );
        expect(getStderrMaxBytes({ CODE_TOOL_STDERR_MAX_BYTES: value })).toBe(
          DEFAULT_STDERR_MAX_BYTES,
        );
      },
    );

    it('reads process.env by default', () => {
      const previous = process.env.CODE_TOOL_STDOUT_MAX_BYTES;
      try {
        process.env.CODE_TOOL_STDOUT_MAX_BYTES = '777';
        expect(getStdoutMaxBytes()).toBe(777);
        process.env.CODE_TOOL_STDOUT_MAX_BYTES = 'nope';
        expect(getStdoutMaxBytes()).toBe(DEFAULT_STDOUT_MAX_BYTES);
      } finally {
        if (previous === undefined) {
          delete process.env.CODE_TOOL_STDOUT_MAX_BYTES;
        } else {
          process.env.CODE_TOOL_STDOUT_MAX_BYTES = previous;
        }
      }
    });

    it('falls back to the default budget for an invalid maxBytes option', () => {
      const text = 'v'.repeat(DEFAULT_STDOUT_MAX_BYTES);

      expect(compactToolOutput(text, { maxBytes: 0 }).truncated).toBe(false);
      expect(compactToolOutput(text, { maxBytes: -10 }).truncated).toBe(false);
      expect(
        compactToolOutput(`${text}${'v'.repeat(3000)}`, { maxBytes: Number.NaN }).truncated,
      ).toBe(true);
    });
  });
});
