const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { runAsSystem } = require('@librechat/data-schemas');
const { defaultCommandCenterPreferences } = require('librechat-data-provider');
jest.mock('./m365', () => ({ requestM365: jest.fn() }));
const {
  CommandCenterAction,
  CommandCenterCredential,
  CommandCenterJob,
  CommandCenterPreference,
  CommandCenterSnapshot,
} = require('~/db/models');
const {
  createAction,
  enqueueDailyRefresh,
  getDashboard,
  updateAction,
  updatePreferences,
  migrateLegacyPreferences,
  getCalendarSources,
  refreshCalendar,
} = require('./service');
const { requestM365 } = require('./m365');

function request(tenantId, userId) {
  return {
    user: {
      id: userId.toString(),
      _id: userId,
      tenantId,
      entraTenantId: 'entra-tenant-a',
      idOnTheSource: 'entra-user-a',
      name: 'Nathalie Example',
    },
  };
}

describe('Command Center tenant-scoped service', () => {
  let mongoServer;
  const userId = new mongoose.Types.ObjectId();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () =>
    runAsSystem(() =>
      Promise.all([
        CommandCenterAction.deleteMany({}),
        CommandCenterCredential.deleteMany({}),
        CommandCenterJob.deleteMany({}),
        CommandCenterPreference.deleteMany({}),
        CommandCenterSnapshot.deleteMany({}),
      ]),
    ),
  );

  it('returns an empty reconnect dashboard without waiting for M365', async () => {
    const dashboard = await runAsSystem(() =>
      getDashboard(request('tenant-a', userId), '2026-09-02'),
    );

    expect(dashboard).toMatchObject({
      date: '2026-09-02',
      firstName: 'Nathalie',
      connectionState: 'connection_required',
      actions: [],
      calendar: [],
    });
  });

  it.each([
    '2026-02-31',
    '2026-02-29',
    '2100-02-29',
    '2026-99-99',
    '2026-00-10',
    '2026-01-00',
    '2026-04-31',
    ['2026-09-02'],
    null,
  ])('rejects invalid calendar input in case %#', async (date) => {
    await expect(
      runAsSystem(() => getDashboard(request('tenant-a', userId), date)),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects nonexistent dates before fetching calendars or enqueuing refresh work', async () => {
    const req = request('tenant-a', userId);
    for (const operation of [getCalendarSources, refreshCalendar, enqueueDailyRefresh]) {
      await expect(runAsSystem(() => operation(req, '2026-02-31'))).rejects.toMatchObject({
        status: 400,
      });
    }
    expect(requestM365).not.toHaveBeenCalled();
    expect(await runAsSystem(() => CommandCenterJob.countDocuments({}))).toBe(0);
  });

  it.each(['2024-02-29', '2000-02-29'])('accepts the real leap day %s', async (date) => {
    const dashboard = await runAsSystem(() => getDashboard(request('tenant-a', userId), date));
    expect(dashboard.date).toBe(date);
  });

  it('uses the verified Entra tenant for users awaiting Nova tenant migration', async () => {
    const req = request(undefined, userId);
    req.user.entraTenantId = 'entra-tenant-a';

    const dashboard = await runAsSystem(() => getDashboard(req, '2026-09-02'));

    expect(dashboard.connectionState).toBe('connection_required');
    await expect(
      runAsSystem(() =>
        CommandCenterPreference.countDocuments({ tenantId: 'entra-tenant-a', user: userId }),
      ),
    ).resolves.toBe(0);
  });

  it('queues a high-priority daily refresh manually and deduplicates it by date', async () => {
    await runAsSystem(() =>
      CommandCenterCredential.create({
        tenantId: 'tenant-a',
        user: userId,
        entraTenantId: 'entra-tenant-a',
        entraUserId: 'entra-user-a',
        encryptedCredential: 'encrypted',
        wrappedDataKey: 'wrapped',
        keyId: 'key-id',
        algorithm: 'A256GCM',
        consentedScopes: ['api://m365/access_as_user'],
        state: 'connected',
      }),
    );

    const first = await runAsSystem(() =>
      enqueueDailyRefresh(request('tenant-a', userId), '2026-09-02'),
    );
    const duplicate = await runAsSystem(() =>
      enqueueDailyRefresh(request('tenant-a', userId), '2026-09-02'),
    );

    expect(first._id.toString()).toBe(duplicate._id.toString());
    expect(first).toMatchObject({ type: 'daily_refresh', priority: 200, status: 'queued' });
    const dashboard = await runAsSystem(() =>
      getDashboard(request('tenant-a', userId), '2026-09-02'),
    );
    expect(dashboard.latestDailyJob).toMatchObject({
      id: first._id.toString(),
      type: 'daily_refresh',
      status: 'queued',
      attempts: 0,
    });
  });

  it('refreshes the selected calendar directly without queuing a worker job', async () => {
    await runAsSystem(() =>
      CommandCenterCredential.create({
        tenantId: 'tenant-a',
        user: userId,
        entraTenantId: 'entra-tenant-a',
        entraUserId: 'entra-user-a',
        encryptedCredential: 'encrypted',
        wrappedDataKey: 'wrapped',
        keyId: 'key-id',
        algorithm: 'A256GCM',
        consentedScopes: ['api://m365/access_as_user'],
        state: 'connected',
      }),
    );
    await runAsSystem(() =>
      updatePreferences(request('tenant-a', userId), {
        ...defaultCommandCenterPreferences,
        widgetSettings: { calendar: { calendarId: 'shared-id' } },
      }),
    );
    requestM365.mockResolvedValue({
      classification: 'protected_b',
      mail: [],
      teams: [],
      calendar: [
        {
          id: 'event-1',
          title: 'Planning meeting',
          start: '2026-09-02T13:00:00Z',
          end: '2026-09-02T13:30:00Z',
        },
      ],
    });

    const dashboard = await runAsSystem(() =>
      refreshCalendar(request('tenant-a', userId), '2026-09-02'),
    );

    expect(requestM365).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-a', idOnTheSource: 'entra-user-a' }),
      '2026-09-02',
      '/internal/command-center/context',
      expect.objectContaining({ calendarId: 'shared-id' }),
    );
    await expect(
      runAsSystem(() => CommandCenterJob.countDocuments({ tenantId: 'tenant-a', user: userId })),
    ).resolves.toBe(0);
    await expect(
      runAsSystem(() =>
        CommandCenterSnapshot.findOne({
          tenantId: 'tenant-a',
          user: userId,
          localDate: '2026-09-02',
        }).lean(),
      ),
    ).resolves.toMatchObject({ calendar: [expect.objectContaining({ id: 'event-1' })] });
    expect(dashboard).toMatchObject({
      date: '2026-09-02',
      calendar: [expect.objectContaining({ id: 'event-1' })],
    });
  });

  it.each([
    ['another Entra tenant', { entraTenantId: 'entra-tenant-b' }, 403],
    ['a missing Entra tenant', { entraTenantId: undefined }, 403],
    ['another Entra user', { idOnTheSource: 'entra-user-b' }, 403],
    ['another Nova tenant', { tenantId: 'tenant-b' }, 409],
  ])('rejects calendar access with %s before contacting M365', async (_label, identity, status) => {
    await runAsSystem(() =>
      CommandCenterCredential.create({
        tenantId: 'tenant-a',
        user: userId,
        entraTenantId: 'entra-tenant-a',
        entraUserId: 'entra-user-a',
        encryptedCredential: 'encrypted',
        wrappedDataKey: 'wrapped',
        keyId: 'key-id',
        algorithm: 'A256GCM',
        consentedScopes: ['api://m365/access_as_user'],
        state: 'connected',
      }),
    );
    const req = request('tenant-a', userId);
    Object.assign(req.user, identity);
    requestM365.mockClear();

    await expect(runAsSystem(() => refreshCalendar(req, '2026-09-02'))).rejects.toMatchObject({
      status,
    });
    await expect(runAsSystem(() => getCalendarSources(req, '2026-09-02'))).rejects.toMatchObject({
      status,
    });
    expect(requestM365).not.toHaveBeenCalled();
  });

  it('uses only the mailbox alias when the display name is unavailable', async () => {
    const req = request('tenant-a', userId);
    req.user.name = '';
    req.user.username = 'Alex.Example@contoso.onmicrosoft.com';

    const dashboard = await runAsSystem(() => getDashboard(req, '2026-09-02'));

    expect(dashboard.firstName).toBe('Alex');
  });

  it('lists calendar sources with the connected delegated identity', async () => {
    await runAsSystem(() =>
      CommandCenterCredential.create({
        tenantId: 'tenant-a',
        user: userId,
        entraTenantId: 'entra-tenant-a',
        entraUserId: 'entra-user-a',
        encryptedCredential: 'encrypted',
        wrappedDataKey: 'wrapped',
        keyId: 'key-id',
        algorithm: 'A256GCM',
        consentedScopes: ['api://m365/access_as_user'],
        state: 'connected',
      }),
    );
    requestM365.mockResolvedValue({
      classification: 'protected_b',
      calendars: [
        {
          id: 'shared-id',
          name: 'Program calendar',
          color: 'lightBlue',
          isDefault: false,
          canEdit: false,
          ownerName: 'Program Office',
        },
      ],
    });

    const req = request('tenant-a', userId);
    req.user.idOnTheSource = 'entra-user-a';
    const sources = await runAsSystem(() => getCalendarSources(req, '2026-09-02'));

    expect(sources).toEqual([expect.objectContaining({ id: 'shared-id' })]);
    expect(requestM365).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-a', idOnTheSource: 'entra-user-a' }),
      '2026-09-02',
      '/internal/command-center/calendars',
    );
  });

  it('does not treat a missing tenant on an authenticated user as an expired login', async () => {
    const req = request(undefined, userId);
    delete req.user.entraTenantId;
    await expect(runAsSystem(() => getDashboard(req, '2026-09-02'))).rejects.toMatchObject({
      code: 'COMMAND_CENTER_TENANT_REQUIRED',
      status: 403,
    });
  });

  it('prevents another tenant from updating an action with the same user id', async () => {
    const action = await runAsSystem(() =>
      createAction(request('tenant-a', userId), {
        title: 'Review the brief',
        dueAt: '2026-09-02T20:00:00.000Z',
      }),
    );
    await expect(
      runAsSystem(() =>
        updateAction(request('tenant-b', userId), action.id, { status: 'completed' }),
      ),
    ).rejects.toMatchObject({ status: 404 });

    const completed = await runAsSystem(() =>
      updateAction(request('tenant-a', userId), action.id, { status: 'completed' }),
    );
    expect(completed.status).toBe('completed');
  });

  it('requires every widget exactly once and stores one preference per owner', async () => {
    const valid = {
      layout: [
        { id: 'yesterday', x: 0, y: 0, w: 7, h: 5 },
        { id: 'calendar', x: 7, y: 0, w: 5, h: 14 },
        { id: 'actions', x: 0, y: 5, w: 7, h: 9 },
        { id: 'inbrief', x: 0, y: 14, w: 7, h: 8 },
        { id: 'deadlines', x: 7, y: 14, w: 5, h: 5 },
      ],
      hidden: [],
    };
    await runAsSystem(() => updatePreferences(request('tenant-a', userId), valid));
    await runAsSystem(() => updatePreferences(request('tenant-a', userId), valid));
    await expect(
      runAsSystem(() =>
        CommandCenterPreference.countDocuments({ tenantId: 'tenant-a', user: userId }),
      ),
    ).resolves.toBe(1);
    await expect(
      runAsSystem(() =>
        CommandCenterPreference.findOne({ tenantId: 'tenant-a', user: userId }).lean(),
      ),
    ).resolves.toMatchObject({
      layout: expect.arrayContaining([expect.objectContaining({ id: 'calendar', w: 5 })]),
    });
    const dashboard = await runAsSystem(() =>
      getDashboard(request('tenant-a', userId), '2026-09-02'),
    );
    expect(dashboard.preferences.layout).toEqual(valid.layout);
    await expect(
      runAsSystem(() =>
        updatePreferences(request('tenant-a', userId), {
          layout: valid.layout.slice(0, 4),
          hidden: ['calendar'],
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('converts legacy columns and pixel heights to the canonical grid', () => {
    expect(
      migrateLegacyPreferences({
        left: ['yesterday', 'actions', 'inbrief'],
        right: ['calendar', 'deadlines'],
        hidden: [],
        heights: new Map([['calendar', 640]]),
      }),
    ).toEqual({
      layout: [
        { id: 'yesterday', x: 0, y: 0, w: 7, h: 5 },
        { id: 'actions', x: 0, y: 5, w: 7, h: 9 },
        { id: 'inbrief', x: 0, y: 14, w: 7, h: 8 },
        { id: 'calendar', x: 7, y: 0, w: 5, h: 16 },
        { id: 'deadlines', x: 7, y: 16, w: 5, h: 5 },
      ],
      hidden: [],
      widgetSettings: { calendar: { calendarId: null } },
    });
  });

  it('repairs an incomplete legacy preference instead of hiding every widget', () => {
    expect(migrateLegacyPreferences({ hidden: [] })).toEqual(defaultCommandCenterPreferences);
  });

  it('rejects overlapping grid items', async () => {
    const layout = defaultCommandCenterPreferences.layout.map((item) =>
      item.id === 'calendar' ? { ...item, x: 0 } : item,
    );
    await expect(
      runAsSystem(() => updatePreferences(request('tenant-a', userId), { layout, hidden: [] })),
    ).rejects.toMatchObject({ status: 400 });
  });
});
