import type { TransactionAttribution } from '@librechat/data-schemas';
import { SKILL_MESSAGE_SOURCE } from './skills';

/** UTF-8 byte sizes of each component of one outbound model request. */
export type AttributionInputBytes = TransactionAttribution['inputBytes'];

/**
 * The part of a transaction's attribution that is observable *before* the model
 * responds (iteration, what triggered the continuation, request component
 * sizes). The token members of {@link TransactionAttribution} are filled in
 * from provider usage once the call ends.
 */
export type ModelCallAttribution = Pick<
  TransactionAttribution,
  'iteration' | 'triggeringTools' | 'inputBytes'
>;

/**
 * Structural view of a LangChain `BaseMessage` as seen on the
 * `on_chat_model_start` event. Kept structural so this module stays free of
 * LangChain imports and remains unit-testable with plain objects.
 */
export interface ObservedMessage {
  _getType?: () => string;
  type?: string;
  role?: string;
  name?: string;
  content?: unknown;
  additional_kwargs?: Record<string, unknown>;
}

/** Structural view of an SDK `LCTool` definition bound to a model call. */
export interface ObservedToolDefinition {
  name?: string;
  description?: string;
  parameters?: unknown;
  schema?: unknown;
  defer_loading?: boolean;
  allowed_callers?: string[];
}

/** Structural view of the SDK's `AgentContext` members we read for sizing. */
export interface ObservedAgentContext {
  toolDefinitions?: ObservedToolDefinition[];
  discoveredToolNames?: Set<string>;
}

/**
 * Ceiling on model-start records held while waiting for their matching
 * `on_chat_model_end`. A call that errors out never produces an end event, so
 * without a bound a long run could accumulate stale entries.
 */
const MAX_PENDING_MODEL_CALLS = 64;

/** Metadata keys that identify a single model invocation within a graph run. */
const CALL_KEY_FIELDS = [
  'run_id',
  'thread_id',
  'langgraph_node',
  'langgraph_step',
  'checkpoint_ns',
] as const;

/** UTF-8 byte size of a string, or of the JSON encoding of anything else. */
export function utf8ByteSize(value: unknown): number {
  if (value == null) {
    return 0;
  }
  if (typeof value === 'string') {
    return Buffer.byteLength(value, 'utf8');
  }
  try {
    const json = JSON.stringify(value);
    return json == null ? 0 : Buffer.byteLength(json, 'utf8');
  } catch {
    return 0;
  }
}

function getMessageType(message: ObservedMessage): string {
  if (typeof message._getType === 'function') {
    try {
      return message._getType();
    } catch {
      /* fall through to the plain-object shape */
    }
  }
  if (typeof message.type === 'string') {
    return message.type;
  }
  return typeof message.role === 'string' ? message.role : '';
}

function isSystemMessage(message: ObservedMessage): boolean {
  return getMessageType(message) === 'system';
}

function isToolMessage(message: ObservedMessage): boolean {
  return getMessageType(message) === 'tool';
}

/**
 * Skill bodies are tagged `additional_kwargs.source = 'skill'` by both
 * `injectSkillPrimes` and the SDK's `formatAgentMessages` reconstruction, so
 * one predicate covers manual, always-apply and model-invoked primes.
 */
function isSkillBodyMessage(message: ObservedMessage): boolean {
  return message.additional_kwargs?.source === SKILL_MESSAGE_SOURCE;
}

/**
 * Normalizes the `on_chat_model_start` input into a flat message list.
 * LangChain reports chat-model inputs as `{ messages: BaseMessage[][] }`
 * (one entry per generation), but callers may also hand over a flat array.
 */
export function flattenObservedMessages(input: unknown): ObservedMessage[] {
  const raw =
    Array.isArray(input) || input == null ? input : (input as { messages?: unknown }).messages;
  if (!Array.isArray(raw)) {
    return [];
  }
  const messages: ObservedMessage[] = [];
  for (const entry of raw) {
    if (Array.isArray(entry)) {
      for (const nested of entry) {
        if (nested != null && typeof nested === 'object') {
          messages.push(nested as ObservedMessage);
        }
      }
      continue;
    }
    if (entry != null && typeof entry === 'object') {
      messages.push(entry as ObservedMessage);
    }
  }
  return messages;
}

/**
 * Selects the tool definitions actually bound to a model call, mirroring the
 * SDK's `getEventDrivenToolsForBinding` gate: `allowed_callers` must include
 * `direct`, and a deferred definition only counts once discovered.
 */
export function selectBoundToolDefinitions(
  context: ObservedAgentContext | null | undefined,
): ObservedToolDefinition[] {
  const definitions = context?.toolDefinitions;
  if (!Array.isArray(definitions)) {
    return [];
  }
  const discovered = context?.discoveredToolNames;
  return definitions.filter((definition) => {
    if (definition == null) {
      return false;
    }
    const allowedCallers = definition.allowed_callers ?? ['direct'];
    if (!allowedCallers.includes('direct')) {
      return false;
    }
    if (definition.defer_loading !== true) {
      return true;
    }
    return definition.name != null && discovered?.has(definition.name) === true;
  });
}

/**
 * Serialized size of the tool schemas array as sent to the provider — the
 * per-tool name, description and JSON-schema parameters.
 */
export function measureToolDefinitionBytes(
  definitions: ObservedToolDefinition[] | null | undefined,
): number {
  if (!Array.isArray(definitions) || definitions.length === 0) {
    return 0;
  }
  const schemas = definitions.map((definition) => ({
    name: definition?.name,
    description: definition?.description,
    parameters: definition?.parameters ?? definition?.schema,
  }));
  return utf8ByteSize(schemas);
}

/**
 * Splits the outbound request into `system` / `tools` / `skills` / `history`
 * byte buckets. `tools` is measured from the bound definitions rather than the
 * message list, since tool schemas travel outside the messages.
 */
export function measureInputBytes(params: {
  messages: ObservedMessage[];
  toolDefinitions?: ObservedToolDefinition[] | null;
}): AttributionInputBytes {
  let system = 0;
  let skills = 0;
  let history = 0;

  for (const message of params.messages) {
    const size = utf8ByteSize(message?.content);
    if (isSystemMessage(message)) {
      system += size;
    } else if (isSkillBodyMessage(message)) {
      skills += size;
    } else {
      history += size;
    }
  }

  const tools = measureToolDefinitionBytes(params.toolDefinitions);
  return { system, tools, skills, history, total: system + tools + skills + history };
}

/**
 * Names of the tool results that immediately precede a model call — i.e. the
 * trailing run of tool messages, which is exactly what triggered the graph to
 * loop back into the model. Skill bodies spliced in after a tool result are
 * skipped so they don't hide the trigger. Empty on the first call of a turn,
 * whose last message is the user's.
 */
export function extractTriggeringTools(messages: ObservedMessage[]): string[] {
  const names: string[] = [];
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message == null) {
      continue;
    }
    if (isSkillBodyMessage(message)) {
      continue;
    }
    if (!isToolMessage(message)) {
      break;
    }
    names.push(typeof message.name === 'string' && message.name !== '' ? message.name : 'unknown');
  }
  return names.reverse();
}

/**
 * Correlation key for one model invocation, reusing the same metadata fields
 * the SDK itself keys graph steps on (`Graph.getBaseKeyList`). The SDK does not
 * forward the LangChain event `run_id` to handlers, so this key — plus FIFO
 * ordering within it — is how a `chat_model_start` is matched to its
 * `chat_model_end` even when agents run in parallel.
 */
export function buildModelCallKey(metadata: Record<string, unknown> | undefined): string {
  if (metadata == null) {
    return '';
  }
  return CALL_KEY_FIELDS.map((field) => {
    const value = metadata[field];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  }).join('|');
}

export interface AttributionTracker {
  /** Records an outbound model request and returns its attribution. */
  recordModelStart(params: {
    input: unknown;
    agentContext?: ObservedAgentContext | null;
    metadata?: Record<string, unknown>;
  }): ModelCallAttribution;
  /** Pops the attribution for the model call that just ended, if any. */
  takeModelCall(metadata?: Record<string, unknown>): ModelCallAttribution | undefined;
  /** Model starts still awaiting their end event (test/diagnostic aid). */
  pendingCount(): number;
}

/**
 * Run-scoped tracker pairing `on_chat_model_start` observations with the
 * `on_chat_model_end` events that carry provider usage. One instance per
 * request; `iteration` counts model calls in the order the graph makes them.
 */
export function createAttributionTracker(): AttributionTracker {
  let iteration = 0;
  const byKey = new Map<string, ModelCallAttribution[]>();
  /** Insertion-ordered view of the same records, for the fallback match. */
  const pending: ModelCallAttribution[] = [];
  const keyOf = new Map<ModelCallAttribution, string>();

  const forget = (entry: ModelCallAttribution): void => {
    const index = pending.indexOf(entry);
    if (index !== -1) {
      pending.splice(index, 1);
    }
    const key = keyOf.get(entry);
    keyOf.delete(entry);
    if (key == null) {
      return;
    }
    const queue = byKey.get(key);
    if (queue == null) {
      return;
    }
    const queueIndex = queue.indexOf(entry);
    if (queueIndex !== -1) {
      queue.splice(queueIndex, 1);
    }
    if (queue.length === 0) {
      byKey.delete(key);
    }
  };

  return {
    recordModelStart({ input, agentContext, metadata }) {
      const messages = flattenObservedMessages(input);
      const attribution: ModelCallAttribution = {
        iteration: iteration++,
        triggeringTools: extractTriggeringTools(messages),
        inputBytes: measureInputBytes({
          messages,
          toolDefinitions: selectBoundToolDefinitions(agentContext),
        }),
      };

      const key = buildModelCallKey(metadata);
      const queue = byKey.get(key) ?? [];
      queue.push(attribution);
      byKey.set(key, queue);
      keyOf.set(attribution, key);
      pending.push(attribution);
      while (pending.length > MAX_PENDING_MODEL_CALLS) {
        forget(pending[0]);
      }
      return attribution;
    },

    takeModelCall(metadata) {
      const keyed = byKey.get(buildModelCallKey(metadata))?.[0] ?? pending[0];
      if (keyed == null) {
        return undefined;
      }
      forget(keyed);
      return keyed;
    },

    pendingCount() {
      return pending.length;
    },
  };
}
