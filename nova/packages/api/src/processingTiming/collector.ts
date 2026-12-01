import { logger } from '@librechat/data-schemas';
import {
  PROCESSING_TIMING_MAX_MS,
  parseProcessingTiming,
  PROCESSING_TIMING_VERSION,
  PROCESSING_TIMING_MAX_SPANS,
  PROCESSING_TIMING_MAX_ATTEMPT,
  sanitizeProcessingTimingLabel,
} from 'librechat-data-provider';
import type {
  ProcessingTiming,
  ProcessingTimingMode,
  ProcessingTimingSpan,
  ProcessingTimingStatus,
  ProcessingTimingOutcome,
  ProcessingTimingCategory,
  ProcessingTimingGuardrailStage,
} from 'librechat-data-provider';

/** Settled outcomes; `incomplete` is assigned only when a span never ends before finalize. */
export type ProcessingSpanOutcome = Exclude<ProcessingTimingOutcome, 'incomplete'>;

export interface ProcessingSpanOptions {
  category: ProcessingTimingCategory;
  stage?: ProcessingTimingGuardrailStage;
  /** Untrusted descriptor; kept only if it is a short identifier. */
  label?: unknown;
  parentId?: string;
  /** Spans sharing a key are numbered attempts of the same call. */
  attemptKey?: string;
  /** Stable call identifier used to avoid measuring one call at two layers. */
  callId?: string;
}

export interface ProcessingSpanHandle {
  /** Undefined when the span was not recorded (finalized collector or span cap). */
  readonly id?: string;
  end(outcome?: ProcessingSpanOutcome): void;
}

export interface ProcessingTimingFinalizeOptions {
  status: ProcessingTimingStatus;
  mode?: ProcessingTimingMode;
}

interface SpanRecord {
  id: string;
  parentId?: string;
  category: ProcessingTimingCategory;
  stage?: ProcessingTimingGuardrailStage;
  label?: string;
  start: number;
  end?: number;
  attempt: number;
  outcome?: ProcessingSpanOutcome;
}

const noopHandle: ProcessingSpanHandle = { end: () => undefined };

function clampMs(value: number, max: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.min(Math.round(value), max);
}

/**
 * Request/job-scoped processing timer. Holds no timers or listeners; `finalize` freezes it so
 * late callbacks cannot alter a persisted snapshot. Every method is failure-tolerant because
 * timing must never change guardrail enforcement or response behavior.
 */
export class ProcessingTimingCollector {
  private readonly now: () => number;
  private readonly origin: number;
  private mode: ProcessingTimingMode;
  private readonly spans: SpanRecord[] = [];
  private readonly attempts = new Map<string, number>();
  private readonly callIds = new Set<string>();
  private dropped = 0;
  private uninstrumented = false;
  private snapshot?: ProcessingTiming;

  constructor(options: { now?: () => number; mode?: ProcessingTimingMode } = {}) {
    this.now = options.now ?? (() => performance.now());
    this.origin = this.now();
    this.mode = options.mode ?? 'response';
  }

  get finalized(): boolean {
    return this.snapshot !== undefined;
  }

  /** True when a span for this call identifier was already recorded. */
  hasCall(callId: string | undefined): boolean {
    return callId != null && this.callIds.has(callId);
  }

  /** Records that some awaited processing could not be measured individually. */
  markUninstrumented(): void {
    this.uninstrumented = true;
  }

  start(options: ProcessingSpanOptions): ProcessingSpanHandle {
    try {
      if (this.snapshot) {
        return noopHandle;
      }
      if (this.spans.length >= PROCESSING_TIMING_MAX_SPANS) {
        this.dropped += 1;
        return noopHandle;
      }
      let attempt = 1;
      if (options.attemptKey) {
        attempt = Math.min(
          (this.attempts.get(options.attemptKey) ?? 0) + 1,
          PROCESSING_TIMING_MAX_ATTEMPT,
        );
        this.attempts.set(options.attemptKey, attempt);
      }
      if (options.callId) {
        this.callIds.add(options.callId);
      }
      const parent = options.parentId
        ? this.spans.find((span) => span.id === options.parentId)
        : undefined;
      const record: SpanRecord = {
        id: `s${this.spans.length + 1}`,
        parentId: parent?.id,
        category: options.category,
        stage: options.category === 'guardrail' ? options.stage : undefined,
        label: sanitizeProcessingTimingLabel(options.label),
        start: this.now(),
        attempt,
      };
      this.spans.push(record);
      let settled = false;
      return {
        id: record.id,
        end: (outcome: ProcessingSpanOutcome = 'success') => {
          if (settled || this.snapshot) {
            return;
          }
          settled = true;
          try {
            record.end = this.now();
            record.outcome = outcome;
          } catch (error) {
            logger.debug('[ProcessingTiming] Failed to end span', error);
          }
        },
      };
    } catch (error) {
      logger.debug('[ProcessingTiming] Failed to start span', error);
      return noopHandle;
    }
  }

  /**
   * Freezes and returns the snapshot. The first call wins, so abort, failure, and normal
   * completion paths that race all persist and emit the same value.
   */
  finalize(options: ProcessingTimingFinalizeOptions): ProcessingTiming | undefined {
    if (this.snapshot) {
      return this.snapshot;
    }
    try {
      if (options.mode) {
        this.mode = options.mode;
      }
      const totalMs = clampMs(this.now() - this.origin, PROCESSING_TIMING_MAX_MS);
      const spans: ProcessingTimingSpan[] = this.spans
        .map((record) => {
          const startMs = clampMs(record.start - this.origin, totalMs);
          const span: ProcessingTimingSpan = {
            id: record.id,
            ...(record.parentId && { parentId: record.parentId }),
            category: record.category,
            ...(record.stage && { stage: record.stage }),
            ...(record.label && { label: record.label }),
            startMs,
            attempt: record.attempt,
            outcome: record.outcome ?? 'incomplete',
          };
          if (record.end !== undefined && record.outcome) {
            span.durationMs = clampMs(record.end - record.start, totalMs - startMs);
          }
          return span;
        })
        .sort((a, b) => a.startMs - b.startMs);
      const complete =
        !this.uninstrumented &&
        this.dropped === 0 &&
        spans.every((span) => span.outcome !== 'incomplete');
      const candidate: ProcessingTiming = {
        version: PROCESSING_TIMING_VERSION,
        totalMs,
        status: options.status,
        mode: this.mode,
        complete,
        spans,
        droppedSpans: this.dropped,
      };
      this.snapshot = parseProcessingTiming(candidate) ?? {
        ...candidate,
        complete: false,
        spans: [],
        droppedSpans: this.dropped + spans.length,
      };
    } catch (error) {
      logger.debug('[ProcessingTiming] Failed to finalize timing', error);
      return undefined;
    }
    return this.snapshot;
  }
}

export function createProcessingTimingCollector(
  options: { now?: () => number; mode?: ProcessingTimingMode } = {},
): ProcessingTimingCollector {
  return new ProcessingTimingCollector(options);
}
