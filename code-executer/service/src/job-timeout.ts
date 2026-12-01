import type * as t from './types';

/**
 * Timeout contract shared by the three execution deadlines.
 *
 * The sandbox runner already emits a typed non-success shape when NsJail's
 * `--time_limit` fires: `status: 'TO'`, `signal: 'SIGKILL'` and an exit code
 * encoded as `128 + SIGKILL` (see `api/src/nsjail.ts` — the signal-kill
 * encoding and the `['TO','OL','EL'] -> SIGKILL` normalisation). The worker
 * deadline and the queue wait are the same observable event from a caller's
 * point of view, so they reuse that shape instead of collapsing into an
 * opaque HTTP 500.
 *
 * Invariant: `code` MUST stay non-zero. Callers such as
 * `isSandboxRunSuccess` in the programmatic router decide success purely on
 * `code`/`signal`, so a `null` code would make a timeout read as success.
 */
export const SANDBOX_TIMEOUT_STATUS = 'TO';
export const SANDBOX_TIMEOUT_SIGNAL = 'SIGKILL';
export const SANDBOX_TIMEOUT_EXIT_CODE = 137;

export type JobTimeoutKind = 'sandbox_run' | 'worker_deadline' | 'queue_wait';

export interface JobTimeoutDetails {
  kind: JobTimeoutKind;
  limitMs: number;
}

const LIMIT_LABELS: Record<JobTimeoutKind, string> = {
  sandbox_run: 'sandbox run limit',
  worker_deadline: 'worker deadline',
  queue_wait: 'queue wait limit',
};

/**
 * Stable prefix so the reason survives BullMQ's `failedReason` round-trip.
 * BullMQ stores only `Error.message` in Redis and rehydrates it as a plain
 * `Error` on `waitUntilFinished`, so the machine-readable part has to live
 * inside the message itself.
 */
export const JOB_TIMEOUT_REASON_PREFIX = 'CODEAPI_JOB_TIMEOUT ';

/** BullMQ's own `waitUntilFinished(queueEvents, ttl)` expiry message. */
const QUEUE_WAIT_MESSAGE_RE =
  /^Job wait .* timed out before finishing, no finish notification arrived after (\d+)ms/;

function isJobTimeoutKind(value: unknown): value is JobTimeoutKind {
  return value === 'sandbox_run' || value === 'worker_deadline' || value === 'queue_wait';
}

export function describeJobTimeout(details: JobTimeoutDetails): string {
  return `Execution timed out: ${LIMIT_LABELS[details.kind]} of ${details.limitMs}ms exceeded`;
}

/**
 * The stderr line is prefixed so it reads as a named error at the start of a
 * line. The Nova code-interpreter tool
 * (`@librechat/agents` `CodeExecutor`) forwards only `stdout`/`stderr` to the
 * model and drops `code`/`status`/`signal`, and its UI classifies output with
 * `/^(Traceback|Error:|Exception:|.*Error:)/m`. Without the prefix a timeout
 * would render there as a successful empty run sitting next to "Ensure you're
 * writing output explicitly", which reads as "your code printed nothing".
 * `message` stays unprefixed for callers that do read the typed fields.
 */
function stderrLine(details: JobTimeoutDetails): string {
  return `TimeoutError: ${describeJobTimeout(details)}`;
}

export function encodeJobTimeoutReason(details: JobTimeoutDetails): string {
  return `${JOB_TIMEOUT_REASON_PREFIX}${JSON.stringify(details)} ${describeJobTimeout(details)}`;
}

/**
 * Worker-side deadline failure. Kept as a thrown error so BullMQ still marks
 * the job failed (metrics, `removeOnFail`, telemetry); the router boundary is
 * what turns it into the typed body.
 */
export class JobTimeoutError extends Error {
  readonly kind: JobTimeoutKind;
  readonly limitMs: number;

  constructor(kind: JobTimeoutKind, limitMs: number) {
    super(encodeJobTimeoutReason({ kind, limitMs }));
    this.name = 'JobTimeoutError';
    this.kind = kind;
    this.limitMs = limitMs;
  }
}

function parseEncodedReason(message: string): JobTimeoutDetails | null {
  if (!message.startsWith(JOB_TIMEOUT_REASON_PREFIX)) return null;
  const rest = message.slice(JOB_TIMEOUT_REASON_PREFIX.length);
  const end = rest.indexOf('}');
  if (end < 0) return null;

  let decoded: unknown;
  try {
    decoded = JSON.parse(rest.slice(0, end + 1));
  } catch {
    return null;
  }

  if (typeof decoded !== 'object' || decoded === null) return null;
  const candidate = decoded as { kind?: unknown; limitMs?: unknown };
  if (!isJobTimeoutKind(candidate.kind)) return null;
  if (typeof candidate.limitMs !== 'number' || !Number.isFinite(candidate.limitMs)) return null;

  return { kind: candidate.kind, limitMs: candidate.limitMs };
}

/**
 * Classify a `waitUntilFinished` rejection. Returns `null` for anything that
 * is not a timeout so ordinary crashes keep their existing HTTP 500 path.
 *
 * Three inputs are accepted because the reason reaches us in three forms:
 * the live `JobTimeoutError` (same process), a plain `Error` rehydrated from
 * BullMQ's serialized `failedReason`, and a bare string (`ExecutionState.jobError`).
 */
export function jobTimeoutFromFailure(reason: unknown): JobTimeoutDetails | null {
  if (reason instanceof JobTimeoutError) {
    return { kind: reason.kind, limitMs: reason.limitMs };
  }

  let message: string | null = null;
  if (typeof reason === 'string') message = reason;
  else if (reason instanceof Error) message = reason.message;
  if (message === null) return null;

  const encoded = parseEncodedReason(message);
  if (encoded) return encoded;

  const queueWait = QUEUE_WAIT_MESSAGE_RE.exec(message);
  if (queueWait) {
    return { kind: 'queue_wait', limitMs: Number(queueWait[1]) };
  }

  return null;
}

/**
 * Translate a timeout into the sandbox runner's non-success result shape.
 * `stdout`/`stderr` default to empty: neither the worker deadline nor the
 * queue wait has partial sandbox output to report, but callers that do
 * (future partial-capture paths) can pass it through.
 */
export function createJobTimeoutResult(
  sessionId: string,
  details: JobTimeoutDetails,
  partial: { stdout?: string; stderr?: string } = {},
): t.ExecuteResult {
  const message = describeJobTimeout(details);
  const failureLine = stderrLine(details);
  const stderr = partial.stderr != null && partial.stderr !== ''
    ? `${partial.stderr}\n${failureLine}`
    : failureLine;

  return {
    session_id: sessionId,
    files: [],
    stdout: partial.stdout ?? '',
    stderr,
    code: SANDBOX_TIMEOUT_EXIT_CODE,
    signal: SANDBOX_TIMEOUT_SIGNAL,
    message,
    status: SANDBOX_TIMEOUT_STATUS,
    wall_time: details.limitMs,
  };
}

/**
 * BullMQ job states that mean the job never reached a worker. Anything else
 * ('active', or 'failed' with our own reason) means the worker owned it, so
 * the worker deadline is the limit that actually bit.
 */
const QUEUED_STATES: ReadonlySet<string> = new Set([
  'waiting',
  'waiting-children',
  'prioritized',
  'delayed',
]);

/** Minimal structural view of the BullMQ job the classifier needs. */
export interface JobTimeoutStateProbe {
  getState(): Promise<string>;
  readonly failedReason?: string;
}

/**
 * Decide which limit a `waitUntilFinished` rejection actually represents.
 *
 * BullMQ's wait expiry message is the same whether the job was still queued
 * or already executing, so the message alone mislabels an in-flight job as a
 * queue wait. The job's own state is the ground truth. A `JobTimeoutError`
 * that already reached us (live, or as a serialized `failedReason`) always
 * wins — it carries the limit the worker actually enforced.
 */
export async function classifyWaitTimeout(
  error: unknown,
  job: JobTimeoutStateProbe,
  limits: { workerLimitMs: number },
): Promise<JobTimeoutDetails | null> {
  const observed = jobTimeoutFromFailure(error);
  if (!observed) return null;
  if (observed.kind !== 'queue_wait') return observed;

  const fromFailedReason = jobTimeoutFromFailure(job.failedReason);
  if (fromFailedReason) return fromFailedReason;

  let state: string;
  try {
    state = await job.getState();
  } catch {
    /* Redis unreachable: keep the observed classification rather than
     * inventing a label we can't substantiate. */
    return observed;
  }

  if (QUEUED_STATES.has(state)) return observed;
  if (state === 'active' || state === 'failed') {
    return { kind: 'worker_deadline', limitMs: limits.workerLimitMs };
  }
  return observed;
}
