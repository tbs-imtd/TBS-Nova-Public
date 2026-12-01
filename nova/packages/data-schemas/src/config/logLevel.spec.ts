import { resolveConsoleLogLevel } from './logLevel';

describe('resolveConsoleLogLevel', () => {
  it('defaults to info when LOG_LEVEL is unset', () => {
    expect(resolveConsoleLogLevel(undefined, false)).toBe('info');
  });

  it('defaults to info for empty or invalid values', () => {
    expect(resolveConsoleLogLevel('', false)).toBe('info');
    expect(resolveConsoleLogLevel('   ', false)).toBe('info');
    expect(resolveConsoleLogLevel('trace', false)).toBe('info');
  });

  it('accepts configured winston levels case-insensitively', () => {
    expect(resolveConsoleLogLevel('warn', false)).toBe('warn');
    expect(resolveConsoleLogLevel('WARN', false)).toBe('warn');
    expect(resolveConsoleLogLevel(' error ', false)).toBe('error');
    expect(resolveConsoleLogLevel('debug', false)).toBe('debug');
  });

  it('lets DEBUG_CONSOLE override LOG_LEVEL to debug', () => {
    expect(resolveConsoleLogLevel('warn', true)).toBe('debug');
    expect(resolveConsoleLogLevel(undefined, true)).toBe('debug');
  });
});
