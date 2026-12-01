jest.mock('axios', () => ({ ...jest.requireActual('axios'), post: jest.fn() }));
const mockIdentity = { apiKey: jest.fn(), fetch: jest.fn() };
jest.mock('openai', () => ({ ...jest.requireActual('openai'), OpenAI: jest.fn() }));
jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  evaluateGuardrailValue: jest.fn(),
  createCommandCenterClassificationContextToken: jest.fn(() => ({ token: 'signed-context' })),
  createFoundryIdentityAuth: jest.fn(() => mockIdentity),
}));
jest.mock('~/db/models', () => ({
  CommandCenterAction: { bulkWrite: jest.fn() },
  CommandCenterCredential: { exists: jest.fn(), findOne: jest.fn(), updateOne: jest.fn() },
  CommandCenterPreference: { findOne: jest.fn() },
  CommandCenterSnapshot: {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    findById: jest.fn(),
    updateOne: jest.fn(),
  },
  User: { findOne: jest.fn() },
}));
jest.mock('./credential', () => ({
  acquireDelegatedAssertion: jest.fn().mockResolvedValue({ accessToken: 'user-assertion' }),
}));
jest.mock('./inBrief', () => ({ getInBriefCandidates: jest.fn(() => []) }));
const mockProtectedBThresholds = {
  hate: 'low',
  sexual: 'low',
  violence: 'medium',
  self_harm: 'high',
};
const mockPolicyConfig = { jailbreakPolicy: { protected_b: 'strict' } };
jest.mock('~/server/services/GuardrailThresholdsService', () => ({
  readGuardrailThresholdsConfig: jest.fn(async () => mockPolicyConfig),
  getGuardrailScreeningEnabled: jest.fn(async (classification, config) =>
    jest
      .requireActual('@librechat/api')
      .guardrailScreeningEnabledFor(config?.guardrailsEnabledByClassification, classification),
  ),
  getGuardrailJailbreakPolicy: jest.fn(async () => 'strict'),
  getGuardrailContentSafetyThresholds: jest.fn(async () => mockProtectedBThresholds),
}));

const axios = require('axios');
const { OpenAI } = require('openai');
const {
  GuardrailError,
  guardrailScope,
  evaluateGuardrailValue,
  createFoundryIdentityAuth,
} = require('@librechat/api');
const {
  CommandCenterAction,
  CommandCenterCredential,
  CommandCenterPreference,
  CommandCenterSnapshot,
  User,
} = require('~/db/models');
const { calendarEvents, processJob } = require('./processor');

const generated = {
  yesterday: { en: 'Yesterday summary', fr: 'Résumé de la veille' },
  yesterdayMetrics: [],
  actions: [],
  deadlines: [],
  inBriefIds: [],
};
const context = {
  classification: 'protected_b',
  mail: [
    {
      id: 'mail-1',
      source: 'mail',
      subject: 'Review',
      text: 'Review the note',
      occurredAt: '2026-09-01T15:00:00.000Z',
    },
  ],
  teams: [],
  calendar: [
    {
      id: 'calendar-1',
      title: 'Planning',
      start: '2026-09-02T13:00:00',
      end: '2026-09-02T14:00:00',
      isAllDay: false,
      isPrivate: false,
      showAs: 'oof',
      responseStatus: 'notResponded',
      isCancelled: false,
    },
  ],
  workingHours: {
    daysOfWeek: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
    startTime: '08:00:00.0000000',
    endTime: '16:00:00.0000000',
    timeZone: 'Eastern Standard Time',
  },
};

function selected(value) {
  return { select: jest.fn().mockResolvedValue(value) };
}

describe('Command Center job processor', () => {
  const job = {
    _id: 'job-1',
    tenantId: 'tenant-1',
    user: 'user-1',
    localDate: '2026-09-02',
    type: 'daily_refresh',
  };
  let modelCreate;

  afterAll(() => {
    delete process.env.GUARDRAILS_ENABLED;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    evaluateGuardrailValue.mockReset().mockResolvedValue(undefined);
    process.env.GUARDRAILS_ENABLED = 'true';
    process.env.COMMAND_CENTER_FINGERPRINT_KEY = '0123456789abcdef0123456789abcdef';
    process.env.COMMAND_CENTER_M365_URL = 'https://m365.internal';
    process.env.COMMAND_CENTER_PB_MODEL_CERTIFIED = 'true';
    process.env.COMMAND_CENTER_AZURE_OPENAI_DEPLOYMENT = 'gpt-5.1-ptu';
    process.env.TBS_AI_DEV_QA_BASEURL = 'https://example-dev.services.ai.azure.com/openai/v1';
    for (const name of [
      'COMMAND_CENTER_AZURE_OPENAI_ENDPOINT',
      'COMMAND_CENTER_AZURE_OPENAI_API_KEY',
      'COMMAND_CENTER_AZURE_OPENAI_API_VERSION',
      'COMMAND_CENTER_FOUNDRY_AUTH_TYPE',
      'TBS_AI_UAT_PRD_BASEURL',
    ]) {
      delete process.env[name];
    }
    modelCreate = jest.fn().mockResolvedValue({
      choices: [{ message: { content: JSON.stringify(generated) } }],
    });
    OpenAI.mockImplementation(() => ({ chat: { completions: { create: modelCreate } } }));
    User.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: job.user,
        id: job.user,
        tenantId: job.tenantId,
        language: 'fr',
        entraTenantId: 'entra-tenant',
        idOnTheSource: 'entra-user',
      }),
    });
    CommandCenterCredential.findOne.mockReturnValue({
      select: jest.fn(() => ({
        lean: jest.fn().mockResolvedValue({
          entraTenantId: 'entra-tenant',
          entraUserId: 'entra-user',
        }),
      })),
    });
    CommandCenterCredential.exists.mockResolvedValue(true);
    CommandCenterPreference.findOne.mockReturnValue({
      select: jest.fn(() => ({ lean: jest.fn().mockResolvedValue(null) })),
    });
    CommandCenterSnapshot.findOneAndUpdate.mockResolvedValue({ _id: 'snapshot-1' });
    CommandCenterSnapshot.updateOne.mockResolvedValue({ modifiedCount: 1 });
    CommandCenterAction.bulkWrite.mockResolvedValue({});
    axios.post.mockResolvedValue({ data: context });
  });

  it('screens the complete bilingual model request and response in the verified job context', async () => {
    const checks = [];
    evaluateGuardrailValue.mockImplementation(async (value, stage) => {
      checks.push({ value, stage, context: guardrailScope.getStore() });
    });
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    await processJob(job);

    expect(checks).toHaveLength(2);
    expect(checks[0].stage).toBe('input');
    expect(checks[0].value).toEqual(modelCreate.mock.calls[0][0]);
    expect(checks[0].value.messages[1].content).toContain(context.mail[0].text);
    expect(checks[1]).toMatchObject({ value: JSON.stringify(generated), stage: 'output' });
    expect(checks[0].context).toMatchObject({
      actor_id: job.user,
      tenant_id: job.tenantId,
      conversation_id: job._id,
      classification: 'protected_b',
      content_safety_thresholds: mockProtectedBThresholds,
      jailbreak_policy: 'strict',
      language: 'fr',
    });
    const thresholdsService = require('~/server/services/GuardrailThresholdsService');
    // Both settings come from one read of the saved configuration.
    expect(thresholdsService.readGuardrailThresholdsConfig).toHaveBeenCalledTimes(1);
    expect(thresholdsService.getGuardrailContentSafetyThresholds).toHaveBeenCalledWith(
      'protected_b',
      mockPolicyConfig,
    );
    expect(thresholdsService.getGuardrailJailbreakPolicy).toHaveBeenCalledWith(
      'protected_b',
      mockPolicyConfig,
    );
    expect(checks[1].context).toEqual(checks[0].context);
    expect(evaluateGuardrailValue.mock.invocationCallOrder[0]).toBeLessThan(
      modelCreate.mock.invocationCallOrder[0],
    );
    expect(evaluateGuardrailValue.mock.invocationCallOrder[1]).toBeLessThan(
      CommandCenterSnapshot.updateOne.mock.invocationCallOrder[0],
    );
  });

  it.each([
    ['off for Protected B', { protected_b: false }, false],
    ['off for Unclassified only', { unclassified: false }, true],
    ['malformed', { protected_b: 'false' }, true],
  ])(
    'applies the Admin Center switch when it is %s (briefings are Protected B)',
    async (_name, switches, screened) => {
      const actual = jest.requireActual('@librechat/api');
      const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
        Response.json({
          decision: 'allow',
          findings: [],
          model: 'qwen3guard_gen_0_6b',
          policy_version: 'test',
          incident_id: null,
          message_key: null,
        }),
      );
      process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
      process.env.GUARDRAILS_LEDGER_SECRET = 'fake-processor-ledger-secret-0123456789';
      const seen = [];
      // The real boundary, so the switch's effect on what is inspected is observable.
      evaluateGuardrailValue.mockImplementation(async (value, stage) => {
        seen.push(actual.guardrailsEnabled());
        return actual.evaluateGuardrailValue(value, stage);
      });
      mockPolicyConfig.guardrailsEnabledByClassification = switches;
      const thresholdsService = require('~/server/services/GuardrailThresholdsService');
      // `standard` needs no capabilities request, so only evaluations reach the stub.
      thresholdsService.getGuardrailJailbreakPolicy.mockImplementation(async () => 'standard');
      CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));
      let evaluations;
      try {
        await processJob(job);
      } finally {
        evaluations = detector.mock.calls.filter(([url]) => String(url).endsWith('/v1/evaluate'));
        delete mockPolicyConfig.guardrailsEnabledByClassification;
        thresholdsService.getGuardrailJailbreakPolicy.mockImplementation(async () => 'strict');
        detector.mockRestore();
      }
      expect(seen).toEqual([screened, screened]);
      expect(evaluations).toHaveLength(screened ? 2 : 0);
      expect(modelCreate).toHaveBeenCalledTimes(1);
      expect(CommandCenterSnapshot.updateOne).toHaveBeenCalled();
    },
  );

  it('reads no thresholds when guardrails are disabled, so a failed read cannot fail the job', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    const {
      getGuardrailContentSafetyThresholds,
    } = require('~/server/services/GuardrailThresholdsService');
    getGuardrailContentSafetyThresholds.mockRejectedValue(new GuardrailError());
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    try {
      await processJob(job);
    } finally {
      getGuardrailContentSafetyThresholds.mockImplementation(async () => mockProtectedBThresholds);
    }

    expect(getGuardrailContentSafetyThresholds).not.toHaveBeenCalled();
    expect(
      require('~/server/services/GuardrailThresholdsService').readGuardrailThresholdsConfig,
    ).not.toHaveBeenCalled();
    expect(modelCreate).toHaveBeenCalledTimes(1);
    expect(CommandCenterSnapshot.updateOne).toHaveBeenCalled();
  });

  it.each([
    ['input', 'guardrail_blocked'],
    ['input', 'guardrail_unavailable'],
    ['output', 'guardrail_blocked'],
    ['output', 'guardrail_unavailable'],
  ])('fails closed when %s screening returns %s', async (stage, code) => {
    const failure = new GuardrailError(code);
    evaluateGuardrailValue.mockImplementation(async (_value, checkedStage) => {
      if (checkedStage === stage) throw failure;
    });
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    await expect(processJob(job)).rejects.toBe(failure);

    expect(modelCreate).toHaveBeenCalledTimes(stage === 'input' ? 0 : 1);
    expect(CommandCenterSnapshot.updateOne).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ $set: expect.anything() }),
    );
    expect(CommandCenterSnapshot.findOneAndUpdate).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ $set: expect.objectContaining({ yesterday: expect.anything() }) }),
      expect.anything(),
    );
    expect(CommandCenterAction.bulkWrite).not.toHaveBeenCalled();
    expect(CommandCenterSnapshot.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ modelOutput: { $exists: false } }),
      { $unset: { modelInvocationAt: 1 } },
    );
  });

  it('screens previously stored model output before publishing a briefing', async () => {
    const failure = new GuardrailError('guardrail_blocked');
    evaluateGuardrailValue.mockRejectedValueOnce(failure);
    CommandCenterSnapshot.findOne.mockReturnValueOnce(
      selected({
        _id: 'snapshot-1',
        modelInvocationAt: new Date(),
        modelOutput: generated,
      }),
    );

    await expect(processJob(job)).rejects.toBe(failure);

    expect(evaluateGuardrailValue).toHaveBeenCalledWith(generated, 'output');
    expect(modelCreate).not.toHaveBeenCalled();
    expect(CommandCenterAction.bulkWrite).not.toHaveBeenCalled();
    expect(CommandCenterSnapshot.findOneAndUpdate).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ $set: expect.objectContaining({ yesterday: expect.anything() }) }),
      expect.anything(),
    );
  });

  it('rejects an invalid job safety context before fetching content or invoking the model', async () => {
    await expect(processJob({ ...job, _id: '' })).rejects.toThrow('guardrail_unavailable');
    expect(axios.post).not.toHaveBeenCalled();
    expect(modelCreate).not.toHaveBeenCalled();
  });

  it('screens a cached result loaded after another worker reserved generation', async () => {
    const failure = new GuardrailError('guardrail_unavailable');
    evaluateGuardrailValue.mockRejectedValueOnce(failure);
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));
    CommandCenterSnapshot.findOneAndUpdate
      .mockResolvedValueOnce({ _id: 'snapshot-1' })
      .mockResolvedValueOnce(null);
    CommandCenterSnapshot.findById.mockReturnValueOnce(selected({ modelOutput: generated }));

    await expect(processJob(job)).rejects.toBe(failure);

    expect(evaluateGuardrailValue).toHaveBeenCalledWith(generated, 'output');
    expect(modelCreate).not.toHaveBeenCalled();
    expect(CommandCenterAction.bulkWrite).not.toHaveBeenCalled();
    expect(CommandCenterSnapshot.findOneAndUpdate).toHaveBeenCalledTimes(2);
  });

  it('marks every event that overlaps a longer active event as conflicting', () => {
    const calendar = [
      { id: 'long', title: 'Long', start: '2026-09-02T09:00:00', end: '2026-09-02T12:00:00' },
      { id: 'first', title: 'First', start: '2026-09-02T10:00:00', end: '2026-09-02T10:30:00' },
      { id: 'second', title: 'Second', start: '2026-09-02T11:00:00', end: '2026-09-02T11:30:00' },
    ];

    expect(calendarEvents({ calendar })).toEqual([
      expect.objectContaining({ id: 'long', conflict: true }),
      expect.objectContaining({ id: 'first', conflict: true }),
      expect.objectContaining({ id: 'second', conflict: true }),
    ]);
  });

  it('reuses the configured Nova GPT-5.1 deployment through managed identity, never a key', async () => {
    delete process.env.COMMAND_CENTER_AZURE_OPENAI_DEPLOYMENT;
    process.env.AZGPT51_DEPLY_NAME = 'gpt-5.1';
    process.env.TBS_AI_DEV_QA_APIKEY = 'static-key';
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    try {
      await processJob(job);
    } finally {
      delete process.env.TBS_AI_DEV_QA_APIKEY;
    }

    expect(createFoundryIdentityAuth).toHaveBeenCalledWith({
      authType: 'managedIdentity',
      baseURL: 'https://example-dev.services.ai.azure.com/openai/v1',
    });
    expect(OpenAI).toHaveBeenCalledWith({
      apiKey: mockIdentity.apiKey,
      baseURL: 'https://example-dev.services.ai.azure.com/openai/v1',
      fetch: mockIdentity.fetch,
    });
    expect(modelCreate).toHaveBeenCalledTimes(1);
  });

  it('uses an explicit Command Center endpoint and developer Azure CLI identity', async () => {
    process.env.COMMAND_CENTER_AZURE_OPENAI_ENDPOINT =
      'https://example-pb.services.ai.azure.com/openai/v1';
    process.env.COMMAND_CENTER_FOUNDRY_AUTH_TYPE = 'azureCli';
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    await processJob(job);

    expect(createFoundryIdentityAuth).toHaveBeenCalledWith({
      authType: 'azureCli',
      baseURL: 'https://example-pb.services.ai.azure.com/openai/v1',
    });
  });

  it('reuses the production app endpoint when only it is rendered', async () => {
    process.env.TBS_AI_DEV_QA_BASEURL = '';
    process.env.TBS_AI_UAT_PRD_BASEURL = 'https://example-prd.services.ai.azure.com/openai/v1';
    process.env.TBS_AI_UAT_PRD_APIKEY = 'static-key';
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    try {
      await processJob(job);
    } finally {
      delete process.env.TBS_AI_UAT_PRD_APIKEY;
    }

    expect(createFoundryIdentityAuth).toHaveBeenCalledWith({
      authType: 'managedIdentity',
      baseURL: 'https://example-prd.services.ai.azure.com/openai/v1',
    });
    expect(OpenAI).toHaveBeenCalledWith({
      apiKey: mockIdentity.apiKey,
      baseURL: 'https://example-prd.services.ai.azure.com/openai/v1',
      fetch: mockIdentity.fetch,
    });
    expect(modelCreate).toHaveBeenCalledWith(expect.objectContaining({ model: 'gpt-5.1-ptu' }));
  });

  it('prefers the explicit endpoint over both app endpoints', async () => {
    process.env.TBS_AI_UAT_PRD_BASEURL = 'https://example-prd.services.ai.azure.com/openai/v1';
    process.env.COMMAND_CENTER_AZURE_OPENAI_ENDPOINT =
      'https://example-pb.services.ai.azure.com/openai/v1';
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    await processJob(job);

    expect(createFoundryIdentityAuth).toHaveBeenCalledWith({
      authType: 'managedIdentity',
      baseURL: 'https://example-pb.services.ai.azure.com/openai/v1',
    });
  });

  it.each([
    ['both app endpoints are set', 'https://example-prd.services.ai.azure.com/openai/v1', 'ambiguous'],
    ['no endpoint is set', undefined, 'not configured'],
  ])('fails closed before any model call when %s', async (_case, prd, message) => {
    if (prd) {
      process.env.TBS_AI_UAT_PRD_BASEURL = prd;
    } else {
      delete process.env.TBS_AI_DEV_QA_BASEURL;
    }
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    await expect(processJob(job)).rejects.toThrow(message);
    expect(createFoundryIdentityAuth).not.toHaveBeenCalled();
    expect(modelCreate).not.toHaveBeenCalled();
  });

  it.each([
    ['COMMAND_CENTER_AZURE_OPENAI_API_KEY', 'static-key'],
    ['COMMAND_CENTER_AZURE_OPENAI_API_VERSION', '2025-04-01-preview'],
  ])('rejects the retired %s setting instead of ignoring it', async (name, value) => {
    process.env[name] = value;
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    await expect(processJob(job)).rejects.toThrow('Entra identity');
    expect(createFoundryIdentityAuth).not.toHaveBeenCalled();
    expect(modelCreate).not.toHaveBeenCalled();
  });

  it('never invokes AI for a calendar refresh', async () => {
    await processJob({ ...job, type: 'calendar_refresh' });

    expect(modelCreate).not.toHaveBeenCalled();
    expect(CommandCenterSnapshot.findOne).not.toHaveBeenCalled();
    expect(CommandCenterSnapshot.findOneAndUpdate).toHaveBeenCalledWith(
      { tenantId: job.tenantId, user: job.user, localDate: job.localDate },
      expect.objectContaining({
        $set: expect.objectContaining({
          calendar: [
            expect.objectContaining({
              showAs: 'oof',
              responseStatus: 'notResponded',
              isCancelled: false,
            }),
          ],
          calendarWorkingHours: expect.objectContaining({
            startTime: '08:00:00.0000000',
            endTime: '16:00:00.0000000',
          }),
        }),
      }),
      { upsert: true, setDefaultsOnInsert: true },
    );
  });

  it('requests the calendar selected in widget preferences', async () => {
    CommandCenterPreference.findOne.mockReturnValue({
      select: jest.fn(() => ({
        lean: jest.fn().mockResolvedValue({
          widgetSettings: { calendar: { calendarId: 'shared/calendar' } },
        }),
      })),
    });

    await processJob({ ...job, type: 'calendar_refresh' });

    expect(axios.post).toHaveBeenCalledWith(
      'https://m365.internal/internal/command-center/context',
      expect.objectContaining({ calendarId: 'shared/calendar' }),
      expect.any(Object),
    );
  });

  it('uses a persisted model result to enforce one AI call per user and date', async () => {
    CommandCenterSnapshot.findOne.mockReturnValueOnce(selected({ _id: 'snapshot-1' }));
    await processJob(job);

    CommandCenterSnapshot.findOne.mockReturnValueOnce(
      selected({ _id: 'snapshot-1', modelInvocationAt: new Date(), modelOutput: generated }),
    );
    await processJob(job);

    expect(modelCreate).toHaveBeenCalledTimes(1);
    expect(CommandCenterSnapshot.updateOne).toHaveBeenCalledWith(
      { _id: 'snapshot-1' },
      { $set: { modelOutput: generated } },
    );
  });

  it('releases a failed model reservation so a queue retry can invoke AI again', async () => {
    const modelError = new Error('Model throttled');
    modelCreate.mockRejectedValueOnce(modelError);
    CommandCenterSnapshot.findOne
      .mockReturnValueOnce(selected({ _id: 'snapshot-1' }))
      .mockReturnValueOnce(selected({ _id: 'snapshot-1' }));

    await expect(processJob(job)).rejects.toBe(modelError);
    await processJob(job);

    expect(modelCreate).toHaveBeenCalledTimes(2);
    expect(CommandCenterSnapshot.updateOne).toHaveBeenCalledWith(
      {
        _id: 'snapshot-1',
        modelInvocationAt: expect.any(Date),
        modelOutput: { $exists: false },
      },
      { $unset: { modelInvocationAt: 1 } },
    );
  });
});
