import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { logger } from '@librechat/data-schemas';
import type { GuardrailScanWindowRecord } from '@librechat/data-schemas';
import type { GuardrailStage } from 'librechat-data-provider';
import type { GuardrailContext, GuardrailVerdict } from '../client';
import type { GuardrailInspection } from '../segments';
import type { TrustedStaticSpan } from '../provenance';
import type { GuardrailIncrementalSettings } from './settings';
import type { GuardrailCapabilities } from './service';
import type { GuardrailWindow } from './windows';
import {
  scopeKey,
  windowMac,
  windowKey,
  textDigest,
  spansDigest,
  validWindow,
  ManifestChain,
  preparationMac,
  guardrailLedger,
  validPreparation,
} from './ledger';
import {
  guardrailCapabilities,
  recordGuardrailPreparation,
  invalidateGuardrailCapabilities,
  jointWindowUnits,
} from './service';
import { segmentSpans, runGuardrailSegments, GuardrailSegmentLimiter } from '../segments';
import {
  guardrailBranch,
  guardrailScope,
  requestGuardrailDecision,
  registerGuardrailTokenRouter,
  registerGuardrailChunkScanner,
} from '../client';
import { guardrailIncrementalSettings } from './settings';
import { createPreparationReporter } from './progress';
import { isGuardrailReviewApproved } from '../reviewer';
import { guardrailDeadline } from './deadline';
import { planGuardrailWindows } from './windows';
import Tokenizer from '~/utils/tokenizer';
import { GuardrailError, getGuardrailError } from '../errors';

/** Structural role of a canonical unit, from the provider request's structure only. */
export type GuardrailRole =
  | 'system'
  | 'developer'
  | 'instructions'
  | 'user'
  | 'assistant'
  | 'tool'
  /** A result of Nova's sandboxed skill or Bash tool (`guardrailToolResultRole`). */
  | 'sandbox_tool'
  /** The arguments of a model-requested call to one of those tools (`isSandboxToolCall`). */
  | 'sandbox_call'
  | 'tool_definitions'
  | 'other';

/** One canonical unit of a provider request: a message, instructions or tool definitions. */
export type GuardrailUnit = {
  role: GuardrailRole;
  text: string;
  /** Verified static spans, UTF-16 offsets of `text`, ordered and non-overlapping. */
  spans?: readonly TrustedStaticSpan[];
};

export type GuardrailAttestation = { token: string; expires_at: number };

export type PreparedWindow = GuardrailWindow & {
  unit: number;
  key: string;
  /** The window's verified static spans, in code points of the window's text, as screened. */
  spans: TrustedStaticSpan[];
  /**
   * The service's attestation of the allowed chunk, or `null` for a chunk the service flagged
   * and the reviewer model approved (audited). Only the service can attest a chunk, so the
   * contextual review checks an unattested chunk in context with a fresh evaluation
   * (`review.ts`), never by excerpt.
   */
  attestation: GuardrailAttestation | null;
};

export type PreparedGuardrailContext = {
  context: GuardrailContext;
  units: readonly GuardrailUnit[];
  /** Every non-blank window of every unit, in request order. */
  windows: PreparedWindow[];
  manifest: string;
  capabilities: GuardrailCapabilities;
  settings: GuardrailIncrementalSettings;
};

type PlannedWindow = GuardrailWindow & { unit: number; key: string; spans: TrustedStaticSpan[] };

/** Evaluator instructions, boundary context and labels around a chunk. */
export const EVALUATOR_RESERVE_TOKENS = 2_048;
/**
 * A lease outlives several missed heartbeats; a crashed worker's lease lapses within a minute.
 * The heartbeat runs on a timer while the preparation is pending, however long one chunk
 * evaluation takes. Mutable only so tests can shorten the timing.
 */
export const leaseTiming = { leaseMs: 60_000, heartbeatMs: 15_000, busyPollMs: 1_000 };
const PLAN_VERSION = 'cdc-v1';
/** Withdrawals of a ready context whose records are gone, per preparation, before failing. */
const MAX_WITHDRAWALS = 1;

/** The fixed role a whole non-input inspection is labelled with in its chunks. */
const STAGE_ROLES: Record<GuardrailStage, GuardrailRole> = {
  input: 'user',
  output: 'assistant',
  tool_input: 'assistant',
  tool_output: 'tool',
  retrieval: 'tool',
  upload: 'user',
};

let limiter: GuardrailSegmentLimiter | undefined;
let admission: GuardrailSegmentLimiter | undefined;
let activePreparations = 0;

function sharedLimiter(size: number): GuardrailSegmentLimiter {
  if (limiter?.size !== size) {
    limiter = new GuardrailSegmentLimiter(size);
  }
  return limiter;
}

/**
 * First-come, first-served preparation slots of this process (settings.maxActive). One pool for
 * the life of the process: a changed setting resizes it in place, so preparations holding or
 * waiting for a slot keep it and the process never runs more than the larger bound at once.
 */
function preparationAdmission(size: number): GuardrailSegmentLimiter {
  if (!admission) {
    admission = new GuardrailSegmentLimiter(size);
  } else if (admission.size !== size) {
    admission.resize(size);
  }
  return admission;
}

/**
 * Waits up to `admissionWaitMs` for a preparation slot. The caller's abort ends the wait as a
 * cancellation; a wait that runs out is refused exactly as a full process always was. Nothing is
 * planned, read or sent before a slot is held, so a waiting request adds no preparation memory.
 */
async function admitPreparation(
  settings: GuardrailIncrementalSettings,
  signal?: AbortSignal,
): Promise<() => void> {
  const waited = performance.now();
  const { signal: wait, dispose } = guardrailDeadline(settings.admissionWaitMs, signal);
  try {
    return await preparationAdmission(settings.maxActive).acquire(wait);
  } catch {
    if (signal?.aborted) {
      throw cancelled();
    }
    const failure = unavailable('input');
    logger.warn(
      `guardrails.incremental.rejected phase=admission active=${activePreparations} waited_ms=${Math.round(performance.now() - waited)} error_reference=${failure.guardrail.errorId}`,
    );
    throw failure;
  } finally {
    dispose();
  }
}

function unavailable(stage: GuardrailStage): GuardrailError {
  return new GuardrailError('guardrail_unavailable', {
    errorId: randomUUID(),
    ruleIds: [],
    evaluationMs: null,
    stage,
  });
}

function windowPlan(settings: GuardrailIncrementalSettings, capabilities: GuardrailCapabilities) {
  const maxTokens = Math.min(
    settings.chunkTokens,
    capabilities.max_input_tokens != null
      ? capabilities.max_input_tokens - EVALUATOR_RESERVE_TOKENS
      : settings.chunkTokens,
  );
  return {
    maxCharacters: capabilities.max_text_characters,
    maxTokens,
    overlap: settings.overlapCharacters,
    count: (text: string) => Tokenizer.getExactTokenCount(text, 'o200k_base'),
    id: JSON.stringify([
      PLAN_VERSION,
      capabilities.max_text_characters,
      maxTokens,
      settings.overlapCharacters,
    ]),
  };
}

function cancelled(): GuardrailError {
  return new GuardrailError('guardrail_unavailable', {
    errorId: randomUUID(),
    ruleIds: [],
    evaluationMs: null,
    failureReason: 'cancelled',
  });
}

/**
 * Whether text within the character bound still exceeds the evaluator's declared input token
 * budget, less the evaluator reserve, by Nova's tokenizer, so it must be screened in chunks.
 * A byte-level token holds at least one UTF-8 byte: text no larger in bytes than the budget is
 * decided without counting, and text no larger than one configured chunk without consulting
 * capabilities (an evaluator budget below one chunk is still enforced by the service).
 * Cancellation and capability failures throw; nothing is routed by a guess.
 */
async function exceedsEvaluatorTokens(text: string, signal?: AbortSignal): Promise<boolean> {
  const settings = guardrailIncrementalSettings();
  // At most three UTF-8 bytes per UTF-16 code unit.
  if (text.length * 3 <= settings.chunkTokens) {
    return false;
  }
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes <= settings.chunkTokens) {
    return false;
  }
  if (signal?.aborted) {
    throw cancelled();
  }
  const capabilities = await guardrailCapabilities(signal);
  if (capabilities.max_input_tokens == null) {
    return false;
  }
  const budget = capabilities.max_input_tokens - EVALUATOR_RESERVE_TOKENS;
  if (bytes <= budget) {
    return false;
  }
  await Tokenizer.initEncoding('o200k_base');
  if (signal?.aborted) {
    throw cancelled();
  }
  return Tokenizer.getExactTokenCount(text, 'o200k_base') > budget;
}

/** The attestation of an allowed chunk from the configuration Nova planned against. */
function attestationOf(
  verdict: GuardrailVerdict,
  capabilities: GuardrailCapabilities,
  stage: GuardrailStage,
): GuardrailAttestation {
  if (verdict.fingerprint !== capabilities.fingerprint || !verdict.attestation) {
    // The service's configuration changed under this request; nothing from it is reused.
    invalidateGuardrailCapabilities();
    logger.warn(`guardrails.incremental.rejected reason=configuration_changed stage=${stage}`);
    throw unavailable(stage);
  }
  return verdict.attestation;
}

async function scanWindow(
  context: GuardrailContext,
  stage: GuardrailStage,
  role: GuardrailRole,
  text: string,
  spans: TrustedStaticSpan[],
  settings: GuardrailIncrementalSettings,
  /** Set only where an approved chunk is judged again in context, bounded by the joint window. */
  maxReviewEvidenceUnits: number | undefined,
  signal: AbortSignal,
): Promise<GuardrailVerdict> {
  const acquired = await sharedLimiter(settings.concurrency).acquire(signal);
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      acquired();
    }
  };
  try {
    return await requestGuardrailDecision(
      context,
      stage,
      {
        path: '/v1/evaluate',
        body: {
          text,
          scan: 'chunk',
          role,
          ...(spans.length ? { trusted_static_spans: spans } : {}),
        },
      },
      signal,
      undefined,
      {
        // The slot covers the service round-trip only; a reviewer model's longer decision must
        // not keep other requests' screening waiting.
        onReview: release,
        // An approved provider-input chunk continues only after the whole planned context is
        // judged jointly (`review.ts`), so a chunk longer than that joint window is never
        // reviewed: the block stands and no approval is audited for a request that could not
        // continue. Tool and output chunks have no such second check.
        maxEvidenceUnits: maxReviewEvidenceUnits,
      },
    );
  } finally {
    release();
  }
}

/**
 * Screens a non-input inspection too large for one evaluation: every chunk, with overlap, by
 * every detector, as a fresh decision. Tool calls, tool results, generated output, retrieval
 * and uploads never reuse the ledger, and allowed chunks are not recorded.
 */
export async function scanGuardrailChunks(
  context: GuardrailContext,
  inspection: GuardrailInspection,
  stage: GuardrailStage,
  signal?: AbortSignal,
): Promise<void> {
  const settings = guardrailIncrementalSettings();
  const started = performance.now();
  const { signal: deadline, dispose } = guardrailDeadline(settings.preparationDeadlineMs, signal);
  const { text, spans = [] } = inspection;
  let windows: GuardrailWindow[] = [];
  try {
    const capabilities = await guardrailCapabilities(deadline);
    await Tokenizer.initEncoding('o200k_base');
    windows = (await planGuardrailWindows(text, windowPlan(settings, capabilities))).filter(
      (window) => /\S/.test(text.slice(window.start, window.end)),
    );
    await runGuardrailSegments(
      windows.length,
      async (index, windowSignal) => {
        const window = windows[index];
        const verdict = await scanWindow(
          context,
          stage,
          inspection.role ?? STAGE_ROLES[stage],
          text.slice(window.start, window.end),
          segmentSpans(text, window, spans),
          settings,
          undefined,
          windowSignal,
        );
        if (isGuardrailReviewApproved(verdict)) {
          // A reviewer-approved window carries no attestation and is recorded nowhere; the
          // service configuration that flagged it must still be the one this scan planned for.
          if (verdict.fingerprint !== capabilities.fingerprint) {
            invalidateGuardrailCapabilities();
            throw unavailable(stage);
          }
          return;
        }
        attestationOf(verdict, capabilities, stage);
      },
      {
        concurrency: settings.concurrency,
        deadlineMs: settings.preparationDeadlineMs,
        signal: deadline,
      },
    );
  } catch (error) {
    const failure = getGuardrailError(error) ?? unavailable(stage);
    logger.warn(
      `guardrails.incremental.chunks.rejected stage=${stage} code=${failure.code} windows=${windows.length} elapsed_ms=${Math.round(performance.now() - started)} error_reference=${failure.guardrail.errorId}`,
    );
    throw failure;
  } finally {
    dispose();
  }
  logger.info(
    `guardrails.incremental.chunks.allowed stage=${stage} windows=${windows.length} elapsed_ms=${Math.round(performance.now() - started)}`,
  );
}

async function loadWindows(
  settings: GuardrailIncrementalSettings,
  scope: string,
  fingerprint: string,
  keys: string[],
): Promise<Map<string, GuardrailScanWindowRecord>> {
  const records = await guardrailLedger().findGuardrailScanWindows({
    scopeKey: scope,
    fingerprint,
    keys,
    now: new Date(),
  });
  const wanted = new Set(keys);
  const valid = new Map<string, GuardrailScanWindowRecord>();
  for (const record of records) {
    if (!validWindow(settings.ledgerSecret, record) || record.stage !== 'input') {
      // A record without a valid MAC was not written by Nova: fail closed and investigate.
      logger.error('guardrails.incremental.rejected reason=invalid_window_record');
      throw new GuardrailError();
    }
    if (wanted.has(record.key)) {
      valid.set(record.key, record);
    }
  }
  return valid;
}

function attachAttestations(
  planned: readonly PlannedWindow[],
  records: Map<string, GuardrailScanWindowRecord>,
  reviewed: ReadonlySet<string> = new Set(),
): PreparedWindow[] {
  return planned.map((window) => {
    if (reviewed.has(window.key)) {
      return { ...window, attestation: null };
    }
    const record = records.get(window.key);
    if (!record) {
      throw new GuardrailError();
    }
    return {
      ...window,
      attestation: {
        token: record.attestationToken,
        expires_at: Math.floor(new Date(record.attestationExpiresAt).getTime() / 1000),
      },
    };
  });
}

/**
 * Prepares a provider request's ordered context for use: plans overlapping chunks of every
 * unit, reuses this scope's unexpired records of chunks screened under the current service
 * configuration, screens every other chunk with every detector, has the service durably
 * record the preparation, and only then commits it as ready. Pending, failed, cancelled and
 * expired preparations never reach a provider: this resolves only when every chunk passed.
 * A failure keeps the records of chunks that passed, so a retry resumes after them, and a
 * concurrent request for the same context waits for its lease rather than scanning twice.
 */
export async function prepareGuardrailContext(
  units: readonly GuardrailUnit[],
  signal?: AbortSignal,
): Promise<PreparedGuardrailContext> {
  const settings = guardrailIncrementalSettings();
  const context = guardrailScope.getStore();
  if (!context || units.length === 0) {
    throw unavailable('input');
  }
  // Each admitted preparation holds its context's windows in memory: at most maxActive run at
  // once, and the rest wait briefly in order rather than failing as soon as all are busy.
  const release = await admitPreparation(settings, signal);
  activePreparations++;
  const started = performance.now();
  const { signal: deadline, dispose } = guardrailDeadline(settings.preparationDeadlineMs, signal);
  try {
    return await prepare(context, units, settings, deadline, signal, started);
  } catch (error) {
    const failure = getGuardrailError(error) ?? unavailable('input');
    logger.warn(
      `guardrails.incremental.preparation.rejected code=${failure.code} cancelled=${signal?.aborted === true} deadline_reached=${deadline.aborted && signal?.aborted !== true} elapsed_ms=${Math.round(performance.now() - started)} error_reference=${failure.guardrail.errorId}`,
    );
    throw failure;
  } finally {
    dispose();
    activePreparations--;
    release();
  }
}

async function prepare(
  context: GuardrailContext,
  units: readonly GuardrailUnit[],
  settings: GuardrailIncrementalSettings,
  deadline: AbortSignal,
  signal: AbortSignal | undefined,
  started: number,
): Promise<PreparedGuardrailContext> {
  const ledger = guardrailLedger();
  const secret = settings.ledgerSecret;
  const report = createPreparationReporter();
  const capabilities = await guardrailCapabilities(deadline);
  const fingerprint = capabilities.fingerprint;
  await Tokenizer.initEncoding('o200k_base');
  const plan = windowPlan(settings, capabilities);
  const scope = scopeKey(secret, context);
  const chain = new ManifestChain(secret, {
    scopeKey: scope,
    branch: guardrailBranch(context),
    stage: 'input',
    fingerprint,
    plan: plan.id,
  });
  const planned: PlannedWindow[] = [];
  let characters = 0;
  for (let unit = 0; unit < units.length; unit++) {
    const { text, role } = units[unit];
    chain.add(role, textDigest(text), spansDigest(units[unit].spans ?? []));
    characters += text.length;
    for (const window of await planGuardrailWindows(text, plan)) {
      const windowText = text.slice(window.start, window.end);
      // Whitespace alone carries no content or identifier to inspect.
      if (!/\S/.test(windowText)) {
        continue;
      }
      // Verified static spans exempt their text from name detection, so a chunk's record is
      // keyed by them too: the same text without that provenance is screened again.
      const spans = segmentSpans(text, window, units[unit].spans ?? []);
      planned.push({
        ...window,
        unit,
        spans,
        key: windowKey(secret, {
          scopeKey: scope,
          fingerprint,
          stage: 'input',
          role,
          digest: textDigest(windowText),
          spans: spansDigest(spans),
        }),
      });
    }
    deadline.throwIfAborted();
  }
  if (planned.length === 0) {
    throw unavailable('input');
  }
  // Identical chunks (a repeated document) are screened once.
  const unique = new Map<string, PlannedWindow>();
  for (const window of planned) {
    if (!unique.has(window.key)) {
      unique.set(window.key, window);
    }
  }
  const keys = [...unique.keys()];
  const owner = randomUUID();
  let version = 0;
  let withdrawals = 0;
  for (;;) {
    deadline.throwIfAborted();
    const now = Date.now();
    const claim = await ledger.acquireGuardrailPreparation({
      key: chain.key,
      scopeKey: scope,
      fingerprint,
      stage: 'input',
      owner,
      now: new Date(now),
      leaseExpiresAt: new Date(now + leaseTiming.leaseMs),
      expiresAt: new Date(now + settings.retentionSeconds * 1000),
      units: units.length,
      windows: unique.size,
      characters,
    });
    if (claim.outcome === 'acquired') {
      version = claim.record.version;
      break;
    }
    if (claim.outcome === 'ready') {
      if (
        !validPreparation(secret, claim.record, now) ||
        claim.record.windows !== unique.size ||
        claim.record.units !== units.length
      ) {
        logger.error('guardrails.incremental.rejected reason=invalid_preparation_record');
        throw unavailable('input');
      }
      const records = await loadWindows(settings, scope, fingerprint, keys);
      if (records.size !== unique.size) {
        // A chunk record expired or was removed while the preparation still reads as ready.
        // Withdraw exactly this ready version and prepare again; nothing missing is approved.
        if (withdrawals >= MAX_WITHDRAWALS) {
          logger.error('guardrails.incremental.rejected reason=prepared_window_missing');
          throw unavailable('input');
        }
        withdrawals++;
        logger.warn('guardrails.incremental.preparation.withdrawn reason=prepared_window_missing');
        await ledger.withdrawGuardrailPreparation({
          key: chain.key,
          version: claim.record.version,
        });
        continue;
      }
      return {
        context,
        units,
        windows: attachAttestations(planned, records),
        manifest: chain.key,
        capabilities,
        settings,
      };
    }
    // Another request is preparing this exact context: wait for it rather than scan twice.
    report({
      phase: 'preparing',
      completed: Math.min(claim.record.completedWindows, unique.size),
      total: unique.size,
    });
    await delay(leaseTiming.busyPollMs, undefined, { signal: deadline });
  }

  // The lease is renewed on a timer for as long as this worker holds it, however long a single
  // evaluation takes. A lost lease or a failed renewal aborts the work: another worker may own
  // the context now, and nothing from this one may mark it ready.
  const lease = new AbortController();
  const work = new AbortController();
  const stop = () => work.abort();
  deadline.addEventListener('abort', stop, { once: true });
  lease.signal.addEventListener('abort', stop, { once: true });
  if (deadline.aborted) {
    stop();
  }
  let completed = 0;
  let heartbeat: Promise<void> | undefined;
  const loseLease = (reason: string) => {
    if (!lease.signal.aborted) {
      logger.warn(`guardrails.incremental.rejected reason=${reason}`);
      lease.abort();
    }
  };
  const beat = () => {
    if (heartbeat || lease.signal.aborted) {
      return;
    }
    heartbeat = ledger
      .heartbeatGuardrailPreparation({
        key: chain.key,
        owner,
        version,
        leaseExpiresAt: new Date(Date.now() + leaseTiming.leaseMs),
        completedWindows: completed,
      })
      .then(
        (held) => {
          if (!held) {
            loseLease('lease_lost');
          }
        },
        () => loseLease('lease_unavailable'),
      )
      .finally(() => {
        heartbeat = undefined;
      });
  };
  const timer = setInterval(beat, leaseTiming.heartbeatMs);
  try {
    const records = await loadWindows(settings, scope, fingerprint, keys);
    const missing = [...unique.values()].filter((window) => !records.has(window.key));
    completed = unique.size - missing.length;
    let scanned = 0;
    /** Keys of chunks the service flagged and the reviewer model approved, with an audit. */
    const reviewed = new Set<string>();
    report({ phase: 'preparing', completed, total: unique.size });
    await runGuardrailSegments(
      missing.length,
      async (index, windowSignal) => {
        const window = missing[index];
        const unit = units[window.unit];
        const text = unit.text.slice(window.start, window.end);
        const verdict = await scanWindow(
          context,
          'input',
          unit.role,
          text,
          window.spans,
          settings,
          jointWindowUnits(capabilities),
          windowSignal,
        );
        if (isGuardrailReviewApproved(verdict)) {
          // Approved by the reviewer, never by the service: nothing is recorded as screened, so
          // every later request screens this chunk again (an identical hit is then answered by
          // its review receipt) and the context is never marked ready. The configuration that
          // flagged it must be the one this preparation planned for.
          if (verdict.fingerprint !== fingerprint) {
            invalidateGuardrailCapabilities();
            throw unavailable('input');
          }
          reviewed.add(window.key);
          completed++;
          scanned++;
          report({ phase: 'preparing', completed, total: unique.size });
          return;
        }
        // An allowed chunk is recorded even if the work stops now: a record is an attestation
        // of one chunk, never readiness, and a retry resumes after it.
        const attestation = attestationOf(verdict, capabilities, 'input');
        const now = Date.now();
        const attestationExpiresAt = attestation.expires_at * 1000;
        const fields = {
          key: window.key,
          scopeKey: scope,
          fingerprint,
          stage: 'input',
          role: unit.role,
          characters: text.length,
          tokens: window.tokens,
          attestationToken: attestation.token,
          attestationExpiresAt: new Date(attestationExpiresAt),
          expiresAt: new Date(
            Math.min(now + settings.retentionSeconds * 1000, attestationExpiresAt),
          ),
        };
        const record = { ...fields, mac: windowMac(secret, fields) };
        // A record that expired but is still stored is renewed; a live one is kept.
        await ledger.insertGuardrailScanWindow(record, new Date(now));
        records.set(window.key, record);
        completed++;
        scanned++;
        report({ phase: 'preparing', completed, total: unique.size });
      },
      {
        concurrency: settings.concurrency,
        deadlineMs: settings.preparationDeadlineMs,
        signal: work.signal,
      },
    );
    work.signal.throwIfAborted();
    const now = Date.now();
    let expiresAt = Infinity;
    for (const key of keys) {
      if (reviewed.has(key)) {
        continue;
      }
      const record = records.get(key);
      const recordExpiry = record ? new Date(record.expiresAt).getTime() : 0;
      if (recordExpiry <= now) {
        // A record expired while the rest was prepared: never approve unchecked material.
        throw unavailable('input');
      }
      expiresAt = Math.min(expiresAt, recordExpiry);
    }
    if (reviewed.size > 0) {
      // Readiness asserts that the service attested every chunk; this context's reviewer-approved
      // chunks have no attestation, so it is released unready, never committed. This request
      // continues to its contextual review, which checks each approved chunk in context.
      await ledger
        .releaseGuardrailPreparation({ key: chain.key, owner, version, status: 'failed' })
        .catch(() => undefined);
      logger.info(
        `guardrails.incremental.prepared units=${units.length} windows=${unique.size} scanned=${scanned} reviewed=${reviewed.size} ready=false elapsed_ms=${Math.round(performance.now() - started)}`,
      );
      return {
        context,
        units,
        windows: attachAttestations(planned, records, reviewed),
        manifest: chain.key,
        capabilities,
        settings,
      };
    }
    const preparedId = await recordGuardrailPreparation(
      context,
      {
        manifest: chain.key,
        fingerprint,
        units: units.length,
        windows: unique.size,
        scannedWindows: scanned,
        characters,
      },
      work.signal,
    );
    work.signal.throwIfAborted();
    const ready = {
      key: chain.key,
      scopeKey: scope,
      fingerprint,
      stage: 'input',
      units: units.length,
      windows: unique.size,
      characters,
      preparedId,
      expiresAt: new Date(expiresAt),
    };
    const committed = await ledger.completeGuardrailPreparation({
      key: chain.key,
      owner,
      version,
      completedWindows: completed,
      scannedWindows: scanned,
      preparedId,
      readyAt: new Date(now),
      expiresAt: ready.expiresAt,
      mac: preparationMac(secret, ready),
    });
    if (!committed) {
      logger.warn('guardrails.incremental.rejected reason=stale_preparation');
      throw unavailable('input');
    }
    logger.info(
      `guardrails.incremental.prepared units=${units.length} windows=${unique.size} scanned=${scanned} elapsed_ms=${Math.round(performance.now() - started)}`,
    );
    return {
      context,
      units,
      windows: attachAttestations(planned, records),
      manifest: chain.key,
      capabilities,
      settings,
    };
  } catch (error) {
    await ledger
      .releaseGuardrailPreparation({
        key: chain.key,
        owner,
        version,
        status: signal?.aborted ? 'cancelled' : 'failed',
      })
      .catch(() => undefined);
    throw lease.signal.aborted && !deadline.aborted ? unavailable('input') : error;
  } finally {
    clearInterval(timer);
    deadline.removeEventListener('abort', stop);
    await heartbeat;
  }
}

registerGuardrailChunkScanner(scanGuardrailChunks);
registerGuardrailTokenRouter(exceedsEvaluatorTokens);
