import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import type { GuardrailErrorDetails } from 'librechat-data-provider';
import type { GuardrailContext } from '../client';
import { guardrailWireContext, guardrailSettings } from '../client';
import {
  registerGuardrailJailbreakPolicySupport,
  assertGuardrailJailbreakPolicySupported,
} from '../jailbreakPolicy';
import { readGuardrailBody } from '../body';
import { GuardrailError } from '../errors';

const fingerprintSchema = z.string().regex(/^[0-9a-f]{32}$/);

/** Content-free identity of one classification's evaluator; never an endpoint or deployment. */
const evaluatorIdentitySchema = z.object({
  model: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,63}$/),
  safety_provider: z.literal('azure'),
  model_version: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Null only for an evaluator without reasoning, such as the Content Safety candidate. */
  reasoning_effort: z.enum(['none', 'minimal', 'low', 'medium', 'high']).nullable(),
});

/**
 * The service's own description of its configuration. Nothing here is a caller-declared
 * capability: Nova plans chunks and reviews against these bounds, and the service still
 * enforces its own on every call. The fingerprint and bounds are shared by both
 * classifications' evaluators: one aggregate fingerprint changes when either profile changes,
 * and the bounds are the smaller of the two, so a plan is valid whichever profile decides.
 */
const capabilitiesSchema = z.object({
  fingerprint: fingerprintSchema,
  policy_version: z.string().min(1).max(64),
  safety_provider: z.enum(['local', 'azure']),
  /**
   * Required, so a service that predates per-classification evaluators fails closed here
   * rather than deciding both classifications with one evaluator unnoticed.
   */
  profiles: z.object({
    unclassified: evaluatorIdentitySchema,
    protected_b: evaluatorIdentitySchema,
  }),
  max_text_characters: z.number().int().min(1_000).max(4_000_000),
  max_input_tokens: z.number().int().min(1_000).max(2_000_000).nullable(),
  incremental: z.boolean(),
  document_instruction_spans: z.boolean().optional(),
  document_spans: z.boolean().optional(),
  max_document_spans: z.number().int().positive().optional(),
  /** Absent from services that predate block origins; they refuse `origin_spans`. */
  origin_spans: z.boolean().optional(),
  max_origin_spans: z.number().int().positive().optional(),
  max_origin_refs: z.number().int().positive().optional(),
  /** Absent from services that predate the jailbreak policy; Nova then refuses `strict`. */
  jailbreak_policy: z.boolean().optional(),
  attestation_ttl_seconds: z
    .number()
    .int()
    .min(300)
    .max(30 * 86_400),
  max_review_segments: z.number().int().min(1).max(256),
  /**
   * The longest whole evaluation, in UTF-16 code units, that every detector judges together
   * (the service's single Content Safety window, or Foundry's whole text). Absent from older
   * services, which are then held to the Content Safety window (`review.ts`).
   */
  joint_window_units: z.number().int().min(1).max(4_000_000).optional(),
});

export type GuardrailCapabilities = z.infer<typeof capabilitiesSchema>;

/**
 * Azure AI Content Safety classifies text in windows of at most this many UTF-16 code units,
 * and never across a structural input part (`services/guardrails/nova_guardrails/
 * content_safety.py`: `WINDOW_UNITS`, `inspection_units`). Only text in one window is judged
 * jointly by text analysis and Prompt Shields. The service publishes the bound of its selected
 * evaluator (`joint_window_units`); this conservative value applies when it does not.
 */
export const CONTENT_SAFETY_JOINT_WINDOW_UNITS = 9_000;

/** The evidence, in UTF-16 code units, the service's detectors judge together in one call. */
export function jointWindowUnits(
  capabilities: Pick<GuardrailCapabilities, 'joint_window_units' | 'max_text_characters'>,
): number {
  return Math.min(
    capabilities.joint_window_units ?? CONTENT_SAFETY_JOINT_WINDOW_UNITS,
    capabilities.max_text_characters,
  );
}

/** Re-read at least this often, so configuration changes invalidate records promptly. */
const CAPABILITIES_TTL_MS = 60_000;
let cached: { value: GuardrailCapabilities; expiresAt: number } | undefined;

/** Called whenever a verdict names another configuration than the cached one. */
export function invalidateGuardrailCapabilities(): void {
  cached = undefined;
}

async function serviceRequest<T>(
  path: '/v1/capabilities' | '/v1/prepared',
  init: { method: 'GET' | 'POST'; body?: string },
  validate: (body: unknown) => T,
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) {
    controller.abort();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  let httpStatus: number | undefined;
  let failureReason: NonNullable<GuardrailErrorDetails['failureReason']> = 'invalid_configuration';
  const started = performance.now();
  try {
    const settings = guardrailSettings();
    timer = setTimeout(() => {
      timedOut = true;
      abort();
    }, settings.timeout);
    failureReason = 'network_error';
    const response = await fetch(`${settings.url}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${settings.token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body,
      redirect: 'error',
      signal: controller.signal,
    });
    httpStatus = response.status;
    if (!response.ok) {
      failureReason = 'http_error';
      if (path === '/v1/prepared' && response.status === 503) {
        // This endpoint acknowledges a durable audit write; accept only its fixed error code.
        failureReason = 'service_error';
        const body: unknown = JSON.parse(
          (await readGuardrailBody(response.body, 8192)).toString('utf8'),
        );
        if (z.object({ error: z.literal('audit_unavailable') }).safeParse(body).success) {
          failureReason = 'audit_unavailable';
        }
      } else {
        await response.body?.cancel();
      }
      throw new GuardrailError();
    }
    failureReason = 'invalid_response';
    // Schema and receipt binding failures need the same safe diagnostics as unreadable JSON.
    return validate(JSON.parse((await readGuardrailBody(response.body, 8192)).toString('utf8')));
  } catch {
    // Transport and parse errors can echo request details; keep only a fixed failure.
    if (signal?.aborted) {
      failureReason = 'cancelled';
    } else if (timedOut) {
      failureReason = 'timeout';
    }
    const failure = new GuardrailError();
    failure.guardrail.failureReason = failureReason;
    failure.guardrail.evaluationMs = Math.round(performance.now() - started);
    if (httpStatus !== undefined) {
      failure.guardrail.httpStatus = httpStatus;
    }
    logger.warn(
      `guardrails.incremental.request_unavailable path=${path} reason=${failureReason} http_status=${httpStatus ?? 'none'} elapsed_ms=${failure.guardrail.evaluationMs} error_reference=${failure.guardrail.errorId}`,
    );
    throw failure;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** The current service configuration; incremental screening requires it to be enabled. */
export async function serviceCapabilities(signal?: AbortSignal): Promise<GuardrailCapabilities> {
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const capabilities = await serviceRequest(
    '/v1/capabilities',
    { method: 'GET' },
    (body) => capabilitiesSchema.parse(body),
    signal,
  );
  cached = { value: capabilities, expiresAt: Date.now() + CAPABILITIES_TTL_MS };
  return capabilities;
}

registerGuardrailJailbreakPolicySupport(
  async (signal) => (await serviceCapabilities(signal)).jailbreak_policy === true,
);

export async function guardrailCapabilities(signal?: AbortSignal): Promise<GuardrailCapabilities> {
  const capabilities = await serviceCapabilities(signal);
  if (!capabilities.incremental) {
    logger.error('guardrails.incremental.rejected reason=service_incremental_disabled');
    throw new GuardrailError();
  }
  return capabilities;
}

const receiptSchema = z.object({
  prepared_id: z.string().uuid(),
  fingerprint: fingerprintSchema,
});

export type GuardrailPreparedSummary = {
  manifest: string;
  fingerprint: string;
  units: number;
  windows: number;
  scannedWindows: number;
  characters: number;
};

/**
 * Has the service durably record a completed preparation; returns the record's identifier.
 * Readiness is committed only after this succeeds.
 */
export async function recordGuardrailPreparation(
  context: GuardrailContext,
  summary: GuardrailPreparedSummary,
  signal?: AbortSignal,
): Promise<string> {
  if (context.jailbreak_policy === 'strict') {
    await assertGuardrailJailbreakPolicySupported(context.jailbreak_policy, signal);
  }
  return serviceRequest(
    '/v1/prepared',
    {
      method: 'POST',
      body: JSON.stringify({
        context: guardrailWireContext(context),
        stage: 'input',
        manifest: summary.manifest,
        fingerprint: summary.fingerprint,
        units: summary.units,
        windows: summary.windows,
        scanned_windows: summary.scannedWindows,
        characters: summary.characters,
      }),
    },
    (body) => {
      const receipt = receiptSchema.safeParse(body);
      if (!receipt.success || receipt.data.fingerprint !== summary.fingerprint) {
        invalidateGuardrailCapabilities();
        throw new GuardrailError();
      }
      return receipt.data.prepared_id;
    },
    signal,
  );
}
