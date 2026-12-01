const mongoose = require('mongoose');
const axios = require('axios');
const { logger } = require('@librechat/data-schemas');
const {
  getEffectiveAICapabilitiesConfig,
  upsertAICapabilitiesConfig,
} = require('~/server/services/AICapabilitiesService');
const { getAppConfig } = require('~/server/services/Config/app');
const { buildNovaProxyHeaders } = require('~/server/utils/novaProxyAuth');
const { getNovaApiBaseUrl } = require('~/server/utils/novaApiBaseUrl');

const NOVA_CONFIG_TIMEOUT_MS = 10000;

const getRequestAppConfig = async (req) =>
  req.config ?? (await getAppConfig({ role: req.user?.role }));

const getUpdatedByMetadata = async (updatedBy) => {
  if (!updatedBy || !mongoose.models.User) {
    return {
      updatedByName: null,
      updatedByEmail: null,
    };
  }

  const user = await mongoose.models.User.findById(updatedBy).select('name email').lean();

  return {
    updatedByName: typeof user?.name === 'string' && user.name.trim() !== '' ? user.name : null,
    updatedByEmail: typeof user?.email === 'string' && user.email.trim() !== '' ? user.email : null,
  };
};

const getNovaCapabilityStatus = async (req) => {
  const response = await axios.request({
    method: 'GET',
    url: `${getNovaApiBaseUrl()}/api/config`,
    headers: buildNovaProxyHeaders(req),
    timeout: NOVA_CONFIG_TIMEOUT_MS,
    validateStatus: () => true,
  });
  const deepResearch = response.data?.deepResearch;
  const protectedBResearch = response.data?.protectedBResearch;
  if (
    response.status !== 200 ||
    typeof deepResearch?.azureWebSearchEnabled !== 'boolean' ||
    typeof deepResearch?.azureDeepResearchEnabled !== 'boolean' ||
    typeof deepResearch?.azureDeepResearchConfigured !== 'boolean' ||
    typeof protectedBResearch?.azureResponsesConfigured !== 'boolean'
  ) {
    throw new Error('Nova returned an invalid startup configuration');
  }

  return {
    azureWebSearchConfigured: deepResearch.azureWebSearchEnabled,
    azureDeepResearchEndpointConfigured: deepResearch.azureDeepResearchEnabled,
    azureDeepResearchDeploymentConfigured:
      deepResearch.azureDeepResearchDeploymentConfigured === true,
    azureDeepResearchDeploymentName:
      typeof deepResearch.azureDeepResearchDeploymentName === 'string'
        ? deepResearch.azureDeepResearchDeploymentName
        : 'o3-deep-research',
    azureDeepResearchConfigured: deepResearch.azureDeepResearchConfigured,
    azureWebSearchAllowed: deepResearch.azureWebSearchEnabled,
    azureDeepResearchAllowed: deepResearch.azureDeepResearchEnabled,
    protectedBResearchAllowed: protectedBResearch.azureResponsesConfigured,
  };
};

const applyNovaCapabilityStatus = async (req, config) => {
  let novaStatus;
  try {
    novaStatus = await getNovaCapabilityStatus(req);
  } catch (error) {
    logger.warn('[WebServicesAdminController] Unable to load Nova capability status', {
      message: error instanceof Error ? error.message : 'Unknown Nova status failure',
    });
    return config;
  }

  const warnings = [];
  if (
    config.webSearch.searchProvider === 'azure_web_search' &&
    !novaStatus.azureWebSearchConfigured
  ) {
    warnings.push('azure_web_search_missing');
  }
  if (
    config.deepResearch.enabled &&
    config.deepResearch.defaultSearchProvider === 'azure_deep_research' &&
    !novaStatus.azureDeepResearchEndpointConfigured
  ) {
    warnings.push('azure_deep_research_missing');
  }
  if (config.protectedBResearch.enabled && !novaStatus.protectedBResearchAllowed) {
    warnings.push('protected_b_research_azure_missing');
  }

  return {
    ...config,
    status: {
      ...config.status,
      ...novaStatus,
      warnings,
    },
  };
};

const getWebServicesSettings = async (req, res) => {
  try {
    const appConfig = await getRequestAppConfig(req);
    const localConfig = await getEffectiveAICapabilitiesConfig(appConfig);
    const config = await applyNovaCapabilityStatus(req, localConfig);
    const updatedByMetadata = await getUpdatedByMetadata(config.updatedBy);

    return res.status(200).json({
      ...config,
      ...updatedByMetadata,
    });
  } catch (error) {
    logger.error('[WebServicesAdminController.getWebServicesSettings] Error:', error);
    return res.status(500).json({ message: 'Error fetching Web services settings' });
  }
};

const updateWebServicesSettings = async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ message: 'Invalid Web services settings payload' });
    }

    const localUpdated = await upsertAICapabilitiesConfig({
      payload: req.body,
      updatedBy: req.user?._id,
      appConfig: await getRequestAppConfig(req),
    });
    const updated = await applyNovaCapabilityStatus(req, localUpdated);
    const updatedByMetadata = await getUpdatedByMetadata(updated.updatedBy);

    return res.status(200).json({
      ...updated,
      ...updatedByMetadata,
    });
  } catch (error) {
    logger.error('[WebServicesAdminController.updateWebServicesSettings] Error:', error);
    const status = error?.statusCode || error?.status || 500;
    return res.status(status).json({
      message: status === 500 ? 'Error updating Web services settings' : error.message,
    });
  }
};

module.exports = {
  getWebServicesSettings,
  updateWebServicesSettings,
};
