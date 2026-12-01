import type { Model } from 'mongoose';
import type {
  IGuardrailScanWindow,
  IGuardrailReviewReceipt,
  GuardrailScanWindowRecord,
  GuardrailReviewReceiptRecord,
  IGuardrailContextPreparation,
  GuardrailContextPreparationRecord,
} from '~/types';
import {
  createGuardrailScanWindowModel,
  createGuardrailReviewReceiptModel,
  createGuardrailContextPreparationModel,
} from '~/models/guardrailLedger';

export type GuardrailPreparationClaim = {
  outcome: 'acquired' | 'ready' | 'busy';
  record: GuardrailContextPreparationRecord;
};

export interface AcquireGuardrailPreparationParams {
  key: string;
  scopeKey: string;
  fingerprint: string;
  stage: string;
  owner: string;
  now: Date;
  leaseExpiresAt: Date;
  expiresAt: Date;
  units: number;
  windows: number;
  characters: number;
}

export interface GuardrailLedgerMethods {
  /** Unexpired chunk records of one scope and configuration, among the given keys. */
  findGuardrailScanWindows: (params: {
    scopeKey: string;
    fingerprint: string;
    keys: string[];
    now: Date;
  }) => Promise<GuardrailScanWindowRecord[]>;
  /**
   * Stores a chunk record. A live record for the same key is kept: both are valid
   * attestations of the same text. A record that expired, but that the TTL monitor has not
   * yet removed, is renewed atomically, and only while it is still expired, so a concurrent
   * renewal or a live record is never overwritten.
   */
  insertGuardrailScanWindow: (
    record: GuardrailScanWindowRecord,
    now: Date,
  ) => Promise<'inserted' | 'renewed' | 'kept'>;
  /**
   * Claims a preparation's lease: a new record, or one that failed, was cancelled, expired or
   * whose lease lapsed. A live lease held by another owner is `busy`; a current ready record is
   * returned as `ready` for the caller to verify.
   */
  acquireGuardrailPreparation: (
    params: AcquireGuardrailPreparationParams,
  ) => Promise<GuardrailPreparationClaim>;
  findGuardrailPreparation: (params: {
    key: string;
    scopeKey: string;
    fingerprint: string;
  }) => Promise<GuardrailContextPreparationRecord | null>;
  /** Extends the lease and records progress; false once the lease was lost. */
  heartbeatGuardrailPreparation: (params: {
    key: string;
    owner: string;
    version: number;
    leaseExpiresAt: Date;
    completedWindows: number;
  }) => Promise<boolean>;
  /**
   * Marks the preparation ready only for the owner and lease version that prepared it, while
   * still pending. Returns null for a stale worker.
   */
  completeGuardrailPreparation: (params: {
    key: string;
    owner: string;
    version: number;
    completedWindows: number;
    scannedWindows: number;
    preparedId: string;
    readyAt: Date;
    expiresAt: Date;
    mac: string;
  }) => Promise<GuardrailContextPreparationRecord | null>;
  /**
   * Withdraws a ready preparation of the given lease version whose chunk records are gone,
   * so the next acquisition prepares it again. False when it already changed.
   */
  withdrawGuardrailPreparation: (params: { key: string; version: number }) => Promise<boolean>;
  /** Ends an owned pending preparation as failed or cancelled; never touches a ready one. */
  releaseGuardrailPreparation: (params: {
    key: string;
    owner: string;
    version: number;
    status: 'failed' | 'cancelled';
  }) => Promise<boolean>;
  /** The unexpired review receipt with exactly this key, scope and configuration, if any. */
  findGuardrailReviewReceipt: (params: {
    key: string;
    scopeKey: string;
    fingerprint: string;
    now: Date;
  }) => Promise<GuardrailReviewReceiptRecord | null>;
  /**
   * Stores a review receipt once. A live record for the key is kept unchanged: receipts are
   * immutable, and the reader verifies whichever one is stored. One that expired, but that the
   * TTL monitor has not removed yet, is replaced.
   */
  insertGuardrailReviewReceipt: (
    record: GuardrailReviewReceiptRecord,
    now: Date,
  ) => Promise<'inserted' | 'kept'>;
}

const preparationFields =
  'key scopeKey fingerprint stage status leaseOwner leaseExpiresAt version units windows completedWindows scannedWindows characters preparedId readyAt expiresAt mac';
const receiptFields = 'key scopeKey fingerprint stage auditEventId expiresAt mac';
const windowFields =
  'key scopeKey fingerprint stage role characters tokens attestationToken attestationExpiresAt expiresAt mac';
/** Bounds each `$in` query; a one-million-token context has a few hundred chunks. */
const KEY_BATCH = 1000;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

export function createGuardrailLedgerMethods(
  mongoose: typeof import('mongoose'),
): GuardrailLedgerMethods {
  const windowModel = (): Model<IGuardrailScanWindow> =>
    (mongoose.models.GuardrailScanWindow as Model<IGuardrailScanWindow> | undefined) ??
    createGuardrailScanWindowModel(mongoose);
  const receiptModel = (): Model<IGuardrailReviewReceipt> =>
    (mongoose.models.GuardrailReviewReceipt as Model<IGuardrailReviewReceipt> | undefined) ??
    createGuardrailReviewReceiptModel(mongoose);
  const preparationModel = (): Model<IGuardrailContextPreparation> =>
    (mongoose.models.GuardrailContextPreparation as
      | Model<IGuardrailContextPreparation>
      | undefined) ?? createGuardrailContextPreparationModel(mongoose);

  async function findGuardrailScanWindows({
    scopeKey,
    fingerprint,
    keys,
    now,
  }: {
    scopeKey: string;
    fingerprint: string;
    keys: string[];
    now: Date;
  }): Promise<GuardrailScanWindowRecord[]> {
    const Window = windowModel();
    const records: GuardrailScanWindowRecord[] = [];
    for (let index = 0; index < keys.length; index += KEY_BATCH) {
      const batch = await Window.find({
        key: { $in: keys.slice(index, index + KEY_BATCH) },
        scopeKey,
        fingerprint,
        expiresAt: { $gt: now },
        attestationExpiresAt: { $gt: now },
      })
        .select(windowFields)
        .lean<GuardrailScanWindowRecord[]>()
        .exec();
      records.push(...batch);
    }
    return records;
  }

  async function insertGuardrailScanWindow(
    record: GuardrailScanWindowRecord,
    now: Date,
  ): Promise<'inserted' | 'renewed' | 'kept'> {
    const Window = windowModel();
    try {
      await Window.create(record);
      return 'inserted';
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
    }
    // The identity fields are part of the key, so a matching record is for the same text.
    const renewed = await Window.updateOne(
      {
        key: record.key,
        scopeKey: record.scopeKey,
        fingerprint: record.fingerprint,
        stage: record.stage,
        role: record.role,
        $or: [{ expiresAt: { $lte: now } }, { attestationExpiresAt: { $lte: now } }],
      },
      {
        $set: {
          characters: record.characters,
          tokens: record.tokens,
          attestationToken: record.attestationToken,
          attestationExpiresAt: record.attestationExpiresAt,
          expiresAt: record.expiresAt,
          mac: record.mac,
        },
      },
    ).exec();
    return renewed.modifiedCount === 1 ? 'renewed' : 'kept';
  }

  async function withdrawGuardrailPreparation({
    key,
    version,
  }: {
    key: string;
    version: number;
  }): Promise<boolean> {
    const result = await preparationModel()
      .updateOne(
        { key, version, status: 'ready' },
        { $set: { status: 'failed', leaseOwner: null, mac: null } },
      )
      .exec();
    return result.modifiedCount === 1;
  }

  async function findGuardrailPreparation({
    key,
    scopeKey,
    fingerprint,
  }: {
    key: string;
    scopeKey: string;
    fingerprint: string;
  }): Promise<GuardrailContextPreparationRecord | null> {
    return preparationModel()
      .findOne({ key, scopeKey, fingerprint })
      .select(preparationFields)
      .lean<GuardrailContextPreparationRecord>()
      .exec();
  }

  async function acquireGuardrailPreparation(
    params: AcquireGuardrailPreparationParams,
  ): Promise<GuardrailPreparationClaim> {
    const Preparation = preparationModel();
    const pending = {
      status: 'pending' as const,
      leaseOwner: params.owner,
      leaseExpiresAt: params.leaseExpiresAt,
      units: params.units,
      windows: params.windows,
      completedWindows: 0,
      scannedWindows: 0,
      characters: params.characters,
      preparedId: null,
      readyAt: null,
      expiresAt: params.expiresAt,
      mac: null,
    };
    try {
      const created = await Preparation.create({
        key: params.key,
        scopeKey: params.scopeKey,
        fingerprint: params.fingerprint,
        stage: params.stage,
        version: 1,
        ...pending,
      });
      return { outcome: 'acquired', record: created.toObject() };
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
    }
    const scope = { key: params.key, scopeKey: params.scopeKey, fingerprint: params.fingerprint };
    const takenOver = await Preparation.findOneAndUpdate(
      {
        ...scope,
        $or: [
          { status: { $in: ['failed', 'cancelled'] } },
          { status: 'pending', leaseExpiresAt: { $lte: params.now } },
          { status: 'ready', expiresAt: { $lte: params.now } },
        ],
      },
      { $set: pending, $inc: { version: 1 } },
      { new: true },
    )
      .select(preparationFields)
      .lean<GuardrailContextPreparationRecord>()
      .exec();
    if (takenOver) {
      return { outcome: 'acquired', record: takenOver };
    }
    const current = await findGuardrailPreparation(scope);
    if (!current) {
      // Removed by expiry between the two operations; the caller retries.
      throw new Error('Guardrail preparation changed during acquisition');
    }
    return { outcome: current.status === 'ready' ? 'ready' : 'busy', record: current };
  }

  async function heartbeatGuardrailPreparation({
    key,
    owner,
    version,
    leaseExpiresAt,
    completedWindows,
  }: {
    key: string;
    owner: string;
    version: number;
    leaseExpiresAt: Date;
    completedWindows: number;
  }): Promise<boolean> {
    const result = await preparationModel()
      .updateOne(
        { key, leaseOwner: owner, version, status: 'pending' },
        { $set: { leaseExpiresAt, completedWindows } },
      )
      .exec();
    return result.matchedCount === 1;
  }

  async function completeGuardrailPreparation({
    key,
    owner,
    version,
    completedWindows,
    scannedWindows,
    preparedId,
    readyAt,
    expiresAt,
    mac,
  }: {
    key: string;
    owner: string;
    version: number;
    completedWindows: number;
    scannedWindows: number;
    preparedId: string;
    readyAt: Date;
    expiresAt: Date;
    mac: string;
  }): Promise<GuardrailContextPreparationRecord | null> {
    return preparationModel()
      .findOneAndUpdate(
        { key, leaseOwner: owner, version, status: 'pending' },
        {
          $set: {
            status: 'ready',
            leaseOwner: null,
            completedWindows,
            scannedWindows,
            preparedId,
            readyAt,
            expiresAt,
            mac,
          },
        },
        { new: true },
      )
      .select(preparationFields)
      .lean<GuardrailContextPreparationRecord>()
      .exec();
  }

  async function releaseGuardrailPreparation({
    key,
    owner,
    version,
    status,
  }: {
    key: string;
    owner: string;
    version: number;
    status: 'failed' | 'cancelled';
  }): Promise<boolean> {
    const result = await preparationModel()
      .updateOne(
        { key, leaseOwner: owner, version, status: 'pending' },
        { $set: { status, leaseOwner: null, mac: null } },
      )
      .exec();
    return result.matchedCount === 1;
  }

  async function findGuardrailReviewReceipt({
    key,
    scopeKey,
    fingerprint,
    now,
  }: {
    key: string;
    scopeKey: string;
    fingerprint: string;
    now: Date;
  }): Promise<GuardrailReviewReceiptRecord | null> {
    return receiptModel()
      .findOne({ key, scopeKey, fingerprint, expiresAt: { $gt: now } })
      .select(receiptFields)
      .lean<GuardrailReviewReceiptRecord>()
      .exec();
  }

  async function insertGuardrailReviewReceipt(
    record: GuardrailReviewReceiptRecord,
    now: Date,
  ): Promise<'inserted' | 'kept'> {
    const Receipt = receiptModel();
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await Receipt.create(record);
        return 'inserted';
      } catch (error) {
        if (!isDuplicateKeyError(error)) {
          throw error;
        }
      }
      // Only an expired record is removed; a live one, or a concurrent writer's, is kept.
      const removed = await Receipt.deleteOne({ key: record.key, expiresAt: { $lte: now } }).exec();
      if (removed.deletedCount !== 1) {
        return 'kept';
      }
    }
    return 'kept';
  }

  return {
    findGuardrailReviewReceipt,
    insertGuardrailReviewReceipt,
    findGuardrailScanWindows,
    insertGuardrailScanWindow,
    acquireGuardrailPreparation,
    findGuardrailPreparation,
    heartbeatGuardrailPreparation,
    completeGuardrailPreparation,
    withdrawGuardrailPreparation,
    releaseGuardrailPreparation,
  };
}
