import { randomUUID } from 'node:crypto';
import type { GuardrailErrorDetails } from 'librechat-data-provider';

export class GuardrailError extends Error {
  constructor(
    public readonly code:
      | 'guardrail_blocked'
      | 'guardrail_harm'
      | 'guardrail_evaluation_failed'
      | 'guardrail_unavailable' = 'guardrail_unavailable',
    public readonly guardrail: GuardrailErrorDetails = {
      errorId: randomUUID(),
      ruleIds: [],
      evaluationMs: null,
    },
  ) {
    super(code);
    // Capture once at error creation, including local failures. Wrappers preserve the original
    // instant so saved/replayed refusals never report the time a user opened an email draft.
    this.guardrail = { ...guardrail, occurredAt: guardrail.occurredAt ?? new Date().toISOString() };
    // An unreachable chat model stays "unavailable": no evaluation ran or failed.
    if (
      code === 'guardrail_unavailable' &&
      guardrail.reason &&
      guardrail.reason !== 'provider_unreachable'
    ) {
      this.code =
        guardrail.reason === 'azure_content_filter'
          ? 'guardrail_blocked'
          : 'guardrail_evaluation_failed';
    }
    this.message = this.code;
    this.name = 'GuardrailError';
  }

  toJSON() {
    return { code: this.code, guardrail: this.guardrail };
  }

  /** For operational logs: the public details without the caller-only skill identifier. */
  toLogJSON() {
    const { skillId: _skillId, ...guardrail } = this.guardrail;
    return { code: this.code, guardrail };
  }
}

/** Recover local policy failures wrapped by provider SDKs without trusting remote error codes. */
export function getGuardrailError(error: unknown): GuardrailError | undefined {
  const seen = new Set<Error>();
  while (error instanceof Error && !seen.has(error)) {
    if (error instanceof GuardrailError) {
      return error;
    }
    seen.add(error);
    error = error.cause;
  }
  return undefined;
}
