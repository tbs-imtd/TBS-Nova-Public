import { describe, expect, it } from 'bun:test';
import {
  isMinioLifecycleNotFoundError,
  isMinioObjectNotFoundError,
} from './minio-errors';

describe('isMinioObjectNotFoundError', () => {
  it.each(['NotFound', 'NoSuchKey', 'NoSuchObject'])('recognizes %s', (code) => {
    expect(isMinioObjectNotFoundError({ code })).toBe(true);
  });

  it('rejects unrelated and malformed errors', () => {
    expect(isMinioObjectNotFoundError({ code: 'AccessDenied' })).toBe(false);
    expect(isMinioObjectNotFoundError(new Error('missing'))).toBe(false);
    expect(isMinioObjectNotFoundError(null)).toBe(false);
  });
});

describe('isMinioLifecycleNotFoundError', () => {
  it('recognizes an unconfigured bucket lifecycle', () => {
    expect(isMinioLifecycleNotFoundError({ code: 'NoSuchLifecycleConfiguration' })).toBe(true);
  });

  it('rejects object-not-found and malformed errors', () => {
    expect(isMinioLifecycleNotFoundError({ code: 'NoSuchKey' })).toBe(false);
    expect(isMinioLifecycleNotFoundError(new Error('missing'))).toBe(false);
  });
});
