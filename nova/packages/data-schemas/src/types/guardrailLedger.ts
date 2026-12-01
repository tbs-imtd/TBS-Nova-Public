import type { Document } from 'mongoose';

/**
 * Guardrail incremental-context ledger. Records hold keyed digests, service attestations,
 * counters, status and expiry only: never inspected text, prompts or matched values. Keys and
 * MACs are computed by the guardrail client with a dedicated secret; this layer only stores and
 * queries them.
 */
export type GuardrailPreparationStatus = 'pending' | 'ready' | 'failed' | 'cancelled';

/** One chunk the guardrail service screened with every detector and allowed. */
export interface IGuardrailScanWindow extends Document {
  /** Keyed digest of the scope, configuration fingerprint, stage, role and exact chunk text. */
  key: string;
  /** Keyed digest of tenant, actor, conversation and classification. */
  scopeKey: string;
  fingerprint: string;
  stage: string;
  role: string;
  characters: number;
  tokens: number;
  attestationToken: string;
  attestationExpiresAt: Date;
  expiresAt: Date;
  mac: string;
  tenantId?: string;
  createdAt?: Date;
}

/** One request's preparation: the lease, progress and readiness of its exact ordered context. */
export interface IGuardrailContextPreparation extends Document {
  /** Keyed hash chain over the scope, branch, configuration and every ordered unit. */
  key: string;
  scopeKey: string;
  fingerprint: string;
  stage: string;
  status: GuardrailPreparationStatus;
  leaseOwner?: string | null;
  leaseExpiresAt: Date;
  /** Incremented by every lease change; completion requires the version it was granted. */
  version: number;
  units: number;
  windows: number;
  completedWindows: number;
  scannedWindows: number;
  characters: number;
  preparedId?: string | null;
  readyAt?: Date | null;
  expiresAt: Date;
  mac?: string | null;
  tenantId?: string;
}

/**
 * A reviewer model's audited approval of one exact guardrail policy hit, so the identical hit
 * (same evidence, findings, rules, scope, thresholds, service configuration and reviewer) is not
 * sent to the reviewer again. Keyed digests, the approval's audit event id and expiry only:
 * never inspected text. The guardrail client keys and MACs every record with the ledger secret.
 */
export interface IGuardrailReviewReceipt extends Document {
  /** Keyed digest of the full hit identity, the exact evidence included. */
  key: string;
  /** Keyed digest of tenant, actor, conversation, classification and screening policy. */
  scopeKey: string;
  fingerprint: string;
  stage: string;
  /** The `guardrail_reviews` event that approved the hit. */
  auditEventId: string;
  expiresAt: Date;
  mac: string;
  tenantId?: string;
  createdAt?: Date;
}

export type GuardrailReviewReceiptRecord = Pick<
  IGuardrailReviewReceipt,
  'key' | 'scopeKey' | 'fingerprint' | 'stage' | 'auditEventId' | 'expiresAt' | 'mac'
>;

export type GuardrailScanWindowRecord = Pick<
  IGuardrailScanWindow,
  | 'key'
  | 'scopeKey'
  | 'fingerprint'
  | 'stage'
  | 'role'
  | 'characters'
  | 'tokens'
  | 'attestationToken'
  | 'attestationExpiresAt'
  | 'expiresAt'
  | 'mac'
>;

export type GuardrailContextPreparationRecord = Pick<
  IGuardrailContextPreparation,
  | 'key'
  | 'scopeKey'
  | 'fingerprint'
  | 'stage'
  | 'status'
  | 'leaseOwner'
  | 'leaseExpiresAt'
  | 'version'
  | 'units'
  | 'windows'
  | 'completedWindows'
  | 'scannedWindows'
  | 'characters'
  | 'preparedId'
  | 'readyAt'
  | 'expiresAt'
  | 'mac'
>;
