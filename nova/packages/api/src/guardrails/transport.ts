import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import type { VerifiedStaticInstructions, TrustedStaticSpan } from './provenance';
import type { GuardrailRole, GuardrailUnit } from './incremental/prepare';
import type { GuardrailInspection, GuardrailInputPart, GuardrailDocumentSpan } from './segments';
import type { DocumentBodySpan, VerifiedDocumentContext } from './documents';
import type { ProviderFailureCause } from './providerFailure';
import type { GuardrailToolKind } from './diagnostics';
import type { GuardrailImage } from './images';
import {
  staticSpansForContent,
  DEPLOYMENT_SKILL_SOURCE,
  m365ToolDescriptionSpans,
  isApprovedDeploymentSkill,
  M365_TOOL_DESCRIPTION_SOURCE,
  isApprovedM365ToolDescription,
} from './provenance';
import {
  GuardrailError,
  guardrailsEnabled,
  scaleGuardrailBound,
  evaluateGuardrailText,
  fitsGuardrailEvaluation,
  guardrailInspectionLimit,
  evaluateWholeGuardrailText,
} from './client';
import {
  guardrailIncrementalSettings,
  guardrailIncrementalRequestBytes,
} from './incremental/settings';
import { providerImage, assertGuardrailImageBounds, GUARDRAIL_IMAGE_REQUEST_BYTES } from './images';
import { evaluatePreparedGuardrailInput } from './incremental/input';
import { serviceCapabilities } from './incremental/service';
import { guardrailDiagnosticReference, guardrailToolKind } from './diagnostics';
import {
  isSandboxToolCall,
  guardrailToolResultRole,
  sandboxToolAlertsEnabled,
} from './sandboxTools';
import { emitSecurityEvent } from '~/securityLogs/context';
import { providerFailureCause } from './providerFailure';
import { guardrailOriginSpans } from './origins';
import { codePointCount, guardrailDocumentSpans } from './segments';
import { documentSpansForContent } from './documents';
import { GuardrailBodyError, readGuardrailBody } from './body';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type ProviderToolDiagnostics = {
  lastToolResult: GuardrailToolKind | 'none' | 'unknown';
  requestedTools: Set<GuardrailToolKind>;
  contentFiltered: boolean;
};

/** Only provider protocol fields can establish a filter outcome; generated text cannot. */
function providerContentFiltered(value: JsonValue): boolean {
  if (!isJsonObject(value)) return false;
  if (Array.isArray(value.choices)) {
    for (const choice of value.choices) {
      if (isJsonObject(choice) && choice.finish_reason === 'content_filter') return true;
    }
  }
  let response = value.object === 'response' ? value : undefined;
  if (value.type === 'response.incomplete' && isJsonObject(value.response)) {
    response = value.response;
  }
  return (
    response?.object === 'response' &&
    response.status === 'incomplete' &&
    isJsonObject(response.incomplete_details) &&
    response.incomplete_details.reason === 'content_filter'
  );
}

async function recordOutputRejection(failure: GuardrailError): Promise<void> {
  const blocked = failure.code === 'guardrail_blocked';
  const reference = guardrailDiagnosticReference(failure.guardrail.errorId);
  try {
    // An explicit empty context prevents inheriting any user, chat, session or IP identifiers.
    await emitSecurityEvent(
      {
        eventName: blocked
          ? 'audit.guardrail.output_blocked'
          : 'audit.guardrail.output_unavailable',
        outcome: blocked ? 'rejected' : 'failure',
        resourceId: reference,
        resourceType: 'guardrail_output',
        reasonCode: blocked ? 'provider_content_filter' : 'empty_output',
      },
      {},
    );
  } catch {
    // Monitoring must not replace the original safety error or release buffered content.
    try {
      logger.warn(`guardrails.transport.monitoring_unavailable error_reference=${reference}`);
    } catch {
      // Preserve the rejection even if both monitoring destinations fail.
    }
  }
}

/** Read protocol fields only, never tool arguments, outputs, descriptions or instruction text. */
function requestToolDiagnostics(value: JsonValue, diagnostics: ProviderToolDiagnostics): void {
  if (!isJsonObject(value)) return;
  const entries = Array.isArray(value.input) ? value.input : value.messages;
  if (!Array.isArray(entries)) return;
  const calls = new Map<string, GuardrailToolKind>();
  for (const entry of entries) {
    if (!isJsonObject(entry)) continue;
    if (entry.role === 'user') {
      diagnostics.lastToolResult = 'none';
      calls.clear();
      continue;
    }
    if (entry.type === 'function_call' && typeof entry.call_id === 'string') {
      calls.set(entry.call_id, guardrailToolKind(entry.name));
    }
    if (Array.isArray(entry.tool_calls)) {
      for (const call of entry.tool_calls) {
        if (isJsonObject(call) && typeof call.id === 'string' && isJsonObject(call.function)) {
          calls.set(call.id, guardrailToolKind(call.function.name));
        }
      }
    }
    if (entry.type === 'function_call_output' || entry.role === 'tool') {
      const id = entry.call_id ?? entry.tool_call_id;
      diagnostics.lastToolResult = 'unknown';
      if (typeof entry.name === 'string') {
        diagnostics.lastToolResult = guardrailToolKind(entry.name);
      } else if (typeof id === 'string') {
        diagnostics.lastToolResult = calls.get(id) ?? 'unknown';
      }
    }
  }
}

/** Bounded protocol walk; repeated Responses lifecycle copies collapse into a fixed-name set. */
function responseToolDiagnostics(
  value: JsonValue | undefined,
  diagnostics: ProviderToolDiagnostics,
  depth = 0,
): void {
  if (depth > 8 || value == null) return;
  if (Array.isArray(value)) {
    for (const entry of value) responseToolDiagnostics(entry, diagnostics, depth + 1);
    return;
  }
  if (!isJsonObject(value)) return;
  if (value.type === 'function_call' && typeof value.name === 'string') {
    diagnostics.requestedTools.add(guardrailToolKind(value.name));
  }
  if (Array.isArray(value.tool_calls)) {
    for (const call of value.tool_calls) {
      if (
        isJsonObject(call) &&
        isJsonObject(call.function) &&
        typeof call.function.name === 'string'
      ) {
        diagnostics.requestedTools.add(guardrailToolKind(call.function.name));
      }
    }
  }
  if (Array.isArray(value.choices)) {
    for (const choice of value.choices) {
      if (!isJsonObject(choice)) continue;
      responseToolDiagnostics(choice.message ?? choice.delta, diagnostics, depth + 1);
    }
  }
  if (value.object === 'response') responseToolDiagnostics(value.output, diagnostics, depth + 1);
  if (typeof value.type === 'string' && value.type.startsWith('response.')) {
    responseToolDiagnostics(value.item, diagnostics, depth + 1);
    responseToolDiagnostics(value.response, diagnostics, depth + 1);
  }
}
const jsonSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonSchema),
    z.record(z.string(), jsonSchema),
  ]),
);
const contentKeys = new Set([
  'content',
  'text',
  'input',
  'instructions',
  'arguments',
  'delta',
  'output_text',
  'reasoning',
  'reasoning_content',
  'refusal',
  'quotes',
  'description',
  'filename',
  // Responses API tool results replayed in provider input (function_call_output).
  'output',
]);
const unsupportedKeys = new Set([
  'image_url',
  'input_audio',
  'image',
  'audio',
  'b64_json',
  'blob',
  'file_data',
  'file_id',
  'files',
  'attachments',
]);
type GuardedFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
const guardedFetches = new WeakMap<
  GuardedFetch,
  {
    baseFetch: GuardedFetch;
    verified?: VerifiedStaticInstructions;
    documents?: VerifiedDocumentContext;
  }
>();
/** An inline image and the index of the first text part collected after it. */
type ImageMark = { dataUrl: string; partIndex: number };
type ProviderProvenance = {
  verified?: VerifiedStaticInstructions;
  candidates: Array<TrustedStaticSpan & { partIndex: number }>;
  /** Server-assembled document context to locate in system content (`guardrails/documents`). */
  documents?: VerifiedDocumentContext;
  documentCandidates?: Array<DocumentBodySpan & { partIndex: number }>;
  /** Occurrences of the document context; anything but exactly one sends no document spans. */
  documentMatches?: number;
};

function collectText(
  value: JsonValue,
  parts: string[],
  key = '',
  fileReferences = false,
  allFields = false,
  provenance?: ProviderProvenance,
  depth = 0,
  systemContent = false,
  toolCatalog = false,
): void {
  if (depth > 32) {
    throw new GuardrailError();
  }
  const isFileReference = fileReferences && ['files', 'attachments', 'file_id'].includes(key);
  if (
    unsupportedKeys.has(key) &&
    !isFileReference &&
    value != null &&
    !(Array.isArray(value) && value.length === 0)
  ) {
    logger.warn('guardrails.payload.rejected reason=unsupported_media_field');
    throw new GuardrailError();
  }
  if (typeof value === 'string') {
    if ((allFields || contentKeys.has(key)) && value) {
      if (!allFields && key === 'arguments') {
        // Streamed parts are joined without separators; keep each call's fields apart.
        parts.push(`\n${toolArgumentsText(value)}\n`);
        return;
      }
      if (allFields && /^\s*[[{]/.test(value)) {
        let decoded: JsonValue | undefined;
        try {
          decoded = jsonSchema.parse(JSON.parse(value));
        } catch {
          // Ordinary prose/code that resembles JSON remains inspected verbatim.
        }
        if (decoded != null && typeof decoded === 'object') {
          collectText(decoded, parts, key, fileReferences, allFields, provenance, depth + 1);
          return;
        }
      }
      if (systemContent && provenance) {
        for (const span of staticSpansForContent(value, provenance.verified)) {
          provenance.candidates.push({ ...span, partIndex: parts.length });
        }
        // Positions only, never trust: the exact assembled context must occur once in the request.
        const documents = allFields
          ? undefined
          : documentSpansForContent(value, provenance.documents);
        if (documents) {
          provenance.documentMatches =
            (provenance.documentMatches ?? 0) + (documents.length ? 1 : 2);
          provenance.documentCandidates ??= [];
          for (const span of documents) {
            provenance.documentCandidates.push({ ...span, partIndex: parts.length });
          }
        }
        // First-party MCP descriptions are approved only in provider input, never tool results.
        for (const span of allFields ? [] : m365ToolDescriptionSpans(value)) {
          provenance.candidates.push({
            ...span,
            source: M365_TOOL_DESCRIPTION_SOURCE,
            partIndex: parts.length,
          });
        }
      }
      // Only a complete provider tool-definition description with an approved digest qualifies.
      if (
        toolCatalog &&
        !allFields &&
        provenance &&
        key === 'description' &&
        isApprovedM365ToolDescription(value)
      ) {
        provenance.candidates.push({
          source: M365_TOOL_DESCRIPTION_SOURCE,
          start: 0,
          end: value.length,
          partIndex: parts.length,
        });
      }
      // Only a complete, exact bundled SKILL.md value qualifies; appended or edited text does not.
      if (provenance && isApprovedDeploymentSkill(value)) {
        provenance.candidates.push({
          source: DEPLOYMENT_SKILL_SOURCE,
          start: 0,
          end: value.length,
          partIndex: parts.length,
        });
      }
      parts.push(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectText(
        entry,
        parts,
        key,
        fileReferences,
        allFields,
        provenance,
        depth + 1,
        systemContent,
        toolCatalog,
      );
    }
    return;
  }
  if (value && typeof value === 'object') {
    if (
      typeof value.type === 'string' &&
      ['image', 'audio', 'input_image', 'input_audio'].includes(value.type)
    ) {
      logger.warn('guardrails.payload.rejected reason=unsupported_media_type');
      throw new GuardrailError();
    }
    for (const [childKey, child] of Object.entries(value)) {
      if (allFields) {
        parts.push(childKey);
      }
      const providerMessage = depth === 2 && ['messages', 'input'].includes(key);
      const trustedContent = providerMessage
        ? ['system', 'developer'].includes(String(value.role)) && childKey === 'content'
        : systemContent || (depth === 0 && childKey === 'instructions');
      collectText(
        child,
        parts,
        childKey,
        fileReferences,
        allFields,
        provenance,
        depth + 1,
        trustedContent,
        toolCatalog || (depth === 0 && childKey === 'tools'),
      );
    }
    return;
  }
  if (allFields && value != null) {
    parts.push(String(value));
  }
}

/**
 * Provider tool-call arguments are JSON-encoded text. Inspect the decoded keys and values,
 * as the tool input stage does, so escaped line breaks cannot join code tokens or hide
 * content from inspection. Partial or malformed arguments remain inspected verbatim.
 */
function toolArgumentsText(value: string): string {
  if (!/^\s*[[{]/.test(value)) {
    return value;
  }
  let decoded: JsonValue;
  try {
    decoded = jsonSchema.parse(JSON.parse(value));
  } catch {
    return value;
  }
  const parts: string[] = [];
  collectText(decoded, parts, '', true, true);
  return parts.join('\n');
}

function isJsonObject(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Streamed argument fragments only become JSON once concatenated per tool call. Move them
 * into per-call buffers; the remaining event fields are inspected as before.
 */
function withoutArgumentDeltas(value: JsonValue, buffers: Map<string, string>): JsonValue {
  if (!isJsonObject(value)) {
    return value;
  }
  const append = (id: string, fragment: string) =>
    buffers.set(id, (buffers.get(id) ?? '') + fragment);
  if (value.type === 'response.function_call_arguments.delta' && typeof value.delta === 'string') {
    // An identified item and a bare position never share a buffer (`sandboxArgumentBuffers`).
    append(
      typeof value.item_id === 'string'
        ? `response:id:${value.item_id}`
        : `response:index:${String(value.output_index)}`,
      value.delta,
    );
    return { ...value, delta: null };
  }
  if (!Array.isArray(value.choices)) {
    return value;
  }
  const choices = value.choices.map((choice, choiceIndex) => {
    if (!isJsonObject(choice) || !isJsonObject(choice.delta)) {
      return choice;
    }
    const calls = choice.delta.tool_calls;
    if (!Array.isArray(calls)) {
      return choice;
    }
    const toolCalls = calls.map((call, callIndex) => {
      if (!isJsonObject(call) || !isJsonObject(call.function)) {
        return call;
      }
      const { arguments: fragment, ...fn } = call.function;
      if (typeof fragment !== 'string') {
        return call;
      }
      append(
        `chat:${String(choice.index ?? choiceIndex)}:${String(call.index ?? callIndex)}`,
        fragment,
      );
      return { ...call, function: fn };
    });
    return { ...choice, delta: { ...choice.delta, tool_calls: toolCalls } };
  });
  return { ...value, choices };
}

/**
 * The argument buffers (`withoutArgumentDeltas` keys) of the streamed response's calls to
 * Nova's sandboxed tools (`isSandboxToolCall`), from its own call records: a Responses
 * `function_call` item's `id` and `name`, or a chat call's streamed `function.name`
 * fragments joined as the SDK joins them. A call is included only when every record of it
 * names a sandboxed tool; a buffer with no record, or keyed by position alone, is not.
 */
function sandboxArgumentBuffers(events: readonly JsonValue[]): ReadonlySet<string> {
  const sandbox = new Set<string>();
  if (!sandboxToolAlertsEnabled()) {
    return sandbox;
  }
  const responseNames = new Map<string, boolean>();
  const chatNames = new Map<string, string>();
  for (const event of events) {
    if (!isJsonObject(event)) {
      continue;
    }
    // Item events, and the terminal response `generatedResponseContent` reduced to its items.
    const items = Array.isArray(event.response) ? [event.item, ...event.response] : [event.item];
    for (const item of items) {
      if (isJsonObject(item) && item.type === 'function_call' && typeof item.id === 'string') {
        const key = `response:id:${item.id}`;
        responseNames.set(key, (responseNames.get(key) ?? true) && isSandboxToolCall(item.name));
      }
    }
    if (!Array.isArray(event.choices)) {
      continue;
    }
    event.choices.forEach((choice, choiceIndex) => {
      if (!isJsonObject(choice) || !isJsonObject(choice.delta)) {
        return;
      }
      const calls = choice.delta.tool_calls;
      if (!Array.isArray(calls)) {
        return;
      }
      calls.forEach((call, callIndex) => {
        if (!isJsonObject(call) || !isJsonObject(call.function)) {
          return;
        }
        const key = `chat:${String(choice.index ?? choiceIndex)}:${String(call.index ?? callIndex)}`;
        const name = call.function.name;
        chatNames.set(key, (chatNames.get(key) ?? '') + (typeof name === 'string' ? name : ''));
      });
    });
  }
  for (const [key, named] of responseNames) {
    if (named) {
      sandbox.add(key);
    }
  }
  for (const [key, name] of chatNames) {
    if (isSandboxToolCall(name)) {
      sandbox.add(key);
    }
  }
  return sandbox;
}

/**
 * A provider request's inspected text and its canonical units (each message, the instructions,
 * the tool definitions, any other field) in order, with structural roles. The units joined by
 * line breaks are exactly the text inspected whole.
 */
export function guardrailProviderUnits(
  body: string,
  verified?: VerifiedStaticInstructions,
): GuardrailInspection & { units: GuardrailUnit[] } {
  const inspection = payloadText(
    body,
    false,
    false,
    false,
    { verified, candidates: [] },
    false,
    [],
  );
  // Units carry text only; images are never prepared or reviewed apart from their context.
  if (inspection.images?.length) {
    throw new GuardrailError();
  }
  return { ...inspection, units: inspection.units ?? [] };
}

export function guardrailPayloadText(body: string, sse = false): string {
  return payloadText(body, sse, false).text;
}

/**
 * Chat attachments are stored references, resolved through the initializer's file ACLs.
 * Their content is inspected again at model/tool boundaries. Inline user images are handled
 * separately by the provider-input parser. A file identifier alone is not document content.
 */
export function guardrailChatPayloadText(body: string): string {
  return payloadText(body, false, true).text;
}

/**
 * Decode every tool field, preserving real line breaks for line-sensitive detectors,
 * with service-verifiable spans of exact bundled skill bodies.
 */
export function guardrailToolPayload(body: string): GuardrailInspection {
  return payloadText(body, false, true, true, { candidates: [] });
}

type UnitMark = { start: number; end: number; role: GuardrailRole };

/**
 * The call identifiers of the request's own sandboxed tool calls (`guardrailToolResultRole`),
 * read from its structural call records: Responses `function_call` items and chat `tool_calls`.
 * A result is labelled only when its identifier names such a call in the same request.
 */
function sandboxToolCalls(entries: readonly JsonValue[]): ReadonlySet<string> {
  const calls = new Set<string>();
  if (!sandboxToolAlertsEnabled()) {
    return calls;
  }
  for (const entry of entries) {
    if (!isJsonObject(entry)) {
      continue;
    }
    if (entry.type === 'function_call') {
      if (typeof entry.call_id === 'string' && guardrailToolResultRole(entry.name)) {
        calls.add(entry.call_id);
      }
      continue;
    }
    if (entry.role !== 'assistant' || !Array.isArray(entry.tool_calls)) {
      continue;
    }
    for (const call of entry.tool_calls) {
      if (
        isJsonObject(call) &&
        typeof call.id === 'string' &&
        isJsonObject(call.function) &&
        guardrailToolResultRole(call.function.name)
      ) {
        calls.add(call.id);
      }
    }
  }
  return calls;
}

/** A provider message's structural role, from its fields; never from its text. */
function messageRole(entry: JsonValue, sandboxCalls?: ReadonlySet<string>): GuardrailRole {
  if (!isJsonObject(entry)) {
    return 'other';
  }
  const { role, type, content } = entry;
  const callId = type === 'function_call_output' ? entry.call_id : entry.tool_call_id;
  if (
    (type === 'function_call_output' || role === 'tool') &&
    typeof callId === 'string' &&
    sandboxCalls?.has(callId)
  ) {
    return 'sandbox_tool';
  }
  // Anthropic returns tool results as user messages made only of tool_result blocks.
  const toolResults =
    Array.isArray(content) &&
    content.length > 0 &&
    content.every((part) => isJsonObject(part) && part.type === 'tool_result');
  if (type === 'function_call_output' || role === 'tool' || role === 'function' || toolResults) {
    return 'tool';
  }
  // A Responses call item holds one call and nothing else. A chat assistant message holds the
  // model's text with its calls, so it keeps the `assistant` role whatever it calls.
  if (type === 'function_call' && role === undefined && isSandboxToolCall(entry.name)) {
    return 'sandbox_call';
  }
  if (type === 'function_call' || role === 'assistant' || role === 'model') {
    return 'assistant';
  }
  if (role === 'system' || role === 'developer' || role === 'user') {
    return role;
  }
  // Responses replays model reasoning without a role field. Its text still gets inspected.
  if (type === 'reasoning' && role === undefined) {
    return 'assistant';
  }
  return 'other';
}

/**
 * Collects provider input exactly as `collectText` does for the whole body, recording where
 * each canonical unit (each message, the instructions, the tool definitions, any other field)
 * begins and ends in `parts`. The concatenated parts are identical to whole-body collection.
 */
function collectProviderParts(
  value: JsonValue,
  parts: string[],
  provenance: ProviderProvenance | undefined,
  marks: UnitMark[],
  images: ImageMark[],
): void {
  if (!isJsonObject(value)) {
    const start = parts.length;
    collectText(value, parts, '', false, false, provenance);
    marks.push({ start, end: parts.length, role: 'other' });
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if ((key === 'messages' || key === 'input') && Array.isArray(child)) {
      const sandboxCalls = sandboxToolCalls(child);
      for (const entry of child) {
        const start = parts.length;
        const role = messageRole(entry, sandboxCalls);
        if (role === 'user' && isJsonObject(entry) && Array.isArray(entry.content)) {
          collectUserMessage(entry, key, parts, provenance, images);
        } else {
          // The same arguments the whole-body walk passes for an array element at this depth.
          collectText(entry, parts, key, false, false, provenance, 2, false, false);
        }
        marks.push({ start, end: parts.length, role });
      }
      continue;
    }
    const start = parts.length;
    collectText(
      child,
      parts,
      key,
      false,
      false,
      provenance,
      1,
      key === 'instructions',
      key === 'tools',
    );
    let role: GuardrailRole = 'other';
    if (key === 'instructions' || key === 'system') {
      role = 'instructions';
    } else if (key === 'tools' || key === 'functions') {
      role = 'tool_definitions';
    } else if (key === 'input') {
      role = 'user';
    }
    marks.push({ start, end: parts.length, role });
  }
}

/**
 * A user message collected as `collectText` collects it at depth 2, except that inline image
 * parts of its content become images inspected with the text, in place. Image parts anywhere
 * else (tool results, assistant or system messages, tool arguments, outputs) remain refused.
 */
function collectUserMessage(
  entry: { [key: string]: JsonValue },
  key: string,
  parts: string[],
  provenance: ProviderProvenance | undefined,
  images: ImageMark[],
): void {
  for (const [childKey, child] of Object.entries(entry)) {
    if (childKey !== 'content' || !Array.isArray(child)) {
      collectText(child, parts, childKey, false, false, provenance, 3, false, false);
      continue;
    }
    for (const part of child) {
      const dataUrl = providerImage(part, key);
      if (dataUrl != null) {
        images.push({ dataUrl, partIndex: parts.length });
        continue;
      }
      collectText(part, parts, childKey, false, false, provenance, 4, false, false);
    }
  }
}

/** Each image at the code-point offset where the text collected before it ends. */
function imageOffsets(
  text: string,
  parts: readonly string[],
  offsets: readonly number[],
  marks: readonly ImageMark[],
): GuardrailImage[] {
  let cursor = 0;
  let codePoints = 0;
  return marks.map((mark) => {
    const index = mark.partIndex - 1;
    const end = index < 0 ? 0 : offsets[index] + parts[index].length;
    codePoints += codePointCount(text, cursor, end);
    cursor = end;
    return { dataUrl: mark.dataUrl, offset: codePoints };
  });
}

function payloadText(
  body: string,
  sse: boolean,
  fileReferences: boolean,
  allFields = false,
  provenance?: ProviderProvenance,
  responseOutput = false,
  marks?: UnitMark[],
  diagnostics?: ProviderToolDiagnostics,
): GuardrailInspection & {
  units?: GuardrailUnit[];
  sandboxCalls?: string[];
  /** Assembled documents occur in the request but could not be located exactly. */
  documentsUnplaced?: boolean;
} {
  const parts: string[] = [];
  // The decoded arguments of a streamed response's calls to the sandboxed tools, each inspected
  // on its own with the `sandbox_call` role instead of within `text` (`sandboxArgumentBuffers`).
  const sandboxCalls: string[] = [];
  const imageMarks: ImageMark[] = [];
  try {
    if (!sse) {
      const value = jsonSchema.parse(JSON.parse(body));
      if (diagnostics) {
        if (responseOutput) {
          responseToolDiagnostics(value, diagnostics);
          diagnostics.contentFiltered ||= providerContentFiltered(value);
        } else requestToolDiagnostics(value, diagnostics);
      }
      if (marks) {
        collectProviderParts(value, parts, provenance, marks, imageMarks);
      } else {
        collectText(
          responseOutput ? generatedResponseContent(value) : value,
          parts,
          '',
          fileReferences,
          allFields,
          provenance,
        );
      }
    } else {
      const events: JsonValue[] = [];
      for (const line of body.split(/\r?\n/)) {
        if (!line.startsWith('data:')) {
          continue;
        }
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') {
          continue;
        }
        const value = jsonSchema.parse(JSON.parse(data));
        if (diagnostics && responseOutput) {
          responseToolDiagnostics(value, diagnostics);
          diagnostics.contentFiltered ||= providerContentFiltered(value);
        }
        events.push(responseOutput ? generatedResponseContent(value) : value);
      }
      const streams = responseOutput ? responseDeltaStreams(events) : undefined;
      const argumentDeltas = new Map<string, string>();
      for (const event of events) {
        collectText(
          withoutArgumentDeltas(
            streams?.size ? withoutLifecycleCopies(event, streams) : event,
            argumentDeltas,
          ),
          parts,
        );
      }
      const sandbox = responseOutput ? sandboxArgumentBuffers(events) : undefined;
      for (const [key, fragments] of argumentDeltas) {
        if (sandbox?.has(key)) {
          sandboxCalls.push(toolArgumentsText(fragments));
        } else {
          parts.push(`\n${toolArgumentsText(fragments)}\n`);
        }
      }
    }
    const text = parts.join(sse ? '' : '\n');
    let inspected = text.length;
    for (const call of sandboxCalls) {
      inspected += call.length;
    }
    if (inspected > guardrailInspectionLimit()) {
      const failure = new GuardrailError('guardrail_unavailable', {
        errorId: randomUUID(),
        ruleIds: [],
        evaluationMs: null,
        reason: 'text_limit',
      });
      logger.warn(
        `guardrails.payload.rejected reason=text_limit text_chars=${inspected} parts=${parts.length} sse=${sse} events=${sse ? (body.match(/^data:/gm)?.length ?? 0) : 0} error_reference=${failure.guardrail.errorId}`,
      );
      throw failure;
    }
    const spans: TrustedStaticSpan[] = [];
    const offsets: number[] = [];
    if (provenance || marks || imageMarks.length) {
      let offset = 0;
      for (const part of parts) {
        offsets.push(offset);
        offset += part.length + 1;
      }
    }
    if (provenance) {
      // The service accepts ordered, non-overlapping spans; any others keep full inspection.
      // Offsets stay UTF-16 until the evaluated text, whole or a segment, is known.
      const candidates = provenance.candidates
        .map((span) => ({
          source: span.source,
          start: offsets[span.partIndex] + span.start,
          end: offsets[span.partIndex] + span.end,
        }))
        .sort((a, b) => a.start - b.start);
      let previousEnd = 0;
      for (const span of candidates) {
        if (span.start < previousEnd) {
          continue;
        }
        previousEnd = span.end;
        spans.push(span);
      }
    }
    const images = imageOffsets(text, parts, offsets, imageMarks);
    assertGuardrailImageBounds(images);
    const documentSpans = marks ? providerDocumentSpans(text, offsets, marks, provenance) : [];
    const documentsUnplaced =
      marks != null && (provenance?.documentMatches ?? 0) > 0 && documentSpans.length === 0;
    return {
      text,
      spans,
      ...(documentSpans.length ? { documentSpans } : {}),
      ...(documentsUnplaced ? { documentsUnplaced } : {}),
      ...(marks ? { units: providerUnits(parts, offsets, spans, marks) } : {}),
      ...(images.length ? { images } : {}),
      ...(sandboxCalls.length ? { sandboxCalls } : {}),
    };
  } catch (error) {
    throw error instanceof GuardrailError ? error : new GuardrailError();
  }
}

/**
 * The located document bodies in code points of `text`, ascending, when the assembled context
 * occurred exactly once and every body lies in a system or instructions unit. Otherwise none: ambiguity never
 * guesses which copy Nova assembled. Bounds and part containment are rechecked before sending.
 */
function providerDocumentSpans(
  text: string,
  offsets: readonly number[],
  marks: readonly UnitMark[],
  provenance: ProviderProvenance | undefined,
): GuardrailDocumentSpan[] {
  const candidates = provenance?.documentCandidates;
  if (!candidates?.length || provenance?.documentMatches !== 1) {
    return [];
  }
  const located: DocumentBodySpan[] = [];
  for (const candidate of candidates) {
    const mark = marks.find(
      (unit) => candidate.partIndex >= unit.start && candidate.partIndex < unit.end,
    );
    if (mark?.role !== 'system' && mark?.role !== 'instructions') {
      return [];
    }
    const start = offsets[candidate.partIndex];
    located.push({ start: start + candidate.start, end: start + candidate.end });
  }
  located.sort((a, b) => a.start - b.start);
  let cursor = 0;
  let codePoints = 0;
  const toCodePoints = (index: number) => {
    codePoints += codePointCount(text, cursor, index);
    cursor = index;
    return codePoints;
  };
  const result: GuardrailDocumentSpan[] = [];
  for (const span of located) {
    if (span.start < cursor) {
      return [];
    }
    result.push({ start: toCodePoints(span.start), end: toCodePoints(span.end) });
  }
  return result;
}

/** Each unit's text and its wholly contained verified spans, rebased to the unit. */
function providerUnits(
  parts: readonly string[],
  offsets: readonly number[],
  spans: readonly TrustedStaticSpan[],
  marks: readonly UnitMark[],
): GuardrailUnit[] {
  const units: GuardrailUnit[] = [];
  for (const mark of marks) {
    if (mark.end <= mark.start) {
      continue;
    }
    const text = parts.slice(mark.start, mark.end).join('\n');
    const start = offsets[mark.start];
    const end = start + text.length;
    const contained = spans
      .filter((span) => span.start >= start && span.end <= end)
      .map((span) => ({ ...span, start: span.start - start, end: span.end - start }));
    units.push({ role: mark.role, text, ...(contained.length ? { spans: contained } : {}) });
  }
  return units;
}

/** Keep role boundaries on the whole-request path too. Separators remain inspected. */
function providerInputParts(units: readonly GuardrailUnit[]): GuardrailInputPart[] | undefined {
  // Larger lists use role-preserving preparation instead of flattening operator/tool text.
  if (!units.length || units.length > 256) return undefined;
  let start = 0;
  return units.map((unit, index) => {
    const end =
      start + codePointCount(unit.text, 0, unit.text.length) + (index + 1 < units.length ? 1 : 0);
    const part = { role: unit.role, start, end };
    start = end;
    return part;
  });
}

/**
 * Responses delta events whose concatenated `delta` the stream repeats, unchanged, in later
 * lifecycle events: the kind of value and the index field naming its part within the item.
 */
const responseDeltaKinds: Record<string, { kind: string; part?: string }> = {
  'response.output_text.delta': { kind: 'output_text', part: 'content_index' },
  'response.refusal.delta': { kind: 'refusal', part: 'content_index' },
  'response.reasoning_text.delta': { kind: 'reasoning_text', part: 'content_index' },
  'response.reasoning_summary_text.delta': { kind: 'summary_text', part: 'summary_index' },
  'response.function_call_arguments.delta': { kind: 'function_call_arguments' },
};

/** The `*.done` event repeating each kind, and the field carrying the complete value. */
const responseDoneFields: Record<string, { kind: string; part?: string; field: string }> = {
  'response.output_text.done': { kind: 'output_text', part: 'content_index', field: 'text' },
  'response.refusal.done': { kind: 'refusal', part: 'content_index', field: 'refusal' },
  'response.reasoning_text.done': { kind: 'reasoning_text', part: 'content_index', field: 'text' },
  'response.reasoning_summary_text.done': {
    kind: 'summary_text',
    part: 'summary_index',
    field: 'text',
  },
  'response.function_call_arguments.done': { kind: 'function_call_arguments', field: 'arguments' },
};

/** Typed content and summary parts, in part events and output items: kind and value field. */
const responsePartFields: Record<string, { kind: string; field: string }> = {
  output_text: { kind: 'output_text', field: 'text' },
  refusal: { kind: 'refusal', field: 'refusal' },
  reasoning_text: { kind: 'reasoning_text', field: 'text' },
  summary_text: { kind: 'summary_text', field: 'text' },
};

function isIndex(value: JsonValue | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * One delta stream's identity: kind, item id, output index and, for parts, the part index.
 * Without every component the identity is unknown and nothing is matched against it.
 */
function streamKey(
  kind: string,
  itemId: JsonValue | undefined,
  outputIndex: JsonValue | undefined,
  part?: { index: JsonValue | undefined },
): string | undefined {
  if (typeof itemId !== 'string' || !itemId || !isIndex(outputIndex)) {
    return undefined;
  }
  if (part && !isIndex(part.index)) {
    return undefined;
  }
  return JSON.stringify([kind, itemId, outputIndex, part ? part.index : null]);
}

/** Reconstruct each identified Responses delta stream, as the SDK assembles it. */
function responseDeltaStreams(events: JsonValue[]): Map<string, string> {
  const streams = new Map<string, string>();
  for (const event of events) {
    if (!isJsonObject(event) || typeof event.type !== 'string') {
      continue;
    }
    const delta = responseDeltaKinds[event.type];
    if (!delta || typeof event.delta !== 'string') {
      continue;
    }
    const part = delta.part ? { index: event[delta.part] } : undefined;
    const key = streamKey(delta.kind, event.item_id, event.output_index, part);
    if (key) {
      streams.set(key, (streams.get(key) ?? '') + event.delta);
    }
  }
  return streams;
}

/** `value` without `field` when it exactly repeats the identified stream; otherwise unchanged. */
function withoutCopy(
  value: { [key: string]: JsonValue },
  field: string,
  key: string | undefined,
  streams: Map<string, string>,
): { [key: string]: JsonValue } {
  const copy = value[field];
  if (key == null || typeof copy !== 'string' || !copy || streams.get(key) !== copy) {
    return value;
  }
  return { ...value, [field]: null };
}

/** Typed parts, each at its own index within one output item. */
function withoutPartCopies(
  parts: JsonValue,
  itemId: JsonValue | undefined,
  outputIndex: number,
  kinds: readonly string[],
  streams: Map<string, string>,
): JsonValue {
  if (!Array.isArray(parts)) {
    return parts;
  }
  return parts.map((part, index) => {
    if (!isJsonObject(part) || typeof part.type !== 'string') {
      return part;
    }
    const fields = responsePartFields[part.type];
    if (!fields || !kinds.includes(fields.kind)) {
      return part;
    }
    const key = streamKey(fields.kind, itemId, outputIndex, { index });
    return withoutCopy(part, fields.field, key, streams);
  });
}

/** A completed output item's copies of its own streams, matched by its id and output index. */
function withoutItemCopies(
  item: JsonValue,
  outputIndex: JsonValue | undefined,
  streams: Map<string, string>,
): JsonValue {
  if (!isJsonObject(item) || !isIndex(outputIndex)) {
    return item;
  }
  if (item.type === 'function_call') {
    const key = streamKey('function_call_arguments', item.id, outputIndex);
    return withoutCopy(item, 'arguments', key, streams);
  }
  const result = { ...item };
  if (item.type === 'message' && item.content !== undefined) {
    const kinds = ['output_text', 'refusal'];
    result.content = withoutPartCopies(item.content, item.id, outputIndex, kinds, streams);
  } else if (item.type === 'reasoning') {
    if (item.summary !== undefined) {
      const kinds = ['summary_text'];
      result.summary = withoutPartCopies(item.summary, item.id, outputIndex, kinds, streams);
    }
    if (item.content !== undefined) {
      const kinds = ['reasoning_text'];
      result.content = withoutPartCopies(item.content, item.id, outputIndex, kinds, streams);
    }
  }
  return result;
}

/**
 * Responses streams repeat each generated text, refusal, reasoning text or summary and
 * function-call argument value after its deltas: in its `*.done` event, its part's
 * `*_part.done` event, `output_item.done` and the terminal response. Omit only such a field,
 * at the position the protocol defines, whose stream identity (kind, item id, output index and
 * part index) matches a reconstructed delta stream and whose value is exactly that stream.
 * Every other field, event and item, a copy that differs by one code unit, and anything with a
 * missing or malformed identity stays inspected; so do the deltas themselves, and argument
 * deltas are still decoded with their line breaks. Without this, a lifecycle stream counts one
 * generated script four or five times against the complete-context bound.
 */
function withoutLifecycleCopies(event: JsonValue, streams: Map<string, string>): JsonValue {
  if (!isJsonObject(event) || typeof event.type !== 'string') {
    return event;
  }
  const done = responseDoneFields[event.type];
  if (done) {
    const part = done.part ? { index: event[done.part] } : undefined;
    const key = streamKey(done.kind, event.item_id, event.output_index, part);
    return withoutCopy(event, done.field, key, streams);
  }
  const summaryPart = event.type === 'response.reasoning_summary_part.done';
  if (
    (summaryPart || event.type === 'response.content_part.done') &&
    isJsonObject(event.part) &&
    typeof event.part.type === 'string'
  ) {
    const fields = responsePartFields[event.part.type];
    if (!fields || (fields.kind === 'summary_text') !== summaryPart) {
      return event;
    }
    const index = summaryPart ? event.summary_index : event.content_index;
    const key = streamKey(fields.kind, event.item_id, event.output_index, { index });
    return { ...event, part: withoutCopy(event.part, fields.field, key, streams) };
  }
  if (event.type === 'response.output_item.done') {
    return { ...event, item: withoutItemCopies(event.item, event.output_index, streams) };
  }
  // `generatedResponseContent` has already reduced the terminal response to its output items.
  if (
    (event.type === 'response.completed' || event.type === 'response.incomplete') &&
    Array.isArray(event.response)
  ) {
    return {
      ...event,
      response: event.response.map((item, index) => withoutItemCopies(item, index, streams)),
    };
  }
  return event;
}

/** Responses lifecycle envelopes repeat request tool schemas; the SDK consumes only output. */
function generatedResponseContent(value: JsonValue): JsonValue {
  if (value == null || Array.isArray(value) || typeof value !== 'object') {
    return value;
  }
  if (value.object === 'response') {
    if (!Array.isArray(value.output)) {
      throw new GuardrailError();
    }
    return value.output;
  }
  const response = value.response;
  if (
    typeof value.type === 'string' &&
    value.type.startsWith('response.') &&
    response != null &&
    !Array.isArray(response) &&
    typeof response === 'object' &&
    response.object === 'response'
  ) {
    return { ...value, response: generatedResponseContent(response) };
  }
  return value;
}

/** Buffer upstream SSE before the SDK can emit text or eagerly execute a tool. */
export function createGuardedFetch(
  baseFetch: GuardedFetch = fetch,
  verified?: VerifiedStaticInstructions,
  documents?: VerifiedDocumentContext,
): GuardedFetch {
  const existing = guardedFetches.get(baseFetch);
  if (existing) {
    if (existing.verified === verified && existing.documents === documents) {
      return baseFetch;
    }
    baseFetch = existing.baseFetch;
  }
  const guardedFetch: GuardedFetch = async (input, init) => {
    if (!guardrailsEnabled()) {
      return baseFetch(input, init);
    }
    const started = Date.now();
    let phase = 'request_decode';
    let providerStatus: number | undefined;
    let providerError: ProviderFailureCause | GuardrailBodyError['bodyFailure'] | undefined;
    let trustedSpanCount = 0;
    let skillSpanCount = 0;
    let documentSpanCount = 0;
    let inputRoles = 'unknown';
    const toolDiagnostics: ProviderToolDiagnostics = {
      lastToolResult: 'none',
      requestedTools: new Set(),
      contentFiltered: false,
    };
    try {
      const request = new Request(input, init);
      if (
        request.method !== 'POST' ||
        !request.headers.get('content-type')?.includes('application/json')
      ) {
        throw new GuardrailError();
      }
      // These bounds grow only with a larger configured complete-context bound, in proportion;
      // encoded bodies carry JSON structure and escapes beyond their inspected text.
      const scale = scaleGuardrailBound;
      // Provider requests beyond one evaluation are admitted; each unit is then prepared in
      // chunks and the request reviewed in context, never evaluated as one oversized text.
      const inputBound = Math.max(
        scale(128000),
        guardrailIncrementalRequestBytes(guardrailIncrementalSettings()),
      );
      // Inline images are bounded separately, so they never widen the bound on text.
      const encoded = await readGuardrailBody(
        request.clone().body,
        inputBound + GUARDRAIL_IMAGE_REQUEST_BYTES,
      );
      const body = encoded.toString('utf8');
      const inspected = payloadText(
        body,
        false,
        false,
        false,
        { verified, documents, candidates: [] },
        false,
        [],
        toolDiagnostics,
      );
      trustedSpanCount = inspected.spans?.length ?? 0;
      skillSpanCount =
        inspected.spans?.filter((span) => span.source === DEPLOYMENT_SKILL_SOURCE).length ?? 0;
      if (inspected.units) {
        const counts = new Map<GuardrailRole, number>();
        for (const unit of inspected.units) counts.set(unit.role, (counts.get(unit.role) ?? 0) + 1);
        inputRoles = [...counts].map(([role, count]) => `${role}:${count}`).join(',') || 'none';
      }
      let imageBytes = 0;
      for (const image of inspected.images ?? []) {
        imageBytes += image.dataUrl.length;
      }
      if (encoded.length - imageBytes > inputBound) {
        throw new GuardrailError();
      }
      // Images are inspected with their whole context in one evaluation. A request with images
      // too large for that is refused (text_limit); it is never prepared in chunks without them.
      // Without images, text beyond the character bound or the evaluator's token budget is
      // prepared and reviewed in context; the fit is decided once, here.
      const inputParts = providerInputParts(inspected.units ?? []);
      // Whole-evaluation metadata only; preparation and chunk paths never carry it.
      let documentSpans = guardrailDocumentSpans(inputParts, inspected.documentSpans);
      // Attribution only, from the request's structure and what the server registered. Any
      // document body that could not be validated leaves system parts unlabelled.
      const origins = guardrailOriginSpans(
        inspected.units ?? [],
        inputParts,
        documentSpans,
        inspected.documentsUnplaced === true ||
          (!!inspected.documentSpans?.length && !documentSpans),
      );
      phase = 'input_evaluation';
      if (documentSpans?.length) {
        const caps = await serviceCapabilities(request.signal);
        if (
          !caps.document_spans ||
          documentSpans.length > (caps.max_document_spans ?? 0) ||
          (!caps.document_instruction_spans &&
            !guardrailDocumentSpans(inputParts, documentSpans, false))
        ) {
          documentSpans = undefined;
        }
      }
      documentSpanCount = documentSpans?.length ?? 0;
      let originSpans: Pick<GuardrailInspection, 'originSpans' | 'originSkillIds'> = {};
      if (origins) {
        try {
          // A service without the capability refuses the field; attribution never decides.
          const caps = await serviceCapabilities(request.signal);
          if (
            caps.origin_spans &&
            origins.spans.length <= (caps.max_origin_spans ?? 0) &&
            origins.skillIds.length <= (caps.max_origin_refs ?? 0)
          ) {
            originSpans = { originSpans: origins.spans, originSkillIds: origins.skillIds };
          }
        } catch {
          // Unattributed: the evaluation proceeds exactly as it would without origins.
        }
      }
      const content: GuardrailInspection = {
        ...inspected,
        inputParts,
        documentSpans,
        ...originSpans,
      };
      if (inspected.units?.length && !content.inputParts) {
        if (inspected.images?.length) {
          // Image-bearing requests cannot use text-only preparation. Never discard roles or
          // pixels to fit the whole-evaluation envelope.
          throw new GuardrailError('guardrail_unavailable', {
            errorId: randomUUID(),
            ruleIds: [],
            evaluationMs: null,
            stage: 'input',
            reason: 'text_limit',
          });
        }
        phase = 'input_preparation';
        await evaluatePreparedGuardrailInput(inspected.units, request.signal);
      } else if (!inspected.units || inspected.images?.length) {
        await evaluateGuardrailText(content, 'input', request.signal);
      } else if (await fitsGuardrailEvaluation(inspected.text, request.signal)) {
        await evaluateWholeGuardrailText(content, 'input', request.signal);
      } else {
        phase = 'input_preparation';
        await evaluatePreparedGuardrailInput(inspected.units, request.signal);
      }
      phase = 'provider_request';
      let response: Response;
      try {
        response = await baseFetch(input, init);
      } catch (error) {
        if (error instanceof GuardrailError) {
          throw error;
        }
        providerError = providerFailureCause(error, request.signal);
        // The input was allowed and no response exists to inspect: say that the model was not
        // reached rather than that a safety check failed. A cancelled request claims neither.
        throw providerError === 'aborted'
          ? new GuardrailError()
          : new GuardrailError('guardrail_unavailable', {
              errorId: randomUUID(),
              ruleIds: [],
              evaluationMs: null,
              reason: 'provider_unreachable',
            });
      }
      providerStatus = response.status;
      if (!response.ok) {
        await response.body?.cancel();
        throw new GuardrailError();
      }
      const type = response.headers.get('content-type') ?? '';
      phase = 'provider_content_type';
      if (!type.includes('application/json') && !type.includes('text/event-stream')) {
        await response.body?.cancel();
        throw new GuardrailError();
      }
      phase = 'response_buffer';
      const buffered = await readGuardrailBody(response.body, scale(2_000_000)).catch((error) => {
        providerError =
          error instanceof GuardrailBodyError ? error.bodyFailure : 'stream_read_failed';
        if (request.signal.aborted) {
          providerError = 'aborted';
        }
        throw error;
      });
      phase = 'response_decode';
      const output = payloadText(
        buffered.toString('utf8'),
        type.includes('text/event-stream'),
        false,
        false,
        undefined,
        true,
        undefined,
        toolDiagnostics,
      );
      phase = 'output_evaluation';
      const sandboxCalls = (output.sandboxCalls ?? []).filter((call) => call.trim());
      const hasText = Boolean(output.text.trim());
      if (toolDiagnostics.contentFiltered || (!hasText && !sandboxCalls.length)) {
        const failure = new GuardrailError(
          toolDiagnostics.contentFiltered ? 'guardrail_blocked' : 'guardrail_unavailable',
          {
            errorId: randomUUID(),
            ruleIds: [],
            evaluationMs: null,
            stage: 'output',
            failureReason: toolDiagnostics.contentFiltered
              ? 'provider_content_filter'
              : 'empty_output',
          },
        );
        await recordOutputRejection(failure);
        throw failure;
      }
      // Nothing is released to the SDK until the model's text, its other calls and every
      // sandboxed call's arguments have each been allowed.
      if (hasText) {
        await evaluateGuardrailText(
          { text: output.text, spans: output.spans },
          'output',
          request.signal,
        );
      }
      for (const call of sandboxCalls) {
        await evaluateGuardrailText({ text: call, role: 'sandbox_call' }, 'output', request.signal);
      }
      const headers = new Headers(response.headers);
      headers.delete('content-encoding');
      headers.delete('content-length');
      return new Response(buffered, { status: response.status, headers });
    } catch (error) {
      const failure = error instanceof GuardrailError ? error : new GuardrailError();
      // Never include URLs, headers, exception text, or inspected content in this diagnostic.
      try {
        logger.warn(
          `guardrails.transport.rejected phase=${phase} provider_status=${providerStatus ?? 'none'} provider_error=${providerError ?? 'none'} failure_reason=${failure.guardrail.failureReason ?? 'none'} trusted_spans=${trustedSpanCount} skill_spans=${skillSpanCount}${documentSpanCount ? ` document_spans=${documentSpanCount}` : ''} input_roles=${inputRoles} last_tool_result=${toolDiagnostics.lastToolResult} requested_tools=${[...toolDiagnostics.requestedTools].sort().join(',') || 'none'} elapsed_ms=${Date.now() - started} error_reference=${failure.guardrail.errorId}`,
        );
      } catch {
        // Diagnostics must never replace the original fail-closed error.
      }
      throw failure;
    }
  };
  guardedFetches.set(guardedFetch, { baseFetch, verified, documents });
  return guardedFetch;
}
