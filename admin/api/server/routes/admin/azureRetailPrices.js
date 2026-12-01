const express = require('express');
const axios = require('axios');
const { logger } = require('@librechat/data-schemas');
const {
  MAX_AZURE_PRICE_SUGGESTIONS,
  azureRetailPricesResponseSchema,
  azureRetailRegionSchema,
} = require('librechat-data-provider');
const { buildPriceSuggestions } = require('~/server/utils/azureRetailPrices');

const router = express.Router();

const AZURE_RETAIL_PRICES_URL = 'https://prices.azure.com/api/retail/prices';
const AZURE_RETAIL_TIMEOUT_MS = 15000;
const AZURE_RETAIL_MAX_PAGES = 20;
const AZURE_RETAIL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_REGION = 'canadaeast';

/**
 * Azure retail prices are public and change rarely, so a process-local day-long cache keeps this
 * out of the shared cache store and away from the heavy provider module graph.
 */
const cacheByRegion = new Map();

const fetchRegionMeters = async (region) => {
  const items = [];
  let url = AZURE_RETAIL_PRICES_URL;
  let params = {
    currencyCode: 'CAD',
    $filter: `productName eq 'Azure OpenAI' and armRegionName eq '${region}'`,
  };

  for (let page = 0; page < AZURE_RETAIL_MAX_PAGES; page++) {
    const response = await axios.get(url, {
      params,
      timeout: AZURE_RETAIL_TIMEOUT_MS,
      validateStatus: () => true,
    });

    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Azure retail prices responded with status ${response.status}`);
    }

    items.push(...(Array.isArray(response.data?.Items) ? response.data.Items : []));

    const nextPageLink = response.data?.NextPageLink;
    if (typeof nextPageLink !== 'string' || nextPageLink === '') {
      break;
    }
    url = nextPageLink;
    params = undefined;
  }

  return items;
};

router.get('/', async (req, res) => {
  const parsedRegion = azureRetailRegionSchema.safeParse(req.query?.region ?? DEFAULT_REGION);
  if (!parsedRegion.success) {
    return res.status(400).json({
      error: 'region must be a lowercase Azure region name',
      error_code: 'AZURE_RETAIL_REGION_INVALID',
    });
  }

  const region = parsedRegion.data;
  const cached = cacheByRegion.get(region);
  if (cached != null && cached.expiresAt > Date.now()) {
    return res.status(200).json(cached.payload);
  }

  let items;
  try {
    items = await fetchRegionMeters(region);
  } catch (error) {
    logger.error('[admin/azureRetailPrices] Azure retail prices request failed', {
      message: error instanceof Error ? error.message : 'Unknown request failure',
      region,
    });
    return res.status(502).json({
      error: 'Azure retail prices are unavailable',
      error_code: 'AZURE_RETAIL_PRICES_UNAVAILABLE',
    });
  }

  const payload = {
    region,
    currencyCode: 'CAD',
    retrievedAt: new Date().toISOString(),
    suggestions: buildPriceSuggestions(items).slice(0, MAX_AZURE_PRICE_SUGGESTIONS),
  };

  const parsedPayload = azureRetailPricesResponseSchema.safeParse(payload);
  if (!parsedPayload.success) {
    logger.error('[admin/azureRetailPrices] Built an invalid price suggestion payload', { region });
    return res.status(502).json({
      error: 'Azure retail prices are unavailable',
      error_code: 'AZURE_RETAIL_PRICES_UNAVAILABLE',
    });
  }

  cacheByRegion.set(region, {
    payload: parsedPayload.data,
    expiresAt: Date.now() + AZURE_RETAIL_CACHE_TTL_MS,
  });
  return res.status(200).json(parsedPayload.data);
});

module.exports = router;
