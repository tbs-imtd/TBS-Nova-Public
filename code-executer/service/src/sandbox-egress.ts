import { buildExecutionManifestClaims, maybeBuildExecutionManifestClaims } from './execution-manifest-claims';
import { env } from './config';
import { createGatewayPtcCallbackToken } from './egress-gateway-client';
import {
  egressGrantFromExecutionClaims,
  sealedEgressGrantHeaderByteLength,
} from './egress-grant';
import type { ExecutionManifestClaims } from './execution-manifest';
import type * as t from './types';
import { programmaticTransferReserveMs } from '../../packages/code/src/protocol';

export type SandboxJobSecurity = {
  payload: t.PayloadBody;
  executionManifestClaims?: ExecutionManifestClaims;
  egressGrantClaims?: ExecutionManifestClaims;
  egressGrantToken?: string;
};

type BuildArgs = Parameters<typeof buildExecutionManifestClaims>[0];

const MISSING_EGRESS_GATEWAY_ERROR =
  'EGRESS_GATEWAY_URL is required when hardened sandbox mode or egress grant secret is configured';
const ESTIMATED_GRANT_ID = 'x'.repeat(21);

/** Keeps 16 KiB free beneath the private gateway's 128 KiB total header ceiling. */
export const EGRESS_GRANT_HEADER_MAX_BYTES = 114688;
export const EGRESS_GRANT_HEADER_TOO_LARGE = 'code_file_manifest_too_large';

export class EgressGrantHeaderTooLargeError extends Error {
  readonly fileCount: number;
  readonly maxHeaderBytes = EGRESS_GRANT_HEADER_MAX_BYTES;

  constructor(fileCount: number) {
    super(EGRESS_GRANT_HEADER_TOO_LARGE);
    this.name = 'EgressGrantHeaderTooLargeError';
    this.fileCount = fileCount;
  }
}

export function egressGrantHeaderFailure(error: unknown): {
  status: 422;
  body: { error: string; fileCount: number; maxHeaderBytes: number };
} | null {
  if (!(error instanceof EgressGrantHeaderTooLargeError)) return null;
  return {
    status: 422,
    body: {
      error: EGRESS_GRANT_HEADER_TOO_LARGE,
      fileCount: error.fileCount,
      maxHeaderBytes: error.maxHeaderBytes,
    },
  };
}

export function prepareSandboxJobSecurity(args: BuildArgs): SandboxJobSecurity {
  const egressGatewayUrl = env.EGRESS_GATEWAY_URL.trim();
  const egressGrantMode = env.HARDENED_SANDBOX_MODE || env.EGRESS_GRANT_SECRET.trim() !== '';

  if (!egressGrantMode) {
    return {
      payload: args.payload,
      executionManifestClaims: maybeBuildExecutionManifestClaims(args),
    };
  }

  if (egressGatewayUrl === '') {
    throw new Error(MISSING_EGRESS_GATEWAY_ERROR);
  }

  const rawClaims = buildExecutionManifestClaims(args);
  const grantBytes = sealedEgressGrantHeaderByteLength(
    egressGrantFromExecutionClaims(rawClaims, ESTIMATED_GRANT_ID),
  );
  if (grantBytes > EGRESS_GRANT_HEADER_MAX_BYTES) {
    throw new EgressGrantHeaderTooLargeError(rawClaims.input_files.length);
  }

  return {
    payload: args.payload,
    egressGrantClaims: rawClaims,
  };
}

export function refreshEgressGrantClaims(
  claims: ExecutionManifestClaims,
  nowSeconds: number,
  ttlSeconds = env.EGRESS_GRANT_TTL_SECONDS,
): ExecutionManifestClaims {
  return {
    ...claims,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
}

export function normalizeEgressGatewayUrl(rawUrl: string): string {
  const url = rawUrl.trim().replace(/\/+$/, '');
  if (!url) {
    throw new Error('EGRESS_GATEWAY_URL is required for sandbox-originated PTC callbacks');
  }
  return url;
}

export function timeoutMsToGrantSeconds(timeoutMs: number): number {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return 1;
  return Math.max(1, Math.ceil(timeoutMs / 1000));
}

const DEFAULT_PROGRAMMATIC_TIMEOUT_MS = 300000;
const SELECTED_WORKSPACE_REPLAY_PASSES = 2;
const SELECTED_WORKSPACE_SETTLEMENT_RESERVE_MS = 5_000;
const SELECTED_WORKSPACE_MAX_QUEUE_RESERVE_MS = 30_000;

export function normalizeProgrammaticTimeoutMs(
  rawTimeout: unknown,
  maxTimeoutMs = env.JOB_TIMEOUT,
  defaultTimeoutMs = DEFAULT_PROGRAMMATIC_TIMEOUT_MS,
): number {
  const maxTimeout = Math.max(1, Math.floor(maxTimeoutMs));
  const defaultTimeout = Math.min(Math.max(1, Math.floor(defaultTimeoutMs)), maxTimeout);
  if (rawTimeout === undefined || rawTimeout === null) return defaultTimeout;
  if (typeof rawTimeout !== 'number' || !Number.isFinite(rawTimeout) || rawTimeout <= 0) {
    throw new Error('timeout must be a positive number of milliseconds');
  }
  return Math.min(Math.ceil(rawTimeout), maxTimeout);
}

/**
 * Selected-workspace Bash replay may run one read-only probe and one commit
 * pass in its final iteration. Bound each pass so both plus settlement reserve
 * fit inside the worker-owned JOB_TIMEOUT instead of advertising a duration
 * the assignment cannot complete.
 */
export function normalizeSelectedWorkspaceProgrammaticTimeoutMs(
  rawTimeout: unknown,
  jobTimeoutMs = env.JOB_TIMEOUT,
): number {
  const totalBudget = Math.max(1, Math.floor(jobTimeoutMs));
  const queueReserve = Math.min(
    SELECTED_WORKSPACE_MAX_QUEUE_RESERVE_MS,
    Math.floor(totalBudget / 5),
  );
  const executionBudget = Math.max(
    1,
    totalBudget - queueReserve - SELECTED_WORKSPACE_SETTLEMENT_RESERVE_MS - programmaticTransferReserveMs(totalBudget),
  );
  return normalizeProgrammaticTimeoutMs(
    rawTimeout,
    Math.max(1, Math.floor(executionBudget / SELECTED_WORKSPACE_REPLAY_PASSES)),
  );
}

export async function sealPtcCallbackTokenForGateway(args: {
  executionId: string;
  sessionId: string;
  callbackToken: string;
  timeoutSeconds: number;
  allowedToolNames: string[];
}): Promise<string> {
  return createGatewayPtcCallbackToken({
    executionId: args.executionId,
    sessionId: args.sessionId,
    callbackToken: args.callbackToken,
    timeoutSeconds: args.timeoutSeconds,
    allowedToolNames: args.allowedToolNames,
  });
}
