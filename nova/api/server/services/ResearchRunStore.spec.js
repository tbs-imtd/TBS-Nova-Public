const mockLean = jest.fn();
const mockSort = jest.fn(() => ({ lean: mockLean }));
const mockFindOne = jest.fn(() => ({ lean: mockLean, sort: mockSort }));
const mockFindOneAndUpdateLean = jest.fn();
const mockFindOneAndUpdate = jest.fn(() => ({ lean: mockFindOneAndUpdateLean }));
const mockCreate = jest.fn();
const mockUpdateOne = jest.fn();
const mockUpdateMany = jest.fn();
const mockCountDocuments = jest.fn();

jest.mock('~/models/ResearchRun', () => ({
  findOne: (...args) => mockFindOne(...args),
  findOneAndUpdate: (...args) => mockFindOneAndUpdate(...args),
  create: (...args) => mockCreate(...args),
  updateOne: (...args) => mockUpdateOne(...args),
  updateMany: (...args) => mockUpdateMany(...args),
  countDocuments: (...args) => mockCountDocuments(...args),
}));

const {
  saveResearchRun,
  reserveResearchRun,
  appendResearchRunEvent,
  countActiveResearchRunsForUser,
  countActiveResearchRunsForOrg,
  expireStaleResearchRunsForUser,
  expireStaleResearchRunsForOrg,
  getResearchRun,
  getResearchRunForResponseMessage,
  getLatestResearchRunForConversation,
  serializeResearchRun,
} = require('./ResearchRunStore');

describe('ResearchRunStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('serializes Mongo run documents for the research API', () => {
    const startedAt = new Date('2026-05-09T17:00:00.000Z');
    const completedAt = new Date('2026-05-09T17:01:00.000Z');

    expect(
      serializeResearchRun({
        runId: 'run-1',
        user: { toString: () => 'user-1' },
        status: 'completed',
        conversationId: 'convo-1',
        startedAt,
        completedAt,
        requestMessageId: 'message-1',
        responseMessageId: 'message-2',
        events: [{ event: 'on_run_step' }],
        result: { sources: [] },
        metadata: { provider: 'azure_deep_research' },
      }),
    ).toEqual({
      id: 'run-1',
      userId: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      startedAt,
      completedAt,
      requestMessageId: 'message-1',
      responseMessageId: 'message-2',
      events: [{ event: 'on_run_step' }],
      result: { sources: [] },
      metadata: { provider: 'azure_deep_research' },
      error: undefined,
    });
  });

  it('upserts run status by run id', async () => {
    mockFindOneAndUpdateLean.mockResolvedValue({
      runId: 'run-1',
      user: 'user-1',
      status: 'running',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      completedAt: null,
      events: [],
    });

    await saveResearchRun({
      id: 'run-1',
      userId: 'user-1',
      status: 'running',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
    });

    expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
      { runId: 'run-1' },
      {
        $set: expect.objectContaining({
          user: 'user-1',
          conversationId: 'convo-1',
          status: 'running',
          active: true,
        }),
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      },
    );
    expect(mockFindOneAndUpdate.mock.calls[0][1].$set).not.toHaveProperty('result');
    expect(mockFindOneAndUpdate.mock.calls[0][1].$set).not.toHaveProperty('error');
  });

  it('persists queued run status', async () => {
    mockFindOneAndUpdateLean.mockResolvedValue({
      runId: 'run-1',
      user: 'user-1',
      status: 'queued',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      completedAt: null,
      events: [],
    });

    await saveResearchRun({
      id: 'run-1',
      userId: 'user-1',
      status: 'queued',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
    });

    expect(mockFindOneAndUpdate.mock.calls[0][1].$set).toMatchObject({
      status: 'queued',
      active: true,
    });
  });

  it('clears active slots when saving a terminal run status', async () => {
    mockFindOneAndUpdateLean.mockResolvedValue({
      runId: 'run-1',
      user: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      completedAt: new Date('2026-05-09T17:01:00.000Z'),
      events: [],
    });

    await saveResearchRun({
      id: 'run-1',
      userId: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      completedAt: new Date('2026-05-09T17:01:00.000Z'),
    });

    expect(mockFindOneAndUpdate.mock.calls[0][1].$set).toMatchObject({
      status: 'completed',
      active: false,
      activeUserSlot: null,
      activeOrgSlot: null,
    });
  });

  it('atomically reserves the first available active run slots', async () => {
    const startedAt = new Date('2026-05-09T17:00:00.000Z');
    mockCreate.mockResolvedValue({
      runId: 'run-1',
      user: 'user-1',
      status: 'queued',
      conversationId: 'run-1',
      startedAt,
      events: [],
      metadata: { organizationId: 'org-1' },
    });

    await expect(
      reserveResearchRun({
        run: {
          id: 'run-1',
          userId: 'user-1',
          status: 'queued',
          conversationId: 'run-1',
          startedAt,
          metadata: { organizationId: 'org-1' },
        },
        organizationId: 'org-1',
        maxActiveRuns: 2,
        maxActiveOrgRuns: 3,
        expireBefore: new Date('2026-05-09T16:45:00.000Z'),
      }),
    ).resolves.toMatchObject({
      id: 'run-1',
      status: 'queued',
    });

    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'run-1',
        user: 'user-1',
        status: 'queued',
        active: true,
        activeUserSlot: 0,
        activeOrgSlot: 0,
      }),
    );
  });

  it('tries the next slot when an active slot insert races', async () => {
    const duplicateSlotError = Object.assign(new Error('duplicate slot'), { code: 11000 });
    mockCreate.mockRejectedValueOnce(duplicateSlotError).mockResolvedValueOnce({
      runId: 'run-1',
      user: 'user-1',
      status: 'queued',
      conversationId: 'run-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      events: [],
    });

    await reserveResearchRun({
      run: {
        id: 'run-1',
        userId: 'user-1',
        status: 'queued',
        conversationId: 'run-1',
        startedAt: new Date('2026-05-09T17:00:00.000Z'),
      },
      maxActiveRuns: 2,
    });

    expect(mockCreate).toHaveBeenNthCalledWith(1, expect.objectContaining({ activeUserSlot: 0 }));
    expect(mockCreate).toHaveBeenNthCalledWith(2, expect.objectContaining({ activeUserSlot: 1 }));
  });

  it('throws an active run limit error when all user slots are reserved', async () => {
    mockCreate.mockRejectedValue(Object.assign(new Error('duplicate slot'), { code: 11000 }));
    mockCountDocuments.mockResolvedValue(2);

    await expect(
      reserveResearchRun({
        run: {
          id: 'run-1',
          userId: 'user-1',
          status: 'queued',
          conversationId: 'run-1',
          startedAt: new Date('2026-05-09T17:00:00.000Z'),
        },
        maxActiveRuns: 2,
      }),
    ).rejects.toMatchObject({
      statusCode: 429,
      code: 'deep_research_active_run_limit',
      metadata: { activeRuns: 2, maxActiveRuns: 2 },
    });
  });

  it('persists completed run markdown for export', async () => {
    mockFindOneAndUpdateLean.mockResolvedValue({
      runId: 'run-1',
      user: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      completedAt: new Date('2026-05-09T17:01:00.000Z'),
      events: [],
      result: {
        markdown: '# Research report',
        sources: [],
      },
    });

    await saveResearchRun({
      id: 'run-1',
      userId: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      completedAt: new Date('2026-05-09T17:01:00.000Z'),
      result: {
        markdown: '# Research report',
        sources: [],
      },
    });

    expect(mockFindOneAndUpdate.mock.calls[0][1].$set.result).toMatchObject({
      markdown: '# Research report',
      sources: [],
    });
  });

  it('persists sanitized metadata for audit and status views', async () => {
    mockFindOneAndUpdateLean.mockResolvedValue({
      runId: 'run-1',
      user: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      completedAt: new Date('2026-05-09T17:01:00.000Z'),
      events: [],
      metadata: {
        provider: 'azure_deep_research',
        sourceDomains: ['canada.ca'],
      },
    });

    await saveResearchRun({
      id: 'run-1',
      userId: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      metadata: {
        provider: 'azure_deep_research',
        sourceDomains: ['canada.ca'],
      },
    });

    expect(mockFindOneAndUpdate.mock.calls[0][1].$set.metadata).toEqual({
      provider: 'azure_deep_research',
      sourceDomains: ['canada.ca'],
    });
  });

  it('appends run events without replacing existing events', async () => {
    await appendResearchRunEvent('run-1', { event: 'on_run_step' });

    expect(mockUpdateOne).toHaveBeenCalledWith(
      { runId: 'run-1' },
      {
        $push: {
          events: { event: 'on_run_step' },
        },
      },
    );
  });

  it('loads a run by id', async () => {
    mockLean.mockResolvedValue({
      runId: 'run-1',
      user: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:00:00.000Z'),
      completedAt: new Date('2026-05-09T17:01:00.000Z'),
      events: [],
    });

    await expect(getResearchRun('run-1')).resolves.toMatchObject({
      id: 'run-1',
      userId: 'user-1',
      status: 'completed',
    });
    expect(mockFindOne).toHaveBeenCalledWith({ runId: 'run-1' });
  });

  it('loads the latest run for a conversation', async () => {
    mockLean.mockResolvedValue({
      runId: 'run-2',
      user: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      startedAt: new Date('2026-05-09T17:02:00.000Z'),
      completedAt: new Date('2026-05-09T17:03:00.000Z'),
      events: [],
    });

    await expect(
      getLatestResearchRunForConversation({
        userId: 'user-1',
        conversationId: 'convo-1',
      }),
    ).resolves.toMatchObject({
      id: 'run-2',
      userId: 'user-1',
      conversationId: 'convo-1',
    });
    expect(mockFindOne).toHaveBeenCalledWith({ user: 'user-1', conversationId: 'convo-1' });
    expect(mockSort).toHaveBeenCalledWith({ startedAt: -1, createdAt: -1 });
  });

  it('loads a run by response message id', async () => {
    mockLean.mockResolvedValue({
      runId: 'convo-1',
      user: 'user-1',
      status: 'completed',
      conversationId: 'convo-1',
      responseMessageId: 'response-1',
      startedAt: new Date('2026-05-09T17:02:00.000Z'),
      completedAt: new Date('2026-05-09T17:03:00.000Z'),
      events: [],
    });

    await expect(
      getResearchRunForResponseMessage({
        userId: 'user-1',
        responseMessageId: 'response-1',
      }),
    ).resolves.toMatchObject({
      id: 'convo-1',
      userId: 'user-1',
      responseMessageId: 'response-1',
    });
    expect(mockFindOne).toHaveBeenCalledWith({ user: 'user-1', responseMessageId: 'response-1' });
    expect(mockSort).toHaveBeenCalledWith({ startedAt: -1, createdAt: -1 });
  });

  it('counts active queued and running runs for a user', async () => {
    mockCountDocuments.mockResolvedValue(2);

    await expect(countActiveResearchRunsForUser('user-1')).resolves.toBe(2);
    expect(mockCountDocuments).toHaveBeenCalledWith({
      user: 'user-1',
      status: { $in: ['queued', 'running'] },
    });
  });

  it('expires stale active runs for a user', async () => {
    const before = new Date('2026-05-09T17:15:00.000Z');
    mockUpdateMany.mockResolvedValue({ modifiedCount: 1 });

    await expect(expireStaleResearchRunsForUser('user-1', before)).resolves.toEqual({
      modifiedCount: 1,
    });
    expect(mockUpdateMany).toHaveBeenCalledWith(
      {
        user: 'user-1',
        status: { $in: ['queued', 'running'] },
        startedAt: { $lt: before },
      },
      {
        $set: expect.objectContaining({
          status: 'expired',
          active: false,
          activeUserSlot: null,
          activeOrgSlot: null,
          error: 'Deep Research run expired after exceeding the configured runtime limit.',
        }),
      },
    );
  });

  it('counts active queued and running runs for an organization', async () => {
    mockCountDocuments.mockResolvedValue(10);

    await expect(countActiveResearchRunsForOrg('org-1')).resolves.toBe(10);
    expect(mockCountDocuments).toHaveBeenCalledWith({
      'metadata.organizationId': 'org-1',
      status: { $in: ['queued', 'running'] },
    });
  });

  it('expires stale active runs for an organization', async () => {
    const before = new Date('2026-05-09T17:15:00.000Z');
    mockUpdateMany.mockResolvedValue({ modifiedCount: 3 });

    await expect(expireStaleResearchRunsForOrg('org-1', before)).resolves.toEqual({
      modifiedCount: 3,
    });
    expect(mockUpdateMany).toHaveBeenCalledWith(
      {
        'metadata.organizationId': 'org-1',
        status: { $in: ['queued', 'running'] },
        startedAt: { $lt: before },
      },
      {
        $set: expect.objectContaining({
          status: 'expired',
          active: false,
          activeUserSlot: null,
          activeOrgSlot: null,
          error: 'Deep Research run expired after exceeding the configured runtime limit.',
        }),
      },
    );
  });
});
