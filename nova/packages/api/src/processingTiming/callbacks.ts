import { Constants } from '@librechat/agents';
import { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import type { Serialized } from '@langchain/core/load/serializable';
import type { ProcessingSpanHandle, ProcessingTimingCollector } from './collector';
import { buildModelCallKey } from '~/agents/attribution';

function modelLabel(metadata: Record<string, unknown> | undefined): unknown {
  return metadata?.ls_model_name ?? metadata?.__invoked_model;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Measures model calls and graph-executed tools from LangChain's per-call callbacks, keyed
 * by LangChain run id so concurrent calls pair exactly. Host-executed tools are measured in
 * the tool execute handler instead; their tool call id is skipped here to avoid counting the
 * same call twice. Handlers are awaited so start times are not delayed by a callback queue.
 */
export class ProcessingTimingCallbackHandler extends BaseCallbackHandler {
  name = 'processing_timing';
  awaitHandlers = true;
  private readonly open = new Map<string, ProcessingSpanHandle>();

  constructor(private readonly collector: ProcessingTimingCollector) {
    super();
  }

  private startModel(runId: string, metadata?: Record<string, unknown>): void {
    if (this.open.has(runId)) {
      return;
    }
    const attemptKey = metadata ? `model:${buildModelCallKey(metadata)}` : undefined;
    this.open.set(
      runId,
      this.collector.start({ category: 'model', label: modelLabel(metadata), attemptKey }),
    );
  }

  private end(runId: string, error?: unknown): void {
    const handle = this.open.get(runId);
    if (!handle) {
      return;
    }
    this.open.delete(runId);
    if (error === undefined) {
      handle.end('success');
      return;
    }
    handle.end(isAbortError(error) ? 'cancelled' : 'error');
  }

  handleChatModelStart(
    _llm: Serialized,
    _messages: unknown,
    runId: string,
    _parentRunId?: string,
    _extraParams?: Record<string, unknown>,
    _tags?: string[],
    metadata?: Record<string, unknown>,
  ): void {
    this.startModel(runId, metadata);
  }

  handleLLMStart(
    _llm: Serialized,
    _prompts: string[],
    runId: string,
    _parentRunId?: string,
    _extraParams?: Record<string, unknown>,
    _tags?: string[],
    metadata?: Record<string, unknown>,
  ): void {
    this.startModel(runId, metadata);
  }

  handleLLMEnd(_output: unknown, runId: string): void {
    this.end(runId);
  }

  handleLLMError(error: unknown, runId: string): void {
    this.end(runId, error ?? new Error());
  }

  handleToolStart(
    _tool: Serialized,
    _input: string,
    runId: string,
    _parentRunId?: string,
    _tags?: string[],
    _metadata?: Record<string, unknown>,
    runName?: string,
    toolCallId?: string,
  ): void {
    if (this.open.has(runId) || this.collector.hasCall(toolCallId)) {
      return;
    }
    if (runName === Constants.SUBAGENT) {
      // Child runs replace the callback chain, so their own calls are not itemized.
      this.collector.markUninstrumented();
    }
    this.open.set(
      runId,
      this.collector.start({
        category: 'tool',
        label: runName,
        callId: toolCallId,
        attemptKey: toolCallId ? `tool:${toolCallId}` : undefined,
      }),
    );
  }

  handleToolEnd(_output: unknown, runId: string): void {
    this.end(runId);
  }

  handleToolError(error: unknown, runId: string): void {
    this.end(runId, error ?? new Error());
  }
}

export function createProcessingTimingCallbacks(
  collector: ProcessingTimingCollector | undefined,
): BaseCallbackHandler[] {
  return collector ? [new ProcessingTimingCallbackHandler(collector)] : [];
}
