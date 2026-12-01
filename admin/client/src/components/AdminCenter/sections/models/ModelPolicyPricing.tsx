import { useMemo } from 'react';
import { Button } from '@librechat/client';
import { ExternalLink, Server } from 'lucide-react';
import { normalizeAzureModelKey } from 'librechat-data-provider';
import type { AzurePriceSuggestion, DeploymentModelCatalogue } from 'librechat-data-provider';
import { useGetAdminAzureRetailPricesQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { modelDisplayLabel } from './modelPolicyLabels';
import { createModelCostPreview } from './modelPolicyDraft';
import type { ModelPricingDraft } from './modelPolicyDraft';

interface ModelPolicyPricingProps {
  catalogue: DeploymentModelCatalogue;
  pricingByModelId: Record<string, ModelPricingDraft>;
  incompleteModelIds: string[];
  isFrench: boolean;
  onChange: (modelId: string, update: Partial<ModelPricingDraft>) => void;
}

type RateField = keyof Omit<ModelPricingDraft, 'ptuBacked'>;

/** Nova's Azure OpenAI deployments are provisioned in Canada East. */
const AZURE_PRICING_REGION = 'canadaeast';

const rateFields = [
  { name: 'inputCadPerMillion', labelKey: 'com_ui_admin_model_policy_input_rate' },
  { name: 'outputCadPerMillion', labelKey: 'com_ui_admin_model_policy_output_rate' },
  { name: 'cachedInputCadPerMillion', labelKey: 'com_ui_admin_model_policy_cached_rate' },
  {
    name: 'cacheWriteCadPerMillion',
    labelKey: 'com_ui_admin_model_policy_cache_write_rate',
    hintKey: 'com_ui_admin_model_policy_cache_write_rate_hint',
  },
] as const;

const buildRateUpdate = (field: RateField, value: string): Partial<ModelPricingDraft> => ({
  [field]: value,
});

const formatCad = (value: number, isFrench: boolean): string =>
  new Intl.NumberFormat(isFrench ? 'fr-CA' : 'en-CA', {
    style: 'currency',
    currency: 'CAD',
    minimumFractionDigits: 4,
    maximumFractionDigits: 6,
  }).format(value);

const formatCredits = (value: number, isFrench: boolean): string =>
  new Intl.NumberFormat(isFrench ? 'fr-CA' : 'en-CA', {
    maximumFractionDigits: 2,
  }).format(value);

const toRateInputValue = (value: number): string => String(Number(value.toFixed(6)));

interface PricingRateFieldProps {
  label: string;
  hint?: string;
  value: string;
  suggestion?: number;
  isFrench: boolean;
  onChange: (value: string) => void;
}

function PricingRateField({
  label,
  hint,
  value,
  suggestion,
  isFrench,
  onChange,
}: PricingRateFieldProps) {
  const localize = useLocalize();
  const suggestedValue = suggestion == null ? null : toRateInputValue(suggestion);

  return (
    <div>
      <label className="text-xs font-medium text-text-secondary">
        {label}
        <input
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          className="mt-1.5 h-9 w-full rounded-md border border-border-medium bg-surface-primary px-2.5 text-sm text-text-primary focus:border-gc-navy focus:outline-none focus:ring-2 focus:ring-gc-navy/20"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {hint != null && <p className="mt-1 text-xs text-text-tertiary">{hint}</p>}
      {suggestedValue != null && suggestedValue !== value && (
        <p className="mt-1 text-xs text-text-tertiary">
          {localize('com_ui_admin_model_policy_pricing_suggested', {
            cad: formatCad(suggestion as number, isFrench),
          })}{' '}
          <button
            type="button"
            className="font-medium text-text-primary underline"
            onClick={() => onChange(suggestedValue)}
          >
            {localize('com_ui_admin_model_policy_pricing_apply')}
          </button>
        </p>
      )}
    </div>
  );
}

export default function ModelPolicyPricing({
  catalogue,
  pricingByModelId,
  incompleteModelIds,
  isFrench,
  onChange,
}: ModelPolicyPricingProps) {
  const localize = useLocalize();
  const retailPricesQuery = useGetAdminAzureRetailPricesQuery(AZURE_PRICING_REGION, {
    enabled: false,
  });

  const suggestionByModelKey = useMemo(() => {
    const result = new Map<string, AzurePriceSuggestion>();
    for (const suggestion of retailPricesQuery.data?.suggestions ?? []) {
      result.set(suggestion.modelKey, suggestion);
    }
    return result;
  }, [retailPricesQuery.data]);

  const incompleteIds = new Set(incompleteModelIds);
  const catalogueModelIds = new Set(catalogue.models.map((model) => model.id));
  const pricingModels = [
    ...catalogue.models.map((model) => ({
      id: model.id,
      label: modelDisplayLabel(model, isFrench),
      isOrphaned: false,
      suggestion: suggestionByModelKey.get(normalizeAzureModelKey(model.model)),
    })),
    ...Object.keys(pricingByModelId)
      .filter((modelId) => !catalogueModelIds.has(modelId))
      .map((modelId) => ({
        id: modelId,
        label: modelId,
        isOrphaned: true,
        suggestion: undefined,
      })),
  ];

  return (
    <section aria-labelledby="model-policy-pricing-heading" className="space-y-4">
      <div>
        <h3 id="model-policy-pricing-heading" className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_model_policy_pricing_title')}
        </h3>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_admin_model_policy_pricing_desc')}
        </p>
        <p className="mt-2 text-sm text-text-secondary">
          <a
            href={`https://azure.microsoft.com/${isFrench ? 'fr-ca' : 'en-ca'}/pricing/details/azure-openai/`}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 font-medium text-text-primary underline"
          >
            {localize('com_ui_admin_model_policy_pricing_reference')}
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          disabled={retailPricesQuery.isFetching}
          onClick={() => void retailPricesQuery.refetch()}
        >
          {localize('com_ui_admin_model_policy_load_retail_prices')}
        </Button>
        {retailPricesQuery.isError && (
          <p role="alert" className="mt-2 text-sm text-text-primary">
            {localize('com_ui_admin_model_policy_retail_prices_unavailable')}
          </p>
        )}
        {suggestionByModelKey.size > 0 && (
          <p className="mt-1 text-xs text-text-tertiary">
            {localize('com_ui_admin_model_policy_pricing_suggestions_source', {
              region: AZURE_PRICING_REGION,
            })}
          </p>
        )}
      </div>

      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-100">
        <div className="flex items-start gap-3">
          <Server className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p>{localize('com_ui_admin_model_policy_ptu_explanation')}</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {pricingModels.map((model) => {
          const pricing = pricingByModelId[model.id] ?? {
            inputCadPerMillion: '',
            outputCadPerMillion: '',
            cachedInputCadPerMillion: '',
            cacheWriteCadPerMillion: '',
            ptuBacked: false,
          };
          const hasError = incompleteIds.has(model.id);
          const preview = createModelCostPreview(pricing);
          let previewText = localize('com_ui_admin_model_policy_cost_preview_missing');
          if (preview != null && pricing.ptuBacked) {
            previewText = localize('com_ui_admin_model_policy_cost_preview_ptu');
          } else if (preview != null) {
            previewText = localize('com_ui_admin_model_policy_cost_preview_value', {
              cad: formatCad(preview.estimatedCadCost, isFrench),
              credits: formatCredits(preview.userCredits, isFrench),
            });
          }

          return (
            <fieldset
              key={model.id}
              className={`rounded-lg border bg-surface-primary p-4 ${
                hasError ? 'border-red-400' : 'border-border-light'
              }`}
            >
              <legend className="px-1 text-sm font-semibold text-text-primary">
                {model.label}
              </legend>
              <p className="mb-4 font-mono text-xs text-text-tertiary">{model.id}</p>

              {model.isOrphaned && (
                <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
                  {localize('com_ui_admin_model_policy_removed_model_warning')}
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                {rateFields.map((field) => (
                  <PricingRateField
                    key={field.name}
                    label={localize(field.labelKey)}
                    hint={'hintKey' in field ? localize(field.hintKey) : undefined}
                    value={pricing[field.name]}
                    suggestion={model.suggestion?.[field.name]}
                    isFrench={isFrench}
                    onChange={(value) => onChange(model.id, buildRateUpdate(field.name, value))}
                  />
                ))}
              </div>

              <label className="mt-4 flex items-start gap-2 text-sm text-text-secondary">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 rounded border-border-medium text-gc-navy focus:ring-gc-navy"
                  checked={pricing.ptuBacked}
                  onChange={(event) => onChange(model.id, { ptuBacked: event.target.checked })}
                />
                <span>
                  <span className="block font-medium text-text-primary">
                    {localize('com_ui_admin_model_policy_ptu_backed')}
                  </span>
                  <span className="block text-xs">
                    {localize('com_ui_admin_model_policy_ptu_zero_credit')}
                  </span>
                </span>
              </label>

              <div className="mt-4 rounded-md bg-surface-secondary p-3 text-xs text-text-secondary">
                <p className="font-semibold text-text-primary">
                  {localize('com_ui_admin_model_policy_cost_preview_title')}
                </p>
                <p className="mt-1">{localize('com_ui_admin_model_policy_cost_preview_basis')}</p>
                <p className="mt-2 font-medium text-text-primary">{previewText}</p>
              </div>

              {hasError && (
                <p className="mt-3 text-xs font-medium text-red-600" role="alert">
                  {localize('com_ui_admin_model_policy_pricing_incomplete')}
                </p>
              )}
            </fieldset>
          );
        })}
      </div>
    </section>
  );
}
