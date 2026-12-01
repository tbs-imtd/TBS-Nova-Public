const {
  logAgentMigrationWarning,
  logPromptMigrationWarning,
  checkAgentPermissionsMigration,
  checkPromptPermissionsMigration,
} = require('@librechat/api');
const {
  ensureLearningEventRetentionIndex,
} = require('~/server/services/LearningEventRetentionService');
const {
  ensureFinOpsMonthlyUsageIndex,
} = require('~/server/services/FinOpsMonthlyUsageIndexService');
const { checkMigrations } = require('./migration');

jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn() },
}));

jest.mock('@librechat/api', () => ({
  logAgentMigrationWarning: jest.fn(),
  logPromptMigrationWarning: jest.fn(),
  checkAgentPermissionsMigration: jest.fn(),
  checkPromptPermissionsMigration: jest.fn(),
}));

jest.mock('~/models', () => ({
  findRoleByIdentifier: jest.fn(),
}));

jest.mock('~/server/services/LearningEventRetentionService', () => ({
  ensureLearningEventRetentionIndex: jest.fn(),
}));
jest.mock('~/server/services/FinOpsMonthlyUsageIndexService', () => ({
  ensureFinOpsMonthlyUsageIndex: jest.fn(),
}));

describe('startup migration checks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ensureLearningEventRetentionIndex.mockResolvedValue();
    ensureFinOpsMonthlyUsageIndex.mockResolvedValue();
    checkAgentPermissionsMigration.mockResolvedValue({ needed: false });
    checkPromptPermissionsMigration.mockResolvedValue({ needed: false });
  });

  it('ensures required indexes before checking optional migrations', async () => {
    await checkMigrations();

    expect(ensureLearningEventRetentionIndex).toHaveBeenCalledTimes(1);
    expect(ensureFinOpsMonthlyUsageIndex).toHaveBeenCalledTimes(1);
    expect(ensureLearningEventRetentionIndex.mock.invocationCallOrder[0]).toBeLessThan(
      checkAgentPermissionsMigration.mock.invocationCallOrder[0],
    );
    expect(logAgentMigrationWarning).toHaveBeenCalledTimes(1);
    expect(logPromptMigrationWarning).toHaveBeenCalledTimes(1);
  });

  it('fails startup readiness when retention cannot be enforced', async () => {
    ensureLearningEventRetentionIndex.mockRejectedValue(new Error('index permission denied'));

    await expect(checkMigrations()).rejects.toThrow('index permission denied');
    expect(checkAgentPermissionsMigration).not.toHaveBeenCalled();
    expect(checkPromptPermissionsMigration).not.toHaveBeenCalled();
  });

  it('fails startup readiness when the FinOps index cannot be enforced', async () => {
    ensureFinOpsMonthlyUsageIndex.mockRejectedValue(new Error('index permission denied'));

    await expect(checkMigrations()).rejects.toThrow('index permission denied');
    expect(checkAgentPermissionsMigration).not.toHaveBeenCalled();
    expect(checkPromptPermissionsMigration).not.toHaveBeenCalled();
  });
});
