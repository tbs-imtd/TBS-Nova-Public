import type { NextFunction, Request, Response } from 'express';

const METERING_SCHEMA_VERSION = 1;
const USAGE_HEADER = 'X-Nova-Service-Usage';
const SAFE_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ALLOWED_OPERATIONS = new Set(['execute_code', 'read_file', 'write_file']);
/** Sandbox-runner time-limit status; see `service/src/job-timeout.ts`. */
const SANDBOX_TIMEOUT_STATUS_VALUES = new Set(['TO']);

type NovaMeteringOutcome = 'success' | 'error' | 'timeout';

interface MeteringRequest {
    eventId: string;
    operation: string;
    requestId?: string;
}

interface ExecutionResponse {
    session_id?: string;
    code?: number | null;
    status?: string | null;
    message?: string | null;
    files?: unknown[];
}

interface ExecutionRequest {
    files?: unknown[];
}

function getHeader(req: Request, name: string): string | undefined {
  const value = req.get(name);
  return value != null && SAFE_IDENTIFIER.test(value) ? value : undefined;
}

function getMeteringRequest(req: Request): MeteringRequest | null {
  if (req.get('X-Nova-Metering-Schema') !== String(METERING_SCHEMA_VERSION)) {
    return null;
  }

  const eventId = getHeader(req, 'X-Nova-Metering-Event-Id');
  const operation = getHeader(req, 'X-Nova-Metering-Operation');
  if (
    eventId == null ||
        operation == null ||
        !ALLOWED_OPERATIONS.has(operation)
  ) {
    return null;
  }

  return {
    eventId,
    operation,
    requestId: getHeader(req, 'X-Nova-Request-Id'),
  };
}

function isExecutionResponse(value: unknown): value is ExecutionResponse {
  return typeof value === 'object' && value != null && !Array.isArray(value);
}

function getOutcome(
  statusCode: number,
  result: ExecutionResponse,
): NovaMeteringOutcome {
  const statusText = `${result.status ?? ''} ${result.message ?? ''}`;
  if (
    statusCode === 408 ||
        statusCode === 504 ||
        result.code === 124 ||
        /* `'TO'` is the sandbox runner's own time-limit status, reused by the
         * worker deadline and the queue wait. It carries a non-zero exit code
         * (137, not 124) and a message the loose text probe doesn't always
         * match, so classify on the protocol status directly. */
        SANDBOX_TIMEOUT_STATUS_VALUES.has((result.status ?? '').trim().toUpperCase()) ||
        /timed?\s*out|timeout|time limit exceeded/i.test(statusText)
  ) {
    return 'timeout';
  }
  if (statusCode >= 400 || (result.code != null && result.code !== 0)) {
    return 'error';
  }
  return 'success';
}

function getInputFileCount(req: Request): number {
  const body = req.body as ExecutionRequest | undefined;
  return Array.isArray(body?.files) ? body.files.length : 0;
}

export function buildNovaServiceUsage(
  req: Request,
  statusCode: number,
  body: unknown,
  startedAt: number,
): string | null {
  const metering = getMeteringRequest(req);
  if (metering == null || !isExecutionResponse(body)) {
    return null;
  }

  const serviceRequestId =
        typeof body.session_id === 'string' &&
        SAFE_IDENTIFIER.test(body.session_id)
          ? body.session_id
          : undefined;

  return JSON.stringify({
    schemaVersion: METERING_SCHEMA_VERSION,
    eventId: metering.eventId,
    requestId: metering.requestId,
    serviceRequestId,
    service: 'code_interpreter',
    operation: metering.operation,
    occurredAt: new Date().toISOString(),
    durationMs: Math.max(0, Date.now() - startedAt),
    outcome: getOutcome(statusCode, body),
    coverage: 'measured',
    usage: {
      requests: 1,
      inputFiles: getInputFileCount(req),
      outputFiles: Array.isArray(body.files) ? body.files.length : 0,
    },
    source: {
      component: 'codeapi_gateway',
      adapterVersion: METERING_SCHEMA_VERSION,
    },
  });
}

export function novaMeteringMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const startedAt = Date.now();
  const originalJson = res.json;

  res.json = function novaMeteringJson(body): Response {
    const usage = buildNovaServiceUsage(
      req,
      res.statusCode,
      body,
      startedAt,
    );
    if (usage != null && !res.headersSent) {
      res.setHeader(USAGE_HEADER, usage);
    }
    return originalJson.call(this, body);
  };

  next();
}
