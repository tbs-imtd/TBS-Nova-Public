import { AsyncLocalStorage } from 'node:async_hooks';
import type { GuardrailPreparationProgress } from 'librechat-data-provider';

export type GuardrailPreparationSink = (progress: GuardrailPreparationProgress) => void;

const progressScope = new AsyncLocalStorage<GuardrailPreparationSink>();

/**
 * Route preparation progress for the rest of the current request's asynchronous execution
 * to `sink`, such as the generation job's event stream. Only server code sets it.
 */
export function bindGuardrailPreparationProgress(sink: GuardrailPreparationSink): void {
  progressScope.enterWith(sink);
}

export function withGuardrailPreparationProgress<T>(
  sink: GuardrailPreparationSink,
  callback: () => T,
): T {
  return progressScope.run(sink, callback);
}

/** Emits a phase change at once and progress within a phase at most every interval. */
export function createPreparationReporter(intervalMs = 750) {
  const sink = progressScope.getStore();
  let last: GuardrailPreparationProgress | undefined;
  let lastAt = 0;
  return (progress: GuardrailPreparationProgress) => {
    if (!sink) {
      return;
    }
    const now = Date.now();
    const changedPhase = last?.phase !== progress.phase;
    const finished = progress.completed === progress.total;
    if (!changedPhase && !finished && now - lastAt < intervalMs) {
      return;
    }
    if (
      last &&
      !changedPhase &&
      last.completed === progress.completed &&
      last.total === progress.total
    ) {
      return;
    }
    last = progress;
    lastAt = now;
    try {
      sink(progress);
    } catch {
      // Progress is informational; a failed notification never changes a decision.
    }
  };
}

/**
 * Reports the reviewer-model phase of a flagged hit (`ai_review`, 0 of 1 while deciding, 1 of 1
 * once decided) to the bound sink, if any. Phase and counts only; never the decision's evidence.
 */
export function reportGuardrailReviewProgress(done: boolean): void {
  const sink = progressScope.getStore();
  if (!sink) {
    return;
  }
  try {
    sink({ phase: 'ai_review', completed: done ? 1 : 0, total: 1 });
  } catch {
    // Progress is informational; a failed notification never changes a decision.
  }
}
