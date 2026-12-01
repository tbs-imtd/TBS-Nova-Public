import { randomUUID } from 'crypto';
import { ManagedIdentityCredential } from '@azure/identity';
import { LogsIngestionClient } from '@azure/monitor-ingestion';
import { logger } from '@librechat/data-schemas';
import type {
  SecurityLogEntry,
  SecurityLogRecord,
  SecurityLogStore,
} from '@librechat/data-schemas';
import type { SecurityEventInput } from './format';
import type { SecurityLogConfig } from './config';
import { formatSecurityEvent } from './format';

export const securityLogMetrics = {
  pending: 0,
  dead: 0,
  oldestAgeSeconds: 0,
  enqueueFailures: 0,
  uploadFailures: 0,
};

export interface SecurityLogTransport {
  upload(records: SecurityLogRecord[]): Promise<void>;
}

export function createSecurityLogTransport(config: SecurityLogConfig): SecurityLogTransport {
  const credential = config.clientId
    ? new ManagedIdentityCredential({ clientId: config.clientId })
    : new ManagedIdentityCredential();
  // Durable retry belongs to the outbox; SDK retries must not outlive the lease.
  const client = new LogsIngestionClient(config.endpoint, credential, {
    retryOptions: { maxRetries: 0 },
  });
  return {
    async upload(records) {
      await client.upload(
        config.ruleId,
        config.streamName,
        records.map((record) => ({ ...record })),
        {
          maxConcurrency: 1,
          abortSignal: AbortSignal.timeout(30_000),
        },
      );
    },
  };
}

function failureDetails(error: unknown): { status: number; retryAfter: number } {
  if (!error || typeof error !== 'object') return { status: 0, retryAfter: 0 };
  if ('errors' in error && Array.isArray(error.errors) && error.errors.length) {
    const first: unknown = error.errors[0];
    if (first && typeof first === 'object' && 'cause' in first) return failureDetails(first.cause);
  }
  const status =
    'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 0;
  let retryAfter = 0;
  if (
    'response' in error &&
    error.response &&
    typeof error.response === 'object' &&
    'headers' in error.response &&
    error.response.headers &&
    typeof error.response.headers === 'object' &&
    'get' in error.response.headers &&
    typeof error.response.headers.get === 'function'
  ) {
    const value: unknown = error.response.headers.get('retry-after');
    if (typeof value === 'string') {
      retryAfter = /^\d+$/.test(value)
        ? Number(value) * 1000
        : Math.max(0, Date.parse(value) - Date.now());
    }
  }
  return { status, retryAfter: Number.isFinite(retryAfter) ? retryAfter : 0 };
}

export function createSecurityLogService(
  config: SecurityLogConfig,
  store: SecurityLogStore,
  transport: SecurityLogTransport = createSecurityLogTransport(config),
) {
  const owner = randomUUID();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: Promise<void> | undefined;
  let lastWarning = 0;

  const warn = (code: string) => {
    if (Date.now() - lastWarning < 60_000) return;
    lastWarning = Date.now();
    logger.error('[SecurityLogs] Delivery requires operator attention', { code });
  };

  async function enqueue(input: SecurityEventInput) {
    const instanceId = randomUUID();
    const record = formatSecurityEvent({ ...input, instanceId }, config.applicationId);
    if (!record) return;
    try {
      await store.enqueue(instanceId, config.destination, record);
    } catch {
      securityLogMetrics.enqueueFailures++;
      warn('SECURITY_LOG_ENQUEUE_FAILED');
    }
  }

  async function deliver(batch: SecurityLogEntry[]) {
    try {
      await transport.upload(batch.map((entry) => entry.record));
      for (const entry of batch) await store.acknowledge(entry._id, owner);
    } catch (error) {
      securityLogMetrics.uploadFailures++;
      const { status, retryAfter } = failureDetails(error);
      // Retry invalid batches individually so one poison record cannot block valid records.
      if ([400, 413, 422].includes(status) && batch.length > 1) {
        for (const entry of batch) {
          await store.release(entry._id, owner, new Date(), 'ISOLATE_RECORD');
        }
        return;
      }
      for (const entry of batch) {
        const dead = [400, 413, 422].includes(status);
        const delay = Math.max(
          retryAfter,
          [401, 403, 404].includes(status)
            ? 300_000
            : Math.min(300_000, 1000 * 2 ** Math.min(entry.attempts, 9)) *
                (0.5 + Math.random() / 2),
        );
        await store.release(
          entry._id,
          owner,
          new Date(Date.now() + delay),
          status ? `HTTP_${status}` : 'INGESTION_UNAVAILABLE',
          dead,
        );
      }
      warn(status ? `SECURITY_LOG_HTTP_${status}` : 'SECURITY_LOG_UPLOAD_FAILED');
    }
  }

  async function tick() {
    const batch: SecurityLogEntry[] = [];
    const started = Date.now();
    let bytes = 2;
    try {
      while (!stopped && batch.length < 100 && Date.now() - started < 10_000) {
        const entry = await store.claim(config.destination, owner);
        if (!entry) break;
        const size = Buffer.byteLength(JSON.stringify(entry.record)) + 1;
        if (entry.failureCode === 'ISOLATE_RECORD' && batch.length) {
          await store.release(entry._id, owner, new Date(), 'ISOLATE_RECORD');
          break;
        }
        if (bytes + size > 512 * 1024) {
          await store.release(entry._id, owner, new Date(), 'RECORD_TOO_LARGE', size > 512 * 1024);
          break;
        }
        batch.push(entry);
        bytes += size;
        if (entry.failureCode === 'ISOLATE_RECORD') break;
      }
      if (batch.length) await deliver(batch);
      Object.assign(securityLogMetrics, await store.stats());
      if (securityLogMetrics.dead || securityLogMetrics.oldestAgeSeconds > 300)
        warn('SECURITY_LOG_BACKLOG');
    } catch {
      // Do not log SDK exceptions: they can contain credentials, payloads, and URLs.
      warn('SECURITY_LOG_WORKER_FAILED');
    }
  }

  function start() {
    const poll = () => {
      if (stopped) return;
      active = tick().finally(() => {
        if (!stopped) {
          timer = setTimeout(poll, 2000);
          timer.unref();
        }
      });
    };
    poll();
  }
  async function stop() {
    stopped = true;
    clearTimeout(timer);
    await active;
  }
  return { enqueue, tick, start, stop };
}
