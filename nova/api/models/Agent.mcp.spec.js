const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { Constants } = require('librechat-data-provider');

const mockGetMCPServerTools = jest.fn();

jest.mock('~/server/services/Config', () => ({
  getMCPServerTools: (...args) => mockGetMCPServerTools(...args),
}));

const { Agent } = require('~/db/models');
const { loadAgent } = require('./Agent');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await Agent.deleteMany({});
  mockGetMCPServerTools.mockReset();
});

describe('loadAgent request-scoped MCP tools', () => {
  it('merges a selected classified server into a persisted Protected B agent', async () => {
    const author = new mongoose.Types.ObjectId().toString();
    await Agent.create({
      id: 'agent_protected_b_mcp',
      author,
      name: 'Protected B agent',
      provider: 'azureOpenAI',
      model: 'gpt-5.1',
      tools: ['file_search'],
      dataClassification: 'protected_b',
    });
    mockGetMCPServerTools.mockResolvedValue(null);

    const result = await loadAgent({
      req: {
        user: { id: author },
        body: {
          dataClassification: 'protected_b',
          interactionMode: 'chat',
          ephemeralAgent: { mcp: ['classified-m365'] },
        },
      },
      agent_id: 'agent_protected_b_mcp',
      endpoint: 'agents',
      model_parameters: {},
    });

    expect(result.tools).toEqual(
      expect.arrayContaining([
        'file_search',
        `${Constants.mcp_all}${Constants.mcp_delimiter}classified-m365`,
      ]),
    );
    expect(mockGetMCPServerTools).toHaveBeenCalledWith(author, 'classified-m365');
  });
});
