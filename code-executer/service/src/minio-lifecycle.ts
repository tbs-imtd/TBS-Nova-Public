import type { LifecycleConfig, LifecycleRule } from 'minio';

export const DEFAULT_OBJECT_EXPIRY_DAYS = 2;
export const OBJECT_EXPIRY_RULE_ID = 'expire-generated-objects';

type ReadLifecycleConfig = {
  Rule?: LifecycleRule | LifecycleRule[];
};

function normalizeLifecycleRules(current: ReadLifecycleConfig | null): LifecycleRule[] {
  if (current?.Rule == null) {
    return [];
  }
  return Array.isArray(current.Rule) ? current.Rule : [current.Rule];
}

export function resolveObjectExpiryDays(raw: string | undefined): number {
  if (raw == null || raw.trim() === '') {
    return DEFAULT_OBJECT_EXPIRY_DAYS;
  }

  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1) {
    return DEFAULT_OBJECT_EXPIRY_DAYS;
  }

  return days;
}

export function mergeObjectExpiryLifecycle(
  current: ReadLifecycleConfig | null,
  expiryDays: number,
): LifecycleConfig {
  const currentRules = normalizeLifecycleRules(current);
  const retainedRules = currentRules.filter((rule) => rule.ID !== OBJECT_EXPIRY_RULE_ID);
  return {
    Rule: [
      ...retainedRules,
      {
        ID: OBJECT_EXPIRY_RULE_ID,
        Status: 'Enabled',
        Filter: { Prefix: '' },
        Expiration: { Days: expiryDays },
      },
    ],
  };
}
