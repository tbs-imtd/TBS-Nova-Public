import { z } from 'zod';
import { mongo } from 'mongoose';
import {
  GUARDRAIL_REPORT_TIME_ZONE,
  easternWallTimeToUtc,
  guardrailUserSortSchema,
  monitoringRuleSchema,
} from 'librechat-data-provider';
import type {
  GuardrailMonitoringResponse,
  GuardrailMonitoringParams,
  GuardrailEventsResponse,
  GuardrailEventsParams,
  GuardrailUserSort,
  MonitoringRule,
} from 'librechat-data-provider';

/** Name sort keys are truncated so name cursors stay within the validated cursor length. */
const SORT_NAME_LENGTH = 200;
const PAGE_SIZE = 25;
const userSortFields = {
  blocks_desc: 'count',
  blocks_asc: 'count',
  name_asc: 'sortName',
  name_desc: 'sortName',
  latest_desc: 'latestBlockAt',
  latest_asc: 'latestBlockAt',
} as const satisfies Record<GuardrailUserSort, string>;

interface Block {
  tenantId: string;
  eventId: string;
  userId: string;
  occurredAt: Date;
  rules: MonitoringRule[];
}
const userCursorSchema = z
  .object({
    sort: guardrailUserSortSchema,
    key: z.union([
      z.number().int().nonnegative(),
      z.string().refine((value) => Array.from(value).length <= SORT_NAME_LENGTH),
    ]),
    userId: z.string().min(1).max(128),
  })
  .strict();
const eventCursorSchema = z
  .object({ time: z.string().datetime(), id: z.string().regex(/^[a-f0-9]{24}$/) })
  .strict();
const encode = (cursor: object): string =>
  Buffer.from(JSON.stringify(cursor)).toString('base64url');
function decode(cursor: string): object {
  try {
    return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new Error('invalid_cursor');
  }
}

export class GuardrailMonitoringQueryError extends Error {}

function readCursor<T>(cursor: string | undefined, schema: z.ZodType<T>): T | undefined {
  if (!cursor) return undefined;
  try {
    return schema.parse(decode(cursor));
  } catch {
    throw new GuardrailMonitoringQueryError('invalid_cursor');
  }
}

function dateRange(params: GuardrailEventsParams | GuardrailMonitoringParams) {
  const start = easternWallTimeToUtc(
    params.from,
    params.fromTime ?? '00:00',
    params.fromOccurrence,
  );
  // The end minute is inclusive.
  const end = easternWallTimeToUtc(params.to, params.toTime ?? '23:59', params.toOccurrence);
  if (!start || !end || start > end) {
    throw new GuardrailMonitoringQueryError('invalid_time_window');
  }
  return {
    // TTL removal is asynchronous; exclude expired records on reads too.
    $gte: new Date(Math.max(start.getTime(), Date.now() - 365 * 86400000)),
    $lt: new Date(end.getTime() + 60000),
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Display names come only from the report tenant, or untagged users in legacy deployments. */
function identityTenantFilter(tenantId: string, legacyUsers: boolean): mongo.Document {
  return legacyUsers ? { $or: [{ tenantId }, { tenantId: { $exists: false } }] } : { tenantId };
}

/**
 * MongoDB `$toLower` is only defined for ASCII, and a collation would also relax exact tenant,
 * user ID and grouping comparisons. Name sort keys therefore fold case and accents explicitly
 * for Latin letters (Latin-1 Supplement and Latin Extended-A, which cover English and French),
 * and drop combining marks so composed and decomposed names sort together. Keys stay plain
 * strings, so `$sort` and cursor comparisons use the same binary order.
 */
const NAME_FOLDS = (() => {
  const special: Record<string, string> = { Æ: 'ae', æ: 'ae', Œ: 'oe', œ: 'oe', ß: 'ss' };
  const from: string[] = [];
  const to: string[] = [];
  const add = (first: number, last: number) => {
    for (let code = first; code <= last; code++) {
      const char = String.fromCodePoint(code);
      const folded =
        special[char] ?? char.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('en');
      if (folded === char) continue;
      from.push(char);
      to.push(folded);
    }
  };
  add(0x00c0, 0x017f);
  add(0x0300, 0x036f);
  return { from: from.join(''), to };
})();

function foldedNameKey(value: mongo.Document): mongo.Document {
  return {
    $substrCP: [
      {
        $reduce: {
          input: { $range: [0, { $strLenCP: value }] },
          initialValue: '',
          in: {
            $let: {
              vars: { char: { $substrCP: [value, '$$this', 1] } },
              in: {
                $concat: [
                  '$$value',
                  {
                    $cond: [
                      { $lt: ['$$char', '\u0080'] },
                      { $toLower: '$$char' },
                      {
                        $let: {
                          vars: { index: { $indexOfCP: [NAME_FOLDS.from, '$$char'] } },
                          in: {
                            $cond: [
                              { $eq: ['$$index', -1] },
                              '$$char',
                              { $arrayElemAt: [NAME_FOLDS.to, '$$index'] },
                            ],
                          },
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
      0,
      SORT_NAME_LENGTH,
    ],
  };
}

function rosterStages(
  tenantId: string,
  params: GuardrailMonitoringParams,
  legacyUsers: boolean,
): mongo.Document[] {
  const sort: GuardrailUserSort = params.sort ?? 'blocks_desc';
  const cursor = readCursor(params.cursor, userCursorSchema);
  const keyField = userSortFields[sort];
  const byName = keyField === 'sortName';
  if (cursor && (cursor.sort !== sort || typeof cursor.key !== (byName ? 'string' : 'number'))) {
    throw new GuardrailMonitoringQueryError('invalid_cursor');
  }
  const search = params.search?.trim();
  const direction = sort.endsWith('desc') ? -1 : 1;
  const stages: mongo.Document[] = [
    { $group: { _id: '$userId', count: { $sum: 1 }, latestBlockAt: { $max: '$occurredAt' } } },
  ];
  if (byName || search) {
    // Names are joined only when the roster is sorted or searched by them. The join keeps the
    // tenant boundary of the page identity lookup and reads the display name only.
    stages.push(
      {
        $lookup: {
          from: 'users',
          let: { id: { $convert: { input: '$_id', to: 'objectId', onError: null, onNull: null } } },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ['$_id', '$$id'] },
                ...identityTenantFilter(tenantId, legacyUsers),
              },
            },
            { $limit: 1 },
            { $project: { _id: 0, name: 1 } },
          ],
          as: 'identity',
        },
      },
      { $set: { name: { $ifNull: [{ $arrayElemAt: ['$identity.name', 0] }, null] } } },
      { $project: { identity: 0 } },
    );
    if (byName) {
      stages.push({
        $set: {
          // Truncating before folding bounds the per-row work; folding can expand ligatures.
          sortName: foldedNameKey({
            $substrCP: [{ $ifNull: ['$name', '$_id'] }, 0, SORT_NAME_LENGTH],
          }),
        },
      });
    }
    if (search) {
      stages.push({
        $match: {
          $or: [{ name: { $regex: escapeRegex(search), $options: 'i' } }, { _id: search }],
        },
      });
    }
  }
  if (cursor) {
    const key = keyField === 'latestBlockAt' ? new Date(cursor.key) : cursor.key;
    if (key instanceof Date && !Number.isFinite(key.getTime())) {
      throw new GuardrailMonitoringQueryError('invalid_cursor');
    }
    stages.push({
      $match: {
        $or: [
          { [keyField]: { [direction === -1 ? '$lt' : '$gt']: key } },
          { [keyField]: key, _id: { $gt: cursor.userId } },
        ],
      },
    });
  }
  stages.push({ $sort: { [keyField]: direction, _id: 1 } }, { $limit: PAGE_SIZE + 1 });
  return stages;
}

export async function getGuardrailMonitoring(
  db: mongo.Db,
  tenantId: string,
  params: GuardrailMonitoringParams,
  legacyUsers = false,
): Promise<GuardrailMonitoringResponse> {
  const users = rosterStages(tenantId, params, legacyUsers);
  const [summary] = await db
    .collection<Block>('guardrail_blocks')
    .aggregate<{
      totals: { count: number }[];
      userTotals: { count: number }[];
      trend: { _id: string; count: number }[];
      rules: { _id: MonitoringRule; count: number }[];
      users: {
        _id: string;
        count: number;
        latestBlockAt: Date;
        name?: string | null;
        sortName?: string;
      }[];
    }>(
      [
        {
          $match: {
            tenantId,
            occurredAt: dateRange(params),
            ...(params.rule ? { rules: params.rule } : {}),
          },
        },
        {
          $facet: {
            totals: [{ $count: 'count' }],
            userTotals: [{ $group: { _id: '$userId' } }, { $count: 'count' }],
            trend: [
              {
                $group: {
                  _id: {
                    $dateToString: {
                      format: params.period === 'month' ? '%Y-%m' : '%Y-%m-%d',
                      date: '$occurredAt',
                      timezone: GUARDRAIL_REPORT_TIME_ZONE,
                    },
                  },
                  count: { $sum: 1 },
                },
              },
              { $sort: { _id: 1 } },
            ],
            rules: [
              { $unwind: '$rules' },
              ...(params.rule ? [{ $match: { rules: params.rule } }] : []),
              { $group: { _id: '$rules', count: { $sum: 1 } } },
              { $sort: { _id: 1 } },
            ],
            users,
          },
        },
      ],
      { maxTimeMS: 10000 },
    )
    .toArray();
  const page = summary.users.slice(0, PAGE_SIZE);
  const missingIds = page
    .filter((row) => row.name === undefined && /^[a-f0-9]{24}$/i.test(row._id))
    .map((row) => new mongo.ObjectId(row._id));
  const identities =
    missingIds.length === 0
      ? []
      : await db
          .collection<{ name?: string; tenantId?: string }>('users')
          .find(
            {
              _id: { $in: missingIds },
              ...identityTenantFilter(tenantId, legacyUsers),
            },
            { projection: { name: 1 }, maxTimeMS: 2000 },
          )
          .toArray();
  const names = new Map(identities.map((user) => [user._id.toHexString(), user.name ?? null]));
  const counts = new Map(summary.trend.map((row) => [row._id, row.count]));
  const trend: GuardrailMonitoringResponse['trend'] = [];
  const date = new Date(`${params.from}T00:00:00.000Z`);
  while (date.getTime() < Date.parse(params.to) + 86400000) {
    const key = date.toISOString().slice(0, params.period === 'month' ? 7 : 10);
    trend.push({ date: key, count: counts.get(key) ?? 0 });
    if (params.period === 'month') {
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() + 1);
    } else date.setUTCDate(date.getUTCDate() + 1);
  }
  const last = page.at(-1);
  const sort = params.sort ?? 'blocks_desc';
  const keyField = userSortFields[sort];
  return {
    totalBlocks: summary.totals[0]?.count ?? 0,
    totalUsers: summary.userTotals[0]?.count ?? 0,
    trend,
    rules: summary.rules.map((row) => ({
      rule: monitoringRuleSchema.parse(row._id),
      count: row.count,
    })),
    users: page.map((row) => ({
      userId: row._id,
      name: row.name ?? names.get(row._id) ?? null,
      count: row.count,
      latestBlockAt: row.latestBlockAt.toISOString(),
    })),
    nextCursor:
      summary.users.length > PAGE_SIZE && last
        ? encode({
            sort,
            key:
              (keyField === 'latestBlockAt' ? last.latestBlockAt.getTime() : last[keyField]) ?? '',
            userId: last._id,
          })
        : null,
  };
}

export async function getGuardrailMonitoringEvents(
  db: mongo.Db,
  tenantId: string,
  params: GuardrailEventsParams,
): Promise<GuardrailEventsResponse> {
  const cursor = readCursor(params.cursor, eventCursorSchema);
  const order = params.sort === 'oldest' ? 1 : -1;
  const after = order === 1 ? '$gt' : '$lt';
  const [summary] = await db
    .collection<Block>('guardrail_blocks')
    .aggregate<{
      totals: { count: number }[];
      rules: { _id: MonitoringRule; count: number }[];
      events: { _id: mongo.ObjectId; occurredAt: Date; rules: MonitoringRule[] }[];
    }>(
      [
        { $match: { tenantId, userId: params.userId, occurredAt: dateRange(params) } },
        {
          $facet: {
            totals: [{ $count: 'count' }],
            rules: [
              { $unwind: '$rules' },
              { $group: { _id: '$rules', count: { $sum: 1 } } },
              { $sort: { _id: 1 } },
            ],
            events: [
              {
                $match: {
                  ...(params.rule ? { rules: params.rule } : {}),
                  ...(cursor
                    ? {
                        $or: [
                          { occurredAt: { [after]: new Date(cursor.time) } },
                          {
                            occurredAt: new Date(cursor.time),
                            _id: { [after]: new mongo.ObjectId(cursor.id) },
                          },
                        ],
                      }
                    : {}),
                },
              },
              { $sort: { occurredAt: order, _id: order } },
              { $limit: PAGE_SIZE + 1 },
              { $project: { occurredAt: 1, rules: 1 } },
            ],
          },
        },
      ],
      { maxTimeMS: 10000 },
    )
    .toArray();
  const records = summary.events;
  const page = records.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    totalBlocks: summary.totals[0]?.count ?? 0,
    rules: summary.rules.map((row) => ({
      rule: monitoringRuleSchema.parse(row._id),
      count: row.count,
    })),
    events: page.map((record) => ({
      occurredAt: record.occurredAt.toISOString(),
      rules: record.rules,
    })),
    nextCursor:
      records.length > PAGE_SIZE && last
        ? encode({ time: last.occurredAt.toISOString(), id: last._id.toHexString() })
        : null,
  };
}
