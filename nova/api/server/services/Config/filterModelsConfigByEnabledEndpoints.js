const { EModelEndpoint, getEnabledEndpoints } = require('librechat-data-provider');

const knownModelEndpoints = new Set(Object.values(EModelEndpoint));

/**
 * @param {TModelsConfig} modelsConfig
 * @returns {TModelsConfig}
 */
const filterModelsConfigByEnabledEndpoints = (modelsConfig) => {
  const enabledEndpoints = new Set(getEnabledEndpoints());
  const customModelsEnabled = enabledEndpoints.has(EModelEndpoint.custom);

  return Object.entries(modelsConfig).reduce((filteredModelsConfig, [endpoint, models]) => {
    const isKnownEndpoint = knownModelEndpoints.has(endpoint);
    const isEnabledEndpoint = enabledEndpoints.has(endpoint);

    if (isEnabledEndpoint || (!isKnownEndpoint && customModelsEnabled)) {
      filteredModelsConfig[endpoint] = models;
    }

    return filteredModelsConfig;
  }, {});
};

module.exports = filterModelsConfigByEnabledEndpoints;
