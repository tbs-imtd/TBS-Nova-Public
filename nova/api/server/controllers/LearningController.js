const { isEnabled } = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const LearningEvent = require('~/models/LearningEvent');
const {
  isKnownModuleId,
  isKnownPathId,
  isKnownLabId,
  isKnownKnowledgeCheckId,
  isKnownHelpId,
} = require('~/server/services/learningContentManifest');

const ALLOWED_AUDIENCES = new Set(['beginner', 'intermediate', 'pro']);
const ALLOWED_RESULTS = new Set(['correct', 'incorrect']);
const DEFAULT_SOURCES = ['learning_hub', 'faq', 'contextual_help'];
const ALLOWED_SOURCES = new Set(DEFAULT_SOURCES);
const MINIMUM_COHORT_SIZE = 5;
/**
 * Progress lifecycle events are derived server-side from learning progress
 * transitions (see LearningProgressController) and cannot be written through
 * the client events route — this both deduplicates them and prevents spoofing.
 */
const SERVER_DERIVED_EVENT_NAMES = new Set([
  'path_started',
  'path_completed',
  'module_completed',
  'lab_started',
  'lab_completed',
  'knowledge_check_result',
  'progress_resumed',
  'progress_reset',
]);
const ALLOWED_EVENT_NAMES = new Set([
  'hub_opened',
  'module_opened',
  'template_copied',
  'template_tried',
  'resource_opened',
  ...SERVER_DERIVED_EVENT_NAMES,
  'faq_result_opened',
  'contextual_help_navigation',
]);
const OUTCOME_FAMILY_METRICS = new Map([
  ['paths', ['paths.started', 'paths.completed']],
  ['modules', ['modules.completed']],
  ['labs', ['labs.started', 'labs.completed']],
  [
    'knowledgeChecks',
    ['knowledgeChecks.attempts', 'knowledgeChecks.correct', 'knowledgeChecks.incorrect'],
  ],
  ['progress', ['progress.resumed', 'progress.reset']],
  ['help', ['help.faqResultsOpened', 'help.contextualNavigations']],
]);
const OUTCOME_FAMILIES = Array.from(OUTCOME_FAMILY_METRICS.keys());
const EVENT_NAME_PATTERN = /^[a-z0-9_:-]{2,64}$/;
const CONTENT_ID_PATTERN = /^[a-z0-9][a-z0-9_.:-]{1,79}$/;
const SOURCE_PATTERN = /^[a-z0-9_:-]{2,64}$/;
const LOCALE_PATTERN = /^[a-zA-Z0-9_-]{2,16}$/;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;

const EVENT_FIELD_REQUIREMENTS = new Map([
  ['module_opened', ['moduleId']],
  ['template_copied', ['moduleId']],
  ['template_tried', ['moduleId']],
  ['path_started', ['pathId']],
  ['path_completed', ['pathId']],
  ['module_completed', ['moduleId']],
  ['lab_started', ['labId']],
  ['lab_completed', ['labId']],
  ['knowledge_check_result', ['knowledgeCheckId', 'result']],
  ['faq_result_opened', ['helpId']],
  ['contextual_help_navigation', ['helpId']],
]);

const sanitizeIdentifier = (value) => {
  if (typeof value !== 'string') {
    return null;
  }

  const sanitized = value.trim();
  return CONTENT_ID_PATTERN.test(sanitized) ? sanitized : null;
};

const sanitizeBoundedString = (value, maxLength) => {
  if (typeof value !== 'string') {
    return null;
  }

  const sanitized = value.trim();
  if (!sanitized || sanitized.length > maxLength || CONTROL_CHARACTER_PATTERN.test(sanitized)) {
    return null;
  }

  return sanitized;
};

const sanitizeDestination = (value) => {
  const sanitized = sanitizeBoundedString(value, 160);
  if (!sanitized?.startsWith('/')) {
    return null;
  }

  return sanitized.split(/[?#]/, 1)[0];
};

const sanitizeHref = (value) => {
  const sanitized = sanitizeBoundedString(value, 2048);
  if (!sanitized) {
    return null;
  }

  if (sanitized.startsWith('/')) {
    return sanitized.split(/[?#]/, 1)[0];
  }

  try {
    const url = new URL(sanitized);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return null;
    }
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
};

const sanitizeInteger = (value, min, max) => {
  if (!Number.isInteger(value) || value < min || value > max) {
    return null;
  }
  return value;
};

const METADATA_SANITIZERS = {
  templateId: sanitizeIdentifier,
  branch: (value) => sanitizeBoundedString(value, 100),
  resourceId: sanitizeIdentifier,
  href: sanitizeHref,
  stepId: sanitizeIdentifier,
  entryPoint: sanitizeIdentifier,
  destination: sanitizeDestination,
  interactionMode: (value) => (value === 'chat' || value === 'work' ? value : null),
  classification: (value) => (value === 'unclassified' || value === 'protected_b' ? value : null),
  attempt: (value) => sanitizeInteger(value, 1, 100),
  completionPercent: (value) => sanitizeInteger(value, 0, 100),
  resultCount: (value) => sanitizeInteger(value, 0, 1000),
  hadResults: (value) => (typeof value === 'boolean' ? value : null),
};

const sanitizeMetadata = (value) => {
  if (value == null) {
    return {};
  }

  if (typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  try {
    if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 4000) {
      return null;
    }
  } catch {
    return null;
  }

  const sanitized = {};
  for (const [key, rawValue] of Object.entries(value)) {
    const sanitizer = METADATA_SANITIZERS[key];
    if (!sanitizer) {
      continue;
    }

    const sanitizedValue = sanitizer(rawValue);
    if (sanitizedValue == null) {
      return null;
    }
    sanitized[key] = sanitizedValue;
  }

  return sanitized;
};

const getMissingRequiredField = (eventName, values) =>
  EVENT_FIELD_REQUIREMENTS.get(eventName)?.find((field) => !values[field]) ?? null;

const getTenantContext = (req) => {
  const rawTenantId = req.user?.tenantId ?? req.tenantId;
  if (rawTenantId == null) {
    return { isValid: true, tenantId: null };
  }

  const tenantId = sanitizeBoundedString(rawTenantId, 128);
  return { isValid: tenantId != null, tenantId };
};

const recordLearningEvent = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const eventName = typeof req.body?.eventName === 'string' ? req.body.eventName.trim() : '';
    const pathId = req.body?.pathId == null ? null : sanitizeIdentifier(req.body.pathId);
    const moduleId = req.body?.moduleId == null ? null : sanitizeIdentifier(req.body.moduleId);
    const labId = req.body?.labId == null ? null : sanitizeIdentifier(req.body.labId);
    const knowledgeCheckId =
      req.body?.knowledgeCheckId == null ? null : sanitizeIdentifier(req.body.knowledgeCheckId);
    const helpId = req.body?.helpId == null ? null : sanitizeIdentifier(req.body.helpId);
    const audience = typeof req.body?.audience === 'string' ? req.body.audience.trim() : '';
    const source = typeof req.body?.source === 'string' ? req.body.source.trim() : 'learning_hub';
    const locale = typeof req.body?.locale === 'string' ? req.body.locale.trim() : '';
    const result = typeof req.body?.result === 'string' ? req.body.result.trim() : '';
    const metadata = sanitizeMetadata(req.body?.metadata);

    if (
      SERVER_DERIVED_EVENT_NAMES.has(eventName) &&
      isEnabled(process.env.LEARNING_PROGRESS_SYNC)
    ) {
      return res.status(400).json({ message: 'Event is derived server-side' });
    }

    if (!EVENT_NAME_PATTERN.test(eventName) || !ALLOWED_EVENT_NAMES.has(eventName)) {
      return res.status(400).json({ message: 'Invalid eventName' });
    }

    const identifiers = [
      ['pathId', req.body?.pathId, pathId],
      ['moduleId', req.body?.moduleId, moduleId],
      ['labId', req.body?.labId, labId],
      ['knowledgeCheckId', req.body?.knowledgeCheckId, knowledgeCheckId],
      ['helpId', req.body?.helpId, helpId],
    ];
    const invalidIdentifier = identifiers.find(
      ([, input, sanitized]) => input != null && !sanitized,
    );
    if (invalidIdentifier) {
      return res.status(400).json({ message: `Invalid ${invalidIdentifier[0]}` });
    }

    /* Ids must name real content, so fabricated ids cannot pollute the breakdowns */
    const unknownIdentifier = [
      ['pathId', pathId, isKnownPathId],
      ['moduleId', moduleId, isKnownModuleId],
      ['labId', labId, isKnownLabId],
      ['knowledgeCheckId', knowledgeCheckId, isKnownKnowledgeCheckId],
      ['helpId', helpId, isKnownHelpId],
    ].find(([, id, isKnown]) => id != null && !isKnown(id));
    if (unknownIdentifier) {
      return res.status(400).json({ message: `Unknown ${unknownIdentifier[0]}` });
    }

    if (audience !== '' && !ALLOWED_AUDIENCES.has(audience)) {
      return res.status(400).json({ message: 'Invalid audience' });
    }

    if (!SOURCE_PATTERN.test(source) || !ALLOWED_SOURCES.has(source)) {
      return res.status(400).json({ message: 'Invalid source' });
    }

    if (locale !== '' && !LOCALE_PATTERN.test(locale)) {
      return res.status(400).json({ message: 'Invalid locale' });
    }

    if (result !== '' && !ALLOWED_RESULTS.has(result)) {
      return res.status(400).json({ message: 'Invalid result' });
    }

    if (metadata == null) {
      return res.status(400).json({ message: 'Invalid metadata' });
    }

    const tenantContext = getTenantContext(req);
    if (!tenantContext.isValid) {
      return res.status(400).json({ message: 'Invalid tenant context' });
    }

    const fields = { pathId, moduleId, labId, knowledgeCheckId, helpId, result: result || null };
    const missingField = getMissingRequiredField(eventName, fields);
    if (missingField) {
      return res.status(400).json({ message: `Missing ${missingField}` });
    }
    if (eventName === 'resource_opened' && !metadata.resourceId) {
      return res.status(400).json({ message: 'Missing metadata.resourceId' });
    }

    const event = await LearningEvent.create({
      user: userId,
      tenantId: tenantContext.tenantId,
      eventName,
      ...fields,
      audience: audience || null,
      source,
      /* 'en-US' and 'en' must land in the same analytics bucket */
      locale: locale ? locale.toLowerCase().split(/[-_]/, 1)[0] : null,
      metadata,
    });

    return res.status(201).json({
      success: true,
      eventId: event._id.toString(),
    });
  } catch (error) {
    logger.error('[LearningController.recordLearningEvent] Error recording learning event:', error);
    return res.status(500).json({ message: 'Error recording learning event' });
  }
};

const buildCountFacet = (field) => [
  { $match: { [field]: { $ne: null } } },
  {
    $group: {
      _id: `$${field}`,
      count: { $sum: 1 },
      users: { $addToSet: '$user' },
    },
  },
  {
    $project: {
      _id: 0,
      key: '$_id',
      count: 1,
      uniqueUsers: { $size: '$users' },
    },
  },
  { $sort: { count: -1, key: 1 } },
];

const buildFunnelFacet = (idField, startedEvent, completedEvent) => [
  {
    $match: {
      [idField]: { $ne: null },
      eventName: { $in: [startedEvent, completedEvent] },
    },
  },
  {
    $group: {
      _id: { key: `$${idField}`, user: '$user' },
      startedEvents: {
        $sum: { $cond: [{ $eq: ['$eventName', startedEvent] }, 1, 0] },
      },
      completedEvents: {
        $sum: { $cond: [{ $eq: ['$eventName', completedEvent] }, 1, 0] },
      },
    },
  },
  {
    $group: {
      _id: '$_id.key',
      startedEvents: { $sum: '$startedEvents' },
      completedEvents: { $sum: '$completedEvents' },
      uniqueStarters: {
        $sum: { $cond: [{ $gt: ['$startedEvents', 0] }, 1, 0] },
      },
      uniqueCompleters: {
        $sum: {
          $cond: [
            {
              $and: [{ $gt: ['$startedEvents', 0] }, { $gt: ['$completedEvents', 0] }],
            },
            1,
            0,
          ],
        },
      },
    },
  },
  {
    $project: {
      _id: 0,
      key: '$_id',
      startedEvents: 1,
      completedEvents: 1,
      uniqueStarters: 1,
      uniqueCompleters: 1,
      observedCompletionRate: {
        $cond: [
          { $gt: ['$uniqueStarters', 0] },
          {
            $round: [
              {
                $multiply: [{ $divide: ['$uniqueCompleters', '$uniqueStarters'] }, 100],
              },
              1,
            ],
          },
          0,
        ],
      },
    },
  },
  { $sort: { uniqueStarters: -1, key: 1 } },
];

const buildOutcomeCohortFacet = () => [
  {
    $project: {
      _id: 0,
      user: 1,
      keys: {
        $concatArrays: [
          { $cond: [{ $eq: ['$eventName', 'path_started'] }, ['paths.started'], []] },
          { $cond: [{ $eq: ['$eventName', 'path_completed'] }, ['paths.completed'], []] },
          { $cond: [{ $eq: ['$eventName', 'module_completed'] }, ['modules.completed'], []] },
          { $cond: [{ $eq: ['$eventName', 'lab_started'] }, ['labs.started'], []] },
          { $cond: [{ $eq: ['$eventName', 'lab_completed'] }, ['labs.completed'], []] },
          {
            $cond: [
              { $eq: ['$eventName', 'knowledge_check_result'] },
              ['knowledgeChecks.attempts'],
              [],
            ],
          },
          {
            $cond: [
              {
                $and: [
                  { $eq: ['$eventName', 'knowledge_check_result'] },
                  { $eq: ['$result', 'correct'] },
                ],
              },
              ['knowledgeChecks.correct'],
              [],
            ],
          },
          {
            $cond: [
              {
                $and: [
                  { $eq: ['$eventName', 'knowledge_check_result'] },
                  { $eq: ['$result', 'incorrect'] },
                ],
              },
              ['knowledgeChecks.incorrect'],
              [],
            ],
          },
          { $cond: [{ $eq: ['$eventName', 'progress_resumed'] }, ['progress.resumed'], []] },
          { $cond: [{ $eq: ['$eventName', 'progress_reset'] }, ['progress.reset'], []] },
          {
            $cond: [{ $eq: ['$eventName', 'faq_result_opened'] }, ['help.faqResultsOpened'], []],
          },
          {
            $cond: [
              { $eq: ['$eventName', 'contextual_help_navigation'] },
              ['help.contextualNavigations'],
              [],
            ],
          },
        ],
      },
    },
  },
  { $unwind: '$keys' },
  { $group: { _id: '$keys', users: { $addToSet: '$user' } } },
  {
    $project: {
      _id: 0,
      key: '$_id',
      uniqueUsers: { $size: '$users' },
    },
  },
];

const buildSummaryFacets = () => ({
  eventTotal: [{ $count: 'count' }],
  uniqueUsers: [{ $group: { _id: '$user' } }, { $count: 'count' }],
  byEvent: buildCountFacet('eventName'),
  byModule: buildCountFacet('moduleId'),
  byAudience: buildCountFacet('audience'),
  bySource: buildCountFacet('source'),
  byKnowledgeCheck: buildCountFacet('knowledgeCheckId'),
  byHelp: buildCountFacet('helpId'),
  daily: [
    {
      $group: {
        _id: {
          $dateToString: {
            format: '%Y-%m-%d',
            date: '$createdAt',
          },
        },
        count: { $sum: 1 },
        users: { $addToSet: '$user' },
      },
    },
    {
      $project: {
        _id: 0,
        date: '$_id',
        count: 1,
        uniqueUsers: { $size: '$users' },
      },
    },
    { $sort: { date: 1 } },
  ],
  outcomes: [
    {
      $group: {
        _id: null,
        pathsStarted: { $sum: { $cond: [{ $eq: ['$eventName', 'path_started'] }, 1, 0] } },
        pathsCompleted: {
          $sum: { $cond: [{ $eq: ['$eventName', 'path_completed'] }, 1, 0] },
        },
        modulesCompleted: {
          $sum: { $cond: [{ $eq: ['$eventName', 'module_completed'] }, 1, 0] },
        },
        labsStarted: { $sum: { $cond: [{ $eq: ['$eventName', 'lab_started'] }, 1, 0] } },
        labsCompleted: {
          $sum: { $cond: [{ $eq: ['$eventName', 'lab_completed'] }, 1, 0] },
        },
        knowledgeCheckAttempts: {
          $sum: { $cond: [{ $eq: ['$eventName', 'knowledge_check_result'] }, 1, 0] },
        },
        knowledgeChecksCorrect: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$eventName', 'knowledge_check_result'] },
                  { $eq: ['$result', 'correct'] },
                ],
              },
              1,
              0,
            ],
          },
        },
        knowledgeChecksIncorrect: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$eventName', 'knowledge_check_result'] },
                  { $eq: ['$result', 'incorrect'] },
                ],
              },
              1,
              0,
            ],
          },
        },
        progressResumed: {
          $sum: { $cond: [{ $eq: ['$eventName', 'progress_resumed'] }, 1, 0] },
        },
        progressReset: {
          $sum: { $cond: [{ $eq: ['$eventName', 'progress_reset'] }, 1, 0] },
        },
        faqResultsOpened: {
          $sum: { $cond: [{ $eq: ['$eventName', 'faq_result_opened'] }, 1, 0] },
        },
        contextualNavigations: {
          $sum: { $cond: [{ $eq: ['$eventName', 'contextual_help_navigation'] }, 1, 0] },
        },
      },
    },
    { $project: { _id: 0 } },
  ],
  outcomeCohorts: buildOutcomeCohortFacet(),
  pathFunnels: buildFunnelFacet('pathId', 'path_started', 'path_completed'),
  labFunnels: buildFunnelFacet('labId', 'lab_started', 'lab_completed'),
});

const formatOutcomeSummary = (outcomes = {}) => {
  const attempts = outcomes.knowledgeCheckAttempts ?? 0;
  const correct = outcomes.knowledgeChecksCorrect ?? 0;
  const incorrect = outcomes.knowledgeChecksIncorrect ?? 0;

  return {
    paths: {
      started: outcomes.pathsStarted ?? 0,
      completed: outcomes.pathsCompleted ?? 0,
    },
    modules: {
      completed: outcomes.modulesCompleted ?? 0,
    },
    labs: {
      started: outcomes.labsStarted ?? 0,
      completed: outcomes.labsCompleted ?? 0,
    },
    knowledgeChecks: {
      attempts,
      correct,
      incorrect,
      accuracyRate: attempts > 0 ? Math.round((correct / attempts) * 1000) / 10 : 0,
    },
    progress: {
      resumed: outcomes.progressResumed ?? 0,
      reset: outcomes.progressReset ?? 0,
    },
    help: {
      faqResultsOpened: outcomes.faqResultsOpened ?? 0,
      contextualNavigations: outcomes.contextualNavigations ?? 0,
    },
  };
};

const getOutcomeMetricCounts = (outcomes) =>
  new Map([
    ['paths.started', outcomes.paths.started],
    ['paths.completed', outcomes.paths.completed],
    ['modules.completed', outcomes.modules.completed],
    ['labs.started', outcomes.labs.started],
    ['labs.completed', outcomes.labs.completed],
    ['knowledgeChecks.attempts', outcomes.knowledgeChecks.attempts],
    ['knowledgeChecks.correct', outcomes.knowledgeChecks.correct],
    ['knowledgeChecks.incorrect', outcomes.knowledgeChecks.incorrect],
    ['progress.resumed', outcomes.progress.resumed],
    ['progress.reset', outcomes.progress.reset],
    ['help.faqResultsOpened', outcomes.help.faqResultsOpened],
    ['help.contextualNavigations', outcomes.help.contextualNavigations],
  ]);

const getSuppressedOutcomeFamilies = (rows = [], outcomes) => {
  const cohortsByMetric = new Map(rows.map((row) => [row.key, row.uniqueUsers]));
  const metricCounts = getOutcomeMetricCounts(outcomes);
  return Array.from(OUTCOME_FAMILY_METRICS).reduce((families, [family, metrics]) => {
    const hasUnsafeMetric = metrics.some((metric) => {
      const count = metricCounts.get(metric) ?? 0;
      if (count === 0) {
        return false;
      }
      const uniqueUsers = cohortsByMetric.get(metric);
      return !Number.isInteger(uniqueUsers) || uniqueUsers < MINIMUM_COHORT_SIZE;
    });
    if (hasUnsafeMetric) {
      families.push(family);
    }
    return families;
  }, []);
};

const suppressOutcomeFamilies = (outcomes, suppressedFamilies) => {
  const suppressed = new Set(suppressedFamilies);
  return {
    paths: suppressed.has('paths') ? { started: 0, completed: 0 } : outcomes.paths,
    modules: suppressed.has('modules') ? { completed: 0 } : outcomes.modules,
    labs: suppressed.has('labs') ? { started: 0, completed: 0 } : outcomes.labs,
    knowledgeChecks: suppressed.has('knowledgeChecks')
      ? { attempts: 0, correct: 0, incorrect: 0, accuracyRate: 0 }
      : outcomes.knowledgeChecks,
    progress: suppressed.has('progress') ? { resumed: 0, reset: 0 } : outcomes.progress,
    help: suppressed.has('help')
      ? { faqResultsOpened: 0, contextualNavigations: 0 }
      : outcomes.help,
  };
};

const buildSuppressedSummary = () => ({
  totals: {
    events: 0,
    uniqueUsers: 0,
  },
  byEvent: [],
  byModule: [],
  byAudience: [],
  bySource: [],
  byKnowledgeCheck: [],
  byHelp: [],
  daily: [],
  outcomes: formatOutcomeSummary(),
  funnels: {
    paths: [],
    labs: [],
  },
});

const suppressSmallCountRows = (rows = []) => {
  const result = rows.reduce(
    (result, row) => {
      if (!Number.isInteger(row.uniqueUsers) || row.uniqueUsers < MINIMUM_COHORT_SIZE) {
        result.hasSuppressedRows = true;
        return result;
      }

      result.items.push({ key: row.key, count: row.count });
      return result;
    },
    { items: [], hasSuppressedRows: false },
  );
  return result.hasSuppressedRows ? { ...result, items: [] } : result;
};

const suppressSmallDailyRows = (rows = []) => {
  const result = rows.reduce(
    (result, row) => {
      if (!Number.isInteger(row.uniqueUsers) || row.uniqueUsers < MINIMUM_COHORT_SIZE) {
        result.hasSuppressedRows = true;
        return result;
      }

      result.items.push({ date: row.date, count: row.count });
      return result;
    },
    { items: [], hasSuppressedRows: false },
  );
  return result.hasSuppressedRows ? { ...result, items: [] } : result;
};

const suppressSmallFunnelRows = (rows = []) => {
  const result = rows.reduce(
    (result, row) => {
      const startersAreSafe =
        Number.isInteger(row.uniqueStarters) && row.uniqueStarters >= MINIMUM_COHORT_SIZE;
      const completersAreSafe =
        Number.isInteger(row.uniqueCompleters) &&
        ((row.uniqueCompleters === 0 && row.completedEvents === 0) ||
          row.uniqueCompleters >= MINIMUM_COHORT_SIZE);
      if (!startersAreSafe || !completersAreSafe) {
        result.hasSuppressedRows = true;
        return result;
      }

      result.items.push(row);
      return result;
    },
    { items: [], hasSuppressedRows: false },
  );
  return result.hasSuppressedRows ? { ...result, items: [] } : result;
};

const buildVisibleSummary = (summary) => {
  const byEvent = suppressSmallCountRows(summary.byEvent);
  const byModule = suppressSmallCountRows(summary.byModule);
  const byAudience = suppressSmallCountRows(summary.byAudience);
  const bySource = suppressSmallCountRows(summary.bySource);
  const byKnowledgeCheck = suppressSmallCountRows(summary.byKnowledgeCheck);
  const byHelp = suppressSmallCountRows(summary.byHelp);
  const daily = suppressSmallDailyRows(summary.daily);
  const pathFunnels = suppressSmallFunnelRows(summary.pathFunnels);
  const labFunnels = suppressSmallFunnelRows(summary.labFunnels);
  const rawOutcomes = formatOutcomeSummary(summary.outcomes?.[0]);
  const unsafeOutcomeFamilies = new Set(
    getSuppressedOutcomeFamilies(summary.outcomeCohorts, rawOutcomes),
  );
  if (pathFunnels.hasSuppressedRows) {
    unsafeOutcomeFamilies.add('paths');
  }
  if (labFunnels.hasSuppressedRows) {
    unsafeOutcomeFamilies.add('labs');
  }
  const breakdowns = [
    byEvent,
    byModule,
    byAudience,
    bySource,
    byKnowledgeCheck,
    byHelp,
    daily,
    pathFunnels,
    labFunnels,
  ];
  const hasSuppressedBreakdowns =
    unsafeOutcomeFamilies.size > 0 || breakdowns.some((breakdown) => breakdown.hasSuppressedRows);
  const suppressedOutcomeFamilies = hasSuppressedBreakdowns ? OUTCOME_FAMILIES : [];
  const outcomes = suppressOutcomeFamilies(rawOutcomes, suppressedOutcomeFamilies);

  return {
    hasSuppressedBreakdowns,
    suppressedOutcomeFamilies,
    summary: {
      totals: {
        events: summary.eventTotal?.[0]?.count ?? 0,
        uniqueUsers: summary.uniqueUsers?.[0]?.count ?? 0,
      },
      byEvent: hasSuppressedBreakdowns ? [] : byEvent.items,
      byModule: hasSuppressedBreakdowns ? [] : byModule.items,
      byAudience: hasSuppressedBreakdowns ? [] : byAudience.items,
      bySource: hasSuppressedBreakdowns ? [] : bySource.items,
      byKnowledgeCheck: hasSuppressedBreakdowns ? [] : byKnowledgeCheck.items,
      byHelp: hasSuppressedBreakdowns ? [] : byHelp.items,
      daily: hasSuppressedBreakdowns ? [] : daily.items,
      outcomes,
      funnels: {
        paths: hasSuppressedBreakdowns ? [] : pathFunnels.items,
        labs: hasSuppressedBreakdowns ? [] : labFunnels.items,
      },
    },
  };
};

const getAdminLearningSummary = async (req, res) => {
  try {
    const parsedDays = Number.parseInt(req.query?.days, 10);
    const windowDays = Number.isFinite(parsedDays) ? Math.min(Math.max(parsedDays, 1), 365) : 30;
    const requestedSource = typeof req.query?.source === 'string' ? req.query.source.trim() : '';
    if (
      requestedSource &&
      requestedSource !== 'all' &&
      (!SOURCE_PATTERN.test(requestedSource) || !ALLOWED_SOURCES.has(requestedSource))
    ) {
      return res.status(400).json({ message: 'Invalid source' });
    }

    const sources =
      requestedSource && requestedSource !== 'all' ? [requestedSource] : DEFAULT_SOURCES;
    const sinceDate = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const matchStage = {
      source: { $in: sources },
      createdAt: { $gte: sinceDate },
    };
    const tenantContext = getTenantContext(req);
    if (!tenantContext.isValid) {
      return res.status(400).json({ message: 'Invalid tenant context' });
    }
    matchStage.tenantId = tenantContext.tenantId;

    const [summary = {}] = await LearningEvent.aggregate([
      { $match: matchStage },
      { $facet: buildSummaryFacets() },
    ]);

    const uniqueUsers = summary.uniqueUsers?.[0]?.count ?? 0;
    const shouldSuppressSummary = uniqueUsers > 0 && uniqueUsers < MINIMUM_COHORT_SIZE;
    const visibleSummary = shouldSuppressSummary ? null : buildVisibleSummary(summary);
    const hasSuppressedBreakdowns =
      shouldSuppressSummary || visibleSummary?.hasSuppressedBreakdowns === true;
    const shouldSuppressResponse = shouldSuppressSummary || hasSuppressedBreakdowns;
    const privacy = {
      suppressed: shouldSuppressResponse,
      minimumCohortSize: MINIMUM_COHORT_SIZE,
      hasSuppressedBreakdowns,
      suppressedOutcomeFamilies: shouldSuppressResponse
        ? OUTCOME_FAMILIES
        : (visibleSummary?.suppressedOutcomeFamilies ?? []),
    };
    const responseSummary = shouldSuppressResponse
      ? buildSuppressedSummary()
      : (visibleSummary?.summary ?? buildSuppressedSummary());
    const totalEventsSuppressed = privacy.suppressed;

    return res.status(200).json({
      windowDays,
      since: sinceDate.toISOString(),
      sources,
      privacy: { ...privacy, totalEventsSuppressed },
      ...responseSummary,
      totals: {
        ...responseSummary.totals,
        events: totalEventsSuppressed ? 0 : responseSummary.totals.events,
        uniqueUsers: privacy.suppressed ? 0 : responseSummary.totals.uniqueUsers,
      },
    });
  } catch (error) {
    logger.error(
      '[LearningController.getAdminLearningSummary] Error fetching learning summary:',
      error,
    );
    return res.status(500).json({ message: 'Error fetching learning summary' });
  }
};

module.exports = {
  recordLearningEvent,
  getAdminLearningSummary,
  sanitizeIdentifier,
  sanitizeBoundedString,
  getTenantContext,
};
