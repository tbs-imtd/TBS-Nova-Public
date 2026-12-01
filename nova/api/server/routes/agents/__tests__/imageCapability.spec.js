/**
 * Image input must be refused for a model whose trusted catalogue entry lacks vision, before
 * guardrails or the provider run. Uses the real chat router, catalogue and owner-scoped file
 * and message queries; only the upstream request-shaping middleware, guardrails, controller and
 * audit sink are stubbed.
 */
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { MODEL_ASSIGNMENT_KEYS } = require('librechat-data-provider');

const mockGuardrails = jest.fn((_req, _res, next) => next());
const mockController = jest.fn((req, res) =>
  res.status(200).json({ ok: true, cachedAddedAgentId: req.resolvedAddedAgent?.id }),
);
const mockTrackChatRejected = jest.fn();

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  generateCheckAccess: () => (_req, _res, next) => next(),
}));
jest.mock('~/server/middleware', () => ({
  moderateText: (_req, _res, next) => next(),
  sanitizeAgentChatRequestUnicode: (_req, _res, next) => next(),
  validateConvoAccess: (_req, _res, next) => next(),
  canAccessAgentFromBody: () => (_req, _res, next) => next(),
  // Mirrors buildOptions: the agent promise carries the provider/model the request selected.
  buildEndpointOption: (req, _res, next) => {
    req.body.endpointOption = {
      agent: Promise.resolve(req.body.testAgent),
      addedConvo: req.body.addedConvo,
    };
    next();
  },
}));
jest.mock('~/server/middleware/enforceProtectedB', () => {
  const enforce = (_req, _res, next) => next();
  enforce.synchronizeResolvedAgentId = (_req, _res, next) => next();
  // Mirrors the Protected B default-agent override: the policy-selected model replaces the agent.
  enforce.enforceResolvedClassificationModel = (req, _res, next) => {
    if (req.body.testResolvedAgent) {
      req.body.endpointOption.agent = Promise.resolve(req.body.testResolvedAgent);
    }
    next();
  };
  return enforce;
});
jest.mock('~/server/middleware/agentBuilderAccess', () => ({
  createAgentBuilderAccessMiddleware: () => (_req, _res, next) => next(),
}));
jest.mock('~/server/middleware/guardrails', () => mockGuardrails);
jest.mock('~/server/controllers/agents/request', () => mockController);
jest.mock('~/server/services/Endpoints/agents', () => ({ initializeClient: jest.fn() }));
jest.mock('~/server/services/Endpoints/agents/title', () => jest.fn());
jest.mock('~/server/services/AuditService', () => ({
  ...jest.requireActual('~/server/services/AuditService'),
  trackChatRejected: (...args) => mockTrackChatRejected(...args),
}));
jest.mock('~/server/services/ModelPolicyService', () => {
  const { buildDeploymentModelCatalogue } = jest.requireActual('@librechat/api');
  return {
    applyInteractionModeModelPolicy: async ({ req }) => req.config,
    enforceInteractionModeReasoningPolicy: async () => undefined,
    getEffectiveModelPolicyContext: async ({ req }) => ({
      catalogue: buildDeploymentModelCatalogue(req.config).catalogue,
    }),
  };
});

const { File, Message, Agent } = require('~/db/models');

const capabilities = (supportsVision) => ({
  classifications: ['unclassified', 'protected_b'],
  reasoningEfforts: [],
  verbosityLevels: [],
  supportsTools: true,
  supportsVision,
  supportsCodeInterpreter: true,
  supportsWebSearch: false,
  supportsDeepResearch: false,
});

const appConfig = {
  config: {
    modelPolicy: {
      models: [
        {
          id: 'azureOpenAI:gpt-6-luna',
          label: 'GPT-6 Luna',
          provider: 'azure',
          endpoint: 'azureOpenAI',
          model: 'gpt-6-luna',
          capabilities: capabilities(true),
        },
        {
          id: 'azureOpenAI:cohere-command-a',
          label: 'Cohere Command A',
          provider: 'azure',
          endpoint: 'azureOpenAI',
          model: 'cohere-command-a',
          capabilities: capabilities(false),
        },
      ],
      fallbackAssignments: Object.fromEntries(
        MODEL_ASSIGNMENT_KEYS.map((key) => [
          key,
          {
            modelId: 'azureOpenAI:gpt-6-luna',
            preset: {
              reasoningEffort: 'auto',
              verbosity: 'auto',
              allowUserReasoningOverride: false,
              onUnavailable: 'fail_closed',
            },
          },
        ]),
      ),
    },
  },
};

const visionAgent = { id: 'ephemeral', provider: 'azureOpenAI', model: 'gpt-6-luna' };
const textAgent = { id: 'ephemeral', provider: 'azureOpenAI', model: 'cohere-command-a' };
const userId = new mongoose.Types.ObjectId().toString();
const otherUserId = new mongoose.Types.ObjectId().toString();

let mongoServer;
let app;

const createFile = (overrides) =>
  File.create({
    user: userId,
    file_id: overrides.file_id,
    bytes: 10,
    filename: overrides.file_id,
    filepath: `/uploads/${overrides.file_id}`,
    object: 'file',
    type: 'image/png',
    usage: 0,
    source: 'local',
    ...overrides,
  });

const send = (body) => request(app).post('/api/agents/chat/azureOpenAI').send(body);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const router = require('../chat');
  app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: userId, role: req.body.testRole ?? 'USER' };
    req.resolvedAddedAgent = req.body.testCachedAddedAgent;
    req.config = appConfig;
    next();
  });
  app.use('/api/agents/chat', router);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  jest.clearAllMocks();
});

/** What the caller and the downstream pipeline observed for one request. */
const outcome = (response) => ({
  status: response.status,
  code: response.body.code,
  error: response.body.error,
  bilingual:
    typeof response.body.message?.en === 'string' && typeof response.body.message?.fr === 'string',
  guardrailCalls: mockGuardrails.mock.calls.length,
  controllerCalls: mockController.mock.calls.length,
});
const REFUSED = {
  status: 422,
  code: 'model_image_input_unsupported',
  error: 'model_image_input_unsupported',
  bilingual: true,
  guardrailCalls: 0,
  controllerCalls: 0,
};

describe('agents chat model image capability', () => {
  it('refuses a current-turn image for a text-only model before guardrails and the provider', async () => {
    await createFile({ file_id: 'img-1' });

    const response = await send({ testAgent: textAgent, files: [{ file_id: 'img-1' }] });

    expect(outcome(response)).toEqual(REFUSED);
    expect(mockTrackChatRejected).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        reason: 'validation_denied',
        errorCode: 'model_image_input_unsupported',
        httpStatus: 422,
      }),
    );
  });

  it('keeps every safety check for a supported image request', async () => {
    await createFile({ file_id: 'img-1' });

    const response = await send({ testAgent: visionAgent, files: [{ file_id: 'img-1' }] });

    expect(response.status).toBe(200);
    expect(mockGuardrails).toHaveBeenCalledTimes(1);
    expect(mockController).toHaveBeenCalledTimes(1);
  });

  it('refuses an image when the side-by-side model cannot read it', async () => {
    await createFile({ file_id: 'img-1' });
    const response = await send({
      testAgent: visionAgent,
      addedConvo: { endpoint: 'azureOpenAI', model: 'cohere-command-a' },
      files: [{ file_id: 'img-1' }],
    });
    expect(outcome(response)).toEqual(REFUSED);
  });

  it('keeps all safety checks when both side-by-side models support images', async () => {
    await createFile({ file_id: 'img-1' });
    const response = await send({
      testAgent: visionAgent,
      addedConvo: { endpoint: 'azureOpenAI', model: 'gpt-6-luna' },
      files: [{ file_id: 'img-1' }],
    });
    expect(response.status).toBe(200);
    expect(mockGuardrails).toHaveBeenCalledTimes(1);
    expect(mockController).toHaveBeenCalledTimes(1);
  });

  it('refuses image input for an accessible text-only handoff model', async () => {
    await createFile({ file_id: 'img-1' });
    await Agent.create({ ...textAgent, id: 'handoff', author: userId });
    const response = await send({
      testRole: 'ADMIN',
      testAgent: { ...visionAgent, edges: [{ from: visionAgent.id, to: 'handoff' }] },
      files: [{ file_id: 'img-1' }],
    });
    expect(outcome(response)).toEqual(REFUSED);
  });

  it('does not inspect a handoff model the caller cannot access', async () => {
    await createFile({ file_id: 'img-1' });
    await Agent.create({ ...textAgent, id: 'denied', author: otherUserId });
    const response = await send({
      testAgent: { ...visionAgent, edges: [{ from: visionAgent.id, to: 'denied' }] },
      files: [{ file_id: 'img-1' }],
    });
    expect(response.status).toBe(200);
    expect(mockGuardrails).toHaveBeenCalledTimes(1);
  });

  it('does not mutate a cached side-by-side agent during capability preflight', async () => {
    const response = await send({
      testAgent: visionAgent,
      testCachedAddedAgent: { ...visionAgent, id: 'agent_parallel' },
      addedConvo: { endpoint: 'agents', agent_id: 'agent_parallel' },
    });
    expect(response.status).toBe(200);
    expect(response.body.cachedAddedAgentId).toBe('agent_parallel');
  });

  it('fails closed with a capability error if stored file lookup fails', async () => {
    const lookup = jest.spyOn(File, 'find').mockImplementationOnce(() => {
      throw new Error('synthetic lookup failure');
    });
    try {
      const response = await send({ testAgent: textAgent, files: [{ file_id: 'img-1' }] });
      expect(outcome(response)).toEqual({
        ...REFUSED,
        status: 500,
        code: 'model_capability_check_failed',
        error: 'model_capability_check_failed',
      });
    } finally {
      lookup.mockRestore();
    }
  });

  it('uses the stored file type, not client metadata, in both directions', async () => {
    await createFile({ file_id: 'img-1' });
    await createFile({ file_id: 'doc-1', type: 'application/pdf' });

    const spoofedImage = await send({
      testAgent: textAgent,
      files: [{ file_id: 'img-1', type: 'text/plain' }],
    });
    expect(outcome(spoofedImage)).toEqual(REFUSED);

    jest.clearAllMocks();
    const spoofedDocument = await send({
      testAgent: textAgent,
      files: [{ file_id: 'doc-1', type: 'image/png' }],
    });
    expect(spoofedDocument.status).toBe(200);
    expect(mockGuardrails).toHaveBeenCalledTimes(1);
  });

  it('ignores client capability claims', async () => {
    await createFile({ file_id: 'img-1' });

    const response = await send({
      testAgent: textAgent,
      supportsVision: true,
      capabilities: { supportsVision: true },
      files: [{ file_id: 'img-1', type: 'image/png' }],
    });

    expect(outcome(response)).toEqual(REFUSED);
  });

  it('allows documents and Work code files for a text-only model', async () => {
    await createFile({ file_id: 'doc-1', type: 'application/pdf' });
    await createFile({
      file_id: 'code-img',
      metadata: {
        codeEnvRef: { kind: 'user', id: userId, storage_session_id: 's', file_id: 'c' },
      },
    });
    await createFile({ file_id: 'text-img', source: 'text' });

    const response = await send({
      testAgent: textAgent,
      files: [{ file_id: 'doc-1' }, { file_id: 'code-img' }, { file_id: 'text-img' }],
    });

    expect(response.status).toBe(200);
    expect(mockGuardrails).toHaveBeenCalledTimes(1);
  });

  it("does not let another user's image block or pass the request", async () => {
    await createFile({ file_id: 'foreign-img', user: otherUserId });

    const response = await send({ testAgent: textAgent, files: [{ file_id: 'foreign-img' }] });

    expect(response.status).toBe(200);
  });

  it('refuses a text-only model when the active branch already carries an image', async () => {
    await createFile({ file_id: 'img-1' });
    const conversationId = 'convo-1';
    await Message.create([
      {
        user: userId,
        conversationId,
        messageId: 'm1',
        parentMessageId: '00000000-0000-0000-0000-000000000000',
        isCreatedByUser: true,
        text: 'look',
        files: [{ file_id: 'img-1' }],
      },
      { user: userId, conversationId, messageId: 'm2', parentMessageId: 'm1', text: 'ok' },
    ]);

    const response = await send({ testAgent: textAgent, conversationId, parentMessageId: 'm2' });

    expect(outcome(response)).toEqual(REFUSED);
  });

  it('ignores images on other branches and when files are not resent', async () => {
    await createFile({ file_id: 'img-1' });
    const conversationId = 'convo-1';
    await Message.create([
      {
        user: userId,
        conversationId,
        messageId: 'root',
        parentMessageId: '00000000-0000-0000-0000-000000000000',
        text: 'start',
      },
      {
        user: userId,
        conversationId,
        messageId: 'image-branch',
        parentMessageId: 'root',
        files: [{ file_id: 'img-1' }],
        text: 'look',
      },
      {
        user: userId,
        conversationId,
        messageId: 'text-branch',
        parentMessageId: 'root',
        text: 'hi',
      },
    ]);

    const otherBranch = await send({
      testAgent: textAgent,
      conversationId,
      parentMessageId: 'text-branch',
    });
    expect(otherBranch.status).toBe(200);

    const notResent = await send({
      testAgent: { ...textAgent, model_parameters: { resendFiles: false } },
      conversationId,
      parentMessageId: 'image-branch',
    });
    expect(notResent.status).toBe(200);
  });

  it('checks the server-selected model, not the model the request named', async () => {
    await createFile({ file_id: 'img-1' });

    const response = await send({
      testAgent: { ...visionAgent, id: 'agent_protected_b_default' },
      testResolvedAgent: { ...textAgent, id: 'agent_protected_b_default' },
      files: [{ file_id: 'img-1' }],
    });

    expect(outcome(response)).toEqual(REFUSED);
  });
});
