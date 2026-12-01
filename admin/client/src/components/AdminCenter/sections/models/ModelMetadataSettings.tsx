import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { Button, Input, Spinner, useToastContext } from '@librechat/client';
import {
  CapabilityTagLabels,
  CapabilityTags,
  CostTiers,
  QualityTierLabels,
  QualityTiers,
} from 'librechat-data-provider';

import type {
  DeploymentModelCatalogue,
  TModelMetadata,
  CapabilityTag,
  QualityTier,
  CostTier,
} from 'librechat-data-provider';

import {
  useGetAdminModelMetadataQuery,
  useAdminCreateModelMetadataMutation,
  useAdminUpdateModelMetadataMutation,
  useAdminDeleteModelMetadataMutation,
} from '~/data-provider';
import { NotificationSeverity } from '~/common';
import { useLocalize } from '~/hooks';

type ModelMetadataDraft = {
  qualityTier: QualityTier | '';
  costTier: CostTier | '';
  capabilities: CapabilityTag[];
  descriptionEn: string;
  descriptionFr: string;
  ragLlmCode: string;
};

type ModelMetadataRow = {
  modelKey: string;
  label: string;
  isInCatalogue: boolean;
};

interface ModelMetadataSettingsProps {
  catalogue: DeploymentModelCatalogue;
  isFrench: boolean;
}

const emptyDraft: ModelMetadataDraft = {
  qualityTier: '',
  costTier: '',
  capabilities: [],
  descriptionEn: '',
  descriptionFr: '',
  ragLlmCode: '',
};

const badgeClassName =
  'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide';

const qualityClassNames: Record<QualityTier, string> = {
  good: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  better: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  best: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300',
};

const costClassName =
  'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300';
const capabilityClassName =
  'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300';

const metadataToDraft = (metadata?: TModelMetadata): ModelMetadataDraft => ({
  qualityTier: metadata?.qualityTier ?? '',
  costTier: metadata?.costTier ?? '',
  capabilities: metadata?.capabilities ?? [],
  descriptionEn: metadata?.descriptionEn ?? '',
  descriptionFr: metadata?.descriptionFr ?? '',
  ragLlmCode: metadata?.ragLlmCode ?? '',
});

function MetadataPreview({
  draft,
  language,
}: {
  draft: ModelMetadataDraft;
  language: 'en' | 'fr';
}) {
  const localize = useLocalize();
  const hasBadges =
    draft.qualityTier !== '' || draft.costTier !== '' || draft.capabilities.length > 0;

  return (
    <div className="rounded-lg border border-border-light bg-surface-secondary p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
        {localize('com_ui_admin_model_metadata_preview')}
      </p>
      <div className="mt-2 flex min-h-5 flex-wrap gap-1">
        {draft.qualityTier !== '' && (
          <span className={`${badgeClassName} ${qualityClassNames[draft.qualityTier]}`}>
            {QualityTierLabels[draft.qualityTier][language]}
          </span>
        )}
        {draft.costTier !== '' && (
          <span className={`${badgeClassName} ${costClassName}`}>{draft.costTier}</span>
        )}
        {draft.capabilities.map((capability) => (
          <span key={capability} className={`${badgeClassName} ${capabilityClassName}`}>
            {CapabilityTagLabels[capability][language]}
          </span>
        ))}
        {!hasBadges && (
          <span className="text-xs italic text-text-tertiary">
            {localize('com_ui_admin_model_metadata_no_badges')}
          </span>
        )}
      </div>
    </div>
  );
}

function CapabilityCheckboxes({
  modelKey,
  language,
  value,
  onChange,
}: {
  modelKey: string;
  language: 'en' | 'fr';
  value: CapabilityTag[];
  onChange: (next: CapabilityTag[]) => void;
}) {
  const localize = useLocalize();

  return (
    <fieldset>
      <legend className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
        {localize('com_ui_admin_model_capabilities')}
      </legend>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
        {CapabilityTags.map((tag) => {
          const inputId = `${modelKey}-capability-${tag}`;
          return (
            <label
              key={tag}
              htmlFor={inputId}
              className="flex cursor-pointer items-center gap-2 text-sm text-text-secondary"
            >
              <input
                id={inputId}
                type="checkbox"
                className="size-4 rounded border-border-medium accent-gc-navy"
                checked={value.includes(tag)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...value, tag]
                      : value.filter((capability) => capability !== tag),
                  )
                }
              />
              {CapabilityTagLabels[tag][language]}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export default function ModelMetadataSettings({
  catalogue,
  isFrench,
}: ModelMetadataSettingsProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const metadataQuery = useGetAdminModelMetadataQuery();
  const createMutation = useAdminCreateModelMetadataMutation();
  const updateMutation = useAdminUpdateModelMetadataMutation();
  const deleteMutation = useAdminDeleteModelMetadataMutation();
  const [drafts, setDrafts] = useState<Record<string, ModelMetadataDraft>>({});
  const [dirtyKeys, setDirtyKeys] = useState<Record<string, boolean>>({});
  const [additionalModelKeys, setAdditionalModelKeys] = useState<string[]>([]);
  const [newModelKey, setNewModelKey] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const dirtyKeysRef = useRef(new Set<string>());
  const language = isFrench ? 'fr' : 'en';

  const metadataByKey = useMemo(() => {
    const metadataMap = new Map<string, TModelMetadata>();
    for (const metadata of metadataQuery.data?.modelMetadata ?? []) {
      metadataMap.set(metadata.modelKey, metadata);
    }
    return metadataMap;
  }, [metadataQuery.data]);

  const rows = useMemo(() => {
    const rowsByKey = new Map<string, ModelMetadataRow>();

    for (const model of catalogue.models) {
      if (rowsByKey.has(model.model)) {
        continue;
      }
      rowsByKey.set(model.model, {
        modelKey: model.model,
        label: isFrench && model.labelFr ? model.labelFr : model.label,
        isInCatalogue: true,
      });
    }

    for (const metadata of metadataQuery.data?.modelMetadata ?? []) {
      if (rowsByKey.has(metadata.modelKey)) {
        continue;
      }
      rowsByKey.set(metadata.modelKey, {
        modelKey: metadata.modelKey,
        label: metadata.modelKey,
        isInCatalogue: false,
      });
    }

    for (const modelKey of additionalModelKeys) {
      if (rowsByKey.has(modelKey)) {
        continue;
      }
      rowsByKey.set(modelKey, {
        modelKey,
        label: modelKey,
        isInCatalogue: false,
      });
    }

    return Array.from(rowsByKey.values());
  }, [additionalModelKeys, catalogue.models, isFrench, metadataQuery.data]);

  useEffect(() => {
    setDrafts((currentDrafts) => {
      const nextDrafts: Record<string, ModelMetadataDraft> = {};
      for (const row of rows) {
        nextDrafts[row.modelKey] =
          dirtyKeysRef.current.has(row.modelKey) && currentDrafts[row.modelKey]
            ? currentDrafts[row.modelKey]
            : metadataToDraft(metadataByKey.get(row.modelKey));
      }
      return nextDrafts;
    });
  }, [metadataByKey, rows]);

  const markChanged = <Field extends keyof ModelMetadataDraft>(
    modelKey: string,
    field: Field,
    value: ModelMetadataDraft[Field],
  ) => {
    dirtyKeysRef.current.add(modelKey);
    setDirtyKeys((current) => ({ ...current, [modelKey]: true }));
    setDrafts((current) => ({
      ...current,
      [modelKey]: {
        ...(current[modelKey] ?? emptyDraft),
        [field]: value,
      },
    }));
  };

  const clearDirty = (modelKey: string) => {
    dirtyKeysRef.current.delete(modelKey);
    setDirtyKeys((current) => ({ ...current, [modelKey]: false }));
  };

  const discardChanges = (modelKey: string) => {
    clearDirty(modelKey);
    setDrafts((current) => ({
      ...current,
      [modelKey]: metadataToDraft(metadataByKey.get(modelKey)),
    }));
  };

  const addModelKey = () => {
    const modelKey = newModelKey.trim();
    if (!modelKey) {
      showToast({
        message: localize('com_ui_admin_model_key_required'),
        severity: NotificationSeverity.WARNING,
      });
      return;
    }
    if (rows.some((row) => row.modelKey === modelKey)) {
      showToast({
        message: localize('com_ui_admin_model_metadata_key_exists'),
        severity: NotificationSeverity.WARNING,
      });
      return;
    }

    setAdditionalModelKeys((current) => [...current, modelKey]);
    setNewModelKey('');
  };

  const removeUnsavedModelKey = (modelKey: string) => {
    dirtyKeysRef.current.delete(modelKey);
    setDirtyKeys((current) => ({ ...current, [modelKey]: false }));
    setDrafts((current) => {
      const nextDrafts = { ...current };
      delete nextDrafts[modelKey];
      return nextDrafts;
    });
    setAdditionalModelKeys((current) => current.filter((key) => key !== modelKey));
  };

  const saveMetadata = async (modelKey: string) => {
    const draft = drafts[modelKey];
    if (!draft) {
      return;
    }

    const payload = {
      modelKey,
      qualityTier: draft.qualityTier || null,
      costTier: draft.costTier || null,
      capabilities: draft.capabilities,
      descriptionEn: draft.descriptionEn,
      descriptionFr: draft.descriptionFr,
      ragLlmCode: draft.ragLlmCode,
    };

    setSavingKey(modelKey);
    try {
      if (metadataByKey.has(modelKey)) {
        await updateMutation.mutateAsync(payload);
      } else {
        await createMutation.mutateAsync(payload);
      }
      clearDirty(modelKey);
      showToast({
        message: localize('com_ui_admin_model_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_model_save_error'),
        severity: NotificationSeverity.ERROR,
      });
    } finally {
      setSavingKey(null);
    }
  };

  const deleteMetadata = async (modelKey: string) => {
    if (!window.confirm(localize('com_ui_admin_model_delete_confirm'))) {
      return;
    }

    setDeletingKey(modelKey);
    try {
      await deleteMutation.mutateAsync(modelKey);
      clearDirty(modelKey);
      setDrafts((current) => ({ ...current, [modelKey]: { ...emptyDraft } }));
      setAdditionalModelKeys((current) => current.filter((key) => key !== modelKey));
      showToast({
        message: localize('com_ui_admin_model_deleted'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_model_delete_error'),
        severity: NotificationSeverity.ERROR,
      });
    } finally {
      setDeletingKey(null);
    }
  };

  if (metadataQuery.isLoading) {
    return (
      <div className="flex min-h-32 items-center justify-center" role="status">
        <Spinner className="size-6" />
        <span className="sr-only">{localize('com_ui_loading')}</span>
      </div>
    );
  }

  if (metadataQuery.isError) {
    return (
      <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
        {localize('com_ui_admin_model_load_error')}
      </p>
    );
  }

  return (
    <section aria-labelledby="model-metadata-heading" className="space-y-4">
      <div>
        <h3 id="model-metadata-heading" className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_model_metadata_title')}
        </h3>
        <p className="mt-1 max-w-3xl text-sm text-text-secondary">
          {localize('com_ui_admin_model_metadata_desc')}
        </p>
        <p className="mt-1 text-xs text-text-tertiary">
          {localize('com_ui_admin_model_metadata_save_note')}
        </p>
      </div>

      <form
        className="rounded-lg border border-border-light bg-surface-secondary p-4"
        onSubmit={(event) => {
          event.preventDefault();
          addModelKey();
        }}
      >
        <label
          htmlFor="model-metadata-new-key"
          className="block text-sm font-medium text-text-primary"
        >
          {localize('com_ui_admin_model_metadata_add_title')}
        </label>
        <p className="mt-1 text-xs text-text-tertiary">
          {localize('com_ui_admin_model_metadata_add_desc')}
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input
            id="model-metadata-new-key"
            aria-label={localize('com_ui_admin_model_key')}
            value={newModelKey}
            onChange={(event) => setNewModelKey(event.target.value)}
            placeholder={localize('com_ui_admin_model_metadata_key_placeholder')}
          />
          <Button type="submit" variant="outline" className="shrink-0">
            <Plus className="mr-2 size-4" aria-hidden="true" />
            {localize('com_ui_admin_model_metadata_add')}
          </Button>
        </div>
      </form>

      <div className="space-y-4">
        {rows.map((row) => {
          const draft = drafts[row.modelKey] ?? emptyDraft;
          const isDirty = dirtyKeys[row.modelKey] === true;
          const hasMetadata = metadataByKey.has(row.modelKey);
          const qualityId = `${row.modelKey}-quality`;
          const costId = `${row.modelKey}-cost`;
          const descriptionEnId = `${row.modelKey}-description-en`;
          const descriptionFrId = `${row.modelKey}-description-fr`;
          const ragModelId = `${row.modelKey}-rag-model`;

          return (
            <article
              key={row.modelKey}
              className="rounded-lg border border-border-light bg-surface-primary p-4"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold text-text-primary">{row.label}</h4>
                    {!row.isInCatalogue && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
                        {localize('com_ui_admin_model_metadata_outside_catalogue')}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-xs text-text-tertiary">{row.modelKey}</p>
                </div>
                <div className="w-full lg:max-w-sm">
                  <MetadataPreview draft={draft} language={language} />
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label htmlFor={qualityId} className="text-sm font-medium text-text-primary">
                  {localize('com_ui_admin_model_quality')}
                  <select
                    id={qualityId}
                    value={draft.qualityTier}
                    className="mt-1.5 w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary"
                    onChange={(event) =>
                      markChanged(
                        row.modelKey,
                        'qualityTier',
                        event.target.value as ModelMetadataDraft['qualityTier'],
                      )
                    }
                  >
                    <option value="">{localize('com_ui_admin_model_metadata_none')}</option>
                    {QualityTiers.map((tier) => (
                      <option key={tier} value={tier}>
                        {QualityTierLabels[tier][language]}
                      </option>
                    ))}
                  </select>
                </label>

                <label htmlFor={costId} className="text-sm font-medium text-text-primary">
                  {localize('com_ui_admin_model_cost')}
                  <select
                    id={costId}
                    value={draft.costTier}
                    className="mt-1.5 w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary"
                    onChange={(event) =>
                      markChanged(
                        row.modelKey,
                        'costTier',
                        event.target.value as ModelMetadataDraft['costTier'],
                      )
                    }
                  >
                    <option value="">{localize('com_ui_admin_model_metadata_none')}</option>
                    {CostTiers.map((tier) => (
                      <option key={tier} value={tier}>
                        {tier}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-xs font-normal text-text-tertiary">
                    {localize('com_ui_admin_model_metadata_cost_help')}
                  </span>
                </label>
              </div>

              <div className="mt-4">
                <CapabilityCheckboxes
                  modelKey={row.modelKey}
                  language={language}
                  value={draft.capabilities}
                  onChange={(capabilities) =>
                    markChanged(row.modelKey, 'capabilities', capabilities)
                  }
                />
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <label htmlFor={descriptionEnId} className="text-sm font-medium text-text-primary">
                  {localize('com_ui_admin_model_desc_en')}
                  <Input
                    id={descriptionEnId}
                    className="mt-1.5"
                    value={draft.descriptionEn}
                    onChange={(event) =>
                      markChanged(row.modelKey, 'descriptionEn', event.target.value)
                    }
                  />
                </label>
                <label htmlFor={descriptionFrId} className="text-sm font-medium text-text-primary">
                  {localize('com_ui_admin_model_desc_fr')}
                  <Input
                    id={descriptionFrId}
                    className="mt-1.5"
                    value={draft.descriptionFr}
                    onChange={(event) =>
                      markChanged(row.modelKey, 'descriptionFr', event.target.value)
                    }
                  />
                </label>
              </div>

              <details className="mt-4 rounded-lg border border-border-light bg-surface-secondary p-3">
                <summary className="cursor-pointer text-sm font-medium text-text-secondary">
                  {localize('com_ui_admin_model_metadata_advanced')}
                </summary>
                <label
                  htmlFor={ragModelId}
                  className="mt-3 block text-sm font-medium text-text-primary"
                >
                  {localize('com_ui_admin_model_rag_llm_code')}
                  <Input
                    id={ragModelId}
                    className="mt-1.5"
                    value={draft.ragLlmCode}
                    onChange={(event) =>
                      markChanged(row.modelKey, 'ragLlmCode', event.target.value)
                    }
                  />
                  <span className="mt-1 block text-xs font-normal text-text-tertiary">
                    {localize('com_ui_admin_model_metadata_rag_help')}
                  </span>
                </label>
              </details>

              <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border-light pt-4">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!isDirty || savingKey === row.modelKey}
                  onClick={() => discardChanges(row.modelKey)}
                >
                  <RotateCcw className="mr-2 size-4" aria-hidden="true" />
                  {localize('com_ui_admin_model_metadata_discard')}
                </Button>
                {hasMetadata && (
                  <Button
                    type="button"
                    variant="outline"
                    className="text-red-700 hover:text-red-800 dark:text-red-300"
                    disabled={deletingKey === row.modelKey || savingKey === row.modelKey}
                    onClick={() => deleteMetadata(row.modelKey)}
                  >
                    {deletingKey === row.modelKey ? (
                      <Spinner className="mr-2 size-4" />
                    ) : (
                      <Trash2 className="mr-2 size-4" aria-hidden="true" />
                    )}
                    {localize('com_ui_admin_model_metadata_clear')}
                  </Button>
                )}
                {!hasMetadata && !row.isInCatalogue && (
                  <Button
                    type="button"
                    variant="outline"
                    className="text-red-700 hover:text-red-800 dark:text-red-300"
                    onClick={() => removeUnsavedModelKey(row.modelKey)}
                  >
                    <Trash2 className="mr-2 size-4" aria-hidden="true" />
                    {localize('com_ui_admin_model_metadata_remove')}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="submit"
                  disabled={!isDirty || savingKey === row.modelKey || deletingKey === row.modelKey}
                  onClick={() => saveMetadata(row.modelKey)}
                >
                  {savingKey === row.modelKey ? (
                    <Spinner className="mr-2 size-4" />
                  ) : (
                    <Save className="mr-2 size-4" aria-hidden="true" />
                  )}
                  {localize('com_ui_save')}
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
