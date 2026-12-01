const REDACTED_VALUE = '[REDACTED]';
const SENSITIVE_PARAM_NAMES = new Set([
  'access_token',
  'authorization',
  'client_secret',
  'code',
  'cookie',
  'id_token',
  'id_token_hint',
  'openid_access_token',
  'openid_id_token',
  'refresh_token',
  'refreshtoken',
  'set-cookie',
  'token',
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-.]/g, '_');
}

function isSensitiveKey(key: string): boolean {
  const normalizedKey = normalizeKey(key);
  return (
    SENSITIVE_PARAM_NAMES.has(normalizedKey) ||
    normalizedKey.includes('authorization') ||
    normalizedKey.includes('cookie') ||
    normalizedKey.includes('secret') ||
    normalizedKey.includes('password') ||
    normalizedKey.includes('id_token') ||
    normalizedKey.includes('access_token') ||
    normalizedKey.includes('refresh_token') ||
    normalizedKey.includes('refreshtoken') ||
    normalizedKey.includes('accesstoken') ||
    normalizedKey.includes('idtoken')
  );
}

function maskSensitiveValue(value: unknown): string {
  return typeof value === 'string' && value.length > 0 ? REDACTED_VALUE : '***MASKED***';
}

/**
 * Helper function to safely log sensitive data when debug mode is enabled
 * @param obj - Object to stringify
 * @param maxLength - Maximum length of the stringified output
 * @returns Stringified object with sensitive data masked
 */
export function safeStringify(obj: unknown, maxLength = 1000): string {
  try {
    const normalizedObject =
      obj instanceof URLSearchParams ? Object.fromEntries(obj.entries()) : obj;

    const str = JSON.stringify(normalizedObject, (key, value) => {
      // Mask sensitive values
      if (key && isSensitiveKey(key)) {
        return maskSensitiveValue(value);
      }
      return value;
    });

    if (str && str.length > maxLength) {
      return `${str.substring(0, maxLength)}... (truncated)`;
    }
    return str;
  } catch (error) {
    return `[Error stringifying object: ${(error as Error).message}]`;
  }
}

export function sanitizeUrlForLogging(url: string): string {
  try {
    const parsedUrl = new URL(url);

    for (const [key] of parsedUrl.searchParams.entries()) {
      if (isSensitiveKey(key)) {
        parsedUrl.searchParams.set(key, REDACTED_VALUE);
      }
    }

    return parsedUrl.toString();
  } catch {
    return url;
  }
}

/**
 * Helper to log headers without revealing sensitive information
 * @param headers - Headers object to log
 * @returns Stringified headers with sensitive data masked
 */
export function logHeaders(headers: Headers | undefined | null): string {
  const headerObj: Record<string, string> = {};
  if (!headers || typeof headers.entries !== 'function') {
    return 'No headers available';
  }
  for (const [key, value] of headers.entries()) {
    if (isSensitiveKey(key)) {
      headerObj[key] = REDACTED_VALUE;
    } else {
      headerObj[key] = value;
    }
  }
  return safeStringify(headerObj);
}
