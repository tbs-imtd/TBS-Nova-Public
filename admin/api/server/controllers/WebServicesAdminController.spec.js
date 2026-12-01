const express = require('express');
const request = require('supertest');
const axios = require('axios');

const mockConfig = {
  webSearch: { searchProvider: 'azure_web_search' },
  deepResearch: { enabled: true, defaultSearchProvider: 'azure_deep_research' },
  protectedBResearch: { enabled: true },
  status: { warnings: ['azure_web_search_missing', 'azure_deep_research_missing'] },
  updatedBy: null,
};
const mockGetEffectiveAICapabilitiesConfig = jest.fn(() => Promise.resolve(mockConfig));

jest.mock('axios', () => ({ request: jest.fn() }));
jest.mock('~/server/services/AICapabilitiesService', () => ({
  getEffectiveAICapabilitiesConfig: (...args) => mockGetEffectiveAICapabilitiesConfig(...args),
  upsertAICapabilitiesConfig: jest.fn(),
}));
jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: jest.fn(() => Promise.resolve({})),
}));
jest.mock('~/server/utils/novaApiBaseUrl', () => ({
  getNovaApiBaseUrl: () => 'http://nova-api.internal:3080',
}));

describe('WebServicesAdminController', () => {
  const createApp = () => {
    const { getWebServicesSettings } = require('./WebServicesAdminController');
    const app = express();
    app.get(
      '/web-services',
      (req, _res, next) => {
        req.user = { role: 'ADMIN' };
        next();
      },
      getWebServicesSettings,
    );
    return app;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses Nova startup status instead of the Admin container environment', async () => {
    axios.request.mockResolvedValue({
      status: 200,
      data: {
        deepResearch: {
          azureWebSearchEnabled: true,
          azureDeepResearchEnabled: true,
          azureDeepResearchConfigured: true,
          azureDeepResearchDeploymentConfigured: true,
          azureDeepResearchDeploymentName: 'o3-deep-research',
        },
        protectedBResearch: { azureResponsesConfigured: true },
      },
    });

    const response = await request(createApp())
      .get('/web-services')
      .set('authorization', 'Bearer operator-token')
      .expect(200);

    expect(axios.request).toHaveBeenCalledWith({
      method: 'GET',
      url: 'http://nova-api.internal:3080/api/config',
      headers: { authorization: 'Bearer operator-token' },
      timeout: 10000,
      validateStatus: expect.any(Function),
    });
    expect(response.body.status).toMatchObject({
      azureWebSearchConfigured: true,
      azureDeepResearchConfigured: true,
      protectedBResearchAllowed: true,
      warnings: [],
    });
  });

  it('keeps the page available when Nova status is unavailable', async () => {
    axios.request.mockResolvedValue({ status: 200, data: {} });

    const response = await request(createApp()).get('/web-services').expect(200);

    expect(response.body.status.warnings).toEqual([
      'azure_web_search_missing',
      'azure_deep_research_missing',
    ]);
  });
});
