const mockDeleteAgent = jest.fn();
const mockAgentFind = jest.fn();
const mockFindOne = jest.fn();
const mockFindOneAndUpdate = jest.fn();
const mockGetStandardConversationRetentionDays = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  },
}));

jest.mock('~/models/Agent', () => ({
  AgentGovernanceStatus: {
    DELETED: 'deleted',
  },
  deleteAgent: mockDeleteAgent,
}));

jest.mock('~/db/models', () => ({
  Agent: {
    find: mockAgentFind,
  },
}));

jest.mock('~/models/RetentionJobStatus', () => ({
  findOne: mockFindOne,
  findOneAndUpdate: mockFindOneAndUpdate,
}));

jest.mock('~/server/services/RetentionPolicyService', () => ({
  getStandardConversationRetentionDays: mockGetStandardConversationRetentionDays,
}));

const {
  JOB_NAME,
  findAgentRetentionCandidates,
  getAgentRetentionJobStatus,
  resetAgentRetentionServiceState,
  runAgentRetentionJob,
} = require('~/server/services/AgentRetentionService');

const buildAgentFindChain = (agents) => ({
  select: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(agents),
});

const buildLeanResult = (result) => ({
  lean: jest.fn().mockResolvedValue(result),
});

describe('AgentRetentionService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAgentRetentionServiceState();
    process.env.USE_REDIS = 'false';
    mockFindOne.mockReturnValue(buildLeanResult(null));
    mockFindOneAndUpdate.mockImplementation((query, update) =>
      buildLeanResult({
        jobName: query.jobName,
        ...update.$set,
      }),
    );
    mockGetStandardConversationRetentionDays.mockResolvedValue(30);
  });

  it('selects only soft-deleted agents older than the cutoff', async () => {
    const cutoff = new Date('2026-05-01T00:00:00.000Z');
    const chain = buildAgentFindChain([{ id: 'agent_old' }]);
    mockAgentFind.mockReturnValue(chain);

    const candidates = await findAgentRetentionCandidates({ cutoff, limit: 25 });

    expect(candidates).toEqual([{ id: 'agent_old' }]);
    expect(mockAgentFind).toHaveBeenCalledWith({
      'governance.status': 'deleted',
      'deletion.deletedAt': { $lte: cutoff },
    });
    expect(chain.select).toHaveBeenCalledWith('id deletion.deletedAt');
    expect(chain.sort).toHaveBeenCalledWith({ 'deletion.deletedAt': 1, _id: 1 });
    expect(chain.limit).toHaveBeenCalledWith(25);
  });

  it('hard-deletes expired soft-deleted agents and records status', async () => {
    mockAgentFind
      .mockReturnValueOnce(buildAgentFindChain([{ id: 'agent_one' }, { id: 'agent_two' }]))
      .mockReturnValueOnce(buildAgentFindChain([]));

    const summary = await runAgentRetentionJob();

    expect(summary.retentionDays).toBe(30);
    expect(summary.deletedAgents).toBe(2);
    expect(summary.batchesProcessed).toBe(1);
    expect(mockDeleteAgent).toHaveBeenCalledTimes(2);
    expect(mockDeleteAgent).toHaveBeenNthCalledWith(1, { id: 'agent_one' });
    expect(mockDeleteAgent).toHaveBeenNthCalledWith(2, { id: 'agent_two' });
    expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
      { jobName: JOB_NAME },
      expect.objectContaining({
        $set: expect.objectContaining({ lastStatus: 'success', lastSummary: summary }),
      }),
      expect.objectContaining({ upsert: true }),
    );
  });

  it('returns the default status before the first run', async () => {
    const status = await getAgentRetentionJobStatus();

    expect(status).toEqual({
      jobName: JOB_NAME,
      lastStartedAt: null,
      lastSucceededAt: null,
      lastFailedAt: null,
      lastStatus: 'idle',
      lastSummary: null,
      lastError: null,
    });
  });
});
