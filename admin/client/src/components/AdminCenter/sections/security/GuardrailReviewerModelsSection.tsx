import { useMemo, useRef, useState, useEffect } from 'react';
import axios from 'axios';
import { useRecoilValue } from 'recoil';
import { Button, Spinner, useToastContext } from '@librechat/client';
import {
  NOVA_MODEL_CATALOGUE_UNAVAILABLE,
  GUARDRAIL_REVIEWER_MODELS_CONFLICT,
  GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE,
  getGuardrailReviewerModelChanges,
  guardrailReviewerModelClassifications,
} from 'librechat-data-provider';
import type {
  TGuardrailReviewerModels,
  TGuardrailReviewerModelOption,
  TAdminGuardrailReviewerModelsResponse,
  TGuardrailReviewerModelClassification,
  TAdminGuardrailReviewerCatalogueUnavailableError,
} from 'librechat-data-provider';
import {
  useGetAdminGuardrailReviewerModelsQuery,
  useAdminUpdateGuardrailReviewerModelsMutation,
} from '~/data-provider';
import { focusRingClassName } from '../email/utils';
import { useLocalize } from '~/hooks';
import store from '~/store';

const classificationLabelKeys: Record<TGuardrailReviewerModelClassification, string> = {
  unclassified: 'com_ui_classification_unclassified',
  protected_b: 'com_ui_classification_protected_b',
};

/** The native select needs a string; the empty value is the explicit None choice. */
const NONE_VALUE = '';

/** Unsaved edits plus the server version they started from, so refetches never overwrite them. */
type ReviewerModelsEdit = {
  base: TAdminGuardrailReviewerModelsResponse;
  models: TGuardrailReviewerModels;
};

type SaveError = 'error' | 'conflict' | 'not_eligible' | 'catalogue';
type SaveResult = 'success' | SaveError | null;

const hasEdits = (edit: ReviewerModelsEdit | null): edit is ReviewerModelsEdit =>
  edit != null && getGuardrailReviewerModelChanges(edit.base.models, edit.models).length > 0;

/**
 * The edit over the latest saved choices: only a classification the admin changed is an unsaved
 * edit; an untouched one follows whatever is saved now, so a refetch after a conflict never
 * re-applies the choice another administrator has since replaced.
 */
const rebaseDraft = (
  saved: TGuardrailReviewerModels,
  edit: ReviewerModelsEdit,
): TGuardrailReviewerModels => {
  const draft = { ...saved };
  for (const { classification, to } of getGuardrailReviewerModelChanges(
    edit.base.models,
    edit.models,
  )) {
    draft[classification] = to;
  }
  return draft;
};

const getSaveError = (error: unknown): SaveError => {
  if (!axios.isAxiosError<{ error_code?: string }>(error)) {
    return 'error';
  }
  const code = error.response?.data?.error_code;
  if (error.response?.status === 409 && code === GUARDRAIL_REVIEWER_MODELS_CONFLICT) {
    return 'conflict';
  }
  if (error.response?.status === 400 && code === GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE) {
    return 'not_eligible';
  }
  // Nova's own status is relayed (401, 403, 429, 5xx...); the code identifies the outage.
  if (code === NOVA_MODEL_CATALOGUE_UNAVAILABLE) {
    return 'catalogue';
  }
  return 'error';
};

type CatalogueOutage = 'denied' | 'rate_limited' | 'unavailable';

const catalogueOutageKeys: Record<CatalogueOutage, string> = {
  denied: 'com_ui_admin_guardrail_reviewer_catalogue_denied',
  rate_limited: 'com_ui_admin_guardrail_reviewer_catalogue_rate_limited',
  unavailable: 'com_ui_admin_guardrail_reviewer_catalogue_unavailable',
};

const NO_REVIEWER_OPTIONS: TAdminGuardrailReviewerModelsResponse['options'] = {
  unclassified: [],
  protected_b: [],
};

/**
 * A failed read of Nova's eligibility still carries the locally saved choices, so the section stays
 * usable (None can be saved) and says why: access refused, rate limited, or otherwise unavailable.
 */
const getCatalogueOutage = (
  error: unknown,
): { kind: CatalogueOutage; data: TAdminGuardrailReviewerModelsResponse } | null => {
  if (!axios.isAxiosError<TAdminGuardrailReviewerCatalogueUnavailableError>(error)) {
    return null;
  }
  const body = error.response?.data;
  if (body?.error_code !== NOVA_MODEL_CATALOGUE_UNAVAILABLE || body.saved == null) {
    return null;
  }
  const status = error.response?.status;
  let kind: CatalogueOutage = 'unavailable';
  if (status === 401 || status === 403) {
    kind = 'denied';
  } else if (status === 429) {
    kind = 'rate_limited';
  }
  return {
    kind,
    data: { ...body.saved, options: NO_REVIEWER_OPTIONS, catalogueAvailable: false },
  };
};

const saveErrorKeys: Record<SaveError, string> = {
  error: 'com_ui_admin_guardrail_reviewer_save_error',
  conflict: 'com_ui_admin_guardrail_reviewer_conflict',
  not_eligible: 'com_ui_admin_guardrail_reviewer_not_eligible_error',
  catalogue: 'com_ui_admin_guardrail_reviewer_catalogue_error',
};

/**
 * One optional reviewer model per classification for guardrail blocks. Options come only from the
 * server, which relays the models Nova itself accepts as a reviewer for that classification; there
 * is no cross-classification fallback. None keeps every block. A saved choice that is no longer
 * eligible stays visible as a marked option with a warning so it can be cleared, and the server
 * rejects saving it again.
 */
export default function GuardrailReviewerModelsSection() {
  const localize = useLocalize();
  const language = useRecoilValue(store.lang) ?? '';
  const isFrench = language.toLowerCase().startsWith('fr');
  const { showToast } = useToastContext();
  const reviewerQuery = useGetAdminGuardrailReviewerModelsQuery();
  const updateMutation = useAdminUpdateGuardrailReviewerModelsMutation();
  const catalogueOutage = useMemo(
    () => (reviewerQuery.isError ? getCatalogueOutage(reviewerQuery.error) : null),
    [reviewerQuery.isError, reviewerQuery.error],
  );
  // The outage response holds the newest saved version, even over earlier cached data.
  const data = catalogueOutage?.data ?? reviewerQuery.data;
  const saved = data?.models;
  const [edit, setEdit] = useState<ReviewerModelsEdit | null>(null);
  const [saveResult, setSaveResult] = useState<SaveResult>(null);
  const [staleBlocked, setStaleBlocked] = useState(false);
  const selectRefs = useRef<
    Partial<Record<TGuardrailReviewerModelClassification, HTMLSelectElement>>
  >({});
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [focusAfterSave, setFocusAfterSave] = useState<'save' | 'heading' | null>(null);

  // A refetch can show that the server already holds the draft; drop the edit and its notice.
  if (
    edit != null &&
    saved != null &&
    getGuardrailReviewerModelChanges(saved, rebaseDraft(saved, edit)).length === 0
  ) {
    setEdit(null);
    setSaveResult(null);
  }

  const activeEdit = hasEdits(edit) ? edit : null;
  const draft = useMemo(
    () => (activeEdit && saved ? rebaseDraft(saved, activeEdit) : saved),
    [activeEdit, saved],
  );
  const isDirty = activeEdit != null;
  const isBusy = updateMutation.isLoading || reviewerQuery.isFetching;
  const serverChanged =
    activeEdit != null && data != null && activeEdit.base.updatedAt !== data.updatedAt;
  const catalogueAvailable = data?.catalogueAvailable === true;

  const optionsById = useMemo(() => {
    const byClassification = {} as Record<
      TGuardrailReviewerModelClassification,
      Map<string, TGuardrailReviewerModelOption>
    >;
    for (const classification of guardrailReviewerModelClassifications) {
      byClassification[classification] = new Map(
        (data?.options[classification] ?? []).map((option) => [option.id, option]),
      );
    }
    return byClassification;
  }, [data]);

  /** Only a known, now-ineligible choice is stale; with no catalogue, eligibility is unknown. */
  const isStale = (classification: TGuardrailReviewerModelClassification) => {
    const modelId = draft?.[classification];
    return catalogueAvailable && modelId != null && !optionsById[classification].has(modelId);
  };
  const staleClassifications = guardrailReviewerModelClassifications.filter(isStale);

  const getOptionLabel = (option: TGuardrailReviewerModelOption) =>
    isFrench && option.labelFr ? option.labelFr : option.label;

  const getModelName = (classification: TGuardrailReviewerModelClassification, modelId: string) => {
    const option = optionsById[classification].get(modelId);
    return option ? getOptionLabel(option) : modelId;
  };

  // Save is disabled while saving and refetching, which drops keyboard focus; restore it.
  useEffect(() => {
    if (!focusAfterSave || isBusy) {
      return;
    }
    const active = document.activeElement;
    if (
      active == null ||
      active === document.body ||
      active === saveButtonRef.current ||
      active === headingRef.current
    ) {
      const save = saveButtonRef.current;
      (focusAfterSave === 'save' && save && !save.disabled ? save : headingRef.current)?.focus();
    }
    setFocusAfterSave(null);
  }, [focusAfterSave, isBusy]);

  const updateChoice = (classification: TGuardrailReviewerModelClassification, value: string) => {
    if (!data) {
      return;
    }
    setSaveResult(null);
    setStaleBlocked(false);
    setEdit((current) => {
      const base = hasEdits(current) ? current : { base: data, models: data.models };
      return {
        base: base.base,
        models: { ...base.models, [classification]: value === NONE_VALUE ? null : value },
      };
    });
  };

  const handleSave = () => {
    if (!data || !draft) {
      return;
    }
    // The server rejects a no-longer-eligible choice; say so here and move focus to the first.
    if (staleClassifications.length > 0) {
      setStaleBlocked(true);
      selectRefs.current[staleClassifications[0]]?.focus();
      return;
    }
    updateMutation.mutate(
      { models: draft, expectedUpdatedAt: data.updatedAt },
      {
        onSuccess: () => {
          setEdit(null);
          setFocusAfterSave('heading');
          setSaveResult('success');
          showToast({
            status: 'success',
            message: localize('com_ui_admin_guardrail_reviewer_saved'),
          });
        },
        onError: (error) => {
          // Keep the draft so the admin can correct it or re-apply it against the newer setting.
          const result = getSaveError(error);
          setSaveResult(result);
          setFocusAfterSave('save');
          showToast({ status: 'error', message: localize(saveErrorKeys[result]) });
          if (result !== 'error') {
            void reviewerQuery.refetch();
          }
        },
      },
    );
  };

  const handleDiscard = () => {
    setSaveResult(null);
    setStaleBlocked(false);
    setEdit(null);
  };

  const handleLoadSaved = () => {
    handleDiscard();
    void reviewerQuery.refetch();
    selectRefs.current.unclassified?.focus();
  };

  const updatedByLabel =
    data?.updatedByName && data.updatedByEmail
      ? `${data.updatedByName} (${data.updatedByEmail})`
      : (data?.updatedByName ?? data?.updatedByEmail ?? data?.updatedBy);
  let statusMessage = '';
  if (saveResult === 'success') {
    statusMessage = localize('com_ui_admin_guardrail_reviewer_saved');
  } else if (isDirty) {
    statusMessage = localize('com_ui_admin_guardrail_reviewer_unsaved');
  }
  const saveErrorKey =
    saveResult != null && saveResult !== 'success' && saveResult !== 'conflict'
      ? saveErrorKeys[saveResult]
      : undefined;

  const header = (
    <div className="mb-4">
      <h3
        ref={headingRef}
        id="guardrail-reviewer-title"
        tabIndex={-1}
        className={`text-sm font-semibold text-text-primary ${focusRingClassName}`}
      >
        {localize('com_ui_admin_guardrail_reviewer_title')}
      </h3>
      <p id="guardrail-reviewer-desc" className="mt-0.5 text-sm text-text-secondary">
        {localize('com_ui_admin_guardrail_reviewer_desc')}
      </p>
      <p id="guardrail-reviewer-scope" className="mt-1 text-sm text-text-secondary">
        {localize('com_ui_admin_guardrail_reviewer_scope_notice')}
      </p>
      <p className="mt-1 text-sm text-text-secondary">
        {localize('com_ui_admin_guardrail_reviewer_cache_notice')}
      </p>
    </div>
  );

  if (reviewerQuery.isError && catalogueOutage == null) {
    return (
      <section
        aria-labelledby="guardrail-reviewer-title"
        className="rounded-xl border border-border-light p-4"
      >
        {header}
        <p role="alert" className="mb-3 text-sm text-text-primary">
          {localize('com_ui_admin_guardrail_reviewer_load_error')}
        </p>
        <Button
          onClick={() => reviewerQuery.refetch()}
          disabled={reviewerQuery.isFetching}
          className={focusRingClassName}
        >
          {localize('com_ui_retry')}
        </Button>
      </section>
    );
  }

  if (!data || !draft) {
    return (
      <section
        aria-labelledby="guardrail-reviewer-title"
        className="bg-surface-secondary/40 rounded-xl border border-border-light p-4"
      >
        {header}
        <div className="flex items-center gap-2 text-sm text-text-secondary" role="status">
          <Spinner className="h-4 w-4 motion-reduce:hidden" />
          <span>{localize('com_ui_loading')}</span>
        </div>
      </section>
    );
  }

  const noneLabel = localize('com_ui_admin_guardrail_reviewer_none');

  return (
    <section
      aria-labelledby="guardrail-reviewer-title"
      className="bg-surface-secondary/40 rounded-xl border border-border-light p-4"
    >
      {header}

      {!catalogueAvailable ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-border-medium p-3">
          <p role="alert" className="text-sm text-text-primary">
            {localize(catalogueOutageKeys[catalogueOutage?.kind ?? 'unavailable'])}
          </p>
          <Button
            variant="outline"
            onClick={() => reviewerQuery.refetch()}
            disabled={isBusy}
            className={focusRingClassName}
          >
            {localize('com_ui_retry')}
          </Button>
        </div>
      ) : null}

      {/* One group for both pickers; each native select keeps its own visible label. */}
      <fieldset
        aria-describedby="guardrail-reviewer-desc guardrail-reviewer-scope"
        className="rounded-lg border border-border-light bg-surface-primary px-4 pb-4 pt-2"
      >
        <legend className="px-1 text-sm font-semibold text-text-primary">
          {localize('com_ui_admin_guardrail_reviewer_fieldset_label')}
        </legend>
        <div className="mt-1 grid gap-4 xl:grid-cols-2">
          {guardrailReviewerModelClassifications.map((classification) => {
            const classificationLabel = localize(classificationLabelKeys[classification]);
            const selectId = `guardrail-reviewer-${classification}`;
            const savedId = `${selectId}-saved`;
            const noticeId = `${selectId}-notice`;
            const options = data.options[classification];
            const value = draft[classification];
            const savedValue = saved?.[classification] ?? null;
            const stale = isStale(classification);
            // Eligibility of a choice outside the list is unknown without the catalogue.
            const unverified =
              !catalogueAvailable && value != null && !optionsById[classification].has(value);
            const noEligible = catalogueAvailable && options.length === 0;
            const describedBy = [savedId, stale || noEligible ? noticeId : null]
              .filter(Boolean)
              .join(' ');
            let extraOptionLabel: string | null = null;
            if (stale) {
              extraOptionLabel = localize('com_ui_admin_guardrail_reviewer_stale_option', {
                model: value ?? '',
              });
            } else if (unverified) {
              extraOptionLabel = localize('com_ui_admin_guardrail_reviewer_unverified_option', {
                model: value ?? '',
              });
            }
            return (
              <div key={classification}>
                <label htmlFor={selectId} className="block text-sm font-medium text-text-primary">
                  {localize('com_ui_admin_guardrail_reviewer_select_label', {
                    classification: classificationLabel,
                  })}
                </label>
                <select
                  ref={(element) => {
                    if (element) {
                      selectRefs.current[classification] = element;
                    }
                  }}
                  id={selectId}
                  value={value ?? NONE_VALUE}
                  onChange={(event) => updateChoice(classification, event.target.value)}
                  disabled={updateMutation.isLoading}
                  aria-describedby={describedBy}
                  aria-invalid={stale || undefined}
                  className={`mt-1 min-h-11 w-full rounded-md border border-border-medium bg-surface-primary px-3 text-sm text-text-primary ${focusRingClassName}`}
                >
                  <option value={NONE_VALUE}>{noneLabel}</option>
                  {options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {getOptionLabel(option)}
                    </option>
                  ))}
                  {extraOptionLabel != null && value != null ? (
                    <option value={value}>{extraOptionLabel}</option>
                  ) : null}
                </select>
                <p id={savedId} className="mt-1 text-sm text-text-secondary">
                  {localize('com_ui_admin_guardrail_reviewer_saved_value', {
                    model:
                      savedValue == null ? noneLabel : getModelName(classification, savedValue),
                  })}
                </p>
                {stale ? (
                  // Text, not colour alone, carries the warning; it is announced with the select.
                  <p
                    id={noticeId}
                    className="mt-1 rounded-md border border-border-heavy px-2 py-1 text-sm font-medium text-text-primary"
                  >
                    {localize('com_ui_admin_guardrail_reviewer_stale_warning', {
                      model: value ?? '',
                      classification: classificationLabel,
                    })}
                  </p>
                ) : null}
                {!stale && noEligible ? (
                  <p id={noticeId} className="mt-1 text-sm text-text-primary">
                    {localize('com_ui_admin_guardrail_reviewer_no_eligible', {
                      classification: classificationLabel,
                    })}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          ref={saveButtonRef}
          variant="submit"
          onClick={handleSave}
          disabled={isBusy || !isDirty}
          aria-busy={updateMutation.isLoading || undefined}
          className={`gap-2 ${focusRingClassName}`}
        >
          {/* The spinner is decorative (aria-hidden) and hidden under reduced motion; the visible
              label stays so the button keeps its accessible name while saving. */}
          {updateMutation.isLoading ? <Spinner className="h-4 w-4 motion-reduce:hidden" /> : null}
          {localize('com_ui_save')}
        </Button>
        <Button
          variant="outline"
          onClick={handleDiscard}
          disabled={isBusy || !isDirty}
          className={focusRingClassName}
        >
          {localize('com_ui_admin_guardrail_reviewer_discard')}
        </Button>
        <p role="status" className="text-sm text-text-secondary">
          {statusMessage}
        </p>
      </div>

      {staleBlocked && staleClassifications.length > 0 ? (
        <p role="alert" className="mt-2 text-sm text-text-primary">
          {localize('com_ui_admin_guardrail_reviewer_stale_blocked')}
        </p>
      ) : null}

      {saveErrorKey ? (
        <p role="alert" className="mt-2 text-sm text-text-primary">
          {localize(saveErrorKey)}
        </p>
      ) : null}

      {activeEdit && (saveResult === 'conflict' || serverChanged) ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border-medium p-3">
          <p role="alert" className="text-sm text-text-primary">
            {localize(
              saveResult === 'conflict'
                ? 'com_ui_admin_guardrail_reviewer_conflict'
                : 'com_ui_admin_guardrail_reviewer_server_changed',
            )}
          </p>
          <Button
            variant="outline"
            onClick={handleLoadSaved}
            disabled={isBusy}
            className={focusRingClassName}
          >
            {localize('com_ui_admin_guardrail_reviewer_load_saved')}
          </Button>
        </div>
      ) : null}

      {(data.updatedAt ?? updatedByLabel) ? (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
          {data.updatedAt ? (
            <div>
              {localize('com_ui_admin_retention_updated', {
                date: new Date(data.updatedAt).toLocaleString(),
              })}
            </div>
          ) : null}
          {updatedByLabel ? (
            <div>
              {localize('com_ui_admin_guardrail_reviewer_updated_by', { user: updatedByLabel })}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
