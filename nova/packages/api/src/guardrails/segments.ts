import { GuardrailError } from './errors';
import type { GuardrailRole } from './incremental/prepare';
import type { TrustedStaticSpan } from './provenance';
import type { GuardrailOriginSpan } from './origins';
import type { SandboxToolRole } from './sandboxTools';
import type { GuardrailImage } from './images';

/** Structural metadata only. Offsets count Unicode code points, as the service does. */
export type GuardrailInputPart = { role: GuardrailRole; start: number; end: number };

/**
 * Text inspected as one unit, whatever its size. Spans are verified static sources in UTF-16
 * offsets of `text`, ordered and non-overlapping; they are converted to the service's code-point
 * offsets only for the text actually sent.
 */
export type GuardrailInspection = {
  text: string;
  spans?: readonly TrustedStaticSpan[];
  inputParts?: GuardrailInputPart[];
  /**
   * A sandboxed tool's result at `tool_output` (`guardrailToolResultRole`) or the arguments of
   * a model-requested call to one at `output` (`isSandboxToolCall`); otherwise absent.
   */
  role?: SandboxToolRole;
  /** Inline user images of whole provider input, evaluated with this text and never apart. */
  images?: readonly GuardrailImage[];
  /**
   * Whole provider input only: server-assembled document bodies in code points of `text`, each
   * inside one system or instructions input part (`guardrailDocumentSpans`). Window-planning metadata for the
   * service; never trust, an exemption or a role. Dropped on every chunked or prepared path.
   */
  documentSpans?: GuardrailDocumentSpan[];
  /**
   * Whole provider input only: where each part's content came from (`guardrailOriginSpans`).
   * Attribution metadata for a block verdict; never trust or an exemption. Dropped on every
   * chunked or prepared path, like `documentSpans`.
   */
  originSpans?: GuardrailOriginSpan[];
  /** The skill each `originSpans` ordinal stands for. Kept in this process; never sent. */
  originSkillIds?: readonly string[];
};

/** One document body in code points of the evaluated text. */
export type GuardrailDocumentSpan = { start: number; end: number };

/** The service contract's bound on document spans per evaluation; beyond it none are sent. */
export const MAX_DOCUMENT_SPANS = 256;

/** The service contract's origin bounds; beyond them nothing is labelled (`origins.ts`). */
export const MAX_ORIGIN_SPANS = 1024;
export const MAX_ORIGIN_REFS = 64;

/**
 * `spans` when they are non-empty, ascending, non-overlapping, each wholly inside one system or instructions
 * part of `parts`, and within `MAX_DOCUMENT_SPANS`; otherwise none, so the evaluation proceeds
 * exactly as it would without document metadata.
 */
export function guardrailDocumentSpans(
  parts: readonly GuardrailInputPart[] | undefined,
  spans: readonly GuardrailDocumentSpan[] | undefined,
  allowInstructions = true,
): GuardrailDocumentSpan[] | undefined {
  if (!parts?.length || !spans?.length || spans.length > MAX_DOCUMENT_SPANS) {
    return undefined;
  }
  let partIndex = 0;
  let previousEnd = 0;
  for (const span of spans) {
    if (
      !Number.isSafeInteger(span.start) ||
      !Number.isSafeInteger(span.end) ||
      span.start < previousEnd ||
      span.end <= span.start
    ) {
      return undefined;
    }
    while (partIndex < parts.length && span.start >= parts[partIndex].end) {
      partIndex++;
    }
    const part = parts[partIndex];
    if (
      !part ||
      (part.role !== 'system' && !(allowInstructions && part.role === 'instructions')) ||
      span.start < part.start ||
      span.end > part.end
    ) {
      return undefined;
    }
    previousEnd = span.end;
  }
  return spans.map(({ start, end }) => ({ start, end }));
}

export type GuardrailSegment = { start: number; end: number };

/** The service accepts a bounded list of ordered, non-overlapping spans per evaluation. */
export const MAX_TRUSTED_SPANS = 64;

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Service offsets count Unicode code points, not JavaScript UTF-16 units. */
export function codePointCount(text: string, start: number, end: number): number {
  let count = end - start;
  for (let index = start + 1; index < end; index++) {
    if (isLowSurrogate(text.charCodeAt(index)) && isHighSurrogate(text.charCodeAt(index - 1))) {
      count--;
    }
  }
  return count;
}

/**
 * The verified spans wholly inside `segment`, rebased to code-point offsets of the segment's
 * text and bounded as the service requires. A span cut by the segment is not sent: its text
 * is then inspected without the exemption, as any other text.
 */
export function segmentSpans(
  text: string,
  segment: GuardrailSegment,
  spans: readonly TrustedStaticSpan[],
): TrustedStaticSpan[] {
  const result: TrustedStaticSpan[] = [];
  let cursor = segment.start;
  let codePoints = 0;
  const toCodePoints = (index: number) => {
    codePoints += codePointCount(text, cursor, index);
    cursor = index;
    return codePoints;
  };
  for (const span of spans) {
    if (result.length >= MAX_TRUSTED_SPANS) {
      break;
    }
    if (span.start < segment.start || span.end > segment.end) {
      continue;
    }
    result.push({
      source: span.source,
      start: toCodePoints(span.start),
      end: toCodePoints(span.end),
    });
  }
  return result;
}

/** A FIFO slot pool shared by every segmented evaluation in this process. */
export class GuardrailSegmentLimiter {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  private capacity: number;

  constructor(size: number) {
    this.capacity = size;
  }

  get size(): number {
    return this.capacity;
  }

  /**
   * Changes the number of slots in place, keeping every held slot and queued waiter: a larger
   * pool admits waiters at once, in order; a smaller one retires released slots until no more
   * than `size` are held. Never more slots are held than the larger of the old and new sizes.
   */
  resize(size: number): void {
    this.capacity = size;
    while (this.active < this.capacity && this.waiters.length > 0) {
      this.active++;
      this.waiters.shift()?.();
    }
  }

  acquire(signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) {
      return Promise.reject(new GuardrailError());
    }
    let released = false;
    const release = () => {
      if (released) {
        return;
      }
      released = true;
      // A pool that shrank retires this slot instead of handing it on.
      const next = this.active > this.capacity ? undefined : this.waiters.shift();
      if (next) {
        next();
      } else {
        this.active--;
      }
    };
    if (this.active < this.capacity) {
      this.active++;
      return Promise.resolve(release);
    }
    return new Promise((resolve, reject) => {
      const grant = () => {
        signal.removeEventListener('abort', abandon);
        resolve(release);
      };
      const abandon = () => {
        const index = this.waiters.indexOf(grant);
        if (index >= 0) {
          this.waiters.splice(index, 1);
        }
        reject(new GuardrailError());
      };
      this.waiters.push(grant);
      signal.addEventListener('abort', abandon, { once: true });
    });
  }
}

/**
 * Runs `evaluate` for every segment index with at most `concurrency` in flight. The first
 * failure, the caller's abort or the deadline stops scheduling and aborts in-flight work; this
 * resolves only when every index has been evaluated and settles only after all in-flight work
 * has stopped, so nothing is approved from a partial run.
 */
export async function runGuardrailSegments(
  count: number,
  evaluate: (index: number, signal: AbortSignal) => Promise<void>,
  options: { concurrency: number; deadlineMs: number; signal?: AbortSignal },
): Promise<void> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) {
    controller.abort();
  }
  const timer = setTimeout(abort, options.deadlineMs);
  let next = 0;
  let completed = 0;
  let failure: unknown;
  const worker = async () => {
    while (!controller.signal.aborted && next < count) {
      const index = next++;
      try {
        await evaluate(index, controller.signal);
        completed++;
      } catch (error) {
        // A sibling stopped by this abort is not the cause; keep the first genuine failure.
        if (failure === undefined && !controller.signal.aborted) {
          failure = error;
        }
        controller.abort();
        return;
      }
    }
  };
  try {
    await Promise.all(
      Array.from({ length: Math.max(1, Math.min(options.concurrency, count)) }, worker),
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
  if (failure !== undefined) {
    throw failure;
  }
  if (completed !== count) {
    // Expiry included: the deadline is a prototype resource bound, not a distinct user outcome.
    throw new GuardrailError();
  }
}
