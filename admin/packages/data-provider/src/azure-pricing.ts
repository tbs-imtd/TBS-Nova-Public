import { z } from 'zod';

export const MAX_AZURE_PRICE_SUGGESTIONS = 512;

/** Azure ARM region names are lowercase alphanumeric, e.g. `canadaeast`. */
export const azureRetailRegionSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[a-z0-9]+$/);

export const azurePriceSuggestionSchema = z
  .object({
    /** Whitespace-free lowercase model key, e.g. `gpt4.1mini`. */
    modelKey: z.string().trim().min(1).max(120),
    inputCadPerMillion: z.number().finite().nonnegative().optional(),
    outputCadPerMillion: z.number().finite().nonnegative().optional(),
    cachedInputCadPerMillion: z.number().finite().nonnegative().optional(),
    cacheWriteCadPerMillion: z.number().finite().nonnegative().optional(),
  })
  .strict();

export const azureRetailPricesResponseSchema = z
  .object({
    region: azureRetailRegionSchema,
    currencyCode: z.literal('CAD'),
    retrievedAt: z.string().datetime({ offset: true }),
    suggestions: z.array(azurePriceSuggestionSchema).max(MAX_AZURE_PRICE_SUGGESTIONS),
  })
  .strict();

export type AzurePriceSuggestion = z.infer<typeof azurePriceSuggestionSchema>;
export type AzureRetailPricesResponse = z.infer<typeof azureRetailPricesResponseSchema>;

/**
 * Azure meter names are not derivable from deployment names: `gpt 4.1 Inp glbl`,
 * `gpt-4o-0806-Inp-glbl`, and `o3 mini 0131 input glbl` all describe the same shape differently.
 * Collapsing both sides to a separator-free lowercase key is what makes them comparable.
 */
export const normalizeAzureModelKey = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .trim();
