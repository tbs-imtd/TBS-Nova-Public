import { GuardrailError } from './errors';

type BodyFailure = 'body_missing' | 'body_limit' | 'stream_read_failed';

export class GuardrailBodyError extends GuardrailError {
  constructor(
    readonly bodyFailure: BodyFailure,
    code: GuardrailError['code'] = 'guardrail_unavailable',
  ) {
    super(code);
  }
}

/** Enforce byte limits while reading, before allocating an unbounded response. */
export async function readGuardrailBody(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
  invalidCode: GuardrailError['code'] = 'guardrail_unavailable',
): Promise<Buffer> {
  if (!body) {
    throw new GuardrailBodyError('body_missing', invalidCode);
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        return Buffer.concat(chunks);
      }
      size += value.byteLength;
      if (size > limit) {
        throw new GuardrailBodyError('body_limit', invalidCode);
      }
      chunks.push(value);
    }
  } catch (error) {
    // Not awaited: cancelling one branch of a cloned (teed) body settles only once the other
    // branch is also cancelled, which never happens for an unsent request.
    reader.cancel().catch(() => undefined);
    throw error instanceof GuardrailError ? error : new GuardrailBodyError('stream_read_failed');
  } finally {
    reader.releaseLock();
  }
}
