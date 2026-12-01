const OBJECT_NOT_FOUND_CODES = new Set(['NotFound', 'NoSuchKey', 'NoSuchObject']);
const LIFECYCLE_NOT_FOUND_CODES = new Set(['NoSuchLifecycleConfiguration']);

function hasMinioErrorCode(error: unknown, codes: Set<string>): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  const code = error.code;
  return typeof code === 'string' && codes.has(code);
}

export function isMinioObjectNotFoundError(error: unknown): boolean {
  return hasMinioErrorCode(error, OBJECT_NOT_FOUND_CODES);
}

export function isMinioLifecycleNotFoundError(error: unknown): boolean {
  return hasMinioErrorCode(error, LIFECYCLE_NOT_FOUND_CODES);
}
