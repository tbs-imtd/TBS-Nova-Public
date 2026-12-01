import { describe, expect, it } from 'bun:test';
import type { LifecycleRule } from 'minio';
import {
  DEFAULT_OBJECT_EXPIRY_DAYS,
  OBJECT_EXPIRY_RULE_ID,
  mergeObjectExpiryLifecycle,
  resolveObjectExpiryDays,
} from './minio-lifecycle';

describe('resolveObjectExpiryDays', () => {
  it('defaults to two days when unset or invalid', () => {
    expect(resolveObjectExpiryDays(undefined)).toBe(DEFAULT_OBJECT_EXPIRY_DAYS);
    expect(resolveObjectExpiryDays('')).toBe(DEFAULT_OBJECT_EXPIRY_DAYS);
    expect(resolveObjectExpiryDays('0')).toBe(DEFAULT_OBJECT_EXPIRY_DAYS);
    expect(resolveObjectExpiryDays('1.5')).toBe(DEFAULT_OBJECT_EXPIRY_DAYS);
    expect(resolveObjectExpiryDays('2days')).toBe(DEFAULT_OBJECT_EXPIRY_DAYS);
  });

  it('accepts positive integer overrides', () => {
    expect(resolveObjectExpiryDays('7')).toBe(7);
  });
});

describe('mergeObjectExpiryLifecycle', () => {
  const retainedRule: LifecycleRule = {
    ID: 'abort-incomplete-uploads',
    Status: 'Enabled',
    Filter: { Prefix: '' },
    AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 },
  };

  it('adds the managed expiry rule without replacing unrelated rules', () => {
    const merged = mergeObjectExpiryLifecycle({ Rule: [retainedRule] }, 3);

    expect(merged.Rule).toEqual([
      retainedRule,
      expect.objectContaining({
        ID: OBJECT_EXPIRY_RULE_ID,
        Expiration: { Days: 3 },
      }),
    ]);
  });

  it('replaces its own rule idempotently', () => {
    const previousRule: LifecycleRule = {
      ID: OBJECT_EXPIRY_RULE_ID,
      Status: 'Enabled',
      Filter: { Prefix: '' },
      Expiration: { Days: 14 },
    };

    const merged = mergeObjectExpiryLifecycle({ Rule: [retainedRule, previousRule] }, 2);

    expect(merged.Rule).toHaveLength(2);
    expect(merged.Rule[0]).toEqual(retainedRule);
    expect(merged.Rule[1]?.Expiration?.Days).toBe(2);
  });

  it('normalizes the singleton rule shape returned by the MinIO XML parser', () => {
    const merged = mergeObjectExpiryLifecycle({ Rule: retainedRule }, 2);

    expect(merged.Rule).toHaveLength(2);
    expect(merged.Rule[0]).toEqual(retainedRule);
  });
});
