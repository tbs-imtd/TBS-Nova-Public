jest.mock('@librechat/data-schemas', () => ({
  logger: { debug: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock('@librechat/api', () => ({
  checkAccess: jest.fn(async () => true),
  loadWebSearchAuth: jest.fn(),
  guardrailsEnabled: jest.requireActual('@librechat/api').guardrailsEnabled,
  guardrailsDeploymentEnabled: jest.requireActual('@librechat/api').guardrailsDeploymentEnabled,
}));

jest.mock('~/models', () => ({
  getRoleByName: jest.fn(),
  createToolCall: jest.fn(async () => ({})),
  getToolCallsByConvo: jest.fn(),
  getMessage: jest.fn(async () => ({ messageId: 'message-1' })),
}));

jest.mock('~/server/services/Files/process', () => ({
  processFileURL: jest.fn(),
  uploadImageBuffer: jest.fn(),
}));

jest.mock('~/server/services/Files/Code/process', () => ({
  processCodeOutput: jest.fn(),
  runPreviewFinalize: jest.fn(),
}));

jest.mock('~/server/services/Files/retention', () => ({
  getRetentionExpiry: jest.fn(async () => ({})),
}));

jest.mock('~/server/services/Tools/credentials', () => ({
  loadAuthValues: jest.fn(),
}));

jest.mock('~/app/clients/tools/util', () => ({
  loadTools: jest.fn(),
}));

const { Tools } = require('librechat-data-provider');
const { loadTools } = require('~/app/clients/tools/util');
const { processCodeOutput } = require('~/server/services/Files/Code/process');
const { callTool } = require('../tools');

/**
 * The direct "run code" route executes outside a chat turn, so no guardrail checks its code,
 * output or files. While guardrails are on it is refused before anything runs.
 */
describe('callTool with guardrails on', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  const call = async () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    await callTool(
      {
        params: { toolId: Tools.execute_code },
        body: { messageId: 'message-1', conversationId: 'convo-1', lang: 'py', code: 'print(1)' },
        user: { id: 'user-1', role: 'USER' },
        config: { webSearch: undefined, fileStrategy: 'local', imageOutputType: 'webp' },
      },
      res,
    );
    return res;
  };

  it('refuses before loading or running the tool', async () => {
    process.env.GUARDRAILS_ENABLED = 'true';
    process.env.GUARDRAILS_LEDGER_SECRET = 'fake-tools-ledger-secret-0123456789';
    const res = await call();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(loadTools).not.toHaveBeenCalled();
    expect(processCodeOutput).not.toHaveBeenCalled();
  });

  it('still runs with guardrails off', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    loadTools.mockResolvedValue({
      loadedTools: [{ invoke: jest.fn(async () => ({ content: 'ok', artifact: undefined })) }],
    });
    const res = await call();
    expect(loadTools).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
