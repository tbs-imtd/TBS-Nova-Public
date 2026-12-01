import { ContentTypes } from 'librechat-data-provider';
import type { ProcessingTiming, ProcessingTimingStatus } from 'librechat-data-provider';
import type { ProcessingTimingCollector } from './collector';

function hasErrorPart(content: unknown): boolean {
  if (!Array.isArray(content)) {
    return false;
  }
  for (const part of content) {
    if (part != null && typeof part === 'object' && part.type === ContentTypes.ERROR) {
      return true;
    }
  }
  return false;
}

/**
 * Finalizes timing immediately before the assistant response is saved. Aborts are
 * `interrupted`; a response carrying an error part (generation failure, model refusal, or
 * guardrail output refusal) is `failed`. Returns the frozen snapshot from an earlier abort.
 */
export function finalizeResponseProcessingTiming(params: {
  collector?: ProcessingTimingCollector;
  aborted?: boolean;
  content?: unknown;
}): ProcessingTiming | undefined {
  const { collector, aborted, content } = params;
  if (!collector) {
    return undefined;
  }
  let status: ProcessingTimingStatus = 'completed';
  if (aborted) {
    status = 'interrupted';
  } else if (hasErrorPart(content)) {
    status = 'failed';
  }
  return collector.finalize({ status });
}
