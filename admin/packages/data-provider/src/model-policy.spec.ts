import catalogueResponseFixture from './__fixtures__/model-policy-catalogue.response.json';
import { configSchema } from './config';
import {
  TRANSITIONAL_MODEL_ASSIGNMENT_KEYS,
  modelCadPricingSchema,
  deploymentModelCatalogueResponseSchema,
  modelPolicyValidationRequestSchema,
} from './model-policy';

const catalogueResponseWithoutAssignments = (omittedKeys: readonly string[]) => {
  const fallbackAssignments = Object.fromEntries(
    Object.entries(catalogueResponseFixture.catalogue.fallbackAssignments).filter(
      ([key]) => !omittedKeys.includes(key),
    ),
  );

  return {
    ...catalogueResponseFixture,
    catalogue: { ...catalogueResponseFixture.catalogue, fallbackAssignments },
  };
};

describe('Nova model policy HTTP contract', () => {
  it('accepts the deployment model policy in the shared application configuration', () => {
    const models = catalogueResponseFixture.catalogue.models.map((model) => {
      const { availability: _availability, ...definition } = model;
      return definition;
    });

    expect(
      configSchema.safeParse({
        version: '1.0',
        modelPolicy: {
          models,
          fallbackAssignments: catalogueResponseFixture.catalogue.fallbackAssignments,
        },
      }).success,
    ).toBe(true);
  });

  it('accepts the exact shared catalogue response fixture', () => {
    expect(deploymentModelCatalogueResponseSchema.safeParse(catalogueResponseFixture).success).toBe(
      true,
    );
  });

  it('accepts a catalogue from a Nova build that predates the agent builder assignments', () => {
    expect(
      deploymentModelCatalogueResponseSchema.safeParse(
        catalogueResponseWithoutAssignments(TRANSITIONAL_MODEL_ASSIGNMENT_KEYS),
      ).success,
    ).toBe(true);
  });

  it('still requires the established assignment keys', () => {
    expect(
      deploymentModelCatalogueResponseSchema.safeParse(
        catalogueResponseWithoutAssignments(['agent_translation']),
      ).success,
    ).toBe(false);
  });

  it('rejects credentials even when all public catalogue fields are valid', () => {
    const responseWithSecret = {
      ...catalogueResponseFixture,
      catalogue: {
        ...catalogueResponseFixture.catalogue,
        models: catalogueResponseFixture.catalogue.models.map((model) => ({
          ...model,
          apiKey: '${AZURE_OPENAI_API_KEY}',
        })),
      },
    };

    expect(deploymentModelCatalogueResponseSchema.safeParse(responseWithSecret).success).toBe(
      false,
    );
  });

  it('accepts a complete validation request and rejects unbounded extra fields', () => {
    const request = {
      catalogueVersion: catalogueResponseFixture.catalogue.catalogueVersion,
      assignments: catalogueResponseFixture.catalogue.fallbackAssignments,
      billing: [],
    };

    expect(modelPolicyValidationRequestSchema.safeParse(request).success).toBe(true);
    expect(
      modelPolicyValidationRequestSchema.safeParse({ ...request, deploymentName: 'secret' })
        .success,
    ).toBe(false);
  });
});

describe('modelCadPricingSchema cache-write rate', () => {
  const basePricing = { inputCadPerMillion: 6.94, outputCadPerMillion: 55.52 };

  it('accepts a cache-write rate distinct from the input rate', () => {
    const result = modelCadPricingSchema.safeParse({
      ...basePricing,
      cachedInputCadPerMillion: 0.69,
      cacheWriteCadPerMillion: 8.67,
    });

    expect(result.success).toBe(true);
    expect(result.success && result.data.cacheWriteCadPerMillion).toBe(8.67);
  });

  it('leaves the cache-write rate undefined when omitted, so callers fall back to input', () => {
    const result = modelCadPricingSchema.safeParse(basePricing);

    expect(result.success).toBe(true);
    expect(result.success && result.data.cacheWriteCadPerMillion).toBeUndefined();
  });

  it('rejects a negative cache-write rate and unknown pricing keys', () => {
    expect(
      modelCadPricingSchema.safeParse({ ...basePricing, cacheWriteCadPerMillion: -1 }).success,
    ).toBe(false);
    expect(
      modelCadPricingSchema.safeParse({ ...basePricing, cacheWriteCadPerMillions: 8.67 }).success,
    ).toBe(false);
  });
});
