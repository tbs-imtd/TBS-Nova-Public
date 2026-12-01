import { ADMIN_EMAIL_MAX_STORED_FAILURES } from 'librechat-data-provider';
import { logger, runAsSystem, tenantStorage, SYSTEM_TENANT_ID } from '@librechat/data-schemas';
import type { IUser, IAdminEmail, IAdminEmailFailure } from '@librechat/data-schemas';
import type { TAdminEmailStatus } from 'librechat-data-provider';
import type { FilterQuery, Types } from 'mongoose';
import type {
  AdminEmailRunner,
  AdminEmailSender,
  AdminEmailRecipient,
  AdminEmailRunnerDeps,
} from './types';
import { buildAdminEmailRecipientFilter } from './audience';
import { createConcurrencyLimiter } from '~/utils/promise';

const DEFAULT_CONCURRENCY = 2;
const DEFAULT_BATCH_SIZE = 25;
/** Docker sends SIGKILL 10 s after SIGTERM; leave headroom for the rest of the shutdown tasks. */
const DEFAULT_STOP_TIMEOUT_MS = 8_000;
const MINUTE_MS = 60_000;
const RECIPIENT_PROJECTION = '_id name username email';
/** Progress updates only need counters and the cancel flag, never the body or failure list. */
const PROGRESS_PROJECTION = { body: 0, failures: 0 } as const;
const TRANSPORT_ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,39}$/;
const DISPLAY_NAME_UNSAFE_CHARACTERS = /[\r\n"<>]/g;

type AdminEmailFinalStatus = Exclude<TAdminEmailStatus, 'queued' | 'sending'>;
type AdminEmailId = IAdminEmail['_id'];

/**
 * Reduces a transport error to a stable code (`SMTP_550`, `ECONNECTION`, or `SEND_FAILED`).
 * Raw messages are never kept: they can echo recipient addresses or mail-server internals.
 */
export function toAdminEmailFailureCode(error: unknown): string {
  if (typeof error !== 'object' || error === null) {
    return 'SEND_FAILED';
  }
  const { responseCode, code } = error as { responseCode?: number; code?: string };
  if (typeof responseCode === 'number' && responseCode >= 100 && responseCode < 1000) {
    return `SMTP_${Math.trunc(responseCode)}`;
  }
  if (typeof code === 'string' && TRANSPORT_ERROR_CODE_PATTERN.test(code)) {
    return code;
  }
  return 'SEND_FAILED';
}

/** Display name for the `To` header with characters that could break header quoting removed. */
export function toAdminEmailDisplayName({
  name,
  username,
}: Pick<IUser, 'name' | 'username'>): string {
  return (name || username || '').replace(DISPLAY_NAME_UNSAFE_CHARACTERS, '').trim();
}

function positiveInteger(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : fallback;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Spaces message starts evenly so at most `maxPerMinute` begin in any minute. */
function createPacer(
  maxPerMinute: number | undefined,
  sleep: (ms: number) => Promise<void>,
  now: () => Date,
): () => Promise<void> {
  if (!maxPerMinute || maxPerMinute <= 0) {
    return async () => undefined;
  }
  const intervalMs = MINUTE_MS / maxPerMinute;
  let nextSlotMs = 0;
  return async () => {
    const currentMs = now().getTime();
    const slotMs = Math.max(currentMs, nextSlotMs);
    nextSlotMs = slotMs + intervalMs;
    if (slotMs > currentMs) {
      await sleep(Math.ceil(slotMs - currentMs));
    }
  };
}

function runInJobTenant<T>(tenantId: string | null | undefined, fn: () => Promise<T>): Promise<T> {
  if (tenantId && tenantId !== SYSTEM_TENANT_ID) {
    return tenantStorage.run({ tenantId }, async () => fn());
  }
  return runAsSystem(async () => fn());
}

function getCompletionStatus({
  sentCount,
  failedCount,
}: Pick<IAdminEmail, 'sentCount' | 'failedCount'>): AdminEmailFinalStatus {
  if (failedCount === 0) {
    return 'completed';
  }
  return sentCount > 0 ? 'completed_with_errors' : 'failed';
}

/**
 * Creates the in-process, single-flight Admin email runner. Jobs are claimed atomically from
 * MongoDB, sent to each recipient individually in `_id`-ordered batches with bounded concurrency
 * and pacing, and finalized with conditional updates so a status is never overwritten.
 * Interrupted jobs are never resumed, because the in-flight batch may already have been delivered.
 */
export function createAdminEmailRunner(deps: AdminEmailRunnerDeps): AdminEmailRunner {
  const { AdminEmail, User, createSender, renderDocument, isEmailConfigured, onJobSettled } = deps;
  const now = deps.now ?? (() => new Date());
  const batchSize = positiveInteger(deps.batchSize, DEFAULT_BATCH_SIZE);
  const limit = createConcurrencyLimiter(positiveInteger(deps.concurrency, DEFAULT_CONCURRENCY));
  const pace = createPacer(deps.maxMessagesPerMinute, deps.sleep ?? defaultSleep, now);

  let drainPromise: Promise<void> | null = null;
  let pending = false;
  let stopRequested = false;

  const claimNextJob = (): Promise<IAdminEmail | null> => {
    const startedAt = now();
    return AdminEmail.findOneAndUpdate(
      { status: 'queued' },
      { $set: { status: 'sending', startedAt, heartbeatAt: startedAt } },
      { sort: { createdAt: 1, _id: 1 }, new: true },
    ).lean<IAdminEmail>();
  };

  /** Acknowledged cancellation wins atomically over completion, without overwriting final jobs. */
  const finalize = async (
    _id: AdminEmailId,
    status: AdminEmailFinalStatus,
    errorCode?: string,
  ): Promise<IAdminEmail | null> => {
    const completedAt = now();
    const settled = await AdminEmail.findOneAndUpdate(
      { _id, status: 'sending', ...(status === 'cancelled' ? {} : { cancelRequestedAt: null }) },
      { $set: { status, completedAt, ...(errorCode ? { errorCode } : {}) } },
      { new: true },
    ).lean<IAdminEmail>();
    if (settled || status === 'cancelled') {
      return settled;
    }
    return AdminEmail.findOneAndUpdate(
      { _id, status: 'sending', cancelRequestedAt: { $ne: null } },
      { $set: { status: 'cancelled', completedAt } },
      { new: true },
    ).lean<IAdminEmail>();
  };

  const getHaltStatus = (
    progress: Pick<IAdminEmail, 'cancelRequestedAt'>,
  ): AdminEmailFinalStatus | null => {
    if (progress.cancelRequestedAt) {
      return 'cancelled';
    }
    return stopRequested ? 'interrupted' : null;
  };

  const sendToRecipient = async (
    job: IAdminEmail,
    html: string,
    sender: AdminEmailSender,
    recipient: AdminEmailRecipient,
  ): Promise<IAdminEmailFailure | null> => {
    await pace();
    try {
      await sender.send({
        to: { name: toAdminEmailDisplayName(recipient), address: recipient.email },
        subject: job.subject,
        html,
        text: job.body,
      });
      return null;
    } catch (error) {
      const code = toAdminEmailFailureCode(error);
      logger.warn(`[AdminEmailRunner] Delivery failed for email ${job._id.toString()}: ${code}`);
      return { userId: recipient._id, email: recipient.email, code };
    }
  };

  const deliver = async (
    job: IAdminEmail,
    filter: FilterQuery<IUser>,
    html: string,
    sender: AdminEmailSender,
  ): Promise<IAdminEmail | null> => {
    let progress: Pick<IAdminEmail, 'sentCount' | 'failedCount'> = { sentCount: 0, failedCount: 0 };
    let lastRecipientId: Types.ObjectId | null = null;
    for (;;) {
      const recipients: AdminEmailRecipient[] = await User.find(
        lastRecipientId ? { $and: [filter, { _id: { $gt: lastRecipientId } }] } : filter,
        RECIPIENT_PROJECTION,
      )
        .sort({ _id: 1 })
        .limit(batchSize)
        .lean<AdminEmailRecipient[]>();
      if (recipients.length === 0) {
        return finalize(job._id, getCompletionStatus(progress));
      }

      const results = await Promise.all(
        recipients.map((recipient) => limit(() => sendToRecipient(job, html, sender, recipient))),
      );
      const failures = results.filter((failure): failure is IAdminEmailFailure => failure != null);
      lastRecipientId = recipients[recipients.length - 1]._id;

      const updated = await AdminEmail.findOneAndUpdate(
        { _id: job._id, status: 'sending' },
        {
          $inc: { sentCount: recipients.length - failures.length, failedCount: failures.length },
          $push: { failures: { $each: failures, $slice: ADMIN_EMAIL_MAX_STORED_FAILURES } },
          $set: { lastRecipientId, heartbeatAt: now() },
        },
        { new: true, projection: PROGRESS_PROJECTION },
      ).lean<IAdminEmail>();
      if (!updated) {
        return null;
      }
      const haltStatus = getHaltStatus(updated);
      if (haltStatus) {
        return finalize(job._id, haltStatus);
      }
      if (recipients.length < batchSize) {
        return finalize(job._id, getCompletionStatus(updated));
      }
      progress = updated;
    }
  };

  const closeSender = async (sender: AdminEmailSender, job: IAdminEmail): Promise<void> => {
    try {
      await sender.close();
    } catch {
      logger.warn(`[AdminEmailRunner] Failed to close the sender for email ${job._id.toString()}`);
    }
  };

  /** Returns the finalized record, or `null` when the job was finalized by someone else. */
  const runJob = async (job: IAdminEmail): Promise<IAdminEmail | null> => {
    if (!isEmailConfigured()) {
      return finalize(job._id, 'failed', 'NOT_CONFIGURED');
    }
    const filter = buildAdminEmailRecipientFilter(job.audience);
    const recipientCount = await User.countDocuments(filter);
    const html = await renderDocument({ subject: job.subject, body: job.body });
    const started = await AdminEmail.findOneAndUpdate(
      { _id: job._id, status: 'sending' },
      { $set: { recipientCount, heartbeatAt: now() } },
      { new: true, projection: PROGRESS_PROJECTION },
    ).lean<IAdminEmail>();
    if (!started) {
      return null;
    }
    const haltStatus = getHaltStatus(started);
    if (haltStatus) {
      return finalize(job._id, haltStatus);
    }

    const sender = createSender();
    try {
      return await deliver(job, filter, html, sender);
    } finally {
      await closeSender(sender, job);
    }
  };

  const notifySettled = async (job: IAdminEmail): Promise<void> => {
    if (!onJobSettled) {
      return;
    }
    try {
      await onJobSettled(job);
    } catch {
      logger.error(`[AdminEmailRunner] Settlement callback failed for email ${job._id.toString()}`);
    }
  };

  const processJob = async (job: IAdminEmail): Promise<void> => {
    let settled: IAdminEmail | null;
    try {
      settled = await runInJobTenant(job.tenantId, () => runJob(job));
    } catch {
      logger.error(`[AdminEmailRunner] Failed to process email ${job._id.toString()}`);
      settled = await finalize(job._id, 'failed', 'PROCESSING_ERROR').catch(() => {
        logger.error(`[AdminEmailRunner] Failed to mark email ${job._id.toString()} as failed`);
        return null;
      });
    }
    if (settled) {
      await notifySettled(settled);
    }
  };

  const drain = async (): Promise<void> => {
    while (!stopRequested) {
      const job = await claimNextJob();
      if (!job) {
        return;
      }
      await processJob(job);
    }
  };

  const kick = (): void => {
    if (stopRequested) {
      return;
    }
    if (drainPromise) {
      pending = true;
      return;
    }
    pending = false;
    drainPromise = runAsSystem(async () => drain())
      .catch(() => {
        logger.error('[AdminEmailRunner] Failed to drain queued emails');
      })
      .finally(() => {
        drainPromise = null;
        if (pending) {
          kick();
        }
      });
  };

  const whenIdle = async (): Promise<void> => {
    while (drainPromise) {
      await drainPromise;
    }
  };

  const stop = async (timeoutMs: number = DEFAULT_STOP_TIMEOUT_MS): Promise<void> => {
    stopRequested = true;
    pending = false;
    if (!drainPromise) {
      return;
    }
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), timeoutMs);
    });
    try {
      const expired = await Promise.race([whenIdle().then(() => false), timedOut]);
      if (expired) {
        logger.warn('[AdminEmailRunner] Stopped waiting for the in-flight email batch');
      }
    } finally {
      clearTimeout(timer);
    }
  };

  const recoverInterrupted = async (): Promise<number> => {
    const { modifiedCount } = await AdminEmail.updateMany(
      { status: 'sending' },
      { $set: { status: 'interrupted', completedAt: now() } },
    );
    if (modifiedCount > 0) {
      logger.warn(`[AdminEmailRunner] Marked ${modifiedCount} interrupted email send(s)`);
    }
    return modifiedCount;
  };

  return { kick, recoverInterrupted, stop, whenIdle };
}
