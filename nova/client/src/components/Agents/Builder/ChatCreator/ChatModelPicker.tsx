import { useEffect, useId, useMemo } from 'react';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import { alternateName } from 'librechat-data-provider';
import type { AgentBuilderCapabilityManifestV1 } from 'librechat-data-provider';
import { useGetEndpointsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import {
  getBuilderProviderKeys,
  hasResolvedBuilderModels,
  resolveBuilderModelSelection,
} from './modelSelection';

type ChatModelPickerProps = {
  provider: string;
  model: string;
  providerModels?: AgentBuilderCapabilityManifestV1['builder_models'];
  onChange: (value: { provider: string; model: string }) => void;
};

function providerLabel(key: string): string {
  return (alternateName as Record<string, string>)[key] ?? key;
}

export default function ChatModelPicker({
  provider,
  model,
  providerModels,
  onChange,
}: ChatModelPickerProps) {
  const localize = useLocalize();
  const providerSelectId = useId();
  const modelSelectId = useId();
  const { data: endpointsConfig = {} } = useGetEndpointsQuery();
  const { data: modelsByProvider = {}, isFetchedAfterMount } = useGetModelsQuery({
    refetchOnMount: 'always',
  });

  const governedModelsByProvider = useMemo(
    () => Object.fromEntries((providerModels ?? []).map((entry) => [entry.provider, entry.models])),
    [providerModels],
  );
  const pickerModelsByProvider =
    providerModels == null ? modelsByProvider : governedModelsByProvider;
  const providerKeys = useMemo(
    () =>
      providerModels == null
        ? getBuilderProviderKeys(endpointsConfig, modelsByProvider)
        : providerModels.map((entry) => entry.provider),
    [endpointsConfig, modelsByProvider, providerModels],
  );
  const modelsResolved = useMemo(
    () => providerModels != null || hasResolvedBuilderModels(modelsByProvider, isFetchedAfterMount),
    [isFetchedAfterMount, modelsByProvider, providerModels],
  );

  const modelsForProvider = useMemo(
    () => (provider ? (pickerModelsByProvider[provider] ?? []) : []),
    [pickerModelsByProvider, provider],
  );

  useEffect(() => {
    if (!modelsResolved) {
      return;
    }

    const { provider: nextProvider, model: nextModel } = resolveBuilderModelSelection(
      provider,
      model,
      providerKeys,
      pickerModelsByProvider,
    );

    if (nextProvider !== provider || nextModel !== model) {
      onChange({ provider: nextProvider, model: nextModel });
    }
  }, [model, modelsResolved, onChange, pickerModelsByProvider, provider, providerKeys]);

  return (
    <div className="flex items-center gap-1.5">
      <div>
        <label className="sr-only" htmlFor={providerSelectId}>
          {localize('com_agents_builder_model_provider')}
        </label>
        <select
          id={providerSelectId}
          value={provider}
          onChange={(e) => {
            const nextProvider = e.target.value;
            const nextModel = pickerModelsByProvider[nextProvider]?.[0] ?? '';
            onChange({ provider: nextProvider, model: nextModel });
          }}
          className={cn(
            'rounded-md border border-border-medium bg-surface-primary',
            'py-1 pl-2.5 pr-6 text-xs text-text-primary',
            'hover:border-border-heavy focus:border-surface-submit focus:outline-none focus:ring-1 focus:ring-surface-submit',
            'cursor-pointer transition-colors',
          )}
        >
          {providerKeys.length === 0 && (
            <option value="">{localize('com_agents_builder_no_providers')}</option>
          )}
          {providerKeys.map((key) => (
            <option key={key} value={key}>
              {providerLabel(key)}
            </option>
          ))}
        </select>
      </div>

      <span className="text-xs text-text-tertiary">/</span>

      <div>
        <label className="sr-only" htmlFor={modelSelectId}>
          {localize('com_agents_builder_model_heading')}
        </label>
        <select
          id={modelSelectId}
          value={model}
          onChange={(e) => onChange({ provider, model: e.target.value })}
          disabled={!provider}
          className={cn(
            'rounded-md border border-border-medium bg-surface-primary',
            'py-1 pl-2.5 pr-6 text-xs text-text-primary',
            'hover:border-border-heavy focus:border-surface-submit focus:outline-none focus:ring-1 focus:ring-surface-submit',
            'cursor-pointer transition-colors',
            'disabled:cursor-not-allowed disabled:opacity-50',
            'max-w-[180px] truncate',
          )}
        >
          {modelsForProvider.length === 0 && (
            <option value="">{localize('com_agents_builder_no_models')}</option>
          )}
          {modelsForProvider.map((providerModel) => (
            <option key={providerModel} value={providerModel}>
              {providerModel}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
