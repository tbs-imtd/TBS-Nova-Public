import { useEffect, useMemo, useState } from 'react';
import { Button, Input, Label, Spinner, useToastContext } from '@librechat/client';
import type { TKnowledgeBaseDataClassification } from 'librechat-data-provider';
import {
  useGetAdminKnowledgeBasesQuery,
  useAdminCreateKnowledgeBaseMutation,
  useAdminUpdateKnowledgeBaseMutation,
  useAdminDeleteKnowledgeBaseMutation,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import { NotificationSeverity } from '~/common';

type RowDraft = {
  id: string;
  kbId: string;
  displayNameEn: string;
  displayNameFr: string;
  isVisible: boolean;
  dataClassification: TKnowledgeBaseDataClassification[];
  queryParamsJson: string;
};

const CREATE_FIELD_IDS = {
  kbId: 'admin-kb-create-id',
  displayNameEn: 'admin-kb-create-display-name-en',
  displayNameFr: 'admin-kb-create-display-name-fr',
  isVisible: 'admin-kb-create-visible',
  accessUnclassified: 'admin-kb-create-access-unclassified',
  accessProtectedB: 'admin-kb-create-access-protected-b',
  queryParamsJson: 'admin-kb-create-query-params',
};

const CLASSIFICATION_ORDER: TKnowledgeBaseDataClassification[] = ['unclassified', 'protected_b'];

const DEFAULT_CLASSIFICATIONS: TKnowledgeBaseDataClassification[] = ['unclassified'];

const normalizeClassifications = (
  value?: TKnowledgeBaseDataClassification[] | TKnowledgeBaseDataClassification | null,
): TKnowledgeBaseDataClassification[] => {
  if (Array.isArray(value) && value.length > 0) {
    return CLASSIFICATION_ORDER.filter((classification) => value.includes(classification));
  }
  if (value === 'protected_b') {
    return ['protected_b'];
  }
  return DEFAULT_CLASSIFICATIONS;
};

const toggleClassification = (
  current: TKnowledgeBaseDataClassification[],
  value: TKnowledgeBaseDataClassification,
  checked: boolean,
): TKnowledgeBaseDataClassification[] => {
  let next: TKnowledgeBaseDataClassification[];
  if (checked) {
    next = current.includes(value) ? current : [...current, value];
  } else {
    next = current.filter((entry) => entry !== value);
  }
  return CLASSIFICATION_ORDER.filter((classification) => next.includes(classification));
};

const getRowFieldId = (
  rowId: string,
  field: 'displayNameEn' | 'displayNameFr' | 'isVisible' | 'queryParamsJson',
) => `admin-kb-${rowId}-${field}`;

const getRowAccessFieldId = (rowId: string, value: TKnowledgeBaseDataClassification) =>
  `admin-kb-${rowId}-access-${value}`;

export default function AdminCenterKnowledgeBases() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const listQuery = useGetAdminKnowledgeBasesQuery();
  const createMutation = useAdminCreateKnowledgeBaseMutation();
  const updateMutation = useAdminUpdateKnowledgeBaseMutation();
  const deleteMutation = useAdminDeleteKnowledgeBaseMutation();
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [createDraft, setCreateDraft] = useState<RowDraft>({
    id: '',
    kbId: '',
    displayNameEn: '',
    displayNameFr: '',
    isVisible: true,
    dataClassification: DEFAULT_CLASSIFICATIONS,
    queryParamsJson: '',
  });
  const [savingKbId, setSavingKbId] = useState<string | null>(null);
  const [deletingKbId, setDeletingKbId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const notifyKnowledgeBaseUpdate = () =>
    window.dispatchEvent(new Event('knowledge-bases-updated'));

  const mappingById = useMemo(() => {
    const map = new Map<string, RowDraft>();
    (listQuery.data?.knowledgeBases ?? []).forEach((knowledgeBase) => {
      map.set(knowledgeBase.id, {
        id: knowledgeBase.id,
        kbId: knowledgeBase.kbId,
        displayNameEn: knowledgeBase.displayNameEn ?? '',
        displayNameFr: knowledgeBase.displayNameFr ?? '',
        isVisible: knowledgeBase.isVisible !== false,
        dataClassification: normalizeClassifications(knowledgeBase.dataClassification),
        queryParamsJson: knowledgeBase.queryParamsJson ?? '',
      });
    });
    return map;
  }, [listQuery.data]);

  const rowIds = useMemo(() => {
    return (listQuery.data?.knowledgeBases ?? [])
      .map((knowledgeBase) => knowledgeBase.id)
      .filter(Boolean);
  }, [listQuery.data]);

  useEffect(() => {
    if (!listQuery.data) {
      return;
    }
    const nextDrafts: Record<string, RowDraft> = {};
    rowIds.forEach((rowId) => {
      const mapping = mappingById.get(rowId);
      nextDrafts[rowId] = {
        id: rowId,
        kbId: mapping?.kbId ?? '',
        displayNameEn: mapping?.displayNameEn ?? '',
        displayNameFr: mapping?.displayNameFr ?? '',
        isVisible: mapping?.isVisible ?? true,
        dataClassification: mapping?.dataClassification ?? DEFAULT_CLASSIFICATIONS,
        queryParamsJson: mapping?.queryParamsJson ?? '',
      };
    });
    setDrafts(nextDrafts);
  }, [listQuery.data, rowIds, mappingById]);

  const handleDraftChange = (
    rowId: string,
    key: 'displayNameEn' | 'displayNameFr' | 'isVisible' | 'queryParamsJson',
    value: string | boolean,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [rowId]: {
        id: rowId,
        kbId: prev[rowId]?.kbId ?? mappingById.get(rowId)?.kbId ?? '',
        isVisible: prev[rowId]?.isVisible ?? true,
        dataClassification: prev[rowId]?.dataClassification ?? DEFAULT_CLASSIFICATIONS,
        queryParamsJson: prev[rowId]?.queryParamsJson ?? '',
        displayNameEn: prev[rowId]?.displayNameEn ?? '',
        displayNameFr: prev[rowId]?.displayNameFr ?? '',
        [key]: value,
      },
    }));
  };

  const handleDraftAccessChange = (
    rowId: string,
    value: TKnowledgeBaseDataClassification,
    checked: boolean,
  ) => {
    setDrafts((prev) => {
      const current = prev[rowId]?.dataClassification ?? DEFAULT_CLASSIFICATIONS;
      return {
        ...prev,
        [rowId]: {
          id: rowId,
          kbId: prev[rowId]?.kbId ?? mappingById.get(rowId)?.kbId ?? '',
          isVisible: prev[rowId]?.isVisible ?? true,
          queryParamsJson: prev[rowId]?.queryParamsJson ?? '',
          displayNameEn: prev[rowId]?.displayNameEn ?? '',
          displayNameFr: prev[rowId]?.displayNameFr ?? '',
          dataClassification: toggleClassification(current, value, checked),
        },
      };
    });
  };

  const handleCreateDraftChange = (
    key: 'kbId' | 'displayNameEn' | 'displayNameFr' | 'isVisible' | 'queryParamsJson',
    value: string | boolean,
  ) => {
    setCreateDraft((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleCreateAccessChange = (value: TKnowledgeBaseDataClassification, checked: boolean) => {
    setCreateDraft((prev) => ({
      ...prev,
      dataClassification: toggleClassification(prev.dataClassification, value, checked),
    }));
  };

  const createRow = async () => {
    const kbId = createDraft.kbId.trim();
    if (!kbId) {
      showToast({
        message: localize('com_ui_admin_kb_create_invalid'),
        severity: NotificationSeverity.ERROR,
      });
      return;
    }

    if (createDraft.dataClassification.length === 0) {
      showToast({
        message: localize('com_ui_admin_kb_access_required'),
        severity: NotificationSeverity.ERROR,
      });
      return;
    }

    setIsCreating(true);
    try {
      await createMutation.mutateAsync({
        kbId,
        displayNameEn: createDraft.displayNameEn,
        displayNameFr: createDraft.displayNameFr,
        isVisible: createDraft.isVisible,
        dataClassification: createDraft.dataClassification,
        queryParamsJson: createDraft.queryParamsJson,
      });
      setCreateDraft({
        id: '',
        kbId: '',
        displayNameEn: '',
        displayNameFr: '',
        isVisible: true,
        dataClassification: DEFAULT_CLASSIFICATIONS,
        queryParamsJson: '',
      });
      notifyKnowledgeBaseUpdate();
      showToast({
        message: localize('com_ui_admin_kb_created'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_kb_create_error'),
        severity: NotificationSeverity.ERROR,
      });
    } finally {
      setIsCreating(false);
    }
  };

  const saveRow = async (rowId: string) => {
    const draft = drafts[rowId] ?? {
      id: rowId,
      kbId: mappingById.get(rowId)?.kbId ?? '',
      displayNameEn: '',
      displayNameFr: '',
      isVisible: true,
      dataClassification: DEFAULT_CLASSIFICATIONS,
      queryParamsJson: '',
    };

    if (draft.dataClassification.length === 0) {
      showToast({
        message: localize('com_ui_admin_kb_access_required'),
        severity: NotificationSeverity.ERROR,
      });
      return;
    }

    setSavingKbId(rowId);
    try {
      await updateMutation.mutateAsync({
        id: rowId,
        displayNameEn: draft.displayNameEn,
        displayNameFr: draft.displayNameFr,
        isVisible: draft.isVisible,
        dataClassification: draft.dataClassification,
        queryParamsJson: draft.queryParamsJson,
      });
      notifyKnowledgeBaseUpdate();
      showToast({
        message: localize('com_ui_admin_kb_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_kb_save_error'),
        severity: NotificationSeverity.ERROR,
      });
    } finally {
      setSavingKbId(null);
    }
  };

  const deleteRow = async (rowId: string) => {
    if (!window.confirm(localize('com_ui_admin_kb_delete_confirm'))) {
      return;
    }

    setDeletingKbId(rowId);
    try {
      await deleteMutation.mutateAsync(rowId);
      notifyKnowledgeBaseUpdate();
      showToast({
        message: localize('com_ui_admin_kb_deleted'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_kb_delete_error'),
        severity: NotificationSeverity.ERROR,
      });
    } finally {
      setDeletingKbId(null);
    }
  };

  const renderAccessCheckboxes = ({
    dataClassification,
    unclassifiedId,
    protectedBId,
    unclassifiedAriaLabel,
    protectedBAriaLabel,
    onChange,
  }: {
    dataClassification: TKnowledgeBaseDataClassification[];
    unclassifiedId: string;
    protectedBId: string;
    unclassifiedAriaLabel: string;
    protectedBAriaLabel: string;
    onChange: (value: TKnowledgeBaseDataClassification, checked: boolean) => void;
  }) => (
    <fieldset className="min-w-0">
      <legend className="mb-1 block text-xs uppercase text-text-tertiary">
        {localize('com_ui_admin_kb_access_label')}
      </legend>
      <div className="flex flex-col gap-2">
        <Label
          htmlFor={unclassifiedId}
          className="flex items-center gap-2 text-xs text-text-secondary"
        >
          <input
            id={unclassifiedId}
            aria-label={unclassifiedAriaLabel}
            type="checkbox"
            checked={dataClassification.includes('unclassified')}
            onChange={(e) => onChange('unclassified', e.target.checked)}
          />
          {localize('com_ui_classification_unclassified')}
        </Label>
        <Label
          htmlFor={protectedBId}
          className="flex items-center gap-2 text-xs text-text-secondary"
        >
          <input
            id={protectedBId}
            aria-label={protectedBAriaLabel}
            type="checkbox"
            checked={dataClassification.includes('protected_b')}
            onChange={(e) => onChange('protected_b', e.target.checked)}
          />
          {localize('com_ui_classification_protected_b')}
        </Label>
      </div>
    </fieldset>
  );

  return (
    <div className="flex flex-col gap-4 text-sm text-text-primary">
      <div>
        <h2 className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_kb_title')}
        </h2>
        <p className="text-sm text-text-secondary">{localize('com_ui_admin_kb_desc')}</p>
      </div>

      <div className="rounded-xl border border-border-light bg-surface-primary-alt">
        <div className="border-b border-border-light px-4 py-3 text-sm text-text-secondary">
          {localize('com_ui_admin_kb_fallback_hint')}
        </div>

        <div className="grid gap-3 border-b border-border-light px-4 py-3 lg:grid-cols-[1.2fr,1fr,1fr,1fr,1fr,auto]">
          <div>
            <Label
              htmlFor={CREATE_FIELD_IDS.kbId}
              className="mb-1 block text-xs uppercase text-text-tertiary"
            >
              {localize('com_ui_admin_kb_index_name')}
            </Label>
            <Input
              id={CREATE_FIELD_IDS.kbId}
              value={createDraft.kbId}
              placeholder="required-kb-id"
              onChange={(e) => handleCreateDraftChange('kbId', e.target.value)}
            />
          </div>
          <div>
            <Label
              htmlFor={CREATE_FIELD_IDS.displayNameEn}
              className="mb-1 block text-xs uppercase text-text-tertiary"
            >
              {localize('com_ui_admin_kb_display_name_en')}
            </Label>
            <Input
              id={CREATE_FIELD_IDS.displayNameEn}
              value={createDraft.displayNameEn}
              placeholder={localize('com_ui_admin_optional_display_name')}
              onChange={(e) => handleCreateDraftChange('displayNameEn', e.target.value)}
            />
          </div>
          <div>
            <Label
              htmlFor={CREATE_FIELD_IDS.displayNameFr}
              className="mb-1 block text-xs uppercase text-text-tertiary"
            >
              {localize('com_ui_admin_kb_display_name_fr')}
            </Label>
            <Input
              id={CREATE_FIELD_IDS.displayNameFr}
              value={createDraft.displayNameFr}
              placeholder={localize('com_ui_admin_optional_display_name')}
              onChange={(e) => handleCreateDraftChange('displayNameFr', e.target.value)}
            />
          </div>
          <div className="flex items-end pb-2">
            <Label
              htmlFor={CREATE_FIELD_IDS.isVisible}
              className="flex items-center gap-2 text-xs uppercase text-text-tertiary"
            >
              <input
                id={CREATE_FIELD_IDS.isVisible}
                type="checkbox"
                checked={createDraft.isVisible}
                onChange={(e) => handleCreateDraftChange('isVisible', e.target.checked)}
              />
              {localize('com_ui_admin_kb_visible')}
            </Label>
          </div>
          {renderAccessCheckboxes({
            dataClassification: createDraft.dataClassification,
            unclassifiedId: CREATE_FIELD_IDS.accessUnclassified,
            protectedBId: CREATE_FIELD_IDS.accessProtectedB,
            unclassifiedAriaLabel: localize('com_ui_admin_kb_access_unclassified'),
            protectedBAriaLabel: localize('com_ui_admin_kb_access_protected_b'),
            onChange: handleCreateAccessChange,
          })}
          <div className="flex items-end justify-end">
            <Button variant="submit" disabled={isCreating} onClick={createRow}>
              {isCreating ? <Spinner className="h-4 w-4" /> : localize('com_ui_admin_kb_create')}
            </Button>
          </div>
          <div className="lg:col-span-6">
            <Label
              htmlFor={CREATE_FIELD_IDS.queryParamsJson}
              className="mb-1 block text-xs uppercase text-text-tertiary"
            >
              {localize('com_ui_admin_kb_params')}
            </Label>
            <textarea
              id={CREATE_FIELD_IDS.queryParamsJson}
              value={createDraft.queryParamsJson}
              placeholder={localize('com_ui_admin_json_placeholder')}
              className="min-h-[84px] w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary"
              onChange={(e) => handleCreateDraftChange('queryParamsJson', e.target.value)}
            />
          </div>
        </div>

        {listQuery.isLoading && (
          <div className="flex items-center gap-2 p-4 text-text-secondary">
            <Spinner className="h-4 w-4" />
            {localize('com_ui_loading')}
          </div>
        )}

        {listQuery.isError && (
          <div className="p-4 text-sm text-text-secondary">
            {localize('com_ui_admin_kb_load_error')}
          </div>
        )}

        {!listQuery.isLoading && !listQuery.isError && rowIds.length === 0 && (
          <div className="p-4 text-sm text-text-secondary">{localize('com_ui_admin_kb_empty')}</div>
        )}

        {!listQuery.isLoading && !listQuery.isError && rowIds.length > 0 && (
          <div className="divide-y divide-border-light">
            {rowIds.map((rowId) => {
              const draft = drafts[rowId];
              const kbId = draft?.kbId ?? mappingById.get(rowId)?.kbId ?? '';
              const dataClassification = draft?.dataClassification ?? DEFAULT_CLASSIFICATIONS;

              return (
                <div
                  key={rowId}
                  className="grid gap-3 px-4 py-3 lg:grid-cols-[1.2fr,1fr,1fr,1fr,1fr,auto] lg:items-start"
                >
                  <div className="min-w-0">
                    <div className="text-xs uppercase text-text-tertiary">
                      {localize('com_ui_admin_kb_index_name')}
                    </div>
                    <div className="truncate font-mono text-sm text-text-primary">{kbId}</div>
                  </div>
                  <div>
                    <Label
                      htmlFor={getRowFieldId(rowId, 'displayNameEn')}
                      className="mb-1 block text-xs uppercase text-text-tertiary"
                    >
                      {localize('com_ui_admin_kb_display_name_en')}
                    </Label>
                    <Input
                      id={getRowFieldId(rowId, 'displayNameEn')}
                      aria-label={localize('com_ui_admin_kb_display_name_en_for', { kbId })}
                      value={draft?.displayNameEn ?? ''}
                      placeholder={localize('com_ui_admin_optional_display_name')}
                      onChange={(e) => handleDraftChange(rowId, 'displayNameEn', e.target.value)}
                    />
                  </div>
                  <div>
                    <Label
                      htmlFor={getRowFieldId(rowId, 'displayNameFr')}
                      className="mb-1 block text-xs uppercase text-text-tertiary"
                    >
                      {localize('com_ui_admin_kb_display_name_fr')}
                    </Label>
                    <Input
                      id={getRowFieldId(rowId, 'displayNameFr')}
                      aria-label={localize('com_ui_admin_kb_display_name_fr_for', { kbId })}
                      value={draft?.displayNameFr ?? ''}
                      placeholder={localize('com_ui_admin_optional_display_name')}
                      onChange={(e) => handleDraftChange(rowId, 'displayNameFr', e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label
                      htmlFor={getRowFieldId(rowId, 'isVisible')}
                      className="flex items-center gap-2 text-xs uppercase text-text-tertiary"
                    >
                      <input
                        id={getRowFieldId(rowId, 'isVisible')}
                        aria-label={localize('com_ui_admin_kb_visible_for', { kbId })}
                        type="checkbox"
                        checked={draft?.isVisible ?? true}
                        onChange={(e) => handleDraftChange(rowId, 'isVisible', e.target.checked)}
                      />
                      {localize('com_ui_admin_kb_visible')}
                    </Label>
                    <div>
                      <Label
                        htmlFor={getRowFieldId(rowId, 'queryParamsJson')}
                        className="mb-1 block text-xs uppercase text-text-tertiary"
                      >
                        {localize('com_ui_admin_kb_params')}
                      </Label>
                      <textarea
                        id={getRowFieldId(rowId, 'queryParamsJson')}
                        aria-label={localize('com_ui_admin_kb_params_for', { kbId })}
                        value={draft?.queryParamsJson ?? ''}
                        placeholder={localize('com_ui_admin_json_placeholder')}
                        className="min-h-[84px] w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary"
                        onChange={(e) =>
                          handleDraftChange(rowId, 'queryParamsJson', e.target.value)
                        }
                      />
                    </div>
                  </div>
                  {renderAccessCheckboxes({
                    dataClassification,
                    unclassifiedId: getRowAccessFieldId(rowId, 'unclassified'),
                    protectedBId: getRowAccessFieldId(rowId, 'protected_b'),
                    unclassifiedAriaLabel: localize('com_ui_admin_kb_access_unclassified_for', {
                      kbId,
                    }),
                    protectedBAriaLabel: localize('com_ui_admin_kb_access_protected_b_for', {
                      kbId,
                    }),
                    onChange: (value, checked) => handleDraftAccessChange(rowId, value, checked),
                  })}
                  <div className="flex items-end justify-end gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        handleDraftChange(rowId, 'displayNameEn', '');
                        handleDraftChange(rowId, 'displayNameFr', '');
                        handleDraftChange(rowId, 'queryParamsJson', '');
                      }}
                    >
                      {localize('com_ui_clear')}
                    </Button>
                    <Button
                      variant="submit"
                      disabled={savingKbId === rowId}
                      onClick={() => saveRow(rowId)}
                    >
                      {savingKbId === rowId ? (
                        <Spinner className="h-4 w-4" />
                      ) : (
                        localize('com_ui_save')
                      )}
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={deletingKbId === rowId}
                      onClick={() => deleteRow(rowId)}
                    >
                      {deletingKbId === rowId ? (
                        <Spinner className="h-4 w-4" />
                      ) : (
                        localize('com_ui_delete')
                      )}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
