import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Constants, HookRegistry } from '@librechat/agents';
import type { StructuredToolInterface } from '@librechat/agents/langchain/tools';
import type { EventHandler, Run, IState } from '@librechat/agents';
import type { GuardrailStage } from './client';
import {
  guardrailsEnabled,
  scaleGuardrailBound,
  evaluateGuardrailText,
  getGuardrailScopeError,
} from './client';
import { withGuardrailOperation, guardrailOperationFields } from './diagnostics';
import { attachmentInspectionView } from './preview';
import { guardrailToolResultRole } from './sandboxTools';
import { guardrailToolPayload } from './transport';
import { GuardrailError } from './errors';

const guardedHandlers = new WeakSet<EventHandler>();

interface ToolEventBuffer {
  events: { value: unknown; release: (value: unknown) => void | Promise<void> }[];
  commits: (() => Promise<void>)[];
  bytes: number;
  closed: boolean;
  failure?: GuardrailError;
  signal?: AbortSignal;
  /** The tool whose call this is, as the host handler named it; never read from content. */
  toolName?: unknown;
}
const toolEvents = new AsyncLocalStorage<ToolEventBuffer>();

/**
 * Refuses further guarded work once the run or request that owns it is cancelled. A cancelled
 * operation is never approved: its remaining checks, executions, commits and releases are not
 * started. Work already in flight keeps its own resources and finishes, or fails, on its own.
 */
export function assertGuardrailNotCancelled(
  signal: AbortSignal | undefined,
  stage: GuardrailStage,
): void {
  if (!signal?.aborted || !guardrailsEnabled()) {
    return;
  }
  throw new GuardrailError('guardrail_unavailable', {
    errorId: randomUUID(),
    ruleIds: [],
    evaluationMs: null,
    stage,
    failureReason: 'cancelled',
  });
}

/** The cancellation signal of the guarded tool call in progress, for checks made inside it. */
export function guardedToolEventsSignal(): AbortSignal | undefined {
  return toolEvents.getStore()?.signal;
}

/**
 * The role of content the guarded tool call in progress produced: `sandbox_tool` inside a call
 * to a sandboxed Nova tool when alerts are on (`guardrailToolResultRole`), otherwise none.
 */
export function guardedToolResultRole(): 'sandbox_tool' | undefined {
  return guardrailToolResultRole(toolEvents.getStore()?.toolName);
}

/** Synchronous callbacks must defer content events until the tool has passed inspection. */
export function deferGuardrailToolEvent(
  value: unknown,
  release: (value: unknown) => void | Promise<void>,
): boolean {
  if (!guardrailsEnabled()) {
    return false;
  }
  const buffer = toolEvents.getStore();
  if (!buffer || buffer.closed) {
    throw new GuardrailError();
  }
  const fail = (): never => {
    const error = new GuardrailError();
    buffer.failure = error;
    throw error;
  };
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return fail();
  }
  if (serialized == null) {
    return fail();
  }
  buffer.bytes += Buffer.byteLength(serialized, 'utf8');
  if (buffer.bytes > scaleGuardrailBound(2_000_000) || buffer.events.length >= 1000) {
    return fail();
  }
  // Snapshot the exact wire representation: callbacks may mutate their result objects.
  buffer.events.push({ value: JSON.parse(serialized), release });
  return true;
}

/**
 * Registers what the tool call stores once its outputs may be released (a code-output batch).
 * Commits run only after every buffered event has passed and before any is released, so a
 * refused event leaves nothing stored and a failed commit leaves nothing released.
 */
export function deferGuardrailToolCommit(commit: () => Promise<void>): boolean {
  if (!guardrailsEnabled()) {
    return false;
  }
  const buffer = toolEvents.getStore();
  if (!buffer || buffer.closed) {
    throw new GuardrailError();
  }
  buffer.commits.push(commit);
  return true;
}

export async function withGuardedToolEvents<T>(
  operation: () => Promise<T>,
  signal?: AbortSignal,
  /** The tool whose buffered events are released, for the role their results are screened with. */
  toolName?: unknown,
): Promise<T> {
  if (!guardrailsEnabled()) {
    return operation();
  }
  // The name is this scope's own: a scope opened without one inside a named tool's call has
  // none, so its events and Files keep the blocking default, as its buffered events do below.
  const buffer: ToolEventBuffer = {
    events: [],
    commits: [],
    bytes: 0,
    closed: false,
    signal,
    toolName,
  };
  return toolEvents.run(buffer, async () => {
    const started = performance.now();
    let phase = 'operation';
    try {
      assertGuardrailNotCancelled(signal, 'tool_input');
      const result = await operation();
      buffer.closed = true;
      phase = 'event_buffer';
      if (buffer.failure) {
        throw buffer.failure;
      }
      phase = 'event_evaluation';
      for (const event of buffer.events) {
        await evaluateGuardrailValue(
          attachmentInspectionView(event.value),
          'tool_output',
          signal,
          toolName,
        );
      }
      phase = 'event_commit';
      // Cancellation before this phase stores nothing. Once commits start, finish announcements.
      assertGuardrailNotCancelled(signal, 'tool_output');
      for (const commit of buffer.commits) {
        await commit();
      }
      phase = 'event_release';
      for (const event of buffer.events) {
        await event.release(event.value);
      }
      return result;
    } catch (error) {
      const failure = error instanceof GuardrailError ? error : new GuardrailError();
      // Tool names, callback values and exception text can contain inspected content.
      logger.warn(
        `guardrails.tool_events.rejected phase=${phase}${guardrailOperationFields()} elapsed_ms=${Math.round(performance.now() - started)} error_reference=${failure.guardrail.errorId}`,
      );
      if (phase === 'event_release' && buffer.commits.length > 0) {
        /* Outputs that passed every check are stored and approved, but the call failed while
         * announcing them: an operational failure to investigate, not a screening outcome. */
        logger.error(
          `guardrails.tool_events.release_failed_after_commit commits=${buffer.commits.length} error_reference=${failure.guardrail.errorId}`,
        );
      }
      throw failure;
    } finally {
      buffer.closed = true;
      buffer.events.length = 0;
      buffer.commits.length = 0;
    }
  });
}

export function registerGuardedToolHandler(handler: EventHandler): EventHandler {
  guardedHandlers.add(handler);
  return handler;
}

export function isGuardedToolHandler(handler: EventHandler | undefined): boolean {
  return handler != null && guardedHandlers.has(handler);
}

/**
 * LangChain's own ToolMessage fields. Only these constants may be rendered as `name:`
 * labels; any other key is caller-controlled and stays a bare line, as the tool produced it.
 */
const toolMessageFields = [
  'content',
  'tool_call_id',
  'name',
  'artifact',
  'status',
  'metadata',
  'additional_kwargs',
  'response_metadata',
  'id',
] as const;
const toolMessageLabels = new Set<string>(toolMessageFields);

type LiveToolMessage = Record<string, unknown> & { lc_kwargs?: unknown };

/** Only a live LangChain message has methods; tool or MCP JSON cannot forge this shape. */
function isToolMessageInstance(value: unknown): value is LiveToolMessage {
  if (value == null || typeof value !== 'object') {
    return false;
  }
  const message = value as { _getType?: unknown };
  return (
    typeof message._getType === 'function' &&
    (message._getType as () => unknown).call(value) === 'tool'
  );
}

/**
 * `JSON.stringify` of a ToolMessage uses LangChain's constructor envelope, which snake-cases
 * field names (`SECRET` becomes `secret`, colliding keys overwrite each other) and renders
 * framework field names as bare one-word lines that French NER misreads as names. Read the
 * live constructor fields instead: keep every caller-supplied key verbatim and bare, label
 * only LangChain's own fields, and inspect every value, including nested keys.
 */
function toolMessageText(message: LiveToolMessage): string {
  const kwargs =
    message.lc_kwargs != null &&
    typeof message.lc_kwargs === 'object' &&
    !Array.isArray(message.lc_kwargs)
      ? (message.lc_kwargs as Record<string, unknown>)
      : {};
  const retained: unknown[] = [];
  for (const key of new Set([...Object.keys(kwargs), ...toolMessageFields])) {
    // Read the current instance field, as LangChain's own toJSON does, but never a prototype
    // member: a caller key such as `toString` would otherwise hide its supplied value.
    const field = Object.prototype.hasOwnProperty.call(message, key) ? message[key] : kwargs[key];
    if (field !== undefined) {
      retained.push(toolMessageLabels.has(key) ? `${key}:` : key, field);
    }
  }
  return JSON.stringify(retained);
}

/** Inspect all tool fields, including arbitrary MCP argument and result keys. */
export async function evaluateGuardrailValue(
  value: unknown,
  stage: GuardrailStage,
  signal?: AbortSignal,
  /** The tool that returned `value` at `tool_output`, when the host handler knows it. */
  toolName?: unknown,
): Promise<void> {
  if (!guardrailsEnabled()) {
    return;
  }
  assertGuardrailNotCancelled(signal, stage);
  let text: string | undefined;
  try {
    if (typeof value === 'string') {
      text = value;
    } else {
      text = isToolMessageInstance(value) ? toolMessageText(value) : JSON.stringify(value);
    }
  } catch {
    throw new GuardrailError();
  }
  // Empty tool results contain no content to release. Missing context already fails closed
  // at the provider transport's evaluations, before any model-requested tool is dispatched.
  if (text == null || !text.trim()) {
    return;
  }
  // Tools may return JSON text inside MCP content or as the complete result.
  // Decode it before inspection so escaped text and inline media stay visible.
  // Stored file references remain permitted; inline media is not text inspection.
  const payload = guardrailToolPayload(typeof value === 'string' ? JSON.stringify(value) : text);
  if (!payload.text.trim()) {
    return;
  }
  // The service accepts bundled-skill provenance only for tool results and provider input.
  const role = stage === 'tool_output' ? guardrailToolResultRole(toolName) : undefined;
  await evaluateGuardrailText(
    stage === 'tool_output' ? { ...payload, ...(role ? { role } : {}) } : { text: payload.text },
    stage,
    signal,
  );
}

/**
 * Programmatic calls invoke tools directly instead of re-entering the event handler. The SDK
 * invokes them without a signal, so the owning tool call's signal is bound here.
 */
export function createGuardedTool<T extends StructuredToolInterface>(
  tool: T,
  signal?: AbortSignal,
): T {
  if (!guardrailsEnabled()) {
    return tool;
  }
  return new Proxy(tool, {
    get(target, property, receiver) {
      if (property !== 'invoke') {
        return Reflect.get(target, property, receiver);
      }
      return async (
        input: Parameters<StructuredToolInterface['invoke']>[0],
        config: Parameters<StructuredToolInterface['invoke']>[1],
      ) => {
        const operationSignal = signal ?? config?.signal;
        await withGuardrailOperation({ toolName: target.name, boundary: 'tool_input' }, () =>
          evaluateGuardrailValue(
            { name: target.name, arguments: input },
            'tool_input',
            operationSignal,
          ),
        );
        assertGuardrailNotCancelled(operationSignal, 'tool_input');
        try {
          /* The inner result returns only to the sandbox code. Each way out of the sandbox is
           * screened later: the outer call's result at the host handler's `tool_output` check,
           * generated files by screenGeneratedFile, the arguments of a further inner call at
           * `tool_input` above, and deferred events by withGuardedToolEvents. */
          return await withGuardrailOperation(
            { toolName: target.name, boundary: 'tool_execution' },
            () => target.invoke(input, config),
          );
        } catch (error) {
          // Tool exceptions can contain remote response bodies or credentials.
          throw error instanceof GuardrailError ? error : new GuardrailError();
        }
      };
    },
  });
}

/** SDK hooks halt normally; translate a safety halt into Nova's localized error path. */
export function assertGuardrailRunCompleted(run: Pick<Run<IState>, 'getHaltReason'>): void {
  if (!guardrailsEnabled()) {
    return;
  }
  const reason = run.getHaltReason();
  if (reason == null) {
    return;
  }
  const failure = getGuardrailScopeError();
  if (failure?.code === reason) {
    throw failure;
  }
  throw new GuardrailError(
    reason === 'guardrail_blocked' ||
    reason === 'guardrail_harm' ||
    reason === 'guardrail_evaluation_failed'
      ? reason
      : 'guardrail_unavailable',
  );
}

/** SDK-created subagent tools execute directly, outside the host tool handler. */
export function createGuardrailHooks(): HookRegistry {
  const hooks = new HookRegistry();
  hooks.register('PreToolUse', {
    pattern: `^${Constants.SUBAGENT}$`,
    internal: true,
    timeout: 130000,
    hooks: [
      async (input, signal) => {
        try {
          await withGuardrailOperation({ toolName: input.toolName, boundary: 'tool_input' }, () =>
            evaluateGuardrailValue(
              { name: input.toolName, arguments: input.toolInput },
              'tool_input',
              signal,
            ),
          );
          return { decision: 'allow' };
        } catch (error) {
          const code = error instanceof GuardrailError ? error.code : 'guardrail_unavailable';
          return { decision: 'deny', reason: code, preventContinuation: true, stopReason: code };
        }
      },
    ],
  });
  return hooks;
}
