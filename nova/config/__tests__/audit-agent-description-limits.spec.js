jest.mock('../connect', () => jest.fn().mockResolvedValue(undefined));
jest.mock('@librechat/data-schemas', () => {
  const actual = jest.requireActual('@librechat/data-schemas');
  return {
    ...actual,
    logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() },
  };
});

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { AGENT_DESCRIPTION_MAX_LENGTH } = require('librechat-data-provider');
const {
  auditAgentDescriptionLimits,
  getAuditExitCode,
  getOversizedDescriptionFields,
  parseArgs,
} = require('../audit-agent-description-limits');

describe('audit-agent-description-limits', () => {
  let mongoServer;
  let Agent;
  let agentCollection;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    Agent = require('~/db/models').Agent;
    agentCollection = mongoose.connection.db.collection(Agent.collection.collectionName);
  }, 30000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await agentCollection.deleteMany({});
  });

  test('reports oversized legacy descriptions without modifying records', async () => {
    await agentCollection.insertMany([
      {
        id: 'agent_exact',
        name: 'Exact limit',
        description: 'a'.repeat(AGENT_DESCRIPTION_MAX_LENGTH),
      },
      {
        id: 'agent_default',
        name: 'Default legacy',
        description: 'b'.repeat(AGENT_DESCRIPTION_MAX_LENGTH + 1),
      },
      {
        id: 'agent_bilingual',
        name_en: 'Bilingual\nlegacy',
        description_en: 'c'.repeat(600),
        description_fr: 'd'.repeat(700),
      },
      {
        id: 'agent_non_string',
        name: 'Malformed legacy',
        description: 900,
      },
    ]);
    const before = await agentCollection.find({}).sort({ id: 1 }).toArray();

    const result = await auditAgentDescriptionLimits({ batchSize: 2, sampleLimit: 1 });
    const after = await agentCollection.find({}).sort({ id: 1 }).toArray();

    expect(result).toEqual({
      limit: AGENT_DESCRIPTION_MAX_LENGTH,
      scannedAgents: 4,
      affectedAgents: 2,
      affectedFields: {
        description: 1,
        description_en: 1,
        description_fr: 1,
      },
      maximumLengths: {
        description: AGENT_DESCRIPTION_MAX_LENGTH + 1,
        description_en: 600,
        description_fr: 700,
      },
      samples: [
        {
          agentId: 'agent_default',
          name: 'Default legacy',
          fields: { description: AGENT_DESCRIPTION_MAX_LENGTH + 1 },
        },
      ],
      sampleLimit: 1,
      samplesTruncated: true,
    });
    expect(after).toEqual(before);
  });

  test('returns a compatible result when no legacy descriptions exceed the limit', async () => {
    await agentCollection.insertOne({
      id: 'agent_compatible',
      description_en: 'Compatible',
      description_fr: 'Compatible',
    });

    await expect(auditAgentDescriptionLimits()).resolves.toEqual({
      limit: AGENT_DESCRIPTION_MAX_LENGTH,
      scannedAgents: 1,
      affectedAgents: 0,
      affectedFields: {
        description: 0,
        description_en: 0,
        description_fr: 0,
      },
      maximumLengths: {
        description: 0,
        description_en: 0,
        description_fr: 0,
      },
      samples: [],
      sampleLimit: 50,
      samplesTruncated: false,
    });
  });

  test('uses JavaScript string length to match Zod and Mongoose limits', () => {
    const value = '😀'.repeat(257);
    expect(value).toHaveLength(514);
    expect(getOversizedDescriptionFields({ description: value })).toEqual({
      description: 514,
    });
  });

  test('parses bounded operational options and strict-mode gating', () => {
    expect(parseArgs(['--batch-size=250', '--sample-limit=10', '--fail-on-findings'])).toEqual({
      batchSize: 250,
      sampleLimit: 10,
      failOnFindings: true,
    });
    expect(parseArgs(['--batch-size=0', '--sample-limit=invalid'])).toEqual({
      batchSize: 100,
      sampleLimit: 50,
      failOnFindings: false,
    });
    expect(parseArgs(['--batch-size=5000', '--sample-limit=5000'])).toEqual({
      batchSize: 1000,
      sampleLimit: 500,
      failOnFindings: false,
    });
    expect(getAuditExitCode({ failOnFindings: false, affectedAgents: 3 })).toBe(0);
    expect(getAuditExitCode({ failOnFindings: true, affectedAgents: 0 })).toBe(0);
    expect(getAuditExitCode({ failOnFindings: true, affectedAgents: 3 })).toBe(2);
  });
});
