/**
 * StepModel – Wizard step: Provider, model, and model parameters.
 *
 * Renders a provider dropdown, a model dropdown (filtered by provider),
 * and an inline max-output-tokens input.
 * Uses the same provider/model sources as AgentPanel (useGetModelsQuery +
 * allowedProviders filtering) so options stay consistent across builder modes.
 */
import { useMemo, useEffect } from 'react';
import { useFormContext, Controller } from 'react-hook-form';
import { Brain } from 'lucide-react';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import {
  EModelEndpoint,
  alternateName,
  isAssistantsEndpoint,
  ReasoningEffort,
  resolveReasoningProfile,
} from 'librechat-data-provider';
import { Switch } from '@librechat/client';
import type { TranslationKeys } from '~/hooks';
import type { AgentForm } from '~/common';
import { useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import { getDefaultAgentModelParameters } from '~/utils/forms';
import {
  cn,
  getAllowedModelsForClassification,
  getAllowedProvidersForClassification,
  getAgentModelMaxTokens,
  sanitizeAgentModelParameters,
  setAgentModelMaxTokens,
} from '~/utils';
import { useLocalize } from '~/hooks';

const TOKEN_PRESETS = [null, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 128000] as const;
const TOKEN_PRESET_LABELS = ['1K', '2K', '4K', '8K', '16K', '32K', '64K', '128K'];
const REASONING_EFFORT_LABELS: Record<ReasoningEffort, TranslationKeys> = {
  [ReasoningEffort.unset]: 'com_ui_auto',
  [ReasoningEffort.none]: 'com_ui_none',
  [ReasoningEffort.minimal]: 'com_ui_minimal',
  [ReasoningEffort.low]: 'com_ui_low',
  [ReasoningEffort.medium]: 'com_ui_medium',
  [ReasoningEffort.high]: 'com_ui_high',
  [ReasoningEffort.xhigh]: 'com_ui_xhigh',
};

function toSliderIndex(value: number | null): number {
  if (typeof value !== 'number') {
    return 0;
  }
  let closest = 0;
  let minDist = Math.abs(value - (TOKEN_PRESETS[0] ?? 0));
  for (let i = 1; i < TOKEN_PRESETS.length; i++) {
    const dist = Math.abs(value - (TOKEN_PRESETS[i] ?? 0));
    if (dist < minDist) {
      minDist = dist;
      closest = i;
    }
  }
  return closest;
}

function fromSliderIndex(index: number): number | null {
  return TOKEN_PRESETS[index] ?? null;
}

export default function StepModel({ showHeader = true }: { showHeader?: boolean }) {
  const {
    control,
    watch,
    setValue,
    formState: { errors },
  } = useFormContext<AgentForm>();

  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();

  const { data: endpointsConfig = {} } = useGetEndpointsQuery();
  const { data: modelsByProvider = {} } = useGetModelsQuery({ refetchOnMount: 'always' });

  const allowedProviderList = useMemo(
    () =>
      ((endpointsConfig[EModelEndpoint.agents] as { allowedProviders?: string[] } | undefined)
        ?.allowedProviders ?? []) as string[],
    [endpointsConfig],
  );
  const allowedProviders = useMemo(() => new Set(allowedProviderList), [allowedProviderList]);
  const dataClassification = watch('dataClassification') ?? 'unclassified';

  const providerKeys = useMemo(() => {
    const availableProviders = Object.keys(endpointsConfig).filter((key) => {
      if (key === EModelEndpoint.agents || isAssistantsEndpoint(key)) {
        return false;
      }
      if (allowedProviders.size > 0 && !allowedProviders.has(key)) {
        return false;
      }
      return (modelsByProvider[key]?.length ?? 0) > 0;
    });

    return getAllowedProvidersForClassification({
      startupConfig,
      dataClassification,
      providers: availableProviders,
    });
  }, [allowedProviders, dataClassification, endpointsConfig, modelsByProvider, startupConfig]);

  const currentProvider = watch('provider');
  const currentModel = watch('model');
  const currentAgentId = watch('id');
  const currentReasoningEffort = watch('reasoning_effort');
  const allowReasoningEffortOverride = watch('allow_reasoning_effort_override');
  const modelParams = watch('model_parameters');
  const safeModelParams = useMemo(
    () => modelParams ?? getDefaultAgentModelParameters(),
    [modelParams],
  );

  const providerValue =
    typeof currentProvider === 'string'
      ? currentProvider
      : ((currentProvider as { value?: string })?.value ?? '');

  const modelsForProvider = useMemo(() => {
    if (!providerValue) {
      return [];
    }

    return getAllowedModelsForClassification({
      startupConfig,
      dataClassification,
      provider: providerValue,
      modelsByProvider,
    });
  }, [dataClassification, modelsByProvider, providerValue, startupConfig]);
  const reasoningProfile = useMemo(
    () =>
      resolveReasoningProfile({
        endpoint: providerValue,
        model: currentModel ?? '',
        endpointsConfig,
      }),
    [currentModel, endpointsConfig, providerValue],
  );
  const supportedReasoningEfforts = useMemo(
    () =>
      reasoningProfile?.profile.kind === 'openai' ? reasoningProfile.profile.supportedEfforts : [],
    [reasoningProfile],
  );
  const reasoningSupported = supportedReasoningEfforts.length > 0;
  const maxTokensValue = getAgentModelMaxTokens(safeModelParams);
  const tokenPresetLabels = [localize('com_ui_auto'), ...TOKEN_PRESET_LABELS];

  useEffect(() => {
    const sanitizedModelParameters =
      sanitizeAgentModelParameters(providerValue, currentModel ?? '', safeModelParams) ??
      safeModelParams;

    if (sanitizedModelParameters !== modelParams) {
      setValue('model_parameters', sanitizedModelParameters);
    }
  }, [currentModel, modelParams, providerValue, safeModelParams, setValue]);

  useEffect(() => {
    if (!reasoningSupported) {
      if (currentReasoningEffort !== undefined && currentReasoningEffort !== null) {
        setValue('reasoning_effort', null, { shouldDirty: true });
      }
      if (allowReasoningEffortOverride !== true) {
        setValue('allow_reasoning_effort_override', true, { shouldDirty: true });
      }
      return;
    }

    if (allowReasoningEffortOverride == null) {
      setValue('allow_reasoning_effort_override', true, { shouldDirty: false });
    }

    if (
      typeof currentReasoningEffort === 'string' &&
      !supportedReasoningEfforts.includes(currentReasoningEffort as ReasoningEffort)
    ) {
      setValue('reasoning_effort', null, { shouldDirty: true });
    }
  }, [
    allowReasoningEffortOverride,
    currentReasoningEffort,
    reasoningSupported,
    setValue,
    supportedReasoningEfforts,
  ]);

  useEffect(() => {
    if (providerKeys.length === 0) {
      return;
    }

    const validProvider = providerValue && providerKeys.includes(providerValue);
    const nextProvider = validProvider ? providerValue : providerKeys[0];
    const nextModels = getAllowedModelsForClassification({
      startupConfig,
      dataClassification,
      provider: nextProvider,
      modelsByProvider,
    });

    if (nextProvider !== providerValue) {
      setValue(
        'provider',
        {
          label: (alternateName as Record<string, string>)[nextProvider] ?? nextProvider,
          value: nextProvider,
        },
        { shouldDirty: Boolean(currentAgentId) },
      );
    }

    if (nextModels.length === 0) {
      if (currentModel) {
        setValue('model', '', { shouldDirty: Boolean(currentAgentId) });
      }
      return;
    }

    if (!currentModel || !nextModels.includes(currentModel)) {
      setValue('model', nextModels[0], { shouldDirty: Boolean(currentAgentId) });
    }
  }, [
    currentAgentId,
    currentModel,
    dataClassification,
    modelsByProvider,
    providerKeys,
    providerValue,
    setValue,
    startupConfig,
  ]);

  return (
    <div className="space-y-4">
      {showHeader && (
        <div>
          <h3 className="text-xl font-bold text-text-primary">
            {localize('com_agents_builder_model_heading')}
          </h3>
          <p className="mt-1 text-sm text-text-secondary">
            {localize('com_agents_builder_model_desc')}
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {/* Provider selector */}
        <div className="space-y-1.5">
          <label htmlFor="agent-provider" className="block text-sm font-medium text-text-primary">
            {localize('com_agents_builder_model_provider')} <span className="text-red-500">*</span>
          </label>
          <Controller
            name="provider"
            control={control}
            render={({ field }) => (
              <select
                id="agent-provider"
                value={providerValue}
                onChange={(e) => {
                  const newProvider = e.target.value;
                  field.onChange({
                    label: (alternateName as Record<string, string>)[newProvider] ?? newProvider,
                    value: newProvider,
                  });
                  const firstModel =
                    getAllowedModelsForClassification({
                      startupConfig,
                      dataClassification,
                      provider: newProvider,
                      modelsByProvider,
                    })[0] ?? '';
                  setValue('model', firstModel);
                }}
                className="w-full rounded-lg border border-border-medium bg-surface-primary px-4 py-2.5 text-sm text-text-primary focus:border-surface-submit focus:outline-none focus:ring-1 focus:ring-surface-submit"
              >
                <option value="">{localize('com_agents_builder_model_provider_select')}</option>
                {providerKeys.map((key) => (
                  <option key={key} value={key}>
                    {(alternateName as Record<string, string>)[key] ?? key}
                  </option>
                ))}
              </select>
            )}
          />
          {errors.provider && (
            <p className="text-xs text-red-500">{errors.provider.message as string}</p>
          )}
        </div>

        {/* Model selector */}
        <div className="space-y-1.5">
          <label htmlFor="agent-model" className="block text-sm font-medium text-text-primary">
            {localize('com_agents_builder_model_heading')} <span className="text-red-500">*</span>
          </label>
          <Controller
            name="model"
            control={control}
            render={({ field }) => (
              <select
                id="agent-model"
                {...field}
                value={field.value ?? ''}
                disabled={!providerValue}
                className={cn(
                  'w-full rounded-lg border border-border-medium bg-surface-primary px-4 py-2.5 text-sm text-text-primary',
                  'focus:border-surface-submit focus:outline-none focus:ring-1 focus:ring-surface-submit',
                  'disabled:cursor-not-allowed disabled:opacity-50',
                )}
              >
                <option value="">
                  {providerValue
                    ? localize('com_agents_builder_model_select')
                    : localize('com_agents_builder_model_select_provider_first')}
                </option>
                {modelsForProvider.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            )}
          />
          {errors.model && <p className="text-xs text-red-500">{errors.model.message as string}</p>}
        </div>

        {/* Max output tokens — slider with presets */}
        <div className="space-y-1.5 sm:col-span-2">
          <div className="flex items-center justify-between">
            <label className="block text-sm font-medium text-text-primary">
              {localize('com_agents_builder_model_max_tokens')}
            </label>
            <span className="text-xs tabular-nums text-text-secondary">
              {typeof maxTokensValue === 'number'
                ? maxTokensValue.toLocaleString()
                : localize('com_agents_builder_model_default_placeholder')}
            </span>
          </div>
          <input
            id="agent-max-tokens"
            type="range"
            min="0"
            max={TOKEN_PRESETS.length - 1}
            step="1"
            value={toSliderIndex(maxTokensValue)}
            onChange={(e) => {
              const value = fromSliderIndex(parseInt(e.target.value, 10));
              setValue('model_parameters', setAgentModelMaxTokens(modelParams, value));
            }}
            className="w-full accent-surface-submit"
            aria-label={localize('com_agents_builder_model_max_tokens')}
          />
          <div className="flex justify-between text-[10px] text-text-tertiary">
            {tokenPresetLabels.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          <p className="text-xs text-text-secondary">
            {localize('com_agents_builder_model_max_tokens_desc')}
          </p>
        </div>
      </div>

      {reasoningSupported && (
        <div className="rounded-xl border border-border-light p-5">
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
              <Brain className="size-4" />
            </div>
            <div className="flex-1 space-y-4">
              <div>
                <label
                  htmlFor="agent-reasoning-effort"
                  className="text-sm font-semibold text-text-primary"
                >
                  {localize('com_endpoint_reasoning_effort')}
                </label>
                <p className="mt-0.5 text-xs text-text-secondary">
                  {localize('com_endpoint_openai_reasoning_effort')}
                </p>
              </div>

              <Controller
                name="reasoning_effort"
                control={control}
                render={({ field }) => (
                  <select
                    id="agent-reasoning-effort"
                    value={field.value == null ? '__inherit__' : field.value}
                    onChange={(event) =>
                      field.onChange(
                        event.target.value === '__inherit__' ? undefined : event.target.value,
                      )
                    }
                    className="w-full rounded-lg border border-border-medium bg-surface-primary px-4 py-2.5 text-sm text-text-primary focus:border-surface-submit focus:outline-none focus:ring-1 focus:ring-surface-submit"
                  >
                    <option value="__inherit__">
                      {localize('com_agents_builder_reasoning_default')}
                    </option>
                    {supportedReasoningEfforts.map((effort) => (
                      <option key={effort || 'auto'} value={effort}>
                        {localize(REASONING_EFFORT_LABELS[effort])}
                      </option>
                    ))}
                  </select>
                )}
              />

              <div className="bg-surface-secondary/40 flex items-center justify-between rounded-lg px-4 py-3">
                <div className="flex-1 pr-4">
                  <span className="block text-sm text-text-primary">
                    {localize('com_agents_builder_reasoning_override_checkbox')}
                  </span>
                  <span className="mt-0.5 block text-xs text-text-secondary">
                    {localize('com_agents_builder_reasoning_override_description')}
                  </span>
                </div>
                <Switch
                  checked={allowReasoningEffortOverride !== false}
                  onCheckedChange={(checked) =>
                    setValue('allow_reasoning_effort_override', checked, { shouldDirty: true })
                  }
                  aria-label={localize('com_agents_builder_reasoning_override_checkbox')}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
