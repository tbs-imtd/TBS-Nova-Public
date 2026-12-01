const { User, Transaction, Conversation, Agent, ServiceUsageEvent } = require('~/db/models');
const {
  NOVA_BUSINESS_TIME_ZONE,
  addNovaCalendarDays,
  countNovaBusinessDays,
  getNovaBusinessDateKey,
  getNovaBusinessDayProgress,
  getNovaBusinessDayStart,
  getNovaBusinessMonth,
  isNovaBusinessDay,
} = require('librechat-data-provider');

const CREDITS_PER_CAD = 1_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 90;
const LOOKUP_BATCH_SIZE = 500;
const LOOKUP_CONCURRENCY = 4;
const AGGREGATE_OPTIONS = Object.freeze({
  allowDiskUse: true,
  maxTimeMS: 120_000,
});

const WORKLOAD_BY_ASSIGNMENT_ROLE = Object.freeze({
  title_generation: 'Title generation',
  memory_agent: 'Memory',
  protected_b_default_agent: 'Protected B',
  protected_b_source_analysis: 'Protected B',
  protected_b_knowledge_base: 'Protected B',
  work_default: 'Work',
  chat_default: 'Chat',
});

const finopsValueExpr = {
  $abs: {
    $ifNull: ['$finopsTokenValue', '$tokenValue'],
  },
};

const rawTokenExpr = { $abs: { $ifNull: ['$rawAmount', 0] } };

const roundCAD = (value) => Math.round((value / CREDITS_PER_CAD) * 100) / 100;
const roundPercent = (value) => Math.round(value * 10) / 10;

const parseDate = (value) => {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const normalizeFilter = (value) => {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized === '' || normalized === 'all' ? null : normalized;
};

const assertBoundedDateRange = (start, end, label) => {
  if (start > end) {
    throw new RangeError(`${label} start date must be on or before its end date`);
  }

  const startDate = getNovaBusinessDateKey(start);
  const endDate = getNovaBusinessDateKey(end);
  let count = 0;
  for (let date = startDate; date <= endDate; date = addNovaCalendarDays(date, 1)) {
    count += 1;
    if (count > MAX_RANGE_DAYS) {
      throw new RangeError(`${label} date range cannot exceed ${MAX_RANGE_DAYS} calendar days`);
    }
  }
};

const resolveDateRanges = (query, now = new Date()) => {
  const currentDate = getNovaBusinessDateKey(now);
  const startOfMonth = getNovaBusinessDayStart(`${currentDate.slice(0, 7)}-01`);
  const currentStart = parseDate(query.startDate) ?? startOfMonth;
  const currentEnd = parseDate(query.endDate) ?? now;
  const currentDuration = Math.max(DAY_MS, currentEnd.getTime() - currentStart.getTime());
  const defaultCompareEnd = new Date(currentStart.getTime() - 1);
  const defaultCompareStart = new Date(defaultCompareEnd.getTime() - currentDuration);
  const comparisonStart = parseDate(query.compareStartDate) ?? defaultCompareStart;
  const comparisonEnd = parseDate(query.compareEndDate) ?? defaultCompareEnd;

  assertBoundedDateRange(currentStart, currentEnd, 'Current');
  assertBoundedDateRange(comparisonStart, comparisonEnd, 'Comparison');

  return {
    current: { start: currentStart, end: currentEnd },
    comparison: {
      start: comparisonStart,
      end: comparisonEnd,
    },
  };
};

const buildUsageTypeExpr = () => ({
  $switch: {
    branches: [
      { case: { $eq: ['$isPtuBacked', true] }, then: 'ptu' },
      { case: { $eq: ['$isPtuBacked', false] }, then: 'billable' },
    ],
    default: {
      $cond: [
        {
          $and: [
            { $ne: [rawTokenExpr, 0] },
            { $eq: [finopsValueExpr, 0] },
            { $eq: [{ $abs: { $ifNull: ['$tokenValue', 0] } }, 0] },
          ],
        },
        'ptu',
        'billable',
      ],
    },
  },
});

const classifyWorkload = ({ context, assignmentRole, agentName, conversationSpec, agentId }) => {
  const fromRole = WORKLOAD_BY_ASSIGNMENT_ROLE[assignmentRole];
  if (fromRole) {
    return fromRole;
  }

  const normalizedContext = (context ?? '').toLowerCase();
  if (normalizedContext === 'title') {
    return 'Title generation';
  }
  if (normalizedContext === 'summarization' || normalizedContext === 'memory') {
    return 'Memory';
  }
  if (/protected\s*b/i.test(agentName ?? '')) {
    return 'Protected B';
  }
  if (/work/i.test(conversationSpec ?? '')) {
    return 'Work';
  }
  if (agentId) {
    return 'Agent';
  }
  return 'Chat';
};

const buildCompactPipeline = ({ start, end, filters, accountTypeUserIds }) => {
  const initialMatch = {
    createdAt: { $gte: start, $lte: end },
    tokenType: { $ne: 'credits' },
  };

  if (filters.model) {
    initialMatch.model = filters.model;
  }
  if (accountTypeUserIds) {
    initialMatch.user = { $in: accountTypeUserIds };
  }

  const pipeline = [
    { $match: initialMatch },
    {
      $project: {
        user: 1,
        conversationId: 1,
        agent_id: 1,
        model: 1,
        context: 1,
        createdAt: 1,
        assignmentRole: 1,
        isPtuBacked: 1,
        finopsTokenValue: 1,
        tokenValue: 1,
        rawAmount: 1,
      },
    },
    {
      $set: {
        usageType: buildUsageTypeExpr(),
        normalizedModel: { $ifNull: ['$model', 'Unknown'] },
        finopsValue: finopsValueExpr,
        rawTokens: rawTokenExpr,
        day: {
          $dateToString: {
            format: '%Y-%m-%d',
            date: '$createdAt',
            timezone: NOVA_BUSINESS_TIME_ZONE,
          },
        },
      },
    },
  ];

  if (filters.usageType) {
    pipeline.push({ $match: { usageType: filters.usageType } });
  }
  if (filters.workload === 'Title generation') {
    pipeline.push({ $match: { context: 'title' } });
  } else if (filters.workload === 'Memory') {
    pipeline.push({ $match: { context: { $in: ['summarization', 'memory'] } } });
  }

  pipeline.push({
    $group: {
      _id: {
        user: '$user',
        conversationId: {
          $cond: [
            {
              $in: [{ $ifNull: ['$assignmentRole', ''] }, Object.keys(WORKLOAD_BY_ASSIGNMENT_ROLE)],
            },
            null,
            '$conversationId',
          ],
        },
        agent_id: '$agent_id',
        model: '$normalizedModel',
        context: '$context',
        usageType: '$usageType',
        assignmentRole: '$assignmentRole',
        day: '$day',
      },
      finopsValue: { $sum: '$finopsValue' },
      rawTokens: { $sum: '$rawTokens' },
      transactions: { $sum: 1 },
    },
  });

  return pipeline;
};

const chunkItems = (items, size) => {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
};

const uniqueIds = (values) => {
  const seen = new Set();
  const unique = [];
  for (const value of values) {
    if (value == null || value === '') {
      continue;
    }
    const key = String(value);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(value);
  }
  return unique;
};

const findInIdBatches = async (Model, field, ids, projection) => {
  const unique = uniqueIds(ids);
  if (unique.length === 0) {
    return [];
  }

  const batches = chunkItems(unique, LOOKUP_BATCH_SIZE);
  const docs = [];
  for (let index = 0; index < batches.length; index += LOOKUP_CONCURRENCY) {
    const found = await Promise.all(
      batches.slice(index, index + LOOKUP_CONCURRENCY).map((chunk) =>
        Model.find({ [field]: { $in: chunk } })
          .select(projection)
          .lean(),
      ),
    );
    for (const batch of found) {
      docs.push(...batch);
    }
  }
  return docs;
};

const addDimension = (map, key, row) => {
  const dimensionKey = key ?? 'Unknown';
  let entry = map.get(dimensionKey);
  if (!entry) {
    entry = {
      totalTokenValue: 0,
      totalRawTokens: 0,
      transactionCount: 0,
      users: new Set(),
    };
    map.set(dimensionKey, entry);
  }
  entry.totalTokenValue += row.finopsValue;
  entry.totalRawTokens += row.rawTokens;
  entry.transactionCount += row.transactions;
  if (row.userId != null) {
    entry.users.add(String(row.userId));
  }
};

const sortBySpendThenId = (left, right) => {
  const spendDiff = (right.totalTokenValue ?? 0) - (left.totalTokenValue ?? 0);
  if (spendDiff !== 0) {
    return spendDiff;
  }
  return String(left._id ?? '').localeCompare(String(right._id ?? ''));
};

const toDimensionArray = (map) =>
  Array.from(map.entries())
    .map(([id, entry]) => ({
      _id: id,
      totalTokenValue: entry.totalTokenValue,
      totalRawTokens: entry.totalRawTokens,
      transactionCount: entry.transactionCount,
      userCount: entry.users.size,
    }))
    .sort(sortBySpendThenId);

const toTrendArray = (map) =>
  Array.from(map.entries())
    .map(([id, entry]) => ({
      _id: id,
      totalTokenValue: entry.totalTokenValue,
      totalRawTokens: entry.totalRawTokens,
    }))
    .sort((left, right) => String(left._id).localeCompare(String(right._id)));

const toUsageTrendArray = (map) =>
  Array.from(map.entries())
    .map(([date, tokens]) => ({ date, ...tokens }))
    .sort((left, right) => left.date.localeCompare(right.date));

const createEmptyFacetResult = (includeDetails) => {
  const result = {
    summary: [],
    byModel: [],
    byAccountType: [],
    byWorkload: [],
    byUsageType: [],
    dailyTrend: [],
    dailyUsageTrend: [],
  };
  if (!includeDetails) {
    return result;
  }
  return {
    ...result,
    topSpenders: [],
    byAgent: [],
    costFlow: [],
    details: [],
  };
};

const createEmptyServiceUsage = () => ({
  shadowOnly: true,
  pricingStatus: 'pending_pricing',
  events: 0,
  measuredEvents: 0,
  successfulEvents: 0,
  activeUsers: 0,
  totalDurationMs: 0,
  averageDurationMs: 0,
  byOperation: [],
  coverage: [],
  usageTotals: [],
  services: [
    { service: 'rag', coverage: 'awaiting_data', events: 0 },
    { service: 'code_interpreter', coverage: 'awaiting_data', events: 0 },
  ],
});

const buildFacetResult = (rows, includeDetails) => {
  if (rows.length === 0) {
    return createEmptyFacetResult(includeDetails);
  }

  const summary = {
    totalTokenValue: 0,
    totalRawTokens: 0,
    transactions: 0,
    users: new Set(),
  };
  const byModel = new Map();
  const byAccountType = new Map();
  const byWorkload = new Map();
  const byUsageType = new Map();
  const dailyTrend = new Map();
  const dailyUsageTrend = new Map();
  const topSpenders = new Map();
  const byAgent = new Map();
  const costFlow = new Map();
  const details = new Map();

  for (const row of rows) {
    summary.totalTokenValue += row.finopsValue;
    summary.totalRawTokens += row.rawTokens;
    summary.transactions += row.transactions;
    if (row.userId != null) {
      summary.users.add(String(row.userId));
    }

    addDimension(byModel, row.model, row);
    addDimension(byAccountType, row.accountType, row);
    addDimension(byWorkload, row.workload, row);
    addDimension(byUsageType, row.usageType, row);
    addDimension(dailyTrend, row.day, row);
    const usageTrend = dailyUsageTrend.get(row.day) ?? { billableTokens: 0, ptuTokens: 0 };
    if (row.usageType === 'ptu') {
      usageTrend.ptuTokens += row.rawTokens;
    } else {
      usageTrend.billableTokens += row.rawTokens;
    }
    dailyUsageTrend.set(row.day, usageTrend);

    if (!includeDetails) {
      continue;
    }

    const userKey = String(row.userId ?? '');
    let spender = topSpenders.get(userKey);
    if (!spender) {
      spender = {
        _id: row.userId,
        name: row.name,
        email: row.email,
        accountType: row.accountType,
        totalTokenValue: 0,
        totalRawTokens: 0,
      };
      topSpenders.set(userKey, spender);
    }
    spender.totalTokenValue += row.finopsValue;
    spender.totalRawTokens += row.rawTokens;

    const agentKey = row.agentId ? String(row.agentId) : '__direct__';
    let agent = byAgent.get(agentKey);
    if (!agent) {
      agent = {
        _id: agentKey,
        agentName: row.agentName ?? 'Direct chat',
        totalTokenValue: 0,
        transactionCount: 0,
      };
      byAgent.set(agentKey, agent);
    }
    agent.totalTokenValue += row.finopsValue;
    agent.transactionCount += row.transactions;

    const flowKey = `${row.accountType}\0${row.workload}\0${row.model}\0${row.usageType}`;
    let flow = costFlow.get(flowKey);
    if (!flow) {
      flow = {
        _id: {
          accountType: row.accountType,
          workload: row.workload,
          model: row.model,
          usageType: row.usageType,
        },
        totalTokenValue: 0,
        totalRawTokens: 0,
      };
      costFlow.set(flowKey, flow);
    }
    flow.totalTokenValue += row.finopsValue;
    flow.totalRawTokens += row.rawTokens;

    const detailKey = `${userKey}\0${row.accountType}\0${row.workload}\0${row.model}\0${row.usageType}`;
    let detail = details.get(detailKey);
    if (!detail) {
      detail = {
        _id: {
          user: row.userId,
          accountType: row.accountType,
          workload: row.workload,
          model: row.model,
          usageType: row.usageType,
        },
        name: row.name,
        email: row.email,
        totalTokenValue: 0,
        totalRawTokens: 0,
        transactions: 0,
      };
      details.set(detailKey, detail);
    }
    detail.totalTokenValue += row.finopsValue;
    detail.totalRawTokens += row.rawTokens;
    detail.transactions += row.transactions;
  }

  const result = {
    summary: [
      {
        totalTokenValue: summary.totalTokenValue,
        totalRawTokens: summary.totalRawTokens,
        transactions: summary.transactions,
        activeUsers: summary.users.size,
      },
    ],
    byModel: toDimensionArray(byModel),
    byAccountType: toDimensionArray(byAccountType),
    byWorkload: toDimensionArray(byWorkload),
    byUsageType: toDimensionArray(byUsageType),
    dailyTrend: toTrendArray(dailyTrend),
    dailyUsageTrend: toUsageTrendArray(dailyUsageTrend),
  };

  if (!includeDetails) {
    return result;
  }

  return {
    ...result,
    topSpenders: Array.from(topSpenders.values()).sort(sortBySpendThenId).slice(0, 20),
    byAgent: Array.from(byAgent.values()).sort(sortBySpendThenId).slice(0, 10),
    costFlow: Array.from(costFlow.values()).sort(sortBySpendThenId).slice(0, 100),
    details: Array.from(details.values())
      .sort((left, right) => {
        const spendDiff = sortBySpendThenId(left, right);
        if (spendDiff !== 0) {
          return spendDiff;
        }
        return String(left._id.user ?? '').localeCompare(String(right._id.user ?? ''));
      })
      .slice(0, 100),
  };
};

const loadDimensionDocs = async (compactRows) => {
  const userIds = [];
  const conversationIds = [];
  const agentIds = [];

  for (const row of compactRows) {
    userIds.push(row._id.user);
    conversationIds.push(row._id.conversationId);
    agentIds.push(row._id.agent_id);
  }

  const [users, conversations, agents] = await Promise.all([
    findInIdBatches(User, '_id', userIds, 'name email accountType'),
    findInIdBatches(Conversation, 'conversationId', conversationIds, 'conversationId spec'),
    findInIdBatches(Agent, 'id', agentIds, 'id name'),
  ]);

  return {
    usersById: new Map(users.map((user) => [String(user._id), user])),
    conversationsById: new Map(
      conversations.map((conversation) => [conversation.conversationId, conversation]),
    ),
    agentsById: new Map(agents.map((agent) => [agent.id, agent])),
  };
};

const enrichCompactRows = (compactRows, dimensions, filters) => {
  const enriched = [];

  for (const row of compactRows) {
    const user = dimensions.usersById.get(String(row._id.user ?? ''));
    const conversation = dimensions.conversationsById.get(row._id.conversationId);
    const agent = dimensions.agentsById.get(row._id.agent_id);
    const accountType = user?.accountType ?? 'Unknown';
    const workload = classifyWorkload({
      context: row._id.context,
      assignmentRole: row._id.assignmentRole,
      agentName: agent?.name,
      conversationSpec: conversation?.spec,
      agentId: row._id.agent_id,
    });

    if (filters.accountType && accountType !== filters.accountType) {
      continue;
    }
    if (filters.workload && workload !== filters.workload) {
      continue;
    }

    enriched.push({
      userId: row._id.user,
      name: user?.name,
      email: user?.email,
      accountType,
      workload,
      model: row._id.model ?? 'Unknown',
      usageType: row._id.usageType,
      day: row._id.day,
      agentId: row._id.agent_id,
      agentName: agent?.name,
      finopsValue: row.finopsValue ?? 0,
      rawTokens: row.rawTokens ?? 0,
      transactions: row.transactions ?? 0,
    });
  }

  return enriched;
};

const aggregateRange = async ({
  range,
  filters,
  includeDetails,
  accountTypeUserIds,
  aggregateOptions = AGGREGATE_OPTIONS,
}) => {
  const pipeline = buildCompactPipeline({
    start: range.start,
    end: range.end,
    filters,
    accountTypeUserIds,
  });
  const compactRows = await Transaction.aggregate(pipeline, aggregateOptions);
  if (compactRows.length === 0) {
    return createEmptyFacetResult(includeDetails);
  }

  const dimensions = await loadDimensionDocs(compactRows);
  const enrichedRows = enrichCompactRows(compactRows, dimensions, filters);
  return buildFacetResult(enrichedRows, includeDetails);
};

const buildServiceWorkloadMatch = (workload) => {
  if (workload === 'Protected B') {
    return { classification: 'protected_b' };
  }
  if (workload === 'Work') {
    return { interactionMode: 'work' };
  }
  if (workload === 'Chat') {
    return { interactionMode: 'chat' };
  }
  return null;
};

const aggregateServiceUsage = async ({
  range,
  filters,
  accountTypeUserIds,
  aggregateOptions = AGGREGATE_OPTIONS,
}) => {
  const match = { occurredAt: { $gte: range.start, $lte: range.end } };
  if (accountTypeUserIds) {
    match.user = { $in: accountTypeUserIds };
  }
  const workloadMatch = buildServiceWorkloadMatch(filters.workload);
  if (workloadMatch) {
    Object.assign(match, workloadMatch);
  } else if (
    filters.workload === 'Title generation' ||
    filters.workload === 'Memory' ||
    filters.workload === 'Agent'
  ) {
    return createEmptyServiceUsage();
  }

  const pipeline = [
    { $match: match },
    {
      $facet: {
        summary: [
          {
            $group: {
              _id: null,
              events: { $sum: 1 },
              measuredEvents: {
                $sum: { $cond: [{ $eq: ['$coverage', 'measured'] }, 1, 0] },
              },
              successfulEvents: {
                $sum: { $cond: [{ $eq: ['$outcome', 'success'] }, 1, 0] },
              },
              totalDurationMs: { $sum: { $ifNull: ['$durationMs', 0] } },
            },
          },
        ],
        activeUsers: [{ $group: { _id: '$user' } }, { $count: 'count' }],
        byOperation: [
          {
            $group: {
              _id: { service: '$service', operation: '$operation' },
              events: { $sum: 1 },
              successfulEvents: {
                $sum: { $cond: [{ $eq: ['$outcome', 'success'] }, 1, 0] },
              },
              totalDurationMs: { $sum: { $ifNull: ['$durationMs', 0] } },
              averageDurationMs: { $avg: '$durationMs' },
            },
          },
          { $sort: { events: -1, '_id.operation': 1 } },
        ],
        byCoverage: [
          { $group: { _id: '$coverage', events: { $sum: 1 } } },
          { $sort: { events: -1, _id: 1 } },
        ],
        byService: [
          {
            $group: {
              _id: '$service',
              events: { $sum: 1 },
              measuredEvents: {
                $sum: { $cond: [{ $eq: ['$coverage', 'measured'] }, 1, 0] },
              },
            },
          },
        ],
        usageTotals: [
          { $unwind: '$usage' },
          {
            $group: {
              _id: { metric: '$usage.metric', unit: '$usage.unit' },
              value: { $sum: '$usage.value' },
            },
          },
          { $sort: { '_id.metric': 1 } },
        ],
      },
    },
  ];

  const [result] = await ServiceUsageEvent.aggregate(pipeline, aggregateOptions);
  const summary = result?.summary?.[0] ?? {};
  const events = summary.events ?? 0;
  const measuredEvents = summary.measuredEvents ?? 0;
  const totalDurationMs = Math.round((summary.totalDurationMs ?? 0) * 10) / 10;

  return {
    shadowOnly: true,
    pricingStatus: 'pending_pricing',
    events,
    measuredEvents,
    successfulEvents: summary.successfulEvents ?? 0,
    activeUsers: result?.activeUsers?.[0]?.count ?? 0,
    totalDurationMs,
    averageDurationMs: events > 0 ? Math.round((totalDurationMs / events) * 10) / 10 : 0,
    byOperation: (result?.byOperation ?? []).map((item) => ({
      service: item._id.service,
      operation: item._id.operation,
      events: item.events,
      successfulEvents: item.successfulEvents,
      totalDurationMs: Math.round((item.totalDurationMs ?? 0) * 10) / 10,
      averageDurationMs: Math.round((item.averageDurationMs ?? 0) * 10) / 10,
    })),
    coverage: (result?.byCoverage ?? []).map((item) => ({
      coverage: item._id,
      events: item.events,
      percentage: events > 0 ? roundPercent((item.events / events) * 100) : 0,
    })),
    usageTotals: (result?.usageTotals ?? []).map((item) => ({
      metric: item._id.metric,
      unit: item._id.unit,
      value: item.value,
    })),
    services: ['rag', 'code_interpreter'].map((service) => {
      const serviceUsage = (result?.byService ?? []).find((item) => item._id === service);
      return {
        service,
        coverage: (serviceUsage?.measuredEvents ?? 0) > 0 ? 'measured' : 'awaiting_data',
        events: serviceUsage?.events ?? 0,
      };
    }),
  };
};

const normalizeSummary = (result) => {
  const summary = result.summary?.[0] ?? {};
  return {
    totalTokenValue: summary.totalTokenValue ?? 0,
    totalSpendCAD: roundCAD(summary.totalTokenValue ?? 0),
    totalTokens: summary.totalRawTokens ?? 0,
    transactions: summary.transactions ?? 0,
    activeUsers: summary.activeUsers ?? 0,
  };
};

const normalizeDimension = (items, totalTokenValue, labelKey) =>
  (items ?? []).map((item) => ({
    [labelKey]: item._id ?? 'Unknown',
    spendCAD: roundCAD(item.totalTokenValue ?? 0),
    tokens: item.totalRawTokens ?? 0,
    transactionCount: item.transactionCount ?? 0,
    userCount: item.userCount ?? 0,
    percentage:
      totalTokenValue > 0 ? roundPercent(((item.totalTokenValue ?? 0) / totalTokenValue) * 100) : 0,
  }));

const normalizeTrend = (items) =>
  (items ?? []).map((item) => ({
    date: item._id,
    spendCAD: roundCAD(item.totalTokenValue ?? 0),
    tokens: item.totalRawTokens ?? 0,
  }));

const buildDimensionMap = (items, labelKey) =>
  new Map(items.map((item) => [item[labelKey], item.spendCAD]));

const calculateChangePercentage = (currentSpendCAD, comparisonSpendCAD) => {
  if (comparisonSpendCAD > 0) {
    return roundPercent(((currentSpendCAD - comparisonSpendCAD) / comparisonSpendCAD) * 100);
  }
  return currentSpendCAD > 0 ? 100 : 0;
};

const buildCostDrivers = ({ current, comparison }) => {
  const dimensions = [
    ['model', current.byModel, comparison.byModel],
    ['workload', current.byWorkload, comparison.byWorkload],
    ['accountType', current.byAccountType, comparison.byAccountType],
  ];
  const drivers = [];

  for (const [dimension, currentItems, comparisonItems] of dimensions) {
    const currentMap = buildDimensionMap(currentItems, dimension);
    const comparisonMap = buildDimensionMap(comparisonItems, dimension);
    const labels = new Set([...currentMap.keys(), ...comparisonMap.keys()]);

    for (const label of labels) {
      const currentSpendCAD = currentMap.get(label) ?? 0;
      const comparisonSpendCAD = comparisonMap.get(label) ?? 0;
      const changeCAD = Math.round((currentSpendCAD - comparisonSpendCAD) * 100) / 100;
      if (changeCAD === 0) {
        continue;
      }

      drivers.push({
        dimension,
        label,
        currentSpendCAD,
        comparisonSpendCAD,
        changeCAD,
        changePercentage: calculateChangePercentage(currentSpendCAD, comparisonSpendCAD),
      });
    }
  }

  const ranked = drivers.sort((a, b) => Math.abs(b.changeCAD) - Math.abs(a.changeCAD)).slice(0, 8);
  const totalAbsoluteChange = ranked.reduce((sum, driver) => sum + Math.abs(driver.changeCAD), 0);

  return ranked.map((driver) => ({
    ...driver,
    shareOfIdentifiedChange:
      totalAbsoluteChange > 0
        ? roundPercent((Math.abs(driver.changeCAD) / totalAbsoluteChange) * 100)
        : 0,
  }));
};

const normalizeRangeResult = (result) => {
  const summary = normalizeSummary(result);
  return {
    ...summary,
    byModel: normalizeDimension(result.byModel, summary.totalTokenValue, 'model'),
    byAccountType: normalizeDimension(result.byAccountType, summary.totalTokenValue, 'accountType'),
    byWorkload: normalizeDimension(result.byWorkload, summary.totalTokenValue, 'workload'),
    byUsageType: normalizeDimension(result.byUsageType, summary.totalTokenValue, 'usageType'),
    dailyTrend: normalizeTrend(result.dailyTrend),
    dailyUsageTrend: result.dailyUsageTrend ?? [],
  };
};

const getFinOpsWorkspace = async (query, now = new Date(), signal) => {
  const dateRanges = resolveDateRanges(query, now);
  const aggregateOptions = signal ? { ...AGGREGATE_OPTIONS, signal } : AGGREGATE_OPTIONS;
  const filters = {
    accountType: normalizeFilter(query.accountType),
    workload: normalizeFilter(query.workload),
    model: normalizeFilter(query.model),
    usageType: normalizeFilter(query.usageType),
  };
  const accountTypeUserIds = filters.accountType
    ? await User.distinct(
        '_id',
        { accountType: filters.accountType },
        { maxTimeMS: AGGREGATE_OPTIONS.maxTimeMS, ...(signal ? { signal } : {}) },
      )
    : null;
  const [currentRaw, comparisonRaw, serviceUsage] = await Promise.all([
    aggregateRange({
      range: dateRanges.current,
      filters,
      includeDetails: true,
      accountTypeUserIds,
      aggregateOptions,
    }),
    aggregateRange({
      range: dateRanges.comparison,
      filters,
      includeDetails: false,
      accountTypeUserIds,
      aggregateOptions,
    }),
    aggregateServiceUsage({
      range: dateRanges.current,
      filters,
      accountTypeUserIds,
      aggregateOptions,
    }),
  ]);
  const current = normalizeRangeResult(currentRaw);
  const comparison = normalizeRangeResult(comparisonRaw);
  const businessMonth = getNovaBusinessMonth(now);
  const selectedStartDate = getNovaBusinessDateKey(dateRanges.current.start);
  const selectedEndDate = getNovaBusinessDateKey(dateRanges.current.end);
  const effectiveEndDate =
    selectedEndDate < businessMonth.currentDate ? selectedEndDate : businessMonth.currentDate;
  const businessDaysElapsed = countNovaBusinessDays(selectedStartDate, effectiveEndDate);
  const shouldForecastCurrentMonth = query.forecastMode === 'monthToDate';
  const isCurrentMonthToDate =
    shouldForecastCurrentMonth &&
    selectedStartDate === `${businessMonth.currentDate.slice(0, 7)}-01` &&
    selectedEndDate === businessMonth.currentDate;
  const currentBusinessDayProgress = getNovaBusinessDayProgress(now);
  const weightCurrentBusinessDay =
    isCurrentMonthToDate && isNovaBusinessDay(businessMonth.currentDate);
  const forecastDaysElapsed = weightCurrentBusinessDay
    ? businessDaysElapsed - 1 + currentBusinessDayProgress
    : businessDaysElapsed;
  const currentBusinessDayRemaining = weightCurrentBusinessDay ? 1 - currentBusinessDayProgress : 0;
  const businessDayTokenValue = currentRaw.dailyTrend.reduce((sum, day) => {
    if (day._id < selectedStartDate || day._id > effectiveEndDate || !isNovaBusinessDay(day._id)) {
      return sum;
    }
    return sum + day.totalTokenValue;
  }, 0);
  const businessDaySpendCAD = businessDayTokenValue / CREDITS_PER_CAD;
  const burnRateCAD = forecastDaysElapsed > 0 ? businessDaySpendCAD / forecastDaysElapsed : 0;
  const daysRemaining = isCurrentMonthToDate
    ? businessMonth.businessDaysRemaining + currentBusinessDayRemaining
    : 0;
  const projectedMonthEndCAD = isCurrentMonthToDate
    ? current.totalSpendCAD + burnRateCAD * daysRemaining
    : current.totalSpendCAD;
  const totalChangeCAD = Math.round((current.totalSpendCAD - comparison.totalSpendCAD) * 100) / 100;
  const totalChangePercentage = calculateChangePercentage(
    current.totalSpendCAD,
    comparison.totalSpendCAD,
  );

  return {
    totalSpendCAD: current.totalSpendCAD,
    totalTokens: current.totalTokens,
    budgetCAD: null,
    budgetUtilization: null,
    todaySpendCAD: current.dailyTrend.at(-1)?.spendCAD ?? 0,
    weekSpendCAD:
      Math.round(current.dailyTrend.slice(-7).reduce((sum, day) => sum + day.spendCAD, 0) * 100) /
      100,
    burnRateCAD: Math.round(burnRateCAD * 100) / 100,
    projectedMonthEndCAD: Math.round(projectedMonthEndCAD * 100) / 100,
    daysRemaining,
    daysElapsed: forecastDaysElapsed,
    activeUsers: current.activeUsers,
    avgSpendPerUserCAD:
      current.activeUsers > 0
        ? Math.round((current.totalSpendCAD / current.activeUsers) * 100) / 100
        : 0,
    topModel:
      current.byModel.length > 0
        ? { model: current.byModel[0].model, spendCAD: current.byModel[0].spendCAD }
        : null,
    byModel: current.byModel,
    byAccountType: current.byAccountType.map(({ accountType, ...item }) => ({
      ...item,
      type: accountType,
    })),
    byWorkload: current.byWorkload,
    byUsageType: current.byUsageType,
    byAgent: (currentRaw.byAgent ?? []).map((item) => ({
      agentId: item._id === '__direct__' ? null : item._id,
      agentName: item.agentName ?? item._id,
      spendCAD: roundCAD(item.totalTokenValue ?? 0),
      percentage:
        current.totalTokenValue > 0
          ? roundPercent(((item.totalTokenValue ?? 0) / current.totalTokenValue) * 100)
          : 0,
    })),
    topSpenders: (currentRaw.topSpenders ?? []).map((item) => ({
      userId: item._id?.toString() ?? '',
      name: item.name,
      email: item.email,
      accountType: item.accountType,
      tokens: item.totalRawTokens ?? 0,
      spendCAD: roundCAD(item.totalTokenValue ?? 0),
      percentage:
        current.totalTokenValue > 0
          ? roundPercent(((item.totalTokenValue ?? 0) / current.totalTokenValue) * 100)
          : 0,
    })),
    dailyTrend: current.dailyTrend,
    dailyUsageTrend: current.dailyUsageTrend,
    comparison: {
      totalSpendCAD: comparison.totalSpendCAD,
      totalTokens: comparison.totalTokens,
      changeCAD: totalChangeCAD,
      changePercentage: totalChangePercentage,
      dailyTrend: comparison.dailyTrend,
      dateRange: {
        start: dateRanges.comparison.start.toISOString(),
        end: dateRanges.comparison.end.toISOString(),
      },
    },
    costDrivers: buildCostDrivers({ current, comparison }),
    costFlow: (currentRaw.costFlow ?? []).map((item) => ({
      accountType: item._id.accountType,
      workload: item._id.workload,
      model: item._id.model,
      usageType: item._id.usageType,
      spendCAD: roundCAD(item.totalTokenValue ?? 0),
      tokens: item.totalRawTokens ?? 0,
    })),
    details: (currentRaw.details ?? []).map((item) => ({
      userId: item._id.user?.toString() ?? '',
      name: item.name,
      email: item.email,
      accountType: item._id.accountType,
      workload: item._id.workload,
      model: item._id.model,
      usageType: item._id.usageType,
      tokens: item.totalRawTokens ?? 0,
      spendCAD: roundCAD(item.totalTokenValue ?? 0),
      transactions: item.transactions ?? 0,
    })),
    serviceUsage,
    availableFilters: {
      accountTypes: current.byAccountType.map((item) => item.accountType),
      workloads: current.byWorkload.map((item) => item.workload),
      models: current.byModel.map((item) => item.model),
    },
    dateRange: {
      start: dateRanges.current.start.toISOString(),
      end: dateRanges.current.end.toISOString(),
    },
  };
};

module.exports = {
  MAX_RANGE_DAYS,
  aggregateServiceUsage,
  buildCompactPipeline,
  buildCostDrivers,
  classifyWorkload,
  getFinOpsWorkspace,
  resolveDateRanges,
};
