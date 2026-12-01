/**
 * Positions of document bodies that Nova's server assembled into an agent's instructions,
 * carried by object identity from file-context assembly to the guarded provider transport.
 *
 * A document span is planning metadata for the guardrail service only: it never grants trust,
 * exempts content from inspection or changes the role of the part that contains it. Spans are
 * recorded while the server renders the context, never derived from document text, so content
 * that imitates a delimiter or heading cannot create or move one. Any change to the rendered
 * text between assembly and transport drops the metadata; the text is still inspected whole.
 */

/** UTF-16 offsets of one document body within the text that carries it. */
export type DocumentBodySpan = { start: number; end: number };

/** Rendered file context and the exact body offsets recorded while rendering it. */
export type AssembledDocumentContext = Readonly<{
  text: string;
  bodies: readonly DocumentBodySpan[];
}>;

/** A resolved document context as the transport may locate it in system content. */
export type VerifiedDocumentContext = Readonly<{
  text: string;
  bodies: readonly DocumentBodySpan[];
}>;

type DocumentOwner = { additional_instructions?: string | null };
type DocumentAttestation = { container: string; offset: number; context: AssembledDocumentContext };

const assembled = new WeakSet<AssembledDocumentContext>();
const owners = new WeakMap<DocumentOwner, DocumentAttestation>();
const verified = new WeakSet<VerifiedDocumentContext>();

function validBodies(text: string, bodies: readonly DocumentBodySpan[]): boolean {
  let previousEnd = 0;
  for (const body of bodies) {
    if (
      !Number.isSafeInteger(body.start) ||
      !Number.isSafeInteger(body.end) ||
      body.start < previousEnd ||
      body.end <= body.start ||
      body.end > text.length
    ) {
      return false;
    }
    previousEnd = body.end;
  }
  return true;
}

/**
 * Called only by server-side file-context rendering with the offsets it wrote each body at.
 * Empty bodies are not recorded. Invalid offsets record nothing; the text is unchanged.
 */
export function assembleDocumentContext(
  text: string,
  bodies: readonly DocumentBodySpan[],
): AssembledDocumentContext | undefined {
  const nonEmpty = bodies.filter((body) => body.end > body.start);
  if (!text || !nonEmpty.length || !validBodies(text, nonEmpty)) {
    return undefined;
  }
  const context = Object.freeze({
    text,
    bodies: Object.freeze(nonEmpty.map((body) => Object.freeze({ ...body }))),
  });
  assembled.add(context);
  return context;
}

/** Only contexts created by `assembleDocumentContext` qualify. */
export function isAssembledDocumentContext(
  value: AssembledDocumentContext | undefined,
): value is AssembledDocumentContext {
  return value != null && assembled.has(value);
}

/**
 * Called only by trusted run-context composition after setting the agent's instructions to
 * `next`. The document context must be the exact tail of both the composed run context and
 * `next`; otherwise, or without one, any earlier attestation is revoked.
 */
export function attestAgentDocuments(
  agent: DocumentOwner,
  runContext: string,
  next: string | undefined,
  context?: AssembledDocumentContext,
): void {
  if (
    !isAssembledDocumentContext(context) ||
    next == null ||
    !runContext.endsWith(context.text) ||
    !next.endsWith(context.text)
  ) {
    owners.delete(agent);
    return;
  }
  owners.set(agent, { container: next, offset: next.length - context.text.length, context });
}

/**
 * The agent's document context if its instructions are unchanged since composition and the
 * final dynamic instructions still end with the exact assembled text.
 */
export function resolveAgentDocuments(
  agent: DocumentOwner,
  additionalInstructions: string,
): VerifiedDocumentContext | undefined {
  const attestation = owners.get(agent);
  if (!attestation || agent.additional_instructions !== attestation.container) {
    return undefined;
  }
  const { context } = attestation;
  if (
    attestation.container.slice(attestation.offset) !== context.text ||
    !additionalInstructions.endsWith(context.text)
  ) {
    return undefined;
  }
  const resolved = Object.freeze({ text: context.text, bodies: context.bodies });
  verified.add(resolved);
  return resolved;
}

/**
 * Body offsets in `content` for a verified context that occurs exactly once in it. An absent,
 * repeated or unverified context yields none; callers also refuse a context matched twice
 * across a request.
 */
export function documentSpansForContent(
  content: string,
  context?: VerifiedDocumentContext,
): DocumentBodySpan[] | undefined {
  if (!context || !verified.has(context)) {
    return undefined;
  }
  const start = content.indexOf(context.text);
  if (start < 0) {
    return undefined;
  }
  if (content.indexOf(context.text, start + 1) >= 0) {
    return [];
  }
  return context.bodies.map((body) => ({ start: start + body.start, end: start + body.end }));
}
