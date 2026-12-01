import mongoose, { mongo } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  easternWallTimeToUtc,
  guardrailEventsQuerySchema,
  guardrailEventsResponseSchema,
  guardrailMonitoringQuerySchema,
  isRepeatedEasternWallTime,
} from 'librechat-data-provider';
import { getGuardrailMonitoring, getGuardrailMonitoringEvents } from './monitoring';

let server: MongoMemoryServer;
let db: mongo.Db;
const userId = new mongo.ObjectId().toHexString();
const otherUser = new mongo.ObjectId().toHexString();
const monthStart = new Date();
monthStart.setUTCDate(1);
// Midday UTC falls on the same Eastern calendar date in both EST and EDT.
monthStart.setUTCHours(12, 0, 0, 0);
const previous = new Date(monthStart);
previous.setUTCDate(previous.getUTCDate() - 1);
const params = {
  from: previous.toISOString().slice(0, 10),
  to: monthStart.toISOString().slice(0, 10),
  period: 'day' as const,
};

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
  db = mongoose.connection.db!;
}, 120000);
afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
});
beforeEach(async () => {
  await db.dropDatabase();
  await db.collection('users').insertMany([
    {
      _id: new mongo.ObjectId(userId),
      tenantId: 'a',
      name: 'Example User',
      email: 'private@example.invalid',
    },
    { _id: new mongo.ObjectId(otherUser), tenantId: 'b', name: 'Other tenant' },
  ]);
  await db.collection('guardrail_blocks').insertMany([
    {
      tenantId: 'a',
      userId,
      eventId: 'one',
      occurredAt: previous,
      rules: ['jailbreak', 'violence'],
      prompt: 'NEVER RETURN THIS',
      conversationId: 'private-conversation',
    },
    { tenantId: 'a', userId, eventId: 'two', occurredAt: monthStart, rules: ['jailbreak'] },
    {
      tenantId: 'b',
      userId: otherUser,
      eventId: 'three',
      occurredAt: monthStart,
      rules: ['violence'],
    },
    {
      tenantId: 'a',
      userId,
      eventId: 'expired',
      occurredAt: new Date(Date.now() - 366 * 86400000),
      rules: ['violence'],
    },
  ]);
});

it('counts blocks once, separates rule totals, buckets in Eastern time and resolves only the scoped name', async () => {
  const result = await getGuardrailMonitoring(db, 'a', params);
  expect(result.totalBlocks).toBe(2);
  expect(result.totalUsers).toBe(1);
  expect(result.trend).toEqual([
    { date: params.from, count: 1 },
    { date: params.to, count: 1 },
  ]);
  expect(result.rules).toEqual([
    { rule: 'jailbreak', count: 2 },
    { rule: 'violence', count: 1 },
  ]);
  expect(result.users).toEqual([
    { userId, name: 'Example User', count: 2, latestBlockAt: monthStart.toISOString() },
  ]);
  expect(JSON.stringify(result)).not.toMatch(/NEVER|private|conversation|Other tenant/);
  const monthly = await getGuardrailMonitoring(db, 'a', { ...params, period: 'month' });
  expect(monthly.trend).toHaveLength(2);
});

it('returns event names and times only, even when source documents contain forbidden fields', async () => {
  const result = await getGuardrailMonitoringEvents(db, 'a', { ...params, userId });
  expect(result.events).toEqual([
    { occurredAt: monthStart.toISOString(), rules: ['jailbreak'] },
    { occurredAt: previous.toISOString(), rules: ['jailbreak', 'violence'] },
  ]);
  expect(guardrailEventsResponseSchema.safeParse(result).success).toBe(true);
  expect(result.totalBlocks).toBe(2);
  expect(result.rules).toEqual([
    { rule: 'jailbreak', count: 2 },
    { rule: 'violence', count: 1 },
  ]);
  expect((await getGuardrailMonitoringEvents(db, 'b', { ...params, userId })).events).toEqual([]);
  expect(guardrailEventsResponseSchema.safeParse({ ...result, prompt: 'forbidden' }).success).toBe(
    false,
  );
});

it('filters the report by a validated rule without double-counting multi-rule blocks', async () => {
  const result = await getGuardrailMonitoring(db, 'a', { ...params, rule: 'violence' });
  expect(result.totalBlocks).toBe(1);
  expect(result.totalUsers).toBe(1);
  expect(result.rules).toEqual([{ rule: 'violence', count: 1 }]);
  expect(result.users).toEqual([
    { userId, name: 'Example User', count: 1, latestBlockAt: previous.toISOString() },
  ]);
  expect(result.trend).toEqual([
    { date: params.from, count: 1 },
    { date: params.to, count: 0 },
  ]);
  expect((await getGuardrailMonitoring(db, 'a', { ...params, rule: 'sexual' })).totalBlocks).toBe(
    0,
  );
});

it('filters individual user events while retaining the full per-rule breakdown for the date range', async () => {
  const result = await getGuardrailMonitoringEvents(db, 'a', {
    ...params,
    userId,
    rule: 'violence',
  });
  expect(result.events).toEqual([
    { occurredAt: previous.toISOString(), rules: ['jailbreak', 'violence'] },
  ]);
  expect(result.totalBlocks).toBe(2);
  expect(result.rules).toEqual([
    { rule: 'jailbreak', count: 2 },
    { rule: 'violence', count: 1 },
  ]);
  expect(result.nextCursor).toBeNull();
  const otherTenant = await getGuardrailMonitoringEvents(db, 'b', {
    ...params,
    userId,
    rule: 'violence',
  });
  expect(otherTenant.totalBlocks).toBe(0);
  expect(otherTenant.rules).toEqual([]);
  expect(otherTenant.events).toEqual([]);
  expect(JSON.stringify(result)).not.toMatch(/NEVER|private|conversation/);
});

it('paginates users with tied counts and events with tied times without duplicates', async () => {
  const newUsers = Array.from({ length: 27 }, () => new mongo.ObjectId().toHexString());
  await db.collection('guardrail_blocks').insertMany(
    newUsers.map((id) => ({
      tenantId: 'a',
      userId: id,
      eventId: id,
      occurredAt: monthStart,
      rules: ['hate'],
    })),
  );
  const first = await getGuardrailMonitoring(db, 'a', params);
  expect(first.users).toHaveLength(25);
  const second = await getGuardrailMonitoring(db, 'a', { ...params, cursor: first.nextCursor! });
  expect(second.users).toHaveLength(3);
  expect(new Set([...first.users, ...second.users].map((row) => row.userId)).size).toBe(28);
  await db.collection('guardrail_blocks').insertMany(
    newUsers.map((id) => ({
      tenantId: 'a',
      userId,
      eventId: id,
      occurredAt: monthStart,
      rules: ['hate'],
    })),
  );
  const events = await getGuardrailMonitoringEvents(db, 'a', { ...params, userId });
  expect(events.events).toHaveLength(25);
  const remaining = await getGuardrailMonitoringEvents(db, 'a', {
    ...params,
    userId,
    cursor: events.nextCursor!,
  });
  expect(remaining.events).toHaveLength(4);
  expect(events.totalBlocks).toBe(29);
  expect(remaining.totalBlocks).toBe(29);
  expect(remaining.rules).toEqual(events.rules);
  expect(remaining.nextCursor).toBeNull();
  const filtered = await getGuardrailMonitoringEvents(db, 'a', { ...params, userId, rule: 'hate' });
  const filteredNext = await getGuardrailMonitoringEvents(db, 'a', {
    ...params,
    userId,
    rule: 'hate',
    cursor: filtered.nextCursor!,
  });
  expect(filtered.events).toHaveLength(25);
  expect(filteredNext.events).toHaveLength(2);
  expect(
    [...filtered.events, ...filteredNext.events].every((event) => event.rules.includes('hate')),
  ).toBe(true);
  expect(filteredNext.totalBlocks).toBe(29);
  expect(filteredNext.rules).toEqual(events.rules);
});

it('rejects malformed cursors and abusive query shapes before querying', async () => {
  await expect(getGuardrailMonitoring(db, 'a', { ...params, cursor: 'invalid' })).rejects.toThrow(
    'invalid_cursor',
  );
  expect(guardrailMonitoringQuerySchema.safeParse({ ...params, tenantId: 'b' }).success).toBe(
    false,
  );
  expect(guardrailMonitoringQuerySchema.safeParse({ ...params, from: '2026-02-30' }).success).toBe(
    false,
  );
  expect(
    guardrailMonitoringQuerySchema.safeParse({ ...params, from: params.to, to: params.from })
      .success,
  ).toBe(false);
  expect(
    guardrailEventsQuerySchema.safeParse({ from: '2020-01-01', to: '2026-01-01', userId }).success,
  ).toBe(false);
  expect(guardrailMonitoringQuerySchema.safeParse({ ...params, rule: 'unknown' }).success).toBe(
    false,
  );
  expect(
    guardrailEventsQuerySchema.safeParse({ ...params, userId, rule: { $ne: null } }).success,
  ).toBe(false);
});

it('fills empty buckets and does not resolve a user name from a different tenant', async () => {
  await db
    .collection('users')
    .updateOne({ _id: new mongo.ObjectId(userId) }, { $set: { tenantId: 'b' } });
  expect((await getGuardrailMonitoring(db, 'a', params)).users[0].name).toBeNull();
  const empty = await getGuardrailMonitoring(db, 'empty', params);
  expect(empty.totalBlocks).toBe(0);
  expect(empty.trend.every((row) => row.count === 0)).toBe(true);
});

describe('Eastern time windows', () => {
  const fixedNow = Date.parse('2026-11-20T12:00:00.000Z');
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(fixedNow);
  });
  afterEach(() => jest.restoreAllMocks());

  it('converts Eastern wall-clock minutes to UTC across standard, daylight and DST transitions', () => {
    expect(easternWallTimeToUtc('2026-01-15', '00:00')?.toISOString()).toBe(
      '2026-01-15T05:00:00.000Z',
    );
    expect(easternWallTimeToUtc('2026-07-01', '00:00')?.toISOString()).toBe(
      '2026-07-01T04:00:00.000Z',
    );
    expect(easternWallTimeToUtc('2026-03-08', '02:30')).toBeNull();
    expect(easternWallTimeToUtc('2026-03-08', '03:00')?.toISOString()).toBe(
      '2026-03-08T07:00:00.000Z',
    );
    // Fall back: 01:30 occurs twice; the earlier daylight-time instant is used.
    expect(easternWallTimeToUtc('2026-11-01', '01:30')?.toISOString()).toBe(
      '2026-11-01T05:30:00.000Z',
    );
  });

  it('selects either occurrence of a repeated fall-back minute, defaulting to the earlier', async () => {
    expect(easternWallTimeToUtc('2026-11-01', '01:30', 'later')?.toISOString()).toBe(
      '2026-11-01T06:30:00.000Z',
    );
    expect(easternWallTimeToUtc('2026-07-01', '00:00', 'later')?.toISOString()).toBe(
      '2026-07-01T04:00:00.000Z',
    );
    expect(easternWallTimeToUtc('2026-03-08', '02:30', 'later')).toBeNull();
    expect(isRepeatedEasternWallTime('2026-11-01', '01:00')).toBe(true);
    expect(isRepeatedEasternWallTime('2026-11-01', '01:59')).toBe(true);
    expect(isRepeatedEasternWallTime('2026-11-01', '02:00')).toBe(false);
    expect(isRepeatedEasternWallTime('2026-11-01', '00:59')).toBe(false);
    expect(isRepeatedEasternWallTime('2026-03-08', '02:30')).toBe(false);

    await db.collection('guardrail_blocks').insertMany([
      {
        tenantId: 'east',
        userId,
        eventId: 'edt',
        occurredAt: new Date('2026-11-01T05:30:00Z'),
        rules: ['hate'],
      },
      {
        tenantId: 'east',
        userId,
        eventId: 'est',
        occurredAt: new Date('2026-11-01T06:30:00Z'),
        rules: ['hate'],
      },
    ]);
    const minute = { from: '2026-11-01', to: '2026-11-01', fromTime: '01:30', toTime: '01:30' };
    const count = async (query: object) =>
      (
        await getGuardrailMonitoring(
          db,
          'east',
          guardrailMonitoringQuerySchema.parse({ ...minute, ...query }),
        )
      ).totalBlocks;
    expect(await count({})).toBe(1);
    const standard = { fromOccurrence: 'later', toOccurrence: 'later' };
    expect(await count(standard)).toBe(1);
    expect(await count({ toOccurrence: 'later' })).toBe(2);
    const events = await getGuardrailMonitoringEvents(
      db,
      'east',
      guardrailEventsQuerySchema.parse({ ...minute, ...standard, userId }),
    );
    expect(events.events.map((row) => row.occurredAt)).toEqual(['2026-11-01T06:30:00.000Z']);
    // The later start is after the earlier end of the same wall-clock minute.
    expect(
      guardrailMonitoringQuerySchema.safeParse({ ...minute, fromOccurrence: 'later' }).success,
    ).toBe(false);
    expect(
      guardrailMonitoringQuerySchema.safeParse({ ...minute, toOccurrence: 'second' }).success,
    ).toBe(false);
  });

  it('buckets by Eastern date and applies inclusive Eastern start and end minutes', async () => {
    const block = (eventId: string, occurredAt: string) => ({
      tenantId: 'east',
      userId,
      eventId,
      occurredAt: new Date(occurredAt),
      rules: ['hate'],
    });
    await db.collection('guardrail_blocks').insertMany([
      // 2026-11-01 23:30 EST, already 2026-11-02 in UTC.
      block('late', '2026-11-02T04:30:00Z'),
      // 2026-11-02 09:00 EST.
      block('morning', '2026-11-02T14:00:00Z'),
      // 2026-11-02 18:00 EST.
      block('evening', '2026-11-02T23:00:00Z'),
    ]);
    const days = { from: '2026-11-01', to: '2026-11-02', period: 'day' as const };
    expect((await getGuardrailMonitoring(db, 'east', days)).trend).toEqual([
      { date: '2026-11-01', count: 1 },
      { date: '2026-11-02', count: 2 },
    ]);
    const window = { from: '2026-11-02', to: '2026-11-02', fromTime: '09:00', toTime: '17:59' };
    const report = await getGuardrailMonitoring(db, 'east', { ...window, period: 'day' });
    expect(report.totalBlocks).toBe(1);
    const events = await getGuardrailMonitoringEvents(db, 'east', { ...window, userId });
    expect(events.events).toEqual([{ occurredAt: '2026-11-02T14:00:00.000Z', rules: ['hate'] }]);
    expect(events.totalBlocks).toBe(1);
    const endsAtStart = await getGuardrailMonitoring(db, 'east', {
      ...window,
      fromTime: '00:00',
      toTime: '09:00',
    });
    expect(endsAtStart.totalBlocks).toBe(1);
    const endsBefore = await getGuardrailMonitoring(db, 'east', {
      ...window,
      fromTime: '00:00',
      toTime: '08:59',
    });
    expect(endsBefore.totalBlocks).toBe(0);
  });

  it('rejects invalid or reversed Eastern times and unsupported sort and search values', () => {
    const base = { from: '2026-11-02', to: '2026-11-02' };
    const valid = (query: object) => guardrailMonitoringQuerySchema.safeParse(query).success;
    expect(valid({ ...base, fromTime: '10:00', toTime: '09:59' })).toBe(false);
    expect(valid({ ...base, fromTime: '10:00', toTime: '10:00' })).toBe(true);
    expect(
      valid({ from: '2026-11-01', to: '2026-11-02', fromTime: '23:00', toTime: '01:00' }),
    ).toBe(true);
    expect(valid({ ...base, fromTime: '24:00' })).toBe(false);
    expect(valid({ ...base, toTime: '9:00' })).toBe(false);
    const skipped = { from: '2026-03-08', to: '2026-03-08', fromTime: '02:30', toTime: '03:00' };
    expect(valid(skipped)).toBe(false);
    expect(guardrailEventsQuerySchema.safeParse({ ...skipped, userId }).success).toBe(false);
    expect(valid({ ...base, sort: 'email_asc' })).toBe(false);
    expect(valid({ ...base, search: 'x'.repeat(101) })).toBe(false);
    expect(guardrailMonitoringQuerySchema.parse({ ...base, search: '   ' }).search).toBeUndefined();
    expect(
      guardrailEventsQuerySchema.safeParse({ ...base, userId, sort: 'blocks_desc' }).success,
    ).toBe(false);
  });
});

describe('user roster sorting and search', () => {
  const ids = {
    zoe: new mongo.ObjectId().toHexString(),
    alice: new mongo.ObjectId().toHexString(),
    bob: new mongo.ObjectId().toHexString(),
    foreign: new mongo.ObjectId().toHexString(),
  };
  beforeEach(async () => {
    await db.collection('users').insertMany([
      {
        _id: new mongo.ObjectId(ids.zoe),
        tenantId: 'a',
        name: 'Zoe Alpha',
        email: 'zoe@example.invalid',
      },
      { _id: new mongo.ObjectId(ids.alice), tenantId: 'a', name: 'alice Beta' },
      { _id: new mongo.ObjectId(ids.bob), tenantId: 'a', name: 'Bob (ops)' },
      { _id: new mongo.ObjectId(ids.foreign), tenantId: 'b', name: 'Foreign Name' },
    ]);
    const blocks = [ids.zoe, ids.zoe, ids.zoe, ids.alice, ids.bob, ids.bob, ids.bob, ids.bob];
    blocks.push(ids.foreign);
    await db.collection('guardrail_blocks').insertMany(
      blocks.map((id, index) => ({
        tenantId: 'a',
        userId: id,
        eventId: 'roster-' + index,
        occurredAt: monthStart,
        rules: ['hate'],
      })),
    );
  });
  const names = (result: Awaited<ReturnType<typeof getGuardrailMonitoring>>) =>
    result.users.map((row) => row.name);

  it('sorts by block count and case-insensitive name in both directions', async () => {
    expect(names(await getGuardrailMonitoring(db, 'a', params))).toEqual([
      'Bob (ops)',
      'Zoe Alpha',
      'Example User',
      // Equal counts are ordered by user ID.
      'alice Beta',
      null,
    ]);
    const ascending = await getGuardrailMonitoring(db, 'a', { ...params, sort: 'blocks_asc' });
    expect(ascending.users.map((row) => row.count)).toEqual([1, 1, 2, 3, 4]);
    // Names from another tenant are never joined; the user ID is the fallback sort key.
    const byName = await getGuardrailMonitoring(db, 'a', { ...params, sort: 'name_asc' });
    expect(names(byName)).toEqual([null, 'alice Beta', 'Bob (ops)', 'Example User', 'Zoe Alpha']);
    expect(byName.users[0].userId).toBe(ids.foreign);
    expect(
      names(await getGuardrailMonitoring(db, 'a', { ...params, sort: 'name_desc' })).slice(0, 4),
    ).toEqual(['Zoe Alpha', 'Example User', 'Bob (ops)', 'alice Beta']);
  });

  it('searches tenant-scoped names literally or exact user IDs without exposing other fields', async () => {
    const search = async (value: string) =>
      names(await getGuardrailMonitoring(db, 'a', { ...params, search: value }));
    expect(await search('ALICE')).toEqual(['alice Beta']);
    expect(await search('(ops)')).toEqual(['Bob (ops)']);
    expect(await search('.*')).toEqual([]);
    expect(await search('Foreign')).toEqual([]);
    expect(await search('zoe@example')).toEqual([]);
    expect(await search(ids.foreign)).toEqual([null]);
    // User IDs stay exact; name sorting does not relax identity comparisons.
    expect(await search(ids.foreign.toUpperCase())).toEqual([]);
    const result = await getGuardrailMonitoring(db, 'a', {
      ...params,
      search: 'alpha',
      sort: 'name_asc',
    });
    expect(names(result)).toEqual(['Zoe Alpha']);
    // Headline totals describe the selected range, not only the matching roster rows.
    expect(result.totalUsers).toBe(5);
    expect(JSON.stringify(result)).not.toMatch(/example\.invalid|Foreign|sortName/);
  });

  it('paginates name order without duplicates and rejects cursors from another sort', async () => {
    const extra = Array.from({ length: 26 }, (_, index) => ({
      _id: new mongo.ObjectId(),
      tenantId: 'a',
      name: 'Member ' + String(index).padStart(2, '0') + '😀'.repeat(200),
    }));
    await db.collection('users').insertMany(extra);
    await db.collection('guardrail_blocks').insertMany(
      extra.map((user) => ({
        tenantId: 'a',
        userId: user._id.toHexString(),
        eventId: user._id.toHexString(),
        occurredAt: monthStart,
        rules: ['hate'],
      })),
    );
    const first = await getGuardrailMonitoring(db, 'a', { ...params, sort: 'name_asc' });
    const second = await getGuardrailMonitoring(
      db,
      'a',
      guardrailMonitoringQuerySchema.parse({
        ...params,
        sort: 'name_asc',
        cursor: first.nextCursor,
      }),
    );
    const all = [...first.users, ...second.users];
    expect(first.users).toHaveLength(25);
    expect(second.users).toHaveLength(6);
    expect(second.nextCursor).toBeNull();
    expect(new Set(all.map((row) => row.userId)).size).toBe(31);
    expect(all.at(-1)?.name).toBe('Zoe Alpha');
    await expect(
      getGuardrailMonitoring(db, 'a', {
        ...params,
        sort: 'blocks_desc',
        cursor: first.nextCursor!,
      }),
    ).rejects.toThrow('invalid_cursor');
  });

  it('orders accented EN/FR names by letter regardless of case and keeps cursors continuous', async () => {
    const accented = [
      'Émile Côté',
      'Ångström',
      'Œuvre Test',
      'éloïse Ouellet',
      // Decomposed: E followed by a combining acute accent.
      'Étienne',
      'Çélia',
      ...Array.from({ length: 20 }, (_, index) => `Ñoël ${String(index).padStart(2, '0')}`),
    ].map((name) => ({ _id: new mongo.ObjectId(), tenantId: 'a', name }));
    await db.collection('users').insertMany(accented);
    await db.collection('guardrail_blocks').insertMany(
      accented.map((user) => ({
        tenantId: 'a',
        userId: user._id.toHexString(),
        eventId: user._id.toHexString(),
        occurredAt: monthStart,
        rules: ['hate'],
      })),
    );
    const query = { ...params, sort: 'name_asc' as const };
    const first = await getGuardrailMonitoring(db, 'a', query);
    const second = await getGuardrailMonitoring(
      db,
      'a',
      guardrailMonitoringQuerySchema.parse({ ...query, cursor: first.nextCursor }),
    );
    expect(first.users).toHaveLength(25);
    expect(second.nextCursor).toBeNull();
    expect([...names(first), ...names(second)]).toEqual([
      null,
      'alice Beta',
      'Ångström',
      'Bob (ops)',
      'Çélia',
      'éloïse Ouellet',
      'Émile Côté',
      'Étienne',
      'Example User',
      ...Array.from({ length: 20 }, (_, index) => `Ñoël ${String(index).padStart(2, '0')}`),
      'Œuvre Test',
      'Zoe Alpha',
    ]);
    const descending = await getGuardrailMonitoring(db, 'a', { ...params, sort: 'name_desc' });
    expect(names(descending).slice(0, 2)).toEqual(['Zoe Alpha', 'Œuvre Test']);
  });

  it('paginates users by their latest matching block in either direction', async () => {
    const older = new Date(monthStart.getTime() - 60000);
    const blocks = Array.from({ length: 27 }, (_, index) => ({
      tenantId: 'a',
      userId: new mongo.ObjectId().toHexString(),
      eventId: `latest-${index}`,
      occurredAt: index === 0 ? older : monthStart,
      rules: ['hate'],
    }));
    await db
      .collection('guardrail_blocks')
      .insertMany([
        ...blocks,
        { ...blocks[0], eventId: 'later-other-rule', occurredAt: monthStart, rules: ['violence'] },
      ]);
    const query = { ...params, rule: 'hate' as const, sort: 'latest_desc' as const };
    const first = await getGuardrailMonitoring(db, 'a', query);
    expect(first.users).toHaveLength(25);
    expect(first.users.every((row) => row.latestBlockAt === monthStart.toISOString())).toBe(true);
    expect(first.nextCursor).not.toBeNull();
    const second = await getGuardrailMonitoring(db, 'a', { ...query, cursor: first.nextCursor! });
    expect(second.nextCursor).toBeNull();
    expect(second.users.at(-1)).toMatchObject({
      userId: blocks[0].userId,
      latestBlockAt: older.toISOString(),
    });
    expect(new Set([...first.users, ...second.users].map((row) => row.userId)).size).toBe(31);
    const ascending = await getGuardrailMonitoring(db, 'a', { ...query, sort: 'latest_asc' });
    expect(ascending.users[0].userId).toBe(blocks[0].userId);
  });

  it('returns user events oldest first with stable pagination', async () => {
    const times = Array.from(
      { length: 27 },
      (_, index) => new Date(monthStart.getTime() - (index + 1) * 60000),
    );
    await db.collection('guardrail_blocks').insertMany(
      times.map((occurredAt, index) => ({
        tenantId: 'a',
        userId: ids.alice,
        eventId: 'ordered-' + index,
        occurredAt,
        rules: ['jailbreak'],
      })),
    );
    const query = { ...params, userId: ids.alice, sort: 'oldest' as const };
    const first = await getGuardrailMonitoringEvents(db, 'a', query);
    const second = await getGuardrailMonitoringEvents(db, 'a', {
      ...query,
      cursor: first.nextCursor!,
    });
    const ordered = [...first.events, ...second.events].map((row) => row.occurredAt);
    expect(ordered).toHaveLength(28);
    expect(ordered).toEqual([...ordered].sort());
    expect(new Set(ordered).size).toBe(28);
  });
});
