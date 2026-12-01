const LOG_LEVELS = [
  'error',
  'warn',
  'info',
  'http',
  'verbose',
  'debug',
  'activity',
  'silly',
] as const;

export type ConsoleLogLevel = (typeof LOG_LEVELS)[number];

const LOG_LEVEL_SET: ReadonlySet<string> = new Set(LOG_LEVELS);

function isConsoleLogLevel(value: string): value is ConsoleLogLevel {
  return LOG_LEVEL_SET.has(value);
}

export function resolveConsoleLogLevel(
  logLevel: string | undefined,
  debugConsole: boolean,
): ConsoleLogLevel {
  if (debugConsole) {
    return 'debug';
  }

  const normalized = logLevel?.trim().toLowerCase() ?? '';
  if (isConsoleLogLevel(normalized)) {
    return normalized;
  }

  return 'info';
}
