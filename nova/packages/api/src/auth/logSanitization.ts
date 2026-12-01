const MAX_AUTH_LOG_TEXT_LENGTH = 300;
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const SENSITIVE_ASSIGNMENT_PATTERN =
  /\b(access_token|refresh_token|id_token|token|authorization|cookie|code|state)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi;

function stripUrlQuery(value: string): string {
  return value.replace(URL_PATTERN, (match) => {
    try {
      const url = new URL(match);
      url.username = '';
      url.password = '';
      url.search = '';
      url.hash = '';
      return url.toString();
    } catch {
      return '[REDACTED_URL]';
    }
  });
}

/** Produces bounded authentication telemetry without credentials or URL query values. */
export function sanitizeAuthLogText(value: unknown): string | undefined {
  if (value == null) {
    return undefined;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      const sanitized = sanitizeAuthLogText(entry);
      if (sanitized) {
        return sanitized;
      }
    }
    return undefined;
  }

  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return undefined;
  }

  const normalized = stripUrlQuery(String(value))
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(JWT_PATTERN, '[REDACTED_JWT]')
    .replace(SENSITIVE_ASSIGNMENT_PATTERN, '$1$2[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) {
    return undefined;
  }
  return normalized.length <= MAX_AUTH_LOG_TEXT_LENGTH
    ? normalized
    : `${normalized.slice(0, MAX_AUTH_LOG_TEXT_LENGTH)}... [truncated]`;
}
