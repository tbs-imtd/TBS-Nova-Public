const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { EModelEndpoint, FileSources } = require('librechat-data-provider');

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  supportsTransactions: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
}));

const { logger, supportsTransactions } = require('@librechat/data-schemas');
const { getAppConfig } = require('~/server/services/Config');

let mongoServer;
let Conversation;
let Message;
let ToolCall;
let SharedLink;
let File;
let RetentionJobStatus;
let findRetentionConversationCandidates;
let resetRetentionServiceState;
let runStandardChatRetentionJob;

beforeAll(async () => {
  mongoServer = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      storageEngine: 'wiredTiger',
    },
    instanceOpts: [
      {
        ip: '127.0.0.1',
      },
    ],
  });
  await mongoose.connect(mongoServer.getUri());

  const dbModels = require('~/db/models');
  Conversation = dbModels.Conversation;
  Message = dbModels.Message;
  ToolCall = dbModels.ToolCall;
  SharedLink = dbModels.SharedLink;
  File = dbModels.File;
  RetentionJobStatus = require('~/models/RetentionJobStatus');

  ({
    findRetentionConversationCandidates,
    resetRetentionServiceState,
    runStandardChatRetentionJob,
  } = require('~/server/services/StandardChatRetentionService'));
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  jest.clearAllMocks();
  resetRetentionServiceState();
  process.env.USE_REDIS = 'false';
  getAppConfig.mockResolvedValue({
    paths: {
      uploads: 'uploads',
      publicPath: 'public',
      imageOutput: 'images',
    },
    endpoints: {},
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('StandardChatRetentionService', () => {
  const createOldConversation = async (conversationId) =>
    Conversation.create({
      conversationId,
      user: 'user-1',
      title: 'Old standard chat',
      endpoint: EModelEndpoint.openAI,
      createdAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
      updatedAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
    });

  it('selects only non-temporary conversations older than the cutoff', async () => {
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);

    await Conversation.create([
      {
        conversationId: '00000000-0000-4000-8000-000000000001',
        user: 'user-1',
        title: 'Old standard chat',
        endpoint: EModelEndpoint.openAI,
        createdAt: oldDate,
        updatedAt: oldDate,
      },
      {
        conversationId: '00000000-0000-4000-8000-000000000002',
        user: 'user-1',
        title: 'Recent chat',
        endpoint: EModelEndpoint.openAI,
        createdAt: recentDate,
        updatedAt: recentDate,
      },
      {
        conversationId: '00000000-0000-4000-8000-000000000003',
        user: 'user-1',
        title: 'Temporary chat',
        endpoint: EModelEndpoint.openAI,
        createdAt: oldDate,
        updatedAt: oldDate,
        expiredAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    ]);

    const candidates = await findRetentionConversationCandidates({
      cutoff: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0].conversationId).toBe('00000000-0000-4000-8000-000000000001');
  });

  it('deletes retained conversations with transactions when supported', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => {});
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const objectIdUser = new mongoose.Types.ObjectId();
    await createOldConversation('00000000-0000-4000-8000-000000000010');
    await Message.create({
      messageId: '00000000-0000-4000-8000-000000000020',
      conversationId: '00000000-0000-4000-8000-000000000010',
      user: 'user-1',
      text: 'hello',
      sender: 'user',
      isCreatedByUser: true,
      createdAt: oldDate,
      updatedAt: oldDate,
    });
    await ToolCall.create({
      conversationId: '00000000-0000-4000-8000-000000000010',
      messageId: '00000000-0000-4000-8000-000000000020',
      toolId: 'tool-1',
      user: objectIdUser,
      result: { ok: true },
      createdAt: oldDate,
      updatedAt: oldDate,
    });
    await SharedLink.create({
      conversationId: '00000000-0000-4000-8000-000000000010',
      user: 'user-1',
      shareId: 'share-1',
      isPublic: true,
      createdAt: oldDate,
      updatedAt: oldDate,
    });
    await File.create({
      user: objectIdUser,
      conversationId: '00000000-0000-4000-8000-000000000010',
      file_id: 'file-1',
      bytes: 12,
      filename: 'retention.txt',
      filepath: '/tmp/retention.txt',
      object: 'file',
      type: 'text/plain',
      usage: 0,
      source: FileSources.text,
      createdAt: oldDate,
      updatedAt: oldDate,
    });

    supportsTransactions.mockResolvedValue(true);

    const summary = await runStandardChatRetentionJob();

    expect(await Conversation.countDocuments({})).toBe(0);
    expect(await Message.countDocuments({})).toBe(0);
    expect(await ToolCall.countDocuments({})).toBe(0);
    expect(await SharedLink.countDocuments({})).toBe(0);
    expect(await File.countDocuments({})).toBe(0);
    expect(summary.deletedConversations).toBe(1);
    expect(summary.deletedMessages).toBe(1);
    expect(summary.deletedToolCalls).toBe(1);
    expect(summary.deletedSharedLinks).toBe(1);
    expect(summary.deletedFiles).toBe(1);
    expect(summary.transactionMode).toBe('transactional');

    const status = await RetentionJobStatus.findOne({ jobName: 'standard_chat_retention' }).lean();
    expect(status.lastStatus).toBe('success');
    expect(status.lastError).toBeNull();
    expect(infoSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        '[StandardChatRetentionService] Retention job completed: conversations=1 messages=1',
      ),
    );
    expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining('mode=transactional'));
    infoSpy.mockRestore();
  });

  it('preserves recent standard and temporary conversations during a retention run', async () => {
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const futureExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await Conversation.create([
      {
        conversationId: '00000000-0000-4000-8000-000000000030',
        user: 'user-1',
        title: 'Old standard chat',
        endpoint: EModelEndpoint.openAI,
        createdAt: oldDate,
        updatedAt: oldDate,
      },
      {
        conversationId: '00000000-0000-4000-8000-000000000031',
        user: 'user-1',
        title: 'Recent standard chat',
        endpoint: EModelEndpoint.openAI,
        createdAt: recentDate,
        updatedAt: recentDate,
      },
      {
        conversationId: '00000000-0000-4000-8000-000000000032',
        user: 'user-1',
        title: 'Temporary chat',
        endpoint: EModelEndpoint.openAI,
        createdAt: oldDate,
        updatedAt: oldDate,
        expiredAt: futureExpiry,
      },
    ]);
    await Message.create([
      {
        messageId: '00000000-0000-4000-8000-000000000040',
        conversationId: '00000000-0000-4000-8000-000000000030',
        user: 'user-1',
        text: 'old standard message',
        sender: 'user',
        isCreatedByUser: true,
        createdAt: oldDate,
        updatedAt: oldDate,
      },
      {
        messageId: '00000000-0000-4000-8000-000000000041',
        conversationId: '00000000-0000-4000-8000-000000000031',
        user: 'user-1',
        text: 'recent standard message',
        sender: 'user',
        isCreatedByUser: true,
        createdAt: recentDate,
        updatedAt: recentDate,
      },
      {
        messageId: '00000000-0000-4000-8000-000000000042',
        conversationId: '00000000-0000-4000-8000-000000000032',
        user: 'user-1',
        text: 'temporary message',
        sender: 'user',
        isCreatedByUser: true,
        createdAt: oldDate,
        updatedAt: oldDate,
      },
    ]);

    supportsTransactions.mockResolvedValue(true);

    const summary = await runStandardChatRetentionJob();

    expect(summary.deletedConversations).toBe(1);
    expect(summary.deletedMessages).toBe(1);
    expect(
      await Conversation.exists({ conversationId: '00000000-0000-4000-8000-000000000030' }),
    ).toBeNull();
    expect(
      await Message.exists({ conversationId: '00000000-0000-4000-8000-000000000030' }),
    ).toBeNull();
    expect(
      await Conversation.exists({ conversationId: '00000000-0000-4000-8000-000000000031' }),
    ).not.toBeNull();
    expect(
      await Message.exists({ conversationId: '00000000-0000-4000-8000-000000000031' }),
    ).not.toBeNull();
    expect(
      await Conversation.exists({ conversationId: '00000000-0000-4000-8000-000000000032' }),
    ).not.toBeNull();
    expect(
      await Message.exists({ conversationId: '00000000-0000-4000-8000-000000000032' }),
    ).not.toBeNull();
  });

  it('deletes retained conversations without transactions when unsupported', async () => {
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await createOldConversation('00000000-0000-4000-8000-000000000011');
    await Message.create({
      messageId: '00000000-0000-4000-8000-000000000021',
      conversationId: '00000000-0000-4000-8000-000000000011',
      user: 'user-1',
      text: 'hello',
      sender: 'user',
      isCreatedByUser: true,
      createdAt: oldDate,
      updatedAt: oldDate,
    });

    supportsTransactions.mockResolvedValue(false);

    const summary = await runStandardChatRetentionJob();

    expect(await Conversation.countDocuments({})).toBe(0);
    expect(await Message.countDocuments({})).toBe(0);
    expect(summary.deletedConversations).toBe(1);
    expect(summary.deletedMessages).toBe(1);
    expect(summary.transactionMode).toBe('non_transaction_fallback');

    const status = await RetentionJobStatus.findOne({ jobName: 'standard_chat_retention' }).lean();
    expect(status.lastStatus).toBe('success');
    expect(status.lastError).toBeNull();
  });
});
