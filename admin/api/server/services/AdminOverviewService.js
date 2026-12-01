const { logger, scopedCacheKey } = require('@librechat/data-schemas');
const {
  Time,
  CacheKeys,
  NOVA_BUSINESS_TIME_ZONE,
  addNovaCalendarDays,
  getNovaBusinessDateKey,
  getNovaBusinessDayStart,
} = require('librechat-data-provider');
const { User, Transaction, Agent, ServiceUsageEvent } = require('~/db/models');
const { getLogStores } = require('~/cache');

const MAX_RANGE_DAYS = 365;
const TOP_LIST_LIMIT = 10;
const HEATMAP_DAY_COUNT = 7;
const HEATMAP_HOUR_COUNT = 24;
const UNKNOWN_DIMENSION = 'Unknown';
const USAGE_TOKEN_TYPES = Object.freeze(['prompt', 'completion', 'image_generation']);
const DEFAULT_MAX_TIME_MS = 120_000;
const DEFAULT_CURSOR_BATCH_SIZE = 250;
const DEFAULT_CACHE_TTL_MS = Time.FIVE_MINUTES;
const CACHE_KEY_VERSION = 'v1';
const configuredMaxTimeMS = Number.parseInt(process.env.ADMIN_OVERVIEW_MAX_TIME_MS ?? '', 10);
const configuredCursorBatchSize = Number.parseInt(
  process.env.ADMIN_OVERVIEW_CURSOR_BATCH_SIZE ?? '',
  10,
);
const configuredCacheTtlMs = Number.parseInt(process.env.ADMIN_OVERVIEW_CACHE_TTL_MS ?? '', 10);
const AGGREGATE_OPTIONS = Object.freeze({
  allowDiskUse: true,
  maxTimeMS:
    Number.isFinite(configuredMaxTimeMS) && configuredMaxTimeMS > 0
      ? configuredMaxTimeMS
      : DEFAULT_MAX_TIME_MS,
});
const CURSOR_BATCH_SIZE =
  Number.isFinite(configuredCursorBatchSize) && configuredCursorBatchSize > 0
    ? configuredCursorBatchSize
    : DEFAULT_CURSOR_BATCH_SIZE;
const CACHE_TTL_MS =
  Number.isFinite(configuredCacheTtlMs) && configuredCacheTtlMs > 0
    ? configuredCacheTtlMs
    : DEFAULT_CACHE_TTL_MS;
const CACHE_ENABLED =
  process.env.ADMIN_OVERVIEW_CACHE_ENABLED === 'true' ||
  (process.env.ADMIN_OVERVIEW_CACHE_ENABLED !== 'false' && process.env.NODE_ENV !== 'test');
const inFlightOverviewRequests = new Map();

const WORKLOAD_BY_ASSIGNMENT_ROLE = Object.freeze({
  title_generation: 'Title generation',
  memory_agent: 'Memory',
  protected_b_default_agent: 'Protected B',
  protected_b_source_analysis: 'Protected B',
  protected_b_knowledge_base: 'Protected B',
  work_default: 'Work',
  chat_default: 'Chat',
});

const roundPercent = (value) => Math.round(value * 10) / 10;
const roundMetric = (value) => Math.round(value * 10) / 10;

const percentageChange = (current, previous) => {
  if (previous === 0) {
    return current === 0 ? 0 : 100;
  }
  return roundPercent(((current - previous) / previous) * 100);
};

const parseDateKey = (value, fallback) => {
  if (typeof value !== 'string' || value.trim() === '') {
    return fallback;
  }

  const normalized = value.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (dateOnlyMatch) {
    const dateKey = `${dateOnlyMatch[1]}-${dateOnlyMatch[2]}-${dateOnlyMatch[3]}`;
    const parsed = getNovaBusinessDayStart(dateKey);
    if (getNovaBusinessDateKey(parsed) !== dateKey) {
      throw new RangeError(`Invalid calendar date: ${normalized}`);
    }
    return dateKey;
  }

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new RangeError(`Invalid date: ${normalized}`);
  }
  return getNovaBusinessDateKey(parsed);
};

const countCalendarDays = (startDate, endDate) => {
  let count = 0;
  for (let date = startDate; date <= endDate; date = addNovaCalendarDays(date, 1)) {
    count += 1;
    if (count > MAX_RANGE_DAYS) {
      throw new RangeError(`Date range cannot exceed ${MAX_RANGE_DAYS} calendar days`);
    }
  }
  return count;
};

const resolveAdminOverviewRange = (query = {}, now = new Date()) => {
  const today = getNovaBusinessDateKey(now);
  const defaultStart = `${today.slice(0, 7)}-01`;
  const startDate = parseDateKey(query.startDate, defaultStart);
  const endDate = parseDateKey(query.endDate, today);
  if (startDate > endDate) {
    throw new RangeError('startDate must be on or before endDate');
  }

  const dayCount = countCalendarDays(startDate, endDate);
  const comparisonEndDate = addNovaCalendarDays(startDate, -1);
  const comparisonStartDate = addNovaCalendarDays(comparisonEndDate, -(dayCount - 1));
  const selectedStart = getNovaBusinessDayStart(startDate);
  const selectedEndExclusive = getNovaBusinessDayStart(addNovaCalendarDays(endDate, 1));
  const comparisonStart = getNovaBusinessDayStart(comparisonStartDate);
  const comparisonEndExclusive = selectedStart;

  return {
    startDate,
    endDate,
    comparisonStartDate,
    comparisonEndDate,
    dayCount,
    selectedStart,
    selectedEndExclusive,
    comparisonStart,
    comparisonEndExclusive,
    today,
  };
};

const buildWorkloadExpression = () => ({
  $switch: {
    branches: [
      ...Object.entries(WORKLOAD_BY_ASSIGNMENT_ROLE).map(([role, workload]) => ({
        case: { $eq: ['$assignmentRole', role] },
        then: workload,
      })),
      { case: { $eq: ['$context', 'title'] }, then: 'Title generation' },
      { case: { $in: ['$context', ['summarization', 'memory']] }, then: 'Memory' },
      {
        case: { $and: [{ $ne: ['$agent_id', null] }, { $ne: ['$agent_id', ''] }] },
        then: 'Agent',
      },
    ],
    default: 'Chat',
  },
});

const buildUsageTypeExpression = () => ({
  $switch: {
    branches: [
      { case: { $eq: ['$isPtuBacked', true] }, then: 'ptu' },
      { case: { $eq: ['$isPtuBacked', false] }, then: 'billable' },
      {
        case: {
          $and: [
            { $gt: ['$rawTokens', 0] },
            {
              $or: [
                { $ne: [{ $type: '$finopsTokenValue' }, 'missing'] },
                { $ne: [{ $type: '$tokenValue' }, 'missing'] },
              ],
            },
            { $eq: [{ $abs: { $ifNull: ['$finopsTokenValue', 0] } }, 0] },
            { $eq: [{ $abs: { $ifNull: ['$tokenValue', 0] } }, 0] },
          ],
        },
        then: 'ptu',
      },
      {
        case: {
          $or: [
            { $ne: [{ $type: '$finopsTokenValue' }, 'missing'] },
            { $ne: [{ $type: '$tokenValue' }, 'missing'] },
          ],
        },
        then: 'billable',
      },
    ],
    default: 'unknown',
  },
});

const buildInteractionKeyExpression = () => ({
  $concat: [
    { $toString: '$user' },
    ':',
    {
      $cond: [
        { $and: [{ $eq: [{ $type: '$messageId' }, 'string'] }, { $ne: ['$messageId', ''] }] },
        { $concat: ['message:', '$messageId'] },
        {
          $concat: [
            'legacy:',
            { $ifNull: ['$conversationId', 'no-conversation'] },
            ':',
            { $ifNull: ['$model', 'Unknown'] },
            ':',
            {
              $dateToString: {
                format: '%Y-%m-%dT%H:%M:%S',
                date: '$createdAt',
                timezone: 'UTC',
              },
            },
          ],
        },
      ],
    },
  ],
});

const buildWindowMatch = (start, endExclusive) => ({
  $match: {
    createdAt: { $gte: start, $lt: endExclusive },
    tokenType: { $in: USAGE_TOKEN_TYPES },
  },
});

/**
 * The comparison window only feeds period-over-period percentages, so it is scanned by its own
 * pipeline that skips every dimension the selected window needs.
 */
const buildComparisonPipeline = (range) => [
  buildWindowMatch(range.comparisonStart, range.comparisonEndExclusive),
  {
    $project: {
      user: 1,
      conversationId: 1,
      messageId: 1,
      model: 1,
      rawAmount: 1,
      createdAt: 1,
    },
  },
  {
    $set: {
      rawTokens: { $abs: { $ifNull: ['$rawAmount', 0] } },
      interactionKey: buildInteractionKeyExpression(),
    },
  },
  {
    $group: {
      _id: '$interactionKey',
      user: { $first: '$user' },
      conversationId: { $first: '$conversationId' },
      tokens: { $sum: '$rawTokens' },
    },
  },
  {
    $facet: {
      summary: [{ $group: { _id: null, interactions: { $sum: 1 }, tokens: { $sum: '$tokens' } } }],
      activeUsers: [
        { $match: { user: { $ne: null } } },
        { $group: { _id: '$user' } },
        { $count: 'count' },
      ],
      conversations: [
        { $match: { conversationId: { $nin: [null, ''] } } },
        { $group: { _id: '$conversationId' } },
        { $count: 'count' },
      ],
    },
  },
];

/**
 * Reads the selected window once and hands back interaction buckets rather than finished metrics.
 * Mongo does only the two things it is uniquely good at here — the indexed range scan and the
 * deduplication of transactions into interactions — then collapses the result into dimension
 * buckets. Every dashboard dataset is derived from those buckets on the server by
 * `reduceInteractionBuckets`, which avoids re-reading the same interactions once per dataset.
 */
const buildInteractionBucketPipeline = (range) => [
  buildWindowMatch(range.selectedStart, range.selectedEndExclusive),
  {
    $project: {
      user: 1,
      conversationId: 1,
      messageId: 1,
      agent_id: 1,
      model: 1,
      endpoint: 1,
      context: 1,
      assignmentRole: 1,
      isPtuBacked: 1,
      rawAmount: 1,
      tokenValue: 1,
      finopsTokenValue: 1,
      createdAt: 1,
    },
  },
  {
    $set: {
      date: {
        $dateToString: {
          format: '%Y-%m-%d',
          date: '$createdAt',
          timezone: NOVA_BUSINESS_TIME_ZONE,
        },
      },
      dayIndex: {
        $subtract: [
          { $isoDayOfWeek: { date: '$createdAt', timezone: NOVA_BUSINESS_TIME_ZONE } },
          1,
        ],
      },
      hour: { $hour: { date: '$createdAt', timezone: NOVA_BUSINESS_TIME_ZONE } },
      rawTokens: { $abs: { $ifNull: ['$rawAmount', 0] } },
      modelName: { $ifNull: ['$model', UNKNOWN_DIMENSION] },
      endpointName: { $ifNull: ['$endpoint', UNKNOWN_DIMENSION] },
      workload: buildWorkloadExpression(),
      interactionKey: buildInteractionKeyExpression(),
    },
  },
  { $set: { usageType: buildUsageTypeExpression() } },
  {
    $group: {
      _id: '$interactionKey',
      user: { $first: '$user' },
      conversationId: { $first: '$conversationId' },
      agentId: { $first: '$agent_id' },
      model: { $first: '$modelName' },
      endpoint: { $first: '$endpointName' },
      workload: { $first: '$workload' },
      date: { $first: '$date' },
      dayIndex: { $first: '$dayIndex' },
      hour: { $first: '$hour' },
      latestTransactionAt: { $max: '$createdAt' },
      tokens: { $sum: '$rawTokens' },
      ptuTokens: {
        $sum: { $cond: [{ $eq: ['$usageType', 'ptu'] }, '$rawTokens', 0] },
      },
      billableTokens: {
        $sum: { $cond: [{ $eq: ['$usageType', 'billable'] }, '$rawTokens', 0] },
      },
      unknownTokens: {
        $sum: { $cond: [{ $eq: ['$usageType', 'unknown'] }, '$rawTokens', 0] },
      },
    },
  },
  {
    $group: {
      _id: {
        date: '$date',
        dayIndex: '$dayIndex',
        hour: '$hour',
        user: '$user',
        conversationId: '$conversationId',
        model: '$model',
        endpoint: '$endpoint',
        workload: '$workload',
        agentId: '$agentId',
      },
      interactions: { $sum: 1 },
      tokens: { $sum: '$tokens' },
      ptuTokens: { $sum: '$ptuTokens' },
      billableTokens: { $sum: '$billableTokens' },
      unknownTokens: { $sum: '$unknownTokens' },
      latestTransactionAt: { $max: '$latestTransactionAt' },
    },
  },
];

const getOrCreate = (map, key, create) => {
  const existing = map.get(key);
  if (existing) {
    return existing;
  }
  const created = create();
  map.set(key, created);
  return created;
};

const createDayBucket = () => ({
  interactions: 0,
  tokens: 0,
  ptuTokens: 0,
  billableTokens: 0,
  users: new Set(),
  conversations: new Set(),
});

const createCellBucket = () => ({
  interactions: 0,
  tokens: 0,
  ptuTokens: 0,
  billableTokens: 0,
  userDays: new Set(),
});

const createDimensionBucket = () => ({ interactions: 0, tokens: 0, users: new Set() });

const compareKeys = (left, right) => {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
};

const compareByTokens = (a, b) => b.tokens - a.tokens || compareKeys(a._id, b._id);

const compareByInteractions = (a, b) =>
  b.interactions - a.interactions || b.tokens - a.tokens || compareKeys(a._id, b._id);

const toDimensionRows = (buckets) =>
  Array.from(buckets, ([key, bucket]) => ({
    _id: key,
    interactions: bucket.interactions,
    tokens: bucket.tokens,
    activeUsers: bucket.users.size,
  }));

const hasValue = (value) => value != null && value !== '';

/**
 * Derives every overview dataset from the interaction buckets in a single pass. Distinct user and
 * conversation counts are exact because the buckets stay keyed by those identities; the identity
 * sets are discarded here and never leave the server.
 */
const createInteractionAccumulator = (range) => ({
  range,
  bucketCount: 0,
  totals: {
    interactions: 0,
    tokens: 0,
    ptuTokens: 0,
    billableTokens: 0,
    unknownTokens: 0,
  },
  activeUsers: new Map(),
  conversations: new Set(),
  activeToday: new Set(),
  byDate: new Map(),
  byCell: new Map(),
  byModel: new Map(),
  byEndpoint: new Map(),
  byWorkload: new Map(),
  byAgent: new Map(),
  latestTransactionAt: null,
});

const consumeInteractionBucket = (accumulator, bucket) => {
  const { date, dayIndex, hour, user, conversationId, model, endpoint, workload, agentId } =
    bucket._id;
  const { interactions, tokens, ptuTokens, billableTokens, unknownTokens } = bucket;
  const userKey = hasValue(user) ? String(user) : null;
  const conversationKey = hasValue(conversationId) ? String(conversationId) : null;

  accumulator.bucketCount += 1;
  accumulator.totals.interactions += interactions;
  accumulator.totals.tokens += tokens;
  accumulator.totals.ptuTokens += ptuTokens;
  accumulator.totals.billableTokens += billableTokens;
  accumulator.totals.unknownTokens += unknownTokens;

  const bucketLatest = bucket.latestTransactionAt;
  if (
    bucketLatest != null &&
    (accumulator.latestTransactionAt === null || bucketLatest > accumulator.latestTransactionAt)
  ) {
    accumulator.latestTransactionAt = bucketLatest;
  }

  if (userKey !== null) {
    accumulator.activeUsers.set(userKey, user);
    if (date === accumulator.range.today) {
      accumulator.activeToday.add(userKey);
    }
  }
  if (conversationKey !== null) {
    accumulator.conversations.add(conversationKey);
  }

  const day = getOrCreate(accumulator.byDate, date, createDayBucket);
  day.interactions += interactions;
  day.tokens += tokens;
  day.ptuTokens += ptuTokens;
  day.billableTokens += billableTokens;
  if (userKey !== null) {
    day.users.add(userKey);
  }
  if (conversationKey !== null) {
    day.conversations.add(conversationKey);
  }

  const cell = getOrCreate(accumulator.byCell, `${dayIndex}:${hour}`, createCellBucket);
  cell.interactions += interactions;
  cell.tokens += tokens;
  cell.ptuTokens += ptuTokens;
  cell.billableTokens += billableTokens;
  if (userKey !== null) {
    cell.userDays.add(`${date}|${userKey}`);
  }

  const modelBucket = getOrCreate(
    accumulator.byModel,
    model ?? UNKNOWN_DIMENSION,
    createDimensionBucket,
  );
  modelBucket.interactions += interactions;
  modelBucket.tokens += tokens;
  if (userKey !== null) {
    modelBucket.users.add(userKey);
  }

  const endpointBucket = getOrCreate(
    accumulator.byEndpoint,
    endpoint ?? UNKNOWN_DIMENSION,
    createDimensionBucket,
  );
  endpointBucket.interactions += interactions;
  endpointBucket.tokens += tokens;

  const workloadBucket = getOrCreate(
    accumulator.byWorkload,
    workload ?? UNKNOWN_DIMENSION,
    createDimensionBucket,
  );
  workloadBucket.interactions += interactions;
  workloadBucket.tokens += tokens;
  if (userKey !== null) {
    workloadBucket.users.add(userKey);
  }

  if (!hasValue(agentId)) {
    return;
  }
  const agentBucket = getOrCreate(accumulator.byAgent, agentId, createDimensionBucket);
  agentBucket.interactions += interactions;
  agentBucket.tokens += tokens;
  if (userKey !== null) {
    agentBucket.users.add(userKey);
  }
};

const finalizeInteractionAccumulator = (accumulator) => {
  return {
    totals: accumulator.totals,
    latestTransactionAt: accumulator.latestTransactionAt,
    activeUsers: accumulator.activeUsers,
    conversationCount: accumulator.conversations.size,
    activeTodayCount: accumulator.activeToday.size,
    dailyActivity: Array.from(accumulator.byDate, ([date, day]) => ({
      _id: date,
      interactions: day.interactions,
      tokens: day.tokens,
      ptuTokens: day.ptuTokens,
      billableTokens: day.billableTokens,
      activeUsers: day.users.size,
      conversations: day.conversations.size,
    })),
    heatmap: Array.from(accumulator.byCell, ([key, cell]) => {
      const [dayIndex, hour] = key.split(':');
      return {
        _id: { dayIndex: Number(dayIndex), hour: Number(hour) },
        activeUsers: cell.userDays.size,
        interactions: cell.interactions,
        tokens: cell.tokens,
        ptuTokens: cell.ptuTokens,
        billableTokens: cell.billableTokens,
      };
    }),
    modelUsage: toDimensionRows(accumulator.byModel).sort(compareByTokens).slice(0, TOP_LIST_LIMIT),
    endpointUsage: toDimensionRows(accumulator.byEndpoint)
      .sort(compareByTokens)
      .slice(0, TOP_LIST_LIMIT),
    workloadUsage: toDimensionRows(accumulator.byWorkload).sort(compareByTokens),
    topAgents: toDimensionRows(accumulator.byAgent)
      .sort(compareByInteractions)
      .slice(0, TOP_LIST_LIMIT),
  };
};

const reduceInteractionBuckets = (buckets, range) => {
  const accumulator = createInteractionAccumulator(range);
  for (const bucket of buckets) {
    consumeInteractionBucket(accumulator, bucket);
  }
  return finalizeInteractionAccumulator(accumulator);
};

const streamInteractionBuckets = async (range, aggregateOptions) => {
  const accumulator = createInteractionAccumulator(range);
  const cursor = Transaction.aggregate(
    buildInteractionBucketPipeline(range),
    aggregateOptions,
  ).cursor({ batchSize: CURSOR_BATCH_SIZE });

  try {
    for await (const bucket of cursor) {
      consumeInteractionBucket(accumulator, bucket);
    }
  } finally {
    await cursor.close().catch(() => undefined);
  }

  return {
    bucketCount: accumulator.bucketCount,
    datasets: finalizeInteractionAccumulator(accumulator),
  };
};

/**
 * Resolves new versus returning cohorts from the active users already known to the server, which
 * replaces a `$lookup` into `users` inside the transaction pipeline.
 */
const aggregateAdoption = async (userIds, range, aggregateOptions) => {
  if (userIds.length === 0) {
    return { newUsers: 0, returningUsers: 0 };
  }

  const [result] = await User.aggregate(
    [
      { $match: { _id: { $in: userIds } } },
      { $project: { createdAt: 1 } },
      {
        $group: {
          _id: null,
          newUsers: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gte: ['$createdAt', range.selectedStart] },
                    { $lt: ['$createdAt', range.selectedEndExclusive] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          returningUsers: {
            $sum: { $cond: [{ $lt: ['$createdAt', range.selectedStart] }, 1, 0] },
          },
        },
      },
    ],
    aggregateOptions,
  );

  return { newUsers: result?.newUsers ?? 0, returningUsers: result?.returningUsers ?? 0 };
};

const resolveAgentNames = async (topAgents, signal, maxTimeMS = AGGREGATE_OPTIONS.maxTimeMS) => {
  if (topAgents.length === 0) {
    return new Map();
  }

  const agents = await Agent.find({ id: { $in: topAgents.map((agent) => agent._id) } })
    .select('id name')
    .setOptions({ maxTimeMS, signal })
    .lean();
  return new Map(agents.map((agent) => [agent.id, agent.name]));
};

const normalizeSummary = (row = {}, activeUsers = 0, conversations = 0) => ({
  activeUsers,
  conversations,
  interactions: row.interactions ?? 0,
  tokens: row.tokens ?? 0,
  ptuTokens: row.ptuTokens ?? 0,
  billableTokens: row.billableTokens ?? 0,
  unknownTokens: row.unknownTokens ?? 0,
  latestTransactionAt: row.latestTransactionAt ?? null,
});

const zeroFillDailyActivity = (rows, range) => {
  const byDate = new Map(rows.map((row) => [row._id, row]));
  const result = [];
  for (let date = range.startDate; date <= range.endDate; date = addNovaCalendarDays(date, 1)) {
    const row = byDate.get(date);
    result.push({
      date,
      activeUsers: row?.activeUsers ?? 0,
      interactions: row?.interactions ?? 0,
      conversations: row?.conversations ?? 0,
      tokens: row?.tokens ?? 0,
      ptuTokens: row?.ptuTokens ?? 0,
      billableTokens: row?.billableTokens ?? 0,
    });
  }
  return result;
};

const getWeekdayOccurrences = (range) => {
  const occurrences = Array.from({ length: HEATMAP_DAY_COUNT }, () => 0);
  for (let date = range.startDate; date <= range.endDate; date = addNovaCalendarDays(date, 1)) {
    const dayIndex = (new Date(`${date}T12:00:00.000Z`).getUTCDay() + 6) % 7;
    occurrences[dayIndex] += 1;
  }
  return occurrences;
};

const zeroFillHeatmap = (rows, range) => {
  const byCell = new Map(rows.map((row) => [`${row._id.dayIndex}:${row._id.hour}`, row]));
  const weekdayOccurrences = getWeekdayOccurrences(range);
  const cells = [];
  for (let dayIndex = 0; dayIndex < HEATMAP_DAY_COUNT; dayIndex += 1) {
    for (let hour = 0; hour < HEATMAP_HOUR_COUNT; hour += 1) {
      const row = byCell.get(`${dayIndex}:${hour}`);
      const denominator = weekdayOccurrences[dayIndex] || 1;
      cells.push({
        dayIndex,
        hour,
        activeUsers: roundMetric((row?.activeUsers ?? 0) / denominator),
        interactions: roundMetric((row?.interactions ?? 0) / denominator),
        tokens: roundMetric((row?.tokens ?? 0) / denominator),
        ptuTokens: roundMetric((row?.ptuTokens ?? 0) / denominator),
        billableTokens: roundMetric((row?.billableTokens ?? 0) / denominator),
      });
    }
  }
  return cells;
};

const buildAnomalies = (dailyActivity) => {
  if (dailyActivity.length < 7) {
    return [];
  }
  const mean = dailyActivity.reduce((sum, day) => sum + day.interactions, 0) / dailyActivity.length;
  const variance =
    dailyActivity.reduce((sum, day) => sum + (day.interactions - mean) ** 2, 0) /
    dailyActivity.length;
  const standardDeviation = Math.sqrt(variance);
  if (standardDeviation === 0) {
    return [];
  }
  return dailyActivity
    .filter((day) => day.interactions > mean + 2 * standardDeviation)
    .map((day) => ({
      date: day.date,
      metric: 'interactions',
      value: day.interactions,
      baseline: roundPercent(mean),
      deviationPercent: mean > 0 ? roundPercent(((day.interactions - mean) / mean) * 100) : 100,
      severity: day.interactions > mean + 3 * standardDeviation ? 'critical' : 'warning',
    }))
    .slice(0, 5);
};

const aggregateServiceUsage = async (range, aggregateOptions = AGGREGATE_OPTIONS) => {
  const [result] = await ServiceUsageEvent.aggregate(
    [
      { $match: { occurredAt: { $gte: range.selectedStart, $lt: range.selectedEndExclusive } } },
      {
        $project: {
          _id: 1,
          service: 1,
          user: 1,
          outcome: 1,
          coverage: 1,
          durationMs: 1,
          occurredAt: 1,
          requestKey: {
            $switch: {
              branches: [
                {
                  case: {
                    $and: [
                      { $eq: [{ $type: '$requestId' }, 'string'] },
                      { $ne: ['$requestId', ''] },
                    ],
                  },
                  then: '$requestId',
                },
                {
                  case: {
                    $and: [
                      { $eq: [{ $type: '$serviceRequestId' }, 'string'] },
                      { $ne: ['$serviceRequestId', ''] },
                    ],
                  },
                  then: '$serviceRequestId',
                },
                {
                  case: {
                    $and: [{ $eq: [{ $type: '$runId' }, 'string'] }, { $ne: ['$runId', ''] }],
                  },
                  then: '$runId',
                },
                {
                  case: {
                    $and: [
                      { $eq: [{ $type: '$messageId' }, 'string'] },
                      { $ne: ['$messageId', ''] },
                    ],
                  },
                  then: '$messageId',
                },
                {
                  case: {
                    $and: [{ $eq: [{ $type: '$eventId' }, 'string'] }, { $ne: ['$eventId', ''] }],
                  },
                  then: '$eventId',
                },
              ],
              default: { $toString: '$_id' },
            },
          },
        },
      },
      {
        $group: {
          _id: { service: '$service', requestKey: '$requestKey' },
          user: { $first: '$user' },
          successful: { $max: { $cond: [{ $eq: ['$outcome', 'success'] }, 1, 0] } },
          measured: { $max: { $cond: [{ $eq: ['$coverage', 'measured'] }, 1, 0] } },
          durationMs: { $max: '$durationMs' },
          latestAt: { $max: '$occurredAt' },
        },
      },
      {
        $facet: {
          services: [
            {
              $group: {
                _id: { service: '$_id.service', user: '$user' },
                requests: { $sum: 1 },
                successful: { $sum: '$successful' },
                measured: { $sum: '$measured' },
                durationTotal: { $sum: { $ifNull: ['$durationMs', 0] } },
                durationSamples: {
                  $sum: {
                    $cond: [{ $in: [{ $type: '$durationMs' }, ['double', 'int', 'long']] }, 1, 0],
                  },
                },
              },
            },
            {
              $group: {
                _id: '$_id.service',
                requests: { $sum: '$requests' },
                activeUsers: { $sum: { $cond: [{ $ne: ['$_id.user', null] }, 1, 0] } },
                successful: { $sum: '$successful' },
                measured: { $sum: '$measured' },
                durationTotal: { $sum: '$durationTotal' },
                durationSamples: { $sum: '$durationSamples' },
              },
            },
            {
              $set: {
                averageDurationMs: {
                  $cond: [
                    { $gt: ['$durationSamples', 0] },
                    { $divide: ['$durationTotal', '$durationSamples'] },
                    null,
                  ],
                },
              },
            },
            { $sort: { requests: -1, _id: 1 } },
            { $limit: TOP_LIST_LIMIT },
          ],
          freshness: [{ $group: { _id: null, latestServiceEventAt: { $max: '$latestAt' } } }],
        },
      },
    ],
    aggregateOptions,
  );
  return {
    latestServiceEventAt: result?.freshness?.[0]?.latestServiceEventAt ?? null,
    services: (result?.services ?? []).map((service) => ({
      service: service._id ?? UNKNOWN_DIMENSION,
      requests: service.requests ?? 0,
      activeUsers: service.activeUsers ?? 0,
      successRate:
        service.requests > 0 ? roundPercent((service.successful / service.requests) * 100) : 0,
      averageDurationMs: Math.round((service.averageDurationMs ?? 0) * 10) / 10,
      measuredCoveragePercent:
        service.requests > 0 ? roundPercent((service.measured / service.requests) * 100) : 0,
    })),
  };
};

const computeAdminOverview = async (range, now, signal) => {
  const requestStartedAt = Date.now();
  const aggregateOptions = signal ? { ...AGGREGATE_OPTIONS, signal } : AGGREGATE_OPTIONS;
  const memoryBefore = process.memoryUsage().heapUsed;
  const selectedStartedAt = requestStartedAt;

  const [selectedResult, totalRegisteredUsers, serviceUsage] = await Promise.all([
    streamInteractionBuckets(range, aggregateOptions),
    User.countDocuments({}).setOptions({ maxTimeMS: AGGREGATE_OPTIONS.maxTimeMS, signal }),
    aggregateServiceUsage(range, aggregateOptions),
  ]);
  const selectedDurationMs = Date.now() - selectedStartedAt;
  const comparisonStartedAt = Date.now();
  const comparisonOptions = {
    ...aggregateOptions,
    maxTimeMS: Math.max(1, AGGREGATE_OPTIONS.maxTimeMS - selectedDurationMs),
  };
  const comparisonResults = await Transaction.aggregate(
    buildComparisonPipeline(range),
    comparisonOptions,
  );
  const comparisonDurationMs = Date.now() - comparisonStartedAt;

  const datasets = selectedResult.datasets;
  const lookupMaxTimeMS = Math.max(
    1,
    AGGREGATE_OPTIONS.maxTimeMS - (Date.now() - requestStartedAt),
  );
  const lookupOptions = { ...aggregateOptions, maxTimeMS: lookupMaxTimeMS };
  const [adoptionCohorts, agentNames] = await Promise.all([
    aggregateAdoption(Array.from(datasets.activeUsers.values()), range, lookupOptions),
    resolveAgentNames(datasets.topAgents, signal, lookupMaxTimeMS),
  ]);

  logger.info('[AdminOverview] Live analytics completed', {
    dayCount: range.dayCount,
    streamedBucketCount: selectedResult.bucketCount,
    selectedDurationMs,
    comparisonDurationMs,
    totalDurationMs: Date.now() - requestStartedAt,
    heapDeltaBytes: process.memoryUsage().heapUsed - memoryBefore,
  });

  const comparison = comparisonResults[0] ?? {};
  const selected = normalizeSummary(
    { ...datasets.totals, latestTransactionAt: datasets.latestTransactionAt },
    datasets.activeUsers.size,
    datasets.conversationCount,
  );
  const previous = normalizeSummary(
    comparison.summary?.[0],
    comparison.activeUsers?.[0]?.count,
    comparison.conversations?.[0]?.count,
  );
  const dailyActivity = zeroFillDailyActivity(datasets.dailyActivity, range);
  const heatmap = zeroFillHeatmap(datasets.heatmap, range);
  const modelUsage = datasets.modelUsage.map((item) => ({
    model: item._id,
    tokens: item.tokens,
    interactions: item.interactions,
    activeUsers: item.activeUsers,
    percentage: selected.tokens > 0 ? roundPercent((item.tokens / selected.tokens) * 100) : 0,
    tokenCount: item.tokens,
    transactionCount: item.interactions,
  }));
  const endpointUsage = datasets.endpointUsage.map((item) => ({
    endpoint: item._id,
    tokenCount: item.tokens,
    transactionCount: item.interactions,
  }));
  const workloadUsage = datasets.workloadUsage.map((item) => ({
    workload: item._id,
    tokens: item.tokens,
    interactions: item.interactions,
    activeUsers: item.activeUsers,
    percentage: selected.tokens > 0 ? roundPercent((item.tokens / selected.tokens) * 100) : 0,
  }));
  const topAgents = datasets.topAgents.map((item) => ({
    agentId: item._id,
    name: agentNames.get(item._id) ?? item._id,
    interactions: item.interactions,
    tokens: item.tokens,
    activeUsers: item.activeUsers,
    usageCount: item.interactions,
    tokenCount: item.tokens,
  }));
  const activeUsersToday = datasets.activeTodayCount;
  const burnRate = Math.round(selected.tokens / range.dayCount);

  return {
    dateRange: {
      startDate: range.selectedStart.toISOString(),
      endDate: new Date(range.selectedEndExclusive.getTime() - 1).toISOString(),
      comparisonStartDate: range.comparisonStart.toISOString(),
      comparisonEndDate: new Date(range.comparisonEndExclusive.getTime() - 1).toISOString(),
      timezone: NOVA_BUSINESS_TIME_ZONE,
      dayCount: range.dayCount,
    },
    freshness: {
      generatedAt: now.toISOString(),
      latestTransactionAt: selected.latestTransactionAt?.toISOString?.() ?? null,
      latestServiceEventAt: serviceUsage.latestServiceEventAt?.toISOString?.() ?? null,
    },
    summary: {
      totalRegisteredUsers,
      activeUsersToday,
      activeUsersSelected: selected.activeUsers,
      activeUsersPrevious: previous.activeUsers,
      totalConversations: selected.conversations,
      totalInteractions: selected.interactions,
      totalTokens: selected.tokens,
      ptuTokens: selected.ptuTokens,
      billableTokens: selected.billableTokens,
    },
    adoption: {
      activeRatePercent:
        totalRegisteredUsers > 0
          ? roundPercent((selected.activeUsers / totalRegisteredUsers) * 100)
          : 0,
      activeUsersChangePercent: percentageChange(selected.activeUsers, previous.activeUsers),
      conversationsChangePercent: percentageChange(selected.conversations, previous.conversations),
      interactionsChangePercent: percentageChange(selected.interactions, previous.interactions),
      conversationsPerActiveUser:
        selected.activeUsers > 0 ? roundPercent(selected.conversations / selected.activeUsers) : 0,
      interactionsPerActiveUser:
        selected.activeUsers > 0 ? roundPercent(selected.interactions / selected.activeUsers) : 0,
      newUsers: adoptionCohorts.newUsers,
      returningUsers: adoptionCohorts.returningUsers,
    },
    dailyActivity,
    heatmap,
    modelUsage,
    endpointUsage,
    workloadUsage,
    billingUsage: {
      ptuTokens: selected.ptuTokens,
      billableTokens: selected.billableTokens,
      unknownTokens: selected.unknownTokens,
      ptuPercentage:
        selected.tokens > 0 ? roundPercent((selected.ptuTokens / selected.tokens) * 100) : 0,
      billablePercentage:
        selected.tokens > 0 ? roundPercent((selected.billableTokens / selected.tokens) * 100) : 0,
    },
    topAgents,
    serviceUsage: serviceUsage.services,
    anomalies: buildAnomalies(dailyActivity),

    totalUsers: totalRegisteredUsers,
    activeUsersToday,
    activeUsersWeek: selected.activeUsers,
    totalConversations: selected.conversations,
    burnRate,
    dailyUsage: dailyActivity.map((day) => ({
      date: day.date,
      tokens: day.tokens,
      transactions: day.interactions,
      conversations: day.conversations,
    })),
  };
};

const createAbortError = () => {
  const error = new Error('This operation was aborted');
  error.name = 'AbortError';
  error.code = 'ABORT_ERR';
  return error;
};

const getOverviewCache = () => getLogStores(CacheKeys.CONFIG_STORE);

const buildOverviewCacheKey = (range) =>
  scopedCacheKey(`admin_overview:${CACHE_KEY_VERSION}:${range.startDate}:${range.endDate}`);

const readCachedOverview = async (cacheKey) => {
  try {
    return (await getOverviewCache().get(cacheKey)) ?? null;
  } catch (error) {
    logger.warn('[AdminOverview] Cache read failed', { error: error.message });
    return null;
  }
};

const cacheOverview = async (cacheKey, overview) => {
  try {
    await getOverviewCache().set(cacheKey, overview, CACHE_TTL_MS);
  } catch (error) {
    logger.warn('[AdminOverview] Cache write failed', { error: error.message });
  }
};

const releaseInFlightSubscriber = (entry, subscriber) => {
  entry.subscribers.delete(subscriber);
  if (
    entry.subscribers.size === 0 &&
    inFlightOverviewRequests.get(entry.cacheKey) === entry &&
    !entry.controller.signal.aborted
  ) {
    entry.controller.abort();
  }
};

const awaitInFlightOverview = (entry, signal) => {
  const subscriber = Symbol('admin-overview-subscriber');
  entry.subscribers.add(subscriber);

  if (signal?.aborted) {
    releaseInFlightSubscriber(entry, subscriber);
    return Promise.reject(createAbortError());
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      signal?.removeEventListener('abort', handleAbort);
      releaseInFlightSubscriber(entry, subscriber);
    };
    const handleAbort = () => {
      cleanup();
      reject(createAbortError());
    };

    signal?.addEventListener('abort', handleAbort, { once: true });
    entry.promise.then(
      (overview) => {
        cleanup();
        resolve(overview);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
};

const createInFlightOverview = (cacheKey, range, now) => {
  const controller = new AbortController();
  const entry = {
    cacheKey,
    controller,
    subscribers: new Set(),
    promise: null,
  };

  entry.promise = computeAdminOverview(range, now, controller.signal)
    .then(async (overview) => {
      await cacheOverview(cacheKey, overview);
      return overview;
    })
    .finally(() => {
      if (inFlightOverviewRequests.get(cacheKey) === entry) {
        inFlightOverviewRequests.delete(cacheKey);
      }
    });
  inFlightOverviewRequests.set(cacheKey, entry);
  return entry;
};

const getAdminOverview = async (query = {}, now = new Date(), signal) => {
  const range = resolveAdminOverviewRange(query, now);
  if (!CACHE_ENABLED) {
    return computeAdminOverview(range, now, signal);
  }
  if (signal?.aborted) {
    throw createAbortError();
  }

  const cacheKey = buildOverviewCacheKey(range);
  const cached = await readCachedOverview(cacheKey);
  if (signal?.aborted) {
    throw createAbortError();
  }
  if (cached !== null) {
    logger.info('[AdminOverview] Cache hit', { dayCount: range.dayCount });
    return cached;
  }

  const existing = inFlightOverviewRequests.get(cacheKey);
  const entry = existing ?? createInFlightOverview(cacheKey, range, now);
  logger.info('[AdminOverview] Cache miss', {
    coalesced: existing != null,
    dayCount: range.dayCount,
  });
  return awaitInFlightOverview(entry, signal);
};

module.exports = {
  AGGREGATE_OPTIONS,
  CACHE_ENABLED,
  CACHE_TTL_MS,
  CURSOR_BATCH_SIZE,
  MAX_RANGE_DAYS,
  USAGE_TOKEN_TYPES,
  awaitInFlightOverview,
  buildComparisonPipeline,
  buildInteractionBucketPipeline,
  buildOverviewCacheKey,
  computeAdminOverview,
  consumeInteractionBucket,
  createInFlightOverview,
  createInteractionAccumulator,
  finalizeInteractionAccumulator,
  getAdminOverview,
  inFlightOverviewRequests,
  reduceInteractionBuckets,
  resolveAdminOverviewRange,
  streamInteractionBuckets,
  zeroFillDailyActivity,
  zeroFillHeatmap,
};
