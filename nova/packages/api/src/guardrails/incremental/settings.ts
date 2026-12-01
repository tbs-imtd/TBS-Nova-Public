import { logger } from '@librechat/data-schemas';
import { GuardrailError } from '../errors';

export type GuardrailIncrementalSettings = {
  /** Largest complete context, in UTF-16 code units, admitted for one boundary crossing. */
  maxCharacters: number;
  /** Largest chunk in Nova tokenizer (o200k_base) tokens, overlap included. */
  chunkTokens: number;
  /** Characters each chunk shares with each neighbour. */
  overlapCharacters: number;
  /** Largest contextual review, in tokens. */
  reviewTokens: number;
  /** Chunk evaluations and review calls in flight per Nova process. */
  concurrency: number;
  /** Bound on one preparation, including waiting for another worker's lease. */
  preparationDeadlineMs: number;
  /** Bound on one contextual review, including a referential sweep. */
  reviewDeadlineMs: number;
  /**
   * Preparations admitted at once per Nova process. Each admitted preparation holds its planned
   * windows and ledger records in memory, so this bounds memory; more wait for a slot, in order.
   */
  maxActive: number;
  /** Longest wait for a preparation slot before refusing; 0 refuses at once when all are busy. */
  admissionWaitMs: number;
  /** Reviews a referential sweep may need; a larger sweep fails closed. */
  maxSweepCalls: number;
  /** How long chunk records are reused; never beyond the service's attestation. */
  retentionSeconds: number;
  /** Keys every ledger digest and record MAC. Explicit; never derived or defaulted. */
  ledgerSecret: string;
};

function invalid(setting: string): GuardrailError {
  // Names only the setting; its value can be anything an operator pasted.
  logger.error(`guardrails.incremental.rejected reason=invalid_configuration setting=${setting}`);
  return new GuardrailError();
}

function integer(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw == null || raw === '') {
    return fallback;
  }
  const value = /^\d{1,10}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw invalid(name);
  }
  return value;
}

/**
 * Bound on a provider or chat request body with guardrails enabled: JSON escapes of the
 * largest admitted context plus its structure.
 */
export function guardrailIncrementalRequestBytes(settings: GuardrailIncrementalSettings): number {
  return 6 * settings.maxCharacters + 1_048_576;
}

/**
 * The bounds and ledger secret for contexts larger than one complete evaluation. Whenever
 * guardrails are enabled, a context that fits one evaluation is evaluated whole, and a larger
 * one is screened chunk by chunk by every detector, recorded in the ledger, and reviewed in
 * context (docs/NEMO_GUARDRAILS.md). There is no strategy setting: the retired
 * GUARDRAILS_CONTEXT_STRATEGY has no effect, whatever its value. Every bound is a resource
 * limit, not a capacity claim; an invalid value fails every guarded boundary closed, and
 * startup too (startup.ts).
 */
export function guardrailIncrementalSettings(): GuardrailIncrementalSettings {
  const ledgerSecret = process.env.GUARDRAILS_LEDGER_SECRET ?? '';
  if (ledgerSecret.length < 32 || ledgerSecret === process.env.GUARDRAILS_SERVICE_TOKEN) {
    throw invalid('GUARDRAILS_LEDGER_SECRET');
  }
  const chunkTokens = integer('GUARDRAILS_INCREMENTAL_CHUNK_TOKENS', 8_000, 1_000, 64_000);
  const reviewTokens = integer('GUARDRAILS_INCREMENTAL_REVIEW_TOKENS', 96_000, 8_000, 256_000);
  if (reviewTokens < 2 * chunkTokens) {
    // A review must hold the current request's first and last chunk.
    throw invalid('GUARDRAILS_INCREMENTAL_REVIEW_TOKENS');
  }
  return {
    // Above one million tokens of typical prose. A context spans many messages; each new
    // message is bounded separately in UTF-8 bytes by GUARDRAIL_MESSAGE_MAX_BYTES (input.ts).
    maxCharacters: integer('GUARDRAILS_INCREMENTAL_MAX_CHARACTERS', 6_000_000, 64_000, 8_000_000),
    chunkTokens,
    overlapCharacters: integer('GUARDRAILS_INCREMENTAL_OVERLAP_CHARACTERS', 2_000, 500, 8_000),
    reviewTokens,
    concurrency: integer('GUARDRAILS_INCREMENTAL_CONCURRENCY', 4, 1, 16),
    preparationDeadlineMs: integer(
      'GUARDRAILS_INCREMENTAL_PREPARATION_DEADLINE_MS',
      1_200_000,
      60_000,
      3_600_000,
    ),
    reviewDeadlineMs: integer(
      'GUARDRAILS_INCREMENTAL_REVIEW_DEADLINE_MS',
      120_000,
      10_000,
      600_000,
    ),
    // Deployed values are these defaults; no template sets them (docs/NEMO_GUARDRAILS.md,
    // "Concurrency and capacity"). Eight large contexts per process stay well inside the API
    // container's memory, and a ninth waits up to 30 s instead of failing at once.
    maxActive: integer('GUARDRAILS_INCREMENTAL_MAX_ACTIVE', 8, 1, 32),
    admissionWaitMs: integer('GUARDRAILS_INCREMENTAL_ADMISSION_WAIT_MS', 30_000, 0, 120_000),
    maxSweepCalls: integer('GUARDRAILS_INCREMENTAL_MAX_SWEEP_CALLS', 64, 1, 512),
    retentionSeconds: integer('GUARDRAILS_INCREMENTAL_RETENTION_SECONDS', 86_400, 300, 30 * 86_400),
    ledgerSecret,
  };
}
