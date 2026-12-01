const mongoose = require('mongoose');
const redis = require('redis');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { FileContext, FileSources, EModelEndpoint } = require('librechat-data-provider');

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  supportsTransactions: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
}));

jest.mock('~/server/services/Files/strategies', () => ({
  getStrategyFunctions: jest.fn(),
}));

const { logger, supportsTransactions } = require('@librechat/data-schemas');
const { getAppConfig } = require('~/server/services/Config');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');

let mongoServer;
let Conversation;
let Message;
let ToolCall;
let SharedLink;
let File;
let RetentionJobStatus;
let findRetentionConversationCandidates;
let findRetentionFileCandidates;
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
    findRetentionFileCandidates,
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
  getStrategyFunctions.mockReturnValue({ deleteFile: jest.fn().mockResolvedValue(undefined) });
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

  it('keeps conversations whose last mutation is newer than the cutoff even if created earlier', async () => {
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);

    await Conversation.create({
      conversationId: '00000000-0000-4000-8000-000000000021',
      user: 'user-1',
      title: 'Old chat with recent edit',
      endpoint: EModelEndpoint.openAI,
    });
    await Conversation.collection.updateOne(
      { conversationId: '00000000-0000-4000-8000-000000000021' },
      { $set: { createdAt: oldDate, updatedAt: recentDate } },
    );

    const candidates = await findRetentionConversationCandidates({
      cutoff: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
    });

    expect(candidates).toHaveLength(0);
  });

  it('selects old standard chat files without queuing persistent agent files', async () => {
    const userId = new mongoose.Types.ObjectId();
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const createTestFile = (file_id, context) =>
      File.create({
        user: userId,
        file_id,
        bytes: 12,
        filename: `${file_id}.txt`,
        filepath: `/tmp/${file_id}.txt`,
        object: 'file',
        type: 'text/plain',
        usage: 0,
        source: FileSources.local,
        context,
      });

    await Promise.all([
      createTestFile('old-message-file', FileContext.message_attachment),
      createTestFile('recent-message-file', FileContext.message_attachment),
      createTestFile('old-agent-file', FileContext.agents),
    ]);
    await File.collection.updateOne(
      { file_id: 'old-message-file' },
      { $set: { createdAt: oldDate, updatedAt: oldDate } },
    );
    await File.collection.updateOne(
      { file_id: 'recent-message-file' },
      { $set: { createdAt: recentDate, updatedAt: recentDate } },
    );
    await File.collection.updateOne(
      { file_id: 'old-agent-file' },
      { $set: { createdAt: oldDate, updatedAt: oldDate } },
    );

    const candidates = await findRetentionFileCandidates({
      cutoff: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
    });

    expect(candidates.map((file) => file.file_id)).toEqual(['old-message-file']);
  });

  it('queues old standard chat files for storage-safe deletion', async () => {
    const userId = new mongoose.Types.ObjectId();
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await File.create({
      user: userId,
      file_id: 'stale-unlinked-file',
      bytes: 12,
      filename: 'stale.txt',
      filepath: '/tmp/stale.txt',
      object: 'file',
      type: 'text/plain',
      usage: 0,
      source: FileSources.local,
      context: FileContext.message_attachment,
    });
    await File.collection.updateOne(
      { file_id: 'stale-unlinked-file' },
      { $set: { createdAt: oldDate, updatedAt: oldDate } },
    );
    supportsTransactions.mockResolvedValue(false);

    const summary = await runStandardChatRetentionJob();
    const staleFile = await File.findOne({ file_id: 'stale-unlinked-file' }).lean();

    expect(summary.queuedExpiredFiles).toBe(1);
    expect(staleFile.expiredAt).toEqual(new Date(summary.cutoff));
  });

  it('uses configured credentials for the Redis retention lock', async () => {
    const client = {
      connect: jest.fn().mockResolvedValue(undefined),
      set: jest.fn().mockResolvedValue(null),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    const createClientSpy = jest.spyOn(redis, 'createClient').mockReturnValue(client);
    process.env.USE_REDIS = 'true';
    process.env.REDIS_URI = 'redis://nova-redis:6379';
    process.env.REDIS_USERNAME = 'nova';
    process.env.REDIS_PASSWORD = 'redis-secret';

    try {
      const summary = await runStandardChatRetentionJob();

      expect(createClientSpy).toHaveBeenCalledWith({
        url: 'redis://nova-redis:6379',
        username: 'nova',
        password: 'redis-secret',
      });
      expect(client.connect).toHaveBeenCalledTimes(1);
      expect(client.disconnect).toHaveBeenCalledTimes(1);
      expect(summary.skipped).toBe('lock_not_acquired');
    } finally {
      createClientSpy.mockRestore();
      delete process.env.REDIS_URI;
      delete process.env.REDIS_USERNAME;
      delete process.env.REDIS_PASSWORD;
    }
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

  it('deletes user code environment files during conversation retention', async () => {
    const primaryDelete = jest.fn().mockResolvedValue(undefined);
    const codeEnvironmentDelete = jest.fn().mockResolvedValue(undefined);
    const userId = new mongoose.Types.ObjectId();
    const conversationId = '00000000-0000-4000-8000-000000000012';
    await createOldConversation(conversationId);
    await File.create({
      user: userId,
      conversationId,
      file_id: 'code-resource-file',
      bytes: 12,
      filename: 'code-resource.txt',
      filepath: '/tmp/code-resource.txt',
      object: 'file',
      type: 'text/plain',
      usage: 0,
      source: FileSources.local,
      tenantId: 'tenant-1',
      metadata: {
        codeEnvRef: {
          kind: 'user',
          id: String(userId),
          storage_session_id: 'storage-session-1',
          file_id: 'code-file-1',
        },
      },
    });
    getStrategyFunctions.mockImplementation((source) =>
      source === FileSources.execute_code
        ? { deleteFile: codeEnvironmentDelete }
        : { deleteFile: primaryDelete },
    );
    supportsTransactions.mockResolvedValue(true);

    const summary = await runStandardChatRetentionJob();

    expect(primaryDelete).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({
          id: String(userId),
          tenantId: 'tenant-1',
          role: 'ADMIN',
        }),
      }),
      expect.objectContaining({ file_id: 'code-resource-file' }),
      undefined,
    );
    expect(codeEnvironmentDelete).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({
          id: String(userId),
          tenantId: 'tenant-1',
          role: 'ADMIN',
        }),
      }),
      expect.objectContaining({
        metadata: expect.objectContaining({
          codeEnvRef: expect.objectContaining({
            storage_session_id: 'storage-session-1',
            file_id: 'code-file-1',
          }),
        }),
      }),
    );
    expect(summary.deletedFileAssets).toBe(1);
  });

  it('retries failed code environment cleanup with its storage reference', async () => {
    let cleanupCheckpoint;
    const originalDeleteMany = File.deleteMany.bind(File);
    const deleteSpy = jest.spyOn(File, 'deleteMany').mockImplementationOnce(async (...args) => {
      cleanupCheckpoint = await RetentionJobStatus.findOne({
        jobName: 'standard_chat_retention',
      }).lean();
      return originalDeleteMany(...args);
    });
    const primaryDelete = jest.fn().mockResolvedValue(undefined);
    const vectorDelete = jest.fn().mockResolvedValue(undefined);
    const codeEnvironmentDelete = jest.fn().mockRejectedValue(new Error('codeapi unavailable'));
    const userId = new mongoose.Types.ObjectId();
    const conversationId = '00000000-0000-4000-8000-000000000013';
    await createOldConversation(conversationId);
    await File.create({
      user: userId,
      conversationId,
      file_id: 'code-resource-file',
      bytes: 12,
      filename: 'code-resource.txt',
      filepath: '/tmp/code-resource.txt',
      object: 'file',
      type: 'text/plain',
      usage: 0,
      source: FileSources.local,
      embedded: true,
      tenantId: 'tenant-1',
      metadata: {
        codeEnvRef: {
          kind: 'user',
          id: String(userId),
          storage_session_id: 'storage-session-1',
          file_id: 'code-file-1',
        },
      },
    });
    getStrategyFunctions.mockImplementation((source) => {
      if (source === FileSources.execute_code) {
        return { deleteFile: codeEnvironmentDelete };
      }
      return { deleteFile: source === FileSources.vectordb ? vectorDelete : primaryDelete };
    });
    supportsTransactions.mockResolvedValue(true);

    await runStandardChatRetentionJob();

    deleteSpy.mockRestore();
    expect(cleanupCheckpoint.pendingFileCleanup).toEqual([
      expect.objectContaining({ file_id: 'code-resource-file', embedded: true }),
    ]);
    expect(primaryDelete).toHaveBeenCalledTimes(1);
    expect(vectorDelete).toHaveBeenCalledTimes(1);
    const status = await RetentionJobStatus.findOne({ jobName: 'standard_chat_retention' }).lean();
    expect(status.lastStatus).toBe('failed');
    expect(status.lastSucceededAt).toBeNull();
    expect(status.pendingFileCleanup).toEqual([
      expect.objectContaining({
        file_id: 'code-resource-file',
        tenantId: 'tenant-1',
        metadata: {
          codeEnvRef: {
            kind: 'user',
            id: String(userId),
            storage_session_id: 'storage-session-1',
            file_id: 'code-file-1',
          },
        },
      }),
    ]);
  });

  it('preserves queued cleanup when startup configuration loading fails', async () => {
    await RetentionJobStatus.create({
      jobName: 'standard_chat_retention',
      pendingFileCleanup: [
        { user: 'owner', file_id: 'pending-file', filepath: '/uploads/owner/file' },
      ],
    });
    getAppConfig.mockRejectedValueOnce(new Error('configuration unavailable'));
    await expect(runStandardChatRetentionJob()).rejects.toThrow('configuration unavailable');
    const status = await RetentionJobStatus.findOne({ jobName: 'standard_chat_retention' }).lean();
    expect(status.pendingFileCleanup).toEqual([
      expect.objectContaining({ file_id: 'pending-file' }),
    ]);
  });

  it('persists preview locators before deleting the chat and retries a failed preview', async () => {
    const user = new mongoose.Types.ObjectId();
    const conversationId = '00000000-0000-4000-8000-000000000099';
    await createOldConversation(conversationId);
    const renderedPreview = {
      type: 'application/pdf',
      source: FileSources.azure_blob,
      filepath: '/private-preview.pdf',
      storageKey: 'tenant-a/previews/private-preview.pdf',
      storageRegion: 'canada',
      bytes: 12,
      version: 1,
      createdAt: new Date(),
    };
    await File.create({
      user,
      conversationId,
      file_id: 'presentation-file',
      filename: 'presentation.pptx',
      filepath: '/uploads/presentation.pptx',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      bytes: 12,
      source: FileSources.local,
      tenantId: 'tenant-a',
      renderedPreview,
    });
    const primaryDelete = jest.fn().mockResolvedValue(undefined);
    const previewDelete = jest
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('denied'), { status: 403 }))
      .mockResolvedValue(undefined);
    getStrategyFunctions.mockImplementation((source) => ({
      deleteFile: source === FileSources.azure_blob ? previewDelete : primaryDelete,
    }));
    supportsTransactions.mockResolvedValue(true);
    const originalDeleteMany = File.deleteMany.bind(File);
    const deleteSpy = jest.spyOn(File, 'deleteMany').mockImplementation(async (...args) => {
      const checkpoint = await RetentionJobStatus.findOne({
        jobName: 'standard_chat_retention',
      }).lean();
      expect(checkpoint.pendingFileCleanup[0].renderedPreview).toEqual(renderedPreview);
      return originalDeleteMany(...args);
    });

    try {
      await runStandardChatRetentionJob();
    } finally {
      deleteSpy.mockRestore();
    }
    expect(primaryDelete).toHaveBeenCalledTimes(1);
    expect(await File.findOne({ file_id: 'presentation-file' })).toBeNull();
    const failedStatus = await RetentionJobStatus.findOne({
      jobName: 'standard_chat_retention',
    }).lean();
    expect(failedStatus.lastStatus).toBe('failed');
    expect(failedStatus.pendingFileCleanup[0].renderedPreview).toEqual(renderedPreview);

    await runStandardChatRetentionJob();

    expect(previewDelete).toHaveBeenLastCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({ id: String(user), tenantId: 'tenant-a' }),
      }),
      expect.objectContaining({ ...renderedPreview, tenantId: 'tenant-a' }),
    );
    const successStatus = await RetentionJobStatus.findOne({
      jobName: 'standard_chat_retention',
    }).lean();
    expect(successStatus.lastStatus).toBe('success');
    expect(successStatus.pendingFileCleanup).toEqual([]);
  });

  it('preserves private Azure blob locators when failed cleanup is retried', async () => {
    const deleteFile = jest
      .fn()
      .mockRejectedValueOnce(new Error('azure unavailable'))
      .mockResolvedValue(undefined);
    const userId = new mongoose.Types.ObjectId();
    const conversationId = '00000000-0000-4000-8000-000000000014';
    await createOldConversation(conversationId);
    await File.create({
      user: userId,
      conversationId,
      file_id: 'azure-blob-file',
      bytes: 12,
      filename: 'private.txt',
      filepath: '/api/files/azure-blob-file/content',
      storageKey: `uploads/${userId}/azure-blob-file__private.txt`,
      storageRegion: 'canadacentral',
      object: 'file',
      type: 'text/plain',
      usage: 0,
      source: FileSources.azure_blob,
      context: FileContext.message_attachment,
    });
    getStrategyFunctions.mockReturnValue({ deleteFile });
    supportsTransactions.mockResolvedValue(true);

    await runStandardChatRetentionJob();

    let status = await RetentionJobStatus.findOne({ jobName: 'standard_chat_retention' }).lean();
    expect(status.pendingFileCleanup).toEqual([
      expect.objectContaining({
        file_id: 'azure-blob-file',
        filepath: '/api/files/azure-blob-file/content',
        storageKey: `uploads/${userId}/azure-blob-file__private.txt`,
        storageRegion: 'canadacentral',
      }),
    ]);

    await runStandardChatRetentionJob();

    expect(deleteFile).toHaveBeenLastCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ id: String(userId) }) }),
      expect.objectContaining({
        storageKey: `uploads/${userId}/azure-blob-file__private.txt`,
      }),
      undefined,
    );
    status = await RetentionJobStatus.findOne({ jobName: 'standard_chat_retention' }).lean();
    expect(status.lastStatus).toBe('success');
    expect(status.pendingFileCleanup).toEqual([]);
  });
});
