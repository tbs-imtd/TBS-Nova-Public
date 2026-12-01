const contract = require('../../../../packages/data-provider/src/__fixtures__/guardrail-reviewer-eligibility.contract.json');

const mockGetPoliciesConfig = jest.fn();
const mockGetPolicyContext = jest.fn();

jest.mock('~/server/services/Config/app', () => ({ getAppConfig: jest.fn() }));
jest.mock('~/server/services/ModelPolicyService', () => ({
  getEffectiveModelPolicyContext: (...args) => mockGetPolicyContext(...args),
}));
jest.mock('~/server/services/ProtectedBService', () => {
  const actual = jest.requireActual('~/server/services/ProtectedBService');
  return {
    getClassificationPolicy: actual.getClassificationPolicy,
    isAllowedClassificationModel: actual.isAllowedClassificationModel,
    getClassificationPoliciesConfig: (...args) => mockGetPoliciesConfig(...args),
  };
});
jest.mock('~/cache', () => ({ getLogStores: jest.fn() }));
jest.mock('~/models/ProtectedBConfig', () => ({}));
jest.mock('~/server/controllers/ModelController', () => ({ getModelsConfig: jest.fn() }));
jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
  getCachedTools: jest.fn(),
}));
jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

const { authorizedReviewerEntry } = require('../GuardrailReviewerService');
const { listGuardrailReviewerOptions } = require('../GuardrailReviewerOptions');
const {
  getGuardrailReviewerOptions,
} = require('~/server/controllers/GuardrailReviewerOptionsController');

const appConfigFor = (testCase) => ({ config: testCase.modelPolicy ? { modelPolicy: {} } : {} });

const arrange = (testCase) => {
  mockGetPolicyContext.mockResolvedValue({
    catalogue: { models: testCase.catalogue },
    effectivePolicy: testCase.effectivePolicy,
  });
  mockGetPoliciesConfig.mockResolvedValue({ policies: testCase.policies });
};

const response = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('guardrail reviewer eligibility contract', () => {
  it.each(contract.cases.map((testCase) => [testCase.name, testCase]))(
    '%s',
    async (_name, testCase) => {
      arrange(testCase);
      const appConfig = appConfigFor(testCase);

      const options = await listGuardrailReviewerOptions({ appConfig });

      expect(options).toEqual(testCase.expected);
      // The list is the runtime's verdict: every other catalogue id is refused at review time.
      const config = { policies: testCase.policies };
      for (const classification of Object.keys(testCase.expected)) {
        const listed = new Set(testCase.expected[classification].map(({ id }) => id));
        for (const { id: modelId } of testCase.catalogue) {
          const resolution = authorizedReviewerEntry({
            appConfig,
            config,
            classification,
            modelId,
          });
          if (listed.has(modelId)) {
            await expect(resolution).resolves.toMatchObject({ id: modelId });
          } else {
            await expect(resolution).rejects.toMatchObject({
              name: 'GuardrailReviewerUnavailableError',
            });
          }
        }
      }
    },
  );
});

describe('listGuardrailReviewerOptions', () => {
  it('checks every candidate id and classification against one policy resolution', async () => {
    const [testCase] = contract.cases;
    expect(new Set(testCase.catalogue.map(({ id }) => id)).size).toBeGreaterThan(1);
    arrange(testCase);

    const options = await listGuardrailReviewerOptions({ appConfig: appConfigFor(testCase) });

    expect(options).toEqual(testCase.expected);
    expect(mockGetPolicyContext).toHaveBeenCalledTimes(1);
  });
});

describe('getGuardrailReviewerOptions', () => {
  it('returns only ids and labels for the admin request configuration', async () => {
    const [testCase] = contract.cases;
    arrange(testCase);
    const res = response();

    await getGuardrailReviewerOptions({ config: appConfigFor(testCase) }, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ options: testCase.expected });
  });

  it('reports unknown eligibility, not an empty list, when the catalogue cannot be read', async () => {
    mockGetPolicyContext.mockRejectedValue(new Error('invalid catalogue'));
    mockGetPoliciesConfig.mockResolvedValue({ policies: {} });
    const res = response();

    await getGuardrailReviewerOptions({ config: { config: { modelPolicy: {} } } }, res);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ error_code: 'GUARDRAIL_REVIEWER_OPTIONS_UNAVAILABLE' }),
    );
  });

  it('reports unknown eligibility when the classification policies cannot be read', async () => {
    arrange(contract.cases[0]);
    mockGetPoliciesConfig.mockRejectedValue(new Error('database unavailable'));
    const res = response();

    await getGuardrailReviewerOptions({ config: { config: { modelPolicy: {} } } }, res);

    expect(res.status).toHaveBeenCalledWith(503);
  });
});
