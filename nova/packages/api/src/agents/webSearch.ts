import type { TWebSearchMode } from 'librechat-data-provider';

const WEB_SEARCH_MODES = new Set<TWebSearchMode>(['lite', 'default', 'advanced']);

export function isWebSearchMode(value: unknown): value is TWebSearchMode {
  return typeof value === 'string' && WEB_SEARCH_MODES.has(value as TWebSearchMode);
}

export function isWebSearchEnabled(value: unknown): boolean {
  return value === true || isWebSearchMode(value);
}

export function resolveWebSearchMode(...values: unknown[]): TWebSearchMode | undefined {
  return values.find(isWebSearchMode);
}
