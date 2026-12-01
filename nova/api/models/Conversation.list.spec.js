const mockLean = jest.fn();
const mockLimit = jest.fn(() => ({ lean: mockLean }));
const mockSort = jest.fn(() => ({ limit: mockLimit }));
const mockSelect = jest.fn(() => ({ sort: mockSort }));
const mockFind = jest.fn(() => ({ select: mockSelect }));

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
  },
}));

jest.mock('@librechat/api', () => ({
  createTempChatExpirationDate: jest.fn(),
}));

jest.mock('./Message', () => ({
  getMessages: jest.fn(),
  deleteMessages: jest.fn(),
}));

jest.mock('~/db/models', () => ({
  Conversation: {
    find: mockFind,
  },
  Message: {
    meiliSearch: jest.fn(),
  },
}));

const { getConvosByCursor } = require('./Conversation');

describe('getConvosByCursor conversation list projection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLean.mockResolvedValue([
      {
        conversationId: 'convo-1',
        title: 'Budget planning',
        tags: ['PMA'],
        updatedAt: new Date('2026-08-27T12:00:00.000Z'),
      },
    ]);
  });

  it('includes category tags in sidebar conversation results', async () => {
    const result = await getConvosByCursor('user-1');
    const projection = mockSelect.mock.calls[0][0].split(/\s+/);

    expect(projection).toContain('tags');
    expect(result.conversations[0].tags).toEqual(['PMA']);
  });
});
