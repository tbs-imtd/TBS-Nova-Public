import {
  MAX_FINOPS_LIMIT_PRESSURE_ATTENTION,
  finOpsLimitPressureRequestSchema,
  finOpsLimitPressureResponseSchema,
  finOpsLimitPressureRosterRequestSchema,
  finOpsLimitPressureRosterResponseSchema,
  finOpsPolicyPublishedSchema,
} from 'librechat-data-provider';
import { logger, runAsSystem } from '@librechat/data-schemas';

import type {
  FinOpsLimitPressureAttentionEntry,
  FinOpsLimitPressureBands,
  FinOpsLimitPressureResponse,
  FinOpsLimitPressureRosterRequest,
  FinOpsLimitPressureRosterResponse,
  FinOpsLimitPressureTierSummary,
  FinOpsLimitPressureRosterUser,
  FinOpsPolicyPublished,
} from 'librechat-data-provider';
import type { IFinOpsPolicy, IMonthlyUsage, IUser } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { FilterQuery, Model, Types } from 'mongoose';
import type { ServerRequest } from '~/types/http';

const DEFAULT_SNAPSHOT_TTL_MS = 30_000;
const DEFAULT_SNAPSHOT_USER_LIMIT = 10_000;
const FALLBACK_BATCH_SIZE = 500;
const DATABASE_MAX_TIME_MS = 6_000;
const ATTENTION_THRESHOLD_PERCENT = 80;

type UserAccountType = NonNullable<IUser['accountType']>;
type UserSummary = Pick<IUser, '_id' | 'name' | 'username' | 'email' | 'accountType'>;

interface MonthlyUsageAggregate {
  _id: Types.ObjectId;
  usageCredits: number;
  customQuotaCredits: number | null;
}

interface MonthlyUsageSnapshotAggregate {
  organization: { usageCredits: number }[];
  users: MonthlyUsageAggregate[];
}

interface FinOpsLimitPressureDependencies {
  FinOpsPolicy: Model<IFinOpsPolicy>;
  MonthlyUsage: Model<IMonthlyUsage>;
  User: Model<IUser>;
  creditsPerCad: number;
  legacyPlusQuotaCredits: number;
  legacyProQuotaCredits: number;
  getMonth: () => string;
  attentionLimit?: number;
  snapshotTtlMs?: number;
  snapshotUserLimit?: number;
  now?: () => Date;
}

interface UserEnvelope {
  accountType: UserAccountType;
  envelopeScope: FinOpsLimitPressureAttentionEntry['envelopeScope'];
  budgetCredits: number | null;
}

interface RosterCursor {
  utilizationSort: number;
  usageCredits: number;
  userId: string;
}

interface LimitPressureContext {
  generatedAt: Date;
  month: string;
  publishedPolicy: FinOpsPolicyPublished | null;
  organizationUsageCredits: number;
  overrideBudgets: ReadonlyMap<string, number>;
}

interface LimitPressureSnapshot {
  context: LimitPressureContext;
  entries: readonly FinOpsLimitPressureRosterUser[];
  bands: FinOpsLimitPressureBands;
  tiers: readonly FinOpsLimitPressureTierSummary[];
  attention: readonly FinOpsLimitPressureAttentionEntry[];
}

type LimitPressureSnapshotLoad =
  | { kind: 'snapshot'; snapshot: LimitPressureSnapshot }
  | { kind: 'bounded_scan'; context: LimitPressureContext };

const normalizeDate = (value: Date): string => value.toISOString();

const normalizePublishedPolicy = (document: IFinOpsPolicy): FinOpsPolicyPublished => ({
  schemaVersion: document.schemaVersion,
  scope: document.scope,
  version: document.version,
  status: 'published',
  changeSummary: document.changeSummary,
  settings: document.settings,
  createdBy: document.createdBy,
  createdAt: normalizeDate(document.createdAt),
  updatedBy: document.updatedBy,
  updatedAt: normalizeDate(document.updatedAt),
  publishedBy: document.publishedBy!,
  publishedAt: normalizeDate(document.publishedAt!),
});

const loadPublishedPolicy = async (
  FinOpsPolicy: Model<IFinOpsPolicy>,
): Promise<FinOpsPolicyPublished | null> => {
  const document = await FinOpsPolicy.findOne({
    'scope.kind': 'global',
    'scope.key': 'global',
    status: 'published',
  })
    .select({
      _id: 0,
      schemaVersion: 1,
      scope: 1,
      version: 1,
      status: 1,
      changeSummary: 1,
      settings: 1,
      createdBy: 1,
      createdAt: 1,
      updatedBy: 1,
      updatedAt: 1,
      publishedBy: 1,
      publishedAt: 1,
    })
    .maxTimeMS(DATABASE_MAX_TIME_MS)
    .lean<IFinOpsPolicy | null>();

  if (!document) {
    return null;
  }

  return finOpsPolicyPublishedSchema.parse(normalizePublishedPolicy(document));
};

const normalizeBoundedInteger = (value: number | undefined, fallback: number, maximum: number) =>
  Math.min(Math.max(Math.trunc(value ?? fallback), 1), maximum);

const normalizeAccountType = (accountType: IUser['accountType']): UserAccountType => {
  if (
    accountType === 'Pro' ||
    accountType === 'Trial' ||
    accountType === 'Preview' ||
    accountType === 'custom'
  ) {
    return accountType;
  }
  return 'Plus';
};

const normalizeCredits = (value: number | null | undefined): number | null => {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, value);
};

const cadToCredits = (value: number | null, creditsPerCad: number): number | null =>
  value == null ? null : Math.round(value * creditsPerCad);

const getUtilizationPercent = (usageCredits: number, budgetCredits: number | null) => {
  if (budgetCredits == null) {
    return null;
  }
  if (budgetCredits === 0) {
    return 100;
  }
  return (usageCredits / budgetCredits) * 100;
};

const getRosterStatus = (
  utilizationPercent: number | null,
): FinOpsLimitPressureRosterUser['status'] => {
  if (utilizationPercent == null) {
    return 'unlimited';
  }
  if (utilizationPercent >= 100) {
    return 'breached';
  }
  if (utilizationPercent >= ATTENTION_THRESHOLD_PERCENT) {
    return 'near_limit';
  }
  return 'healthy';
};

const toRosterUser = (
  user: UserSummary,
  envelope: UserEnvelope,
  usageCredits: number,
): FinOpsLimitPressureRosterUser => {
  const userId = user._id.toString();
  const utilizationPercent = getUtilizationPercent(usageCredits, envelope.budgetCredits);
  return {
    userId,
    name: getDisplayName(user, userId),
    email: (user.email?.trim() || userId).slice(0, 320),
    accountType: envelope.accountType,
    envelopeScope: envelope.envelopeScope,
    usageCredits,
    budgetCredits: envelope.budgetCredits,
    remainingCredits:
      envelope.budgetCredits == null ? null : Math.max(0, envelope.budgetCredits - usageCredits),
    utilizationPercent,
    status: getRosterStatus(utilizationPercent),
  };
};

const getRosterUtilizationSort = (entry: FinOpsLimitPressureRosterUser): number =>
  entry.utilizationPercent ?? -1;

const compareRosterUsers = (
  left: FinOpsLimitPressureRosterUser,
  right: FinOpsLimitPressureRosterUser,
): number =>
  getRosterUtilizationSort(right) - getRosterUtilizationSort(left) ||
  right.usageCredits - left.usageCredits ||
  left.userId.localeCompare(right.userId);

const encodeRosterCursor = (entry: FinOpsLimitPressureRosterUser): string =>
  Buffer.from(
    JSON.stringify({
      utilizationSort: getRosterUtilizationSort(entry),
      usageCredits: entry.usageCredits,
      userId: entry.userId,
    } satisfies RosterCursor),
  ).toString('base64url');

const decodeRosterCursor = (cursor: string | undefined): RosterCursor | null => {
  if (!cursor) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as RosterCursor;
    if (
      !Number.isFinite(parsed.utilizationSort) ||
      !Number.isFinite(parsed.usageCredits) ||
      typeof parsed.userId !== 'string' ||
      parsed.userId.length === 0
    ) {
      throw new Error('Invalid cursor payload');
    }
    return parsed;
  } catch {
    throw new RangeError('Invalid FinOps limit pressure roster cursor');
  }
};

const compareRosterUserToCursor = (
  entry: FinOpsLimitPressureRosterUser,
  cursor: RosterCursor,
): number =>
  cursor.utilizationSort - getRosterUtilizationSort(entry) ||
  cursor.usageCredits - entry.usageCredits ||
  entry.userId.localeCompare(cursor.userId);

const matchesRosterStatus = (
  entry: FinOpsLimitPressureRosterUser,
  status: FinOpsLimitPressureRosterRequest['status'],
): boolean => {
  if (!status) {
    return true;
  }
  if (status === 'unlimited') {
    return entry.utilizationPercent == null;
  }
  if (entry.utilizationPercent == null) {
    return false;
  }
  if (status === 'breached') {
    return entry.utilizationPercent >= 100;
  }
  if (status === 'from90To99') {
    return entry.utilizationPercent >= 90 && entry.utilizationPercent < 100;
  }
  if (status === 'from80To89') {
    return entry.utilizationPercent >= 80 && entry.utilizationPercent < 90;
  }
  return entry.utilizationPercent < 80;
};

const matchesRosterRequest = (
  entry: FinOpsLimitPressureRosterUser,
  request: FinOpsLimitPressureRosterRequest,
): boolean => {
  if (request.accountType && entry.accountType !== request.accountType) {
    return false;
  }
  if (request.envelopeScope && entry.envelopeScope !== request.envelopeScope) {
    return false;
  }
  if (!matchesRosterStatus(entry, request.status)) {
    return false;
  }
  if (!request.search) {
    return true;
  }

  const search = request.search.toLocaleLowerCase('en-CA');
  return `${entry.name}\n${entry.email}`.toLocaleLowerCase('en-CA').includes(search);
};

const incrementBand = (
  bands: FinOpsLimitPressureBands,
  utilizationPercent: number | null,
): void => {
  if (utilizationPercent == null) {
    bands.unlimited += 1;
    return;
  }
  if (utilizationPercent >= 100) {
    bands.atOrOver100 += 1;
    return;
  }
  if (utilizationPercent >= 90) {
    bands.from90To99 += 1;
    return;
  }
  if (utilizationPercent >= 80) {
    bands.from80To89 += 1;
    return;
  }
  bands.under80 += 1;
};

const incrementTier = (
  tiers: Map<UserAccountType, FinOpsLimitPressureTierSummary>,
  entry: FinOpsLimitPressureRosterUser,
): void => {
  const tier = tiers.get(entry.accountType) ?? {
    accountType: entry.accountType,
    users: 0,
    usageCredits: 0,
    finiteBudgetCredits: 0,
    unlimitedUsers: 0,
    nearLimitUsers: 0,
    breachedUsers: 0,
  };
  tier.users += 1;
  tier.usageCredits += entry.usageCredits;
  if (entry.budgetCredits == null) {
    tier.unlimitedUsers += 1;
  } else {
    tier.finiteBudgetCredits += entry.budgetCredits;
  }
  if (entry.status === 'near_limit') {
    tier.nearLimitUsers += 1;
  }
  if (entry.status === 'breached') {
    tier.breachedUsers += 1;
  }
  tiers.set(entry.accountType, tier);
};

const compareAttention = (
  left: FinOpsLimitPressureAttentionEntry,
  right: FinOpsLimitPressureAttentionEntry,
) =>
  right.utilizationPercent - left.utilizationPercent ||
  right.usageCredits - left.usageCredits ||
  left.userId.localeCompare(right.userId);

const addAttentionEntry = (
  attention: FinOpsLimitPressureAttentionEntry[],
  entry: FinOpsLimitPressureAttentionEntry,
  limit: number,
): void => {
  attention.push(entry);
  attention.sort(compareAttention);
  if (attention.length > limit) {
    attention.pop();
  }
};

const getDisplayName = (user: UserSummary, userId: string): string =>
  (user.name?.trim() || user.username?.trim() || user.email?.trim() || userId).slice(0, 320);

const resolveEnvelope = (
  user: UserSummary,
  policy: FinOpsPolicyPublished | null,
  overrideBudgets: ReadonlyMap<string, number>,
  customQuotaCredits: number | null,
  dependencies: Pick<
    FinOpsLimitPressureDependencies,
    'creditsPerCad' | 'legacyPlusQuotaCredits' | 'legacyProQuotaCredits'
  >,
): UserEnvelope => {
  const accountType = normalizeAccountType(user.accountType);
  if (!policy) {
    const defaultBudget =
      accountType === 'Pro'
        ? dependencies.legacyProQuotaCredits
        : dependencies.legacyPlusQuotaCredits;
    return {
      accountType,
      envelopeScope: 'legacy',
      budgetCredits: customQuotaCredits ?? defaultBudget,
    };
  }

  const userId = user._id.toString();
  const overrideBudget = overrideBudgets.get(userId);
  if (overrideBudget != null) {
    return {
      accountType,
      envelopeScope: 'user_override',
      budgetCredits: cadToCredits(overrideBudget, dependencies.creditsPerCad),
    };
  }

  const tier = accountType === 'Pro' ? 'pro' : 'plus';
  return {
    accountType,
    envelopeScope: tier,
    budgetCredits: cadToCredits(
      policy.settings.tiers[tier].monthlyBudgetCAD,
      dependencies.creditsPerCad,
    ),
  };
};

const getMonthlyUsageSnapshot = async (
  MonthlyUsage: Model<IMonthlyUsage>,
  month: string,
  userLimit: number,
): Promise<{ organizationUsageCredits: number; users: MonthlyUsageAggregate[] }> => {
  const [snapshot] = await MonthlyUsage.aggregate<MonthlyUsageSnapshotAggregate>(
    [
      { $match: { month } },
      {
        $group: {
          _id: '$user',
          usageCredits: { $sum: '$usage' },
          customQuotaCredits: { $first: '$customQuota' },
        },
      },
      {
        $facet: {
          organization: [
            { $group: { _id: null, usageCredits: { $sum: '$usageCredits' } } },
            { $project: { _id: 0, usageCredits: 1 } },
          ],
          users: [{ $limit: userLimit + 1 }],
        },
      },
    ],
    { allowDiskUse: true, maxTimeMS: DATABASE_MAX_TIME_MS },
  );

  return {
    organizationUsageCredits: normalizeCredits(snapshot?.organization[0]?.usageCredits) ?? 0,
    users: snapshot?.users ?? [],
  };
};

const getUsageForUsers = async (
  MonthlyUsage: Model<IMonthlyUsage>,
  userIds: Types.ObjectId[],
  month: string,
): Promise<Map<string, MonthlyUsageAggregate>> => {
  const rows = await MonthlyUsage.aggregate<MonthlyUsageAggregate>(
    [
      { $match: { month, user: { $in: userIds } } },
      {
        $group: {
          _id: '$user',
          usageCredits: { $sum: '$usage' },
          customQuotaCredits: { $first: '$customQuota' },
        },
      },
    ],
    { allowDiskUse: true, maxTimeMS: DATABASE_MAX_TIME_MS },
  );

  return new Map(rows.map((row) => [row._id.toString(), row]));
};

export const createFinOpsLimitPressureService = (dependencies: FinOpsLimitPressureDependencies) => {
  const attentionLimit = normalizeBoundedInteger(
    dependencies.attentionLimit,
    MAX_FINOPS_LIMIT_PRESSURE_ATTENTION,
    MAX_FINOPS_LIMIT_PRESSURE_ATTENTION,
  );
  const snapshotTtlMs = Math.max(
    1,
    Math.trunc(dependencies.snapshotTtlMs ?? DEFAULT_SNAPSHOT_TTL_MS),
  );
  const snapshotUserLimit = normalizeBoundedInteger(
    dependencies.snapshotUserLimit,
    DEFAULT_SNAPSHOT_USER_LIMIT,
    DEFAULT_SNAPSHOT_USER_LIMIT,
  );
  const now = dependencies.now ?? (() => new Date());
  let cacheGeneration = 0;
  let cachedSnapshot:
    | { generation: number; month: string; expiresAt: number; value: LimitPressureSnapshotLoad }
    | undefined;
  let activeLoad:
    | { generation: number; month: string; promise: Promise<LimitPressureSnapshotLoad> }
    | undefined;

  const buildSnapshot = async (month: string): Promise<LimitPressureSnapshotLoad> => {
    const generatedAt = now();
    const [publishedPolicy, users, usageSnapshot] = await Promise.all([
      loadPublishedPolicy(dependencies.FinOpsPolicy),
      dependencies.User.find({})
        .select('_id name username email accountType')
        .sort({ _id: 1 })
        .limit(snapshotUserLimit + 1)
        .maxTimeMS(DATABASE_MAX_TIME_MS)
        .lean<UserSummary[]>(),
      getMonthlyUsageSnapshot(dependencies.MonthlyUsage, month, snapshotUserLimit),
    ]);
    const organizationUsageCredits = usageSnapshot.organizationUsageCredits;
    const overrideBudgets = new Map(
      publishedPolicy?.settings.userOverrides.map((override) => [
        override.userId,
        override.monthlyBudgetCAD,
      ]) ?? [],
    );
    const context = {
      generatedAt,
      month,
      publishedPolicy,
      organizationUsageCredits,
      overrideBudgets,
    };
    if (users.length > snapshotUserLimit || usageSnapshot.users.length > snapshotUserLimit) {
      return { kind: 'bounded_scan', context };
    }
    const usageByUser = new Map(usageSnapshot.users.map((row) => [row._id.toString(), row]));
    const bands: FinOpsLimitPressureBands = {
      under80: 0,
      from80To89: 0,
      from90To99: 0,
      atOrOver100: 0,
      unlimited: 0,
    };
    const tierMap = new Map<UserAccountType, FinOpsLimitPressureTierSummary>();
    const attention: FinOpsLimitPressureAttentionEntry[] = [];
    const entries = users
      .map((user) => {
        const usage = usageByUser.get(user._id.toString());
        const usageCredits = normalizeCredits(usage?.usageCredits) ?? 0;
        const envelope = resolveEnvelope(
          user,
          publishedPolicy,
          overrideBudgets,
          normalizeCredits(usage?.customQuotaCredits),
          dependencies,
        );
        return toRosterUser(user, envelope, usageCredits);
      })
      .sort(compareRosterUsers);

    for (const entry of entries) {
      incrementBand(bands, entry.utilizationPercent);
      incrementTier(tierMap, entry);
      if (
        entry.budgetCredits == null ||
        entry.utilizationPercent == null ||
        entry.utilizationPercent < ATTENTION_THRESHOLD_PERCENT
      ) {
        continue;
      }
      addAttentionEntry(
        attention,
        {
          userId: entry.userId,
          name: entry.name,
          email: entry.email,
          accountType: entry.accountType,
          envelopeScope: entry.envelopeScope,
          usageCredits: entry.usageCredits,
          budgetCredits: entry.budgetCredits,
          utilizationPercent: entry.utilizationPercent,
          status: entry.status === 'breached' ? 'breached' : 'near_limit',
        },
        attentionLimit,
      );
    }

    return {
      kind: 'snapshot',
      snapshot: {
        context,
        entries,
        bands,
        tiers: [...tierMap.values()].sort((left, right) =>
          left.accountType.localeCompare(right.accountType),
        ),
        attention,
      },
    };
  };

  const loadSnapshot = (): Promise<LimitPressureSnapshotLoad> => {
    const month = dependencies.getMonth();
    const timestamp = Date.now();
    if (
      cachedSnapshot?.generation === cacheGeneration &&
      cachedSnapshot.month === month &&
      cachedSnapshot.expiresAt > timestamp
    ) {
      return Promise.resolve(cachedSnapshot.value);
    }
    if (activeLoad?.generation === cacheGeneration && activeLoad.month === month) {
      return activeLoad.promise;
    }

    const generation = cacheGeneration;
    const promise = buildSnapshot(month)
      .then((snapshot) => {
        if (cacheGeneration === generation) {
          cachedSnapshot = {
            generation,
            month,
            expiresAt: Date.now() + snapshotTtlMs,
            value: snapshot,
          };
        }
        return snapshot;
      })
      .finally(() => {
        if (activeLoad?.promise === promise) {
          activeLoad = undefined;
        }
      });
    activeLoad = { generation, month, promise };
    return promise;
  };

  const invalidateCache = (): void => {
    cacheGeneration += 1;
    cachedSnapshot = undefined;
  };

  const scanUsers = async (
    context: LimitPressureContext,
    onEntry: (entry: FinOpsLimitPressureRosterUser) => void,
  ): Promise<void> => {
    let afterId: Types.ObjectId | undefined;

    while (true) {
      const filter: FilterQuery<IUser> = afterId ? { _id: { $gt: afterId } } : {};
      const users = await dependencies.User.find(filter)
        .select('_id name username email accountType')
        .sort({ _id: 1 })
        .limit(FALLBACK_BATCH_SIZE)
        .maxTimeMS(DATABASE_MAX_TIME_MS)
        .lean<UserSummary[]>();
      if (users.length === 0) {
        return;
      }

      const usageByUser = await getUsageForUsers(
        dependencies.MonthlyUsage,
        users.map((user) => user._id),
        context.month,
      );
      for (const user of users) {
        const usage = usageByUser.get(user._id.toString());
        const envelope = resolveEnvelope(
          user,
          context.publishedPolicy,
          context.overrideBudgets,
          normalizeCredits(usage?.customQuotaCredits),
          dependencies,
        );
        onEntry(toRosterUser(user, envelope, normalizeCredits(usage?.usageCredits) ?? 0));
      }

      afterId = users.at(-1)!._id;
      if (users.length < FALLBACK_BATCH_SIZE) {
        return;
      }
    }
  };

  const getBaseResponse = (context: LimitPressureContext, bands: FinOpsLimitPressureBands) => {
    const organizationBudgetCredits = context.publishedPolicy
      ? cadToCredits(
          context.publishedPolicy.settings.organizationMonthlyBudgetCAD,
          dependencies.creditsPerCad,
        )
      : null;

    return {
      month: context.month,
      policy: context.publishedPolicy
        ? {
            source: 'published' as const,
            version: context.publishedPolicy.version,
            enforcementMode: context.publishedPolicy.settings.enforcementMode,
          }
        : {
            source: 'legacy' as const,
            version: null,
            enforcementMode: 'legacy_estimated_ceiling' as const,
          },
      organization: {
        usageCredits: context.organizationUsageCredits,
        budgetCredits: organizationBudgetCredits,
        utilizationPercent: getUtilizationPercent(
          context.organizationUsageCredits,
          organizationBudgetCredits,
        ),
        unlimited: organizationBudgetCredits == null,
      },
      bands,
      generatedAt: context.generatedAt.toISOString(),
    };
  };

  const getOrganizationLimitPressure = async (): Promise<FinOpsLimitPressureResponse> => {
    const loaded = await loadSnapshot();
    if (loaded.kind === 'snapshot') {
      const response: FinOpsLimitPressureResponse = {
        ...getBaseResponse(loaded.snapshot.context, loaded.snapshot.bands),
        attention: [...loaded.snapshot.attention],
      };
      return finOpsLimitPressureResponseSchema.parse(response);
    }

    const bands: FinOpsLimitPressureBands = {
      under80: 0,
      from80To89: 0,
      from90To99: 0,
      atOrOver100: 0,
      unlimited: 0,
    };
    const attention: FinOpsLimitPressureAttentionEntry[] = [];
    await scanUsers(loaded.context, (entry) => {
      incrementBand(bands, entry.utilizationPercent);
      if (
        entry.budgetCredits == null ||
        entry.utilizationPercent == null ||
        entry.utilizationPercent < ATTENTION_THRESHOLD_PERCENT
      ) {
        return;
      }
      addAttentionEntry(
        attention,
        {
          userId: entry.userId,
          name: entry.name,
          email: entry.email,
          accountType: entry.accountType,
          envelopeScope: entry.envelopeScope,
          usageCredits: entry.usageCredits,
          budgetCredits: entry.budgetCredits,
          utilizationPercent: entry.utilizationPercent,
          status: entry.status === 'breached' ? 'breached' : 'near_limit',
        },
        attentionLimit,
      );
    });

    const response: FinOpsLimitPressureResponse = {
      ...getBaseResponse(loaded.context, bands),
      attention,
    };

    return finOpsLimitPressureResponseSchema.parse(response);
  };

  const getOrganizationLimitPressureRoster = async (
    request: FinOpsLimitPressureRosterRequest,
  ): Promise<FinOpsLimitPressureRosterResponse> => {
    const loaded = await loadSnapshot();
    const cursor = decodeRosterCursor(request.cursor);
    const candidates: FinOpsLimitPressureRosterUser[] = [];
    let total = 0;

    const considerEntry = (entry: FinOpsLimitPressureRosterUser) => {
      if (!matchesRosterRequest(entry, request)) {
        return;
      }

      total += 1;
      if (cursor && compareRosterUserToCursor(entry, cursor) <= 0) {
        return;
      }

      candidates.push(entry);
      candidates.sort(compareRosterUsers);
      if (candidates.length > request.limit + 1) {
        candidates.pop();
      }
    };

    let context: LimitPressureContext;
    let bands: FinOpsLimitPressureBands;
    let tiers: FinOpsLimitPressureTierSummary[];
    if (loaded.kind === 'snapshot') {
      context = loaded.snapshot.context;
      bands = loaded.snapshot.bands;
      tiers = [...loaded.snapshot.tiers];
      for (const entry of loaded.snapshot.entries) {
        considerEntry(entry);
      }
    } else {
      context = loaded.context;
      bands = {
        under80: 0,
        from80To89: 0,
        from90To99: 0,
        atOrOver100: 0,
        unlimited: 0,
      };
      const tierMap = new Map<UserAccountType, FinOpsLimitPressureTierSummary>();
      await scanUsers(context, (entry) => {
        incrementBand(bands, entry.utilizationPercent);
        incrementTier(tierMap, entry);
        considerEntry(entry);
      });
      tiers = [...tierMap.values()].sort((left, right) =>
        left.accountType.localeCompare(right.accountType),
      );
    }

    const hasNextPage = candidates.length > request.limit;
    const users = candidates.slice(0, request.limit);
    const response: FinOpsLimitPressureRosterResponse = {
      ...getBaseResponse(context, bands),
      tiers,
      users,
      pageInfo: {
        nextCursor: hasNextPage && users.length > 0 ? encodeRosterCursor(users.at(-1)!) : null,
        hasNextPage,
        total,
      },
    };

    return finOpsLimitPressureRosterResponseSchema.parse(response);
  };

  /** FinOps policy and usage enforcement are organization-global, so authorized reads share that scope. */
  const getLimitPressure = (): Promise<FinOpsLimitPressureResponse> =>
    runAsSystem(getOrganizationLimitPressure);

  const getLimitPressureRoster = (
    request: FinOpsLimitPressureRosterRequest,
  ): Promise<FinOpsLimitPressureRosterResponse> =>
    runAsSystem(() => getOrganizationLimitPressureRoster(request));

  return { getLimitPressure, getLimitPressureRoster, invalidateCache };
};

export type FinOpsLimitPressureService = ReturnType<typeof createFinOpsLimitPressureService>;

interface FinOpsLimitPressureReader {
  getLimitPressure: () => Promise<FinOpsLimitPressureResponse>;
}

export const createFinOpsLimitPressureHandler =
  (service: FinOpsLimitPressureReader) => async (req: ServerRequest, res: Response) => {
    const request = finOpsLimitPressureRequestSchema.safeParse(req.query);
    if (!request.success) {
      return res.status(400).json({
        error: 'Invalid FinOps limit pressure request',
        error_code: 'FINOPS_LIMIT_PRESSURE_REQUEST_INVALID',
      });
    }

    try {
      const response = finOpsLimitPressureResponseSchema.parse(await service.getLimitPressure());
      return res.status(200).json(response);
    } catch (error) {
      logger.error('[finOpsLimitPressure] Failed to load limit pressure', error);
      return res.status(500).json({
        error: 'Failed to load FinOps limit pressure',
        error_code: 'FINOPS_LIMIT_PRESSURE_FAILED',
      });
    }
  };

interface FinOpsLimitPressureRosterReader {
  getLimitPressureRoster: (
    request: FinOpsLimitPressureRosterRequest,
  ) => Promise<FinOpsLimitPressureRosterResponse>;
}

export const createFinOpsLimitPressureRosterHandler =
  (service: FinOpsLimitPressureRosterReader) => async (req: ServerRequest, res: Response) => {
    const request = finOpsLimitPressureRosterRequestSchema.safeParse(req.query);
    if (!request.success) {
      return res.status(400).json({
        error: 'Invalid FinOps limit pressure roster request',
        error_code: 'FINOPS_LIMIT_PRESSURE_ROSTER_REQUEST_INVALID',
      });
    }

    try {
      const response = finOpsLimitPressureRosterResponseSchema.parse(
        await service.getLimitPressureRoster(request.data),
      );
      return res.status(200).json(response);
    } catch (error) {
      if (error instanceof RangeError) {
        return res.status(400).json({
          error: error.message,
          error_code: 'FINOPS_LIMIT_PRESSURE_ROSTER_CURSOR_INVALID',
        });
      }
      logger.error('[finOpsLimitPressure] Failed to load limit pressure roster', error);
      return res.status(500).json({
        error: 'Failed to load FinOps limit pressure roster',
        error_code: 'FINOPS_LIMIT_PRESSURE_ROSTER_FAILED',
      });
    }
  };
