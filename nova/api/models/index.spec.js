const mockMethods = {
  saveMessage: jest.fn(),
  saveConvo: jest.fn(),
  updateMessageText: jest.fn(),
  updateMessage: jest.fn(),
  deleteMessagesSince: jest.fn(),
  getConvo: jest.fn(),
  initializeRoles: jest.fn(),
  seedDefaultRoles: jest.fn(),
  ensureDefaultCategories: jest.fn(),
  seedSystemGrants: jest.fn(),
};

jest.mock('mongoose', () => ({
  Types: jest.requireActual('mongoose').Types,
}));
jest.mock(
  '@librechat/api',
  () => ({
    matchModelName: jest.fn(),
    findMatchingPattern: jest.fn(),
  }),
  { virtual: true },
);
jest.mock('~/cache/getLogStores', () => jest.fn());
jest.mock('@librechat/data-schemas', () => ({
  createMethods: jest.fn(() => mockMethods),
}));

describe('models index compatibility adapters', () => {
  let models;

  beforeEach(() => {
    jest.clearAllMocks();
    mockMethods.saveMessage.mockResolvedValue({});
    mockMethods.saveConvo.mockResolvedValue({});
    mockMethods.updateMessageText.mockResolvedValue({});
    mockMethods.updateMessage.mockResolvedValue({});
    mockMethods.deleteMessagesSince.mockResolvedValue({});
    mockMethods.getConvo.mockResolvedValue(null);
    jest.isolateModules(() => {
      models = require('./index');
    });
  });

  it('adapts Express request message saves to data-schemas context', async () => {
    const req = {
      user: { id: 'user-1' },
      body: { isTemporary: true, dataClassification: 'protected_b' },
      config: { interfaceConfig: { temporaryChatRetention: 30 } },
    };
    const message = {
      messageId: 'message-1',
      conversationId: 'conversation-1',
      metadata: { source: 'test' },
    };

    await models.saveMessage(req, message, { context: 'unit' });

    expect(mockMethods.saveMessage).toHaveBeenCalledWith(
      {
        userId: 'user-1',
        isTemporary: true,
        interfaceConfig: { temporaryChatRetention: 30 },
      },
      {
        ...message,
        metadata: {
          source: 'test',
          classification: 'protected_b',
        },
      },
      { context: 'unit' },
    );
  });

  it('passes new-style message contexts through unchanged', async () => {
    const ctx = { userId: 'user-2', isTemporary: false, interfaceConfig: { modelSelect: true } };
    const message = { messageId: 'message-2', conversationId: 'conversation-2' };

    await models.saveMessage(ctx, message);

    expect(mockMethods.saveMessage).toHaveBeenCalledWith(ctx, message, undefined);
  });

  it('adapts Express request message updates to user id arguments', async () => {
    const req = { user: { id: 'user-3' } };
    const message = { messageId: 'message-3', tokenCount: 12 };

    await models.updateMessage(req, message, { context: 'unit update' });

    expect(mockMethods.updateMessage).toHaveBeenCalledWith('user-3', message, {
      context: 'unit update',
    });
  });

  it('adapts conversation saves and removes unset conflicts for classification fields', async () => {
    const req = {
      user: { id: 'user-4' },
      body: { dataClassification: 'protected_b' },
      config: { interfaceConfig: { temporaryChatRetention: 30 } },
    };
    const convo = { conversationId: 'conversation-4', title: 'Test' };

    await models.saveConvo(req, convo, {
      unsetFields: { classification: 1, dataClassification: 1, model: 1 },
    });

    expect(mockMethods.saveConvo).toHaveBeenCalledWith(
      {
        userId: 'user-4',
        isTemporary: undefined,
        interfaceConfig: { temporaryChatRetention: 30 },
      },
      {
        ...convo,
        classification: 'protected_b',
        dataClassification: 'protected_b',
      },
      { unsetFields: { model: 1 } },
    );
  });

  it('preserves existing Protected B conversation classification', async () => {
    mockMethods.getConvo.mockResolvedValue({
      conversationId: 'conversation-5',
      classification: 'protected_b',
      dataClassification: 'protected_b',
    });

    await models.saveConvo(
      { userId: 'user-5' },
      {
        conversationId: 'conversation-5',
        classification: 'unclassified',
        dataClassification: 'unclassified',
      },
    );

    expect(mockMethods.saveConvo).toHaveBeenCalledWith(
      { userId: 'user-5', isTemporary: undefined, interfaceConfig: undefined },
      {
        conversationId: 'conversation-5',
        classification: 'protected_b',
        dataClassification: 'protected_b',
      },
      undefined,
    );
  });
});
