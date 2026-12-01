import type { TSpecsConfig } from 'librechat-data-provider';

export function getModelPickerEndpoints(
  config: TSpecsConfig | undefined,
  classification?: 'unclassified' | 'protected_b',
) {
  return classification === 'protected_b'
    ? config?.addedEndpoints
    : (config?.unclassifiedAddedEndpoints ?? config?.addedEndpoints);
}

/** Published Chat/Work defaults can reference the same model with different tool settings. */
export function getModelPickerSpecs(
  config: TSpecsConfig | undefined,
  classification?: 'unclassified' | 'protected_b',
  mode: 'chat' | 'work' = 'chat',
) {
  const specs = config?.list ?? [];
  if (classification === 'protected_b' || !config?.unclassifiedAddedEndpoints) {
    return specs;
  }
  const defaults = config.interactionModeDefaults;
  const active = specs.find((spec) => spec.name === defaults?.[mode]);
  const other = defaults?.[mode === 'chat' ? 'work' : 'chat'];
  return specs.filter(
    (spec) =>
      spec.name !== other ||
      spec.name === active?.name ||
      spec.preset.endpoint !== active?.preset.endpoint ||
      spec.preset.model !== active?.preset.model,
  );
}
