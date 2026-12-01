import { AsyncLocalStorage } from 'node:async_hooks';
import type {
  ProcessingSpanOptions,
  ProcessingSpanOutcome,
  ProcessingTimingCollector,
} from './collector';

interface ProcessingTimingStore {
  collector: ProcessingTimingCollector;
  /** Innermost measured span, so nested work records its parent. */
  parentId?: string;
}

/** Request-scoped; only server code that authenticated and authorized the request sets it. */
const processingTimingScope = new AsyncLocalStorage<ProcessingTimingStore>();

export function runWithProcessingTiming<T>(
  collector: ProcessingTimingCollector,
  callback: () => T,
): T {
  return processingTimingScope.run({ collector }, callback);
}

export function getProcessingTimingCollector(): ProcessingTimingCollector | undefined {
  return processingTimingScope.getStore()?.collector;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export interface MeasureProcessingSpanOptions<T> extends ProcessingSpanOptions {
  /** Classifies a resolved value, e.g. a tool result that reports an error status. */
  resultOutcome?: (result: T) => ProcessingSpanOutcome;
  /** Classifies a rejection; defaults to `cancelled` for aborts and `error` otherwise. */
  errorOutcome?: (error: unknown) => ProcessingSpanOutcome;
}

/**
 * Measures `callback` as one span when a timing scope is active and runs it unchanged
 * otherwise. Results and errors pass through untouched.
 */
export async function measureProcessingSpan<T>(
  options: MeasureProcessingSpanOptions<T>,
  callback: () => Promise<T> | T,
): Promise<T> {
  const store = processingTimingScope.getStore();
  if (!store) {
    return callback();
  }
  const { resultOutcome, errorOutcome, ...spanOptions } = options;
  const handle = store.collector.start({
    ...spanOptions,
    parentId: spanOptions.parentId ?? store.parentId,
  });
  let result: T;
  try {
    result = await processingTimingScope.run(
      { collector: store.collector, parentId: handle.id ?? store.parentId },
      callback,
    );
  } catch (error) {
    let outcome: ProcessingSpanOutcome = isAbortError(error) ? 'cancelled' : 'error';
    try {
      outcome = errorOutcome?.(error) ?? outcome;
    } catch {
      /* Classification must not replace the original error. */
    }
    handle.end(outcome);
    throw error;
  }
  let outcome: ProcessingSpanOutcome = 'success';
  try {
    outcome = resultOutcome?.(result) ?? outcome;
  } catch {
    /* Classification must not change the returned value. */
  }
  handle.end(outcome);
  return result;
}
