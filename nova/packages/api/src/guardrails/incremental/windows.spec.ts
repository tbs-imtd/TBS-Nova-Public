import Tokenizer from '~/utils/tokenizer';
import { planGuardrailWindows } from './windows';
import type { GuardrailWindowPlan } from './windows';

const count = (text: string) => Tokenizer.getExactTokenCount(text, 'o200k_base');

function plan(changes: Partial<GuardrailWindowPlan> = {}): GuardrailWindowPlan {
  return { maxCharacters: 64_000, maxTokens: 2_000, overlap: 500, count, ...changes };
}

/** Deterministic synthetic prose with English, French and an emoji (a surrogate pair). */
function prose(words: number, seed = 1): string {
  const vocabulary = [
    'policy',
    'treasury',
    'board',
    'service',
    'résumé',
    'données',
    'program',
    'évaluation',
    'budget',
    'framework',
    'report',
    'secteur',
    '🧪',
    'guidance',
  ];
  let state = seed;
  const out: string[] = [];
  for (let index = 0; index < words; index++) {
    state = (state * 1103515245 + 12345) % 2147483648;
    out.push(vocabulary[state % vocabulary.length]);
    if (index % 17 === 16) {
      out.push('.\n');
    }
  }
  return out.join(' ');
}

beforeAll(async () => {
  await Tokenizer.initEncoding('o200k_base');
});

describe('planGuardrailWindows', () => {
  test('a text that fits is one window, counted with the Nova tokenizer', async () => {
    const text = prose(200);
    const windows = await planGuardrailWindows(text, plan());
    expect(windows).toEqual([
      { start: 0, end: text.length, coreStart: 0, coreEnd: text.length, tokens: count(text) },
    ]);
  });

  test('cores partition every code unit and every window fits both budgets', async () => {
    const text = prose(30_000);
    const windows = await planGuardrailWindows(text, plan());
    expect(windows.length).toBeGreaterThan(5);
    let cursor = 0;
    for (const window of windows) {
      expect(window.coreStart).toBe(cursor);
      cursor = window.coreEnd;
      expect(window.start).toBeLessThanOrEqual(window.coreStart);
      expect(window.end).toBeGreaterThanOrEqual(window.coreEnd);
      const slice = text.slice(window.start, window.end);
      expect(slice.length).toBeLessThanOrEqual(64_000);
      expect(count(slice)).toBe(window.tokens);
      expect(window.tokens).toBeLessThanOrEqual(2_000);
      // No window starts or ends inside a surrogate pair, or inside a word: a word fragment
      // at an edge reads to named-entity recognition like a name.
      expect(slice).toBe(Buffer.from(slice, 'utf8').toString('utf8'));
      expect(window.start === 0 || /\s/.test(text[window.start - 1])).toBe(true);
      expect(window.end === text.length || /\s/.test(text[window.end])).toBe(true);
    }
    expect(cursor).toBe(text.length);
  });

  test('any substring no longer than the overlap lies whole inside some window', async () => {
    const text = prose(12_000, 7);
    const overlap = 300;
    const windows = await planGuardrailWindows(text, plan({ overlap, maxTokens: 1_000 }));
    for (let start = 0; start + overlap <= text.length; start += 97) {
      const end = start + overlap;
      expect(windows.some((window) => window.start <= start && end <= window.end)).toBe(true);
    }
  });

  test('dense text is split until it fits rather than truncated', async () => {
    // Base64-like text has no whitespace and many tokens per character.
    let dense = '';
    for (let index = 0; dense.length < 40_000; index++) {
      dense += Buffer.from(String(index * 7919)).toString('base64');
    }
    const windows = await planGuardrailWindows(dense, plan({ maxTokens: 1_500, overlap: 200 }));
    expect(windows.every((window) => window.tokens <= 1_500)).toBe(true);
    expect(windows[0].coreStart).toBe(0);
    expect(windows[windows.length - 1].coreEnd).toBe(dense.length);
  });

  test('unchanged content keeps its windows after earlier text changes', async () => {
    const body = prose(20_000, 3);
    const first = await planGuardrailWindows(body, plan());
    const shifted = `A short new preface.\n${body}`;
    const second = await planGuardrailWindows(shifted, plan());
    const before = new Set(first.map((window) => body.slice(window.start, window.end)));
    const reused = second.filter((window) =>
      before.has(shifted.slice(window.start, window.end)),
    ).length;
    // Content-defined boundaries resynchronize: most windows are byte-identical.
    expect(reused / second.length).toBeGreaterThan(0.8);
    expect(await planGuardrailWindows(body, plan())).toEqual(first);
  });

  test('dense astral text whose overlap alone exceeds the budget fails closed, bounded', async () => {
    // Each double-struck letter is one surrogate pair and more than one token, so once a core is
    // a single pair, the overlap alone exceeds the token budget and no further cut is possible.
    const text = '\u{1D538}'.repeat(1_000);
    let calls = 0;
    const bounded = (slice: string) => {
      if (++calls > 10_000) {
        throw new Error('window planning did not converge');
      }
      return count(slice);
    };
    await expect(
      planGuardrailWindows(
        text,
        plan({ maxCharacters: 2_000, maxTokens: 200, overlap: 100, count: bounded }),
      ),
    ).rejects.toThrow('guardrail_unavailable');
    expect(calls).toBeLessThan(1_000);
  });

  test('dense astral text that fits is partitioned without splitting a surrogate pair', async () => {
    const text = '\u{1D538}'.repeat(1_000);
    const windows = await planGuardrailWindows(
      text,
      plan({ maxCharacters: 2_000, maxTokens: 1_000, overlap: 50 }),
    );
    expect(windows.length).toBeGreaterThan(1);
    let cursor = 0;
    for (const window of windows) {
      expect(window.coreStart).toBe(cursor);
      expect(window.coreEnd).toBeGreaterThan(window.coreStart);
      cursor = window.coreEnd;
      const slice = text.slice(window.start, window.end);
      expect(slice).toBe(Buffer.from(slice, 'utf8').toString('utf8'));
      expect(window.tokens).toBeLessThanOrEqual(1_000);
    }
    expect(cursor).toBe(text.length);
  });

  test('an impossible plan fails closed', async () => {
    await expect(
      planGuardrailWindows(prose(5_000), plan({ maxCharacters: 1_000, overlap: 600 })),
    ).rejects.toThrow('guardrail_unavailable');
  });
});
