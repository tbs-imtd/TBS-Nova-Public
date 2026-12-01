import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import type { GuardrailInspection } from '../segments';
import type { GuardrailUnit } from './prepare';
import { guardrailIncrementalSettings, guardrailIncrementalRequestBytes } from './settings';
import { guardrailsEnabled, measureGuardrailSpan, guardrailsDeploymentEnabled } from '../client';
import { prepareGuardrailContext } from './prepare';
import { reviewGuardrailContext } from './review';
import { GuardrailError } from '../errors';

/**
 * The largest new chat message text, in UTF-8 bytes. MongoDB stores one message in one
 * document of at most 16 MiB; half of that less a 1 MiB envelope keeps a message storable even
 * when its text is also held in a content part beside its metadata. This is an explicit byte
 * bound, not a token guarantee: one million tokens of typical English or French prose take
 * about 4 MB and fit, but text with fewer tokens per byte can reach the bound sooner and is
 * then refused, never truncated. The whole conversation is not bounded here: a provider
 * context spans many message documents.
 */
export const GUARDRAIL_MESSAGE_MAX_BYTES = 7 * 1024 * 1024;

/** The chat request fields saved as message text: a new message, or an edited part. */
function messageTexts(body: unknown): string[] {
  if (typeof body !== 'object' || body === null) {
    return [];
  }
  const { text, editedContent } = body as { text?: unknown; editedContent?: unknown };
  const texts = typeof text === 'string' ? [text] : [];
  if (typeof editedContent === 'object' && editedContent !== null) {
    const edited = (editedContent as { text?: unknown }).text;
    if (typeof edited === 'string') {
      texts.push(edited);
    }
  }
  return texts;
}

/**
 * Refuses a chat message that could not be saved, before anything is screened, billed or
 * saved: its UTF-8 size decides, not its length in characters, since three-byte scripts and
 * emoji take more bytes per character than the character bound assumes. Nothing is truncated.
 */
export function assertGuardrailMessageSize(body: unknown): void {
  for (const text of messageTexts(body)) {
    // Fewer code units than a third of the bound cannot exceed it in UTF-8.
    if (text.length * 3 <= GUARDRAIL_MESSAGE_MAX_BYTES) {
      continue;
    }
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > GUARDRAIL_MESSAGE_MAX_BYTES) {
      const failure = new GuardrailError('guardrail_unavailable', {
        errorId: randomUUID(),
        ruleIds: [],
        evaluationMs: null,
        stage: 'input',
        reason: 'message_too_large',
      });
      logger.warn(
        `guardrails.request.rejected reason=message_too_large text_chars=${text.length} text_bytes=${bytes} error_reference=${failure.guardrail.errorId}`,
      );
      throw failure;
    }
  }
}

/**
 * Provider input too large to evaluate whole: prepare every
 * unit's chunks, then review the request in context. The provider is called only after both
 * pass; nothing pending, failed, cancelled or expired reaches it.
 */
export async function evaluatePreparedGuardrailInput(
  units: readonly GuardrailUnit[],
  signal?: AbortSignal,
): Promise<void> {
  await measureGuardrailSpan('input', async () => {
    const prepared = await prepareGuardrailContext(units, signal);
    await reviewGuardrailContext(prepared, signal);
  });
}

/**
 * The chat request body bound with guardrails enabled, or undefined to keep the server
 * default when they are disabled. Only the chat route uses it; the inspected text keeps its
 * own bound. Invalid settings throw, which stops startup.
 */
export function guardrailChatBodyLimit(): number | undefined {
  if (!guardrailsDeploymentEnabled()) {
    return undefined;
  }
  return guardrailIncrementalRequestBytes(guardrailIncrementalSettings());
}

/**
 * A chat request whose own content is too large to evaluate whole: prepare it, in the
 * generation job and with progress, before the request is initialized, saved or used.
 * Every model call it leads to is still prepared and reviewed at the provider boundary.
 */
export async function prepareGuardrailRequest(
  inspection: GuardrailInspection,
  signal?: AbortSignal,
): Promise<void> {
  if (!guardrailsEnabled()) {
    return;
  }
  await measureGuardrailSpan('input', async () => {
    await prepareGuardrailContext(
      [
        {
          role: 'user',
          text: inspection.text,
          ...(inspection.spans ? { spans: inspection.spans } : {}),
        },
      ],
      signal,
    );
  });
}
