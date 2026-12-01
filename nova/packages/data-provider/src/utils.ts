export const envVarRegex = /^\${(.+)}$/;

/**
 * Infrastructure env vars that must never be resolved via placeholder expansion.
 * These are internal secrets whose exposure would compromise the system —
 * they have no legitimate reason to appear in outbound headers, MCP env/args, or OAuth config.
 *
 * Intentionally excludes API keys (operators reference them in config) and
 * OAuth/session secrets (referenced in MCP OAuth config via processMCPEnv).
 */
const SENSITIVE_ENV_VARS = new Set([
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'CREDS_KEY',
  'CREDS_IV',
  'MEILI_MASTER_KEY',
  'MONGO_URI',
  'REDIS_URI',
  'REDIS_PASSWORD',
  'GUARDRAILS_SERVICE_TOKEN',
  'GUARDRAILS_ATTESTATION_SECRET',
  'GUARDRAILS_LEDGER_SECRET',
  'GUARDRAILS_MONGO_URI',
]);

/** Returns true when `varName` refers to an infrastructure secret that must not leak. */
export function isSensitiveEnvVar(varName: string): boolean {
  return SENSITIVE_ENV_VARS.has(varName);
}

/** Extracts the environment variable name from a template literal string */
export function extractVariableName(value: string): string | null {
  if (!value) {
    return null;
  }

  const match = value.trim().match(envVarRegex);
  return match ? match[1] : null;
}

/** Detects nonempty ${...} references without retrying every unclosed opening delimiter. */
export function hasEnvVariable(value: string): boolean {
  let start = value.indexOf('${');
  while (start !== -1) {
    const end = value.indexOf('}', start + 2);
    if (end === -1) {
      return false;
    }
    if (end > start + 2) {
      return true;
    }
    start = value.indexOf('${', end + 1);
  }
  return false;
}

/** Extracts the value of an environment variable from a string. */
export function extractEnvVariable(value: string) {
  if (!value) {
    return value;
  }

  const trimmed = value.trim();

  const singleMatch = trimmed.match(envVarRegex);
  if (singleMatch) {
    const varName = singleMatch[1];
    if (isSensitiveEnvVar(varName)) {
      return trimmed;
    }
    return process.env[varName] || trimmed;
  }

  const parts: string[] = [];
  let cursor = 0;
  let start = trimmed.indexOf('${');
  while (start !== -1) {
    const end = trimmed.indexOf('}', start + 2);
    if (end === -1) {
      break;
    }
    if (end > start + 2) {
      const name = trimmed.slice(start + 2, end);
      const reference = trimmed.slice(start, end + 1);
      parts.push(
        trimmed.slice(cursor, start),
        isSensitiveEnvVar(name) ? reference : process.env[name] || reference,
      );
      cursor = end + 1;
    }
    start = trimmed.indexOf('${', end + 1);
  }
  parts.push(trimmed.slice(cursor));
  return parts.join('');
}

/**
 * Normalize the endpoint name to system-expected value.
 * @param name
 */
export function normalizeEndpointName(name = ''): string {
  return name.toLowerCase() === 'ollama' ? 'ollama' : name;
}
