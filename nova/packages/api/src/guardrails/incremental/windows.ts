import { setImmediate as yieldToEventLoop } from 'node:timers/promises';
import { GuardrailError } from '../errors';

/**
 * One chunk of a unit's text: `core` ranges partition the text exactly, in order; each window
 * extends its core by the overlap on both sides. Offsets are UTF-16 code units of the unit.
 */
export type GuardrailWindow = {
  start: number;
  end: number;
  coreStart: number;
  coreEnd: number;
  /** Nova tokenizer count of the window's exact text. */
  tokens: number;
};

export type GuardrailWindowPlan = {
  /** Most characters one window may hold; the service's per-evaluation bound. */
  maxCharacters: number;
  /** Most tokens one window may hold. */
  maxTokens: number;
  overlap: number;
  /** Exact token count of a text with the evaluator's tokenizer; throws rather than estimate. */
  count: (text: string) => number;
};

/** Planning assumes dense text first; a window over budget is split, never truncated. */
const PLANNING_CHARACTERS_PER_TOKEN = 3;
/** Characters tokenized between yields, so a one-million-token unit does not stall the loop. */
const YIELD_CHARACTERS = 400_000;

/** Deterministic pseudo-random gear table for the rolling hash (xorshift32, fixed seed). */
const GEAR = (() => {
  const table = new Uint32Array(256);
  let state = 0x9e3779b9;
  for (let index = 0; index < table.length; index++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    table[index] = state >>> 0;
  }
  return table;
})();

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** A cut inside a surrogate pair would send lone surrogates. */
function splitsPair(text: string, index: number): boolean {
  return (
    index > 0 &&
    index < text.length &&
    isHighSurrogate(text.charCodeAt(index - 1)) &&
    isLowSurrogate(text.charCodeAt(index))
  );
}

function isWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x0a || code === 0x09 || code === 0x0d || code === 0x3000;
}

/**
 * Content-defined core boundaries: a cut follows whitespace where a rolling hash of the
 * preceding 32 code units matches a mask, between a minimum and a maximum core length. The
 * hash depends only on nearby content, so the same text yields the same cores wherever it
 * appears in a unit once a boundary resynchronizes, and unchanged content reuses its records.
 * Reuse is only an optimization: correctness relies on the cores partitioning the text.
 */
function contentDefinedCores(text: string, target: number): Array<[number, number]> {
  const minimum = Math.max(1, Math.floor(target / 4));
  const bits = Math.max(4, Math.floor(Math.log2(Math.max(16, target / 12))));
  // The high bits depend on the last 32 code units; low bits only on the last few, which in
  // repetitive text (tables, lists) would never match and leave only position-based cuts.
  const shift = 32 - bits;
  const cores: Array<[number, number]> = [];
  let start = 0;
  let hash = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    hash = ((hash << 1) + GEAR[code & 0xff] + (code >>> 8)) >>> 0;
    const length = index + 1 - start;
    const natural = length >= minimum && isWhitespace(code) && hash >>> shift === 0;
    if ((natural || length >= target) && !splitsPair(text, index + 1)) {
      cores.push([start, index + 1]);
      start = index + 1;
    }
  }
  if (start < text.length) {
    cores.push([start, text.length]);
  }
  return cores;
}

/** How far a window edge may move outward to reach whitespace. */
const EDGE_SEARCH = 200;

/**
 * Window edges move outward to whitespace when there is some nearby, never inward, so the
 * overlap guarantee holds and no window begins or ends inside a word. A word fragment at an
 * edge reads to named-entity recognition like a name.
 */
function outwardStart(text: string, start: number): number {
  for (let index = start; index >= 0 && start - index <= EDGE_SEARCH; index--) {
    if (index === 0 || isWhitespace(text.charCodeAt(index - 1))) {
      return index;
    }
  }
  return splitsPair(text, start) ? start - 1 : start;
}

function outwardEnd(text: string, end: number): number {
  for (let index = end; index <= text.length && index - end <= EDGE_SEARCH; index++) {
    if (index === text.length || isWhitespace(text.charCodeAt(index))) {
      return index;
    }
  }
  return splitsPair(text, end) ? end + 1 : end;
}

/**
 * A cut strictly inside (start, end), near the middle and after whitespace when there is some
 * nearby, that never splits a surrogate pair; undefined when no such cut exists (a single code
 * point), so splitting always makes progress.
 */
function middleCut(text: string, start: number, end: number): number | undefined {
  const middle = start + Math.floor((end - start) / 2);
  const reach = Math.floor((end - start) / 8);
  for (let distance = 0; distance <= reach; distance++) {
    for (const index of [middle + distance, middle - distance]) {
      if (
        index > start &&
        index < end &&
        isWhitespace(text.charCodeAt(index - 1)) &&
        !splitsPair(text, index)
      ) {
        return index;
      }
    }
  }
  for (const index of [middle, middle + 1, middle - 1]) {
    if (index > start && index < end && !splitsPair(text, index)) {
      return index;
    }
  }
  return undefined;
}

/**
 * Overlapping windows covering every code unit of `text`, each within the character and token
 * budgets, measured with the evaluator's tokenizer. Any substring no longer than the overlap
 * lies wholly inside the window of the core where it starts, so nothing short (an identifier,
 * a sentence) is only ever seen cut in two.
 */
export async function planGuardrailWindows(
  text: string,
  plan: GuardrailWindowPlan,
): Promise<GuardrailWindow[]> {
  if (!text) {
    return [];
  }
  if (text.length <= plan.maxCharacters) {
    const tokens = plan.count(text);
    if (tokens <= plan.maxTokens) {
      return [{ start: 0, end: text.length, coreStart: 0, coreEnd: text.length, tokens }];
    }
  }
  const room = plan.maxCharacters - 2 * plan.overlap;
  const target = Math.min(room, plan.maxTokens * PLANNING_CHARACTERS_PER_TOKEN - 2 * plan.overlap);
  if (target < plan.overlap) {
    // The configured overlap leaves no room for content in a window.
    throw new GuardrailError();
  }
  const pending = contentDefinedCores(text, target).reverse();
  const windows: GuardrailWindow[] = [];
  let counted = 0;
  while (pending.length > 0) {
    const [coreStart, coreEnd] = pending.pop() as [number, number];
    const start = outwardStart(text, Math.max(0, coreStart - plan.overlap));
    const end = outwardEnd(text, Math.min(text.length, coreEnd + plan.overlap));
    const tokens = end - start <= plan.maxCharacters ? plan.count(text.slice(start, end)) : NaN;
    counted += end - start;
    if (counted >= YIELD_CHARACTERS) {
      counted = 0;
      await yieldToEventLoop();
    }
    if (tokens <= plan.maxTokens) {
      windows.push({ start, end, coreStart, coreEnd, tokens });
      continue;
    }
    // Dense text (code, identifiers, some scripts) holds more tokens per character: split the
    // core and plan both halves again, in order.
    const cut = middleCut(text, coreStart, coreEnd);
    if (cut === undefined) {
      // Not even one code point of content fits beside the overlap.
      throw new GuardrailError();
    }
    pending.push([cut, coreEnd], [coreStart, cut]);
  }
  return windows;
}
