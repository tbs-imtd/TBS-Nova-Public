const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { FileSources } = require('librechat-data-provider');
const { countTokens } = require('@librechat/api');
const { agentSchema, fileSchema } = require('@librechat/data-schemas');
const { prepareContextUpload } = require('./contextBudget');

jest.mock('~/models', () =>
  require('@librechat/data-schemas').createMethods(require('mongoose'), {}),
);

describe('concurrent File Context uploads', () => {
  let mongo;
  let Agent;
  let File;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    Agent = mongoose.models.Agent || mongoose.model('Agent', agentSchema);
    File = mongoose.models.File || mongoose.model('File', fileSchema);
  }, 30000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  it('admits one whole email and a small file when two whole emails cannot fit together', async () => {
    const author = new mongoose.Types.ObjectId();
    const agentId = 'concurrent-agent';
    await Agent.create({ id: agentId, author, name: 'Budget', provider: 'test', model: 'test' });
    const text = 'budget '.repeat(30);
    const groups = [
      [
        { file_id: 'a', text },
        { file_id: 'a-child', text },
      ],
      [
        { file_id: 'b', text },
        { file_id: 'b-child', text },
      ],
      [{ file_id: 'small', text: 'small' }],
    ];
    const limit = 2 * (await countTokens(text)) + (await countTokens('small'));
    const req = {
      user: { id: author.toString() },
      config: { fileConfig: { agentContextTokenLimit: limit } },
    };

    // All three requests finish preflight against the same empty agent.
    const uploads = await Promise.all(
      groups.map((files) => prepareContextUpload(req, agentId, files)),
    );
    await File.insertMany(
      groups.flatMap((files, group) =>
        files.map(({ file_id }, index) => ({
          file_id,
          user: author,
          filename: file_id,
          filepath: file_id,
          type: 'text/plain',
          bytes: 1,
          source: FileSources.text,
          textTokens: uploads[group].counts[index],
        })),
      ),
    );
    const results = await Promise.allSettled(uploads.map((upload) => upload.attach()));
    expect(results[2].status).toBe('fulfilled');
    expect(
      results
        .slice(0, 2)
        .map((result) => result.status)
        .sort(),
    ).toEqual(['fulfilled', 'rejected']);
    const winningIndex = results.findIndex((result) => result.status === 'fulfilled');
    expect(results[1 - winningIndex].reason).toMatchObject({
      code: 'upload_agent_context_over_budget',
      limitTokens: limit,
      fileTokens: 2 * (await countTokens(text)),
    });
    const { tool_resources, tools } = await Agent.findOne({ id: agentId }).lean();
    expect(tools).toContain('context');
    const winningIds = groups[winningIndex].map((file) => file.file_id);
    expect(tool_resources.context.file_ids).toHaveLength(3);
    expect(tool_resources.context.file_ids.filter((id) => id !== 'small')).toEqual(winningIds);
  });

  it('stores the token count of a file measured from its text', async () => {
    const author = new mongoose.Types.ObjectId();
    const agentId = 'legacy-agent';
    const legacyText = 'legacy '.repeat(20);
    await File.create({
      file_id: 'legacy',
      user: author,
      filename: 'legacy',
      filepath: 'legacy',
      type: 'text/plain',
      bytes: 1,
      source: FileSources.text,
      text: legacyText,
    });
    const editor = new mongoose.Types.ObjectId();
    await File.create({
      file_id: 'editor-legacy',
      user: editor,
      filename: 'editor.txt',
      filepath: 'editor.txt',
      type: 'text/plain',
      bytes: 1,
      source: FileSources.text,
      text: legacyText.repeat(3),
    });
    await Agent.create({
      id: agentId,
      author,
      name: 'Legacy',
      provider: 'test',
      model: 'test',
      tool_resources: { context: { file_ids: ['legacy', 'editor-legacy'] } },
    });
    const req = {
      user: { id: author.toString() },
      config: {
        fileConfig: {
          agentContextTokenLimit: (await countTokens(legacyText)) + (await countTokens('next')),
        },
      },
    };

    await prepareContextUpload(req, agentId, [{ file_id: 'next', text: 'next' }]);

    const editorFile = await File.findOne({ file_id: 'editor-legacy' }).lean();
    expect(editorFile.textTokens).toBeUndefined();
    const stored = await File.findOne({ file_id: 'legacy' }).lean();
    expect(stored.textTokens).toBe(await countTokens(legacyText));
  });

  it('stops retrying when the agent keeps changing during attachment', async () => {
    const author = new mongoose.Types.ObjectId();
    const agentId = 'contended-agent';
    await Agent.create({ id: agentId, author, name: 'Contended', provider: 'test', model: 'test' });
    const req = {
      user: { id: author.toString() },
      config: { fileConfig: { agentContextTokenLimit: 0 } },
    };
    const upload = await prepareContextUpload(req, agentId, [{ file_id: 'late', text: 'late' }]);
    // Every attempt finds a resource list that differs from the one it measured against.
    const db = require('~/models');
    const updateAgent = jest.spyOn(db, 'updateAgent').mockResolvedValue(null);
    try {
      await expect(upload.attach()).rejects.toThrow('File Context changed 5 times');
      expect(updateAgent).toHaveBeenCalledTimes(5);
    } finally {
      updateAgent.mockRestore();
    }
  });
});
