import { useMemo, useRef, useState, useEffect } from 'react';
import axios from 'axios';
import {
  Button,
  OGDialog,
  OGDialogTitle,
  OGDialogFooter,
  OGDialogHeader,
  OGDialogContent,
  OGDialogDescription,
  Spinner,
  useToastContext,
} from '@librechat/client';
import {
  GUARDRAILS_ENABLEMENT_CONFLICT,
  isGuardrailsEnablementDisabled,
  getGuardrailsEnablementChanges,
  guardrailsEnablementClassifications,
  normalizeGuardrailsEnabledByClassification,
} from 'librechat-data-provider';
import type {
  TGuardrailsEnablementChange,
  TAdminGuardrailsEnablementResponse,
  TGuardrailsEnabledByClassification,
  TGuardrailsEnablementClassification,
} from 'librechat-data-provider';
import {
  useGetAdminGuardrailsEnablementQuery,
  useAdminUpdateGuardrailsEnablementMutation,
} from '~/data-provider';
import { focusRingClassName } from '../email/utils';
import { useLocalize } from '~/hooks';

const classificationLabelKeys: Record<TGuardrailsEnablementClassification, string> = {
  unclassified: 'com_ui_classification_unclassified',
  protected_b: 'com_ui_classification_protected_b',
};

const defaultEnabled = normalizeGuardrailsEnabledByClassification(undefined);

/** Unsaved edits plus the server version they started from, so refetches never overwrite them. */
type EnablementEdit = {
  base: TAdminGuardrailsEnablementResponse;
  enabled: TGuardrailsEnabledByClassification;
};

/** What the admin confirmed: the switches and the server version they were compared against. */
type PendingSave = {
  enabled: TGuardrailsEnabledByClassification;
  expectedUpdatedAt: string | null;
  disabled: TGuardrailsEnablementChange[];
};

const hasEdits = (edit: EnablementEdit | null): edit is EnablementEdit =>
  edit != null && getGuardrailsEnablementChanges(edit.base.enabled, edit.enabled).length > 0;

/**
 * The edit over the latest saved switches: only a classification the admin changed is an unsaved
 * edit; an untouched one follows whatever is saved now, so a refetch after a conflict never
 * re-applies the value another administrator has since replaced.
 */
const rebaseDraft = (
  saved: TGuardrailsEnabledByClassification,
  edit: EnablementEdit,
): TGuardrailsEnabledByClassification => {
  const draft = { ...saved };
  for (const { classification, to } of getGuardrailsEnablementChanges(
    edit.base.enabled,
    edit.enabled,
  )) {
    draft[classification] = to;
  }
  return draft;
};

const isConflictError = (error: unknown) =>
  axios.isAxiosError<{ error_code?: string }>(error) &&
  error.response?.status === 409 &&
  error.response.data?.error_code === GUARDRAILS_ENABLEMENT_CONFLICT;

/**
 * Per-classification on/off switch for Nova-managed guardrail screening. It only controls Nova's
 * own screening: provider-native filters, classification/access rules and RAG controls are out of
 * scope. Saved thresholds and the jailbreak policy live in separate fields and are untouched, so
 * they apply again when screening is turned back on. Turning screening off asks for confirmation.
 */
export default function GuardrailsEnablementSection() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const enablementQuery = useGetAdminGuardrailsEnablementQuery();
  const updateMutation = useAdminUpdateGuardrailsEnablementMutation();
  const data = enablementQuery.data;
  const saved = data?.enabled;
  const [edit, setEdit] = useState<EnablementEdit | null>(null);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [saveResult, setSaveResult] = useState<'success' | 'error' | 'conflict' | null>(null);
  const firstCheckboxRef = useRef<HTMLInputElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [focusAfterSave, setFocusAfterSave] = useState<'save' | 'heading' | null>(null);

  // A refetch can show that the server already holds the draft; drop the edit and its notice.
  if (
    edit != null &&
    saved != null &&
    getGuardrailsEnablementChanges(saved, rebaseDraft(saved, edit)).length === 0
  ) {
    setEdit(null);
    setSaveResult(null);
  }

  const activeEdit = hasEdits(edit) ? edit : null;
  const draft = useMemo(
    () => (activeEdit && saved ? rebaseDraft(saved, activeEdit) : (saved ?? defaultEnabled)),
    [activeEdit, saved],
  );
  const changes = useMemo(
    () => (saved ? getGuardrailsEnablementChanges(saved, draft) : []),
    [saved, draft],
  );
  const isDirty = changes.length > 0;
  const isBusy = updateMutation.isLoading || enablementQuery.isFetching;
  const serverChanged =
    activeEdit != null && data != null && activeEdit.base.updatedAt !== data.updatedAt;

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

  const updateSwitch = (classification: TGuardrailsEnablementClassification, value: boolean) => {
    if (!data) {
      return;
    }
    setSaveResult(null);
    setEdit((current) => {
      const base = hasEdits(current) ? current : { base: data, enabled: data.enabled };
      return { base: base.base, enabled: { ...base.enabled, [classification]: value } };
    });
  };

  const submit = ({ enabled, expectedUpdatedAt }: PendingSave) => {
    setPendingSave(null);
    updateMutation.mutate(
      { enabled, expectedUpdatedAt },
      {
        onSuccess: () => {
          setEdit(null);
          setFocusAfterSave('heading');
          setSaveResult('success');
          showToast({
            status: 'success',
            message: localize('com_ui_admin_guardrails_enablement_saved'),
          });
        },
        onError: (error) => {
          // Keep the draft so the admin can re-apply it against the newer saved setting.
          const conflict = isConflictError(error);
          setSaveResult(conflict ? 'conflict' : 'error');
          setFocusAfterSave('save');
          showToast({
            status: 'error',
            message: localize(
              conflict
                ? 'com_ui_admin_guardrails_enablement_conflict'
                : 'com_ui_admin_guardrails_enablement_save_error',
            ),
          });
          if (conflict) {
            void enablementQuery.refetch();
          }
        },
      },
    );
  };

  const handleSave = () => {
    if (!data) {
      return;
    }
    const pending: PendingSave = {
      enabled: draft,
      expectedUpdatedAt: data.updatedAt,
      disabled: changes.filter(isGuardrailsEnablementDisabled),
    };
    if (pending.disabled.length > 0) {
      setPendingSave(pending);
      return;
    }
    submit(pending);
  };

  const handleDiscard = () => {
    setSaveResult(null);
    setEdit(null);
  };

  const handleLoadSaved = () => {
    handleDiscard();
    void enablementQuery.refetch();
    firstCheckboxRef.current?.focus();
  };

  const updatedByLabel =
    data?.updatedByName && data.updatedByEmail
      ? `${data.updatedByName} (${data.updatedByEmail})`
      : (data?.updatedByName ?? data?.updatedByEmail ?? data?.updatedBy);
  let statusMessage = '';
  if (saveResult === 'success') {
    statusMessage = localize('com_ui_admin_guardrails_enablement_saved');
  } else if (isDirty) {
    statusMessage = localize('com_ui_admin_guardrails_enablement_unsaved');
  }

  const header = (
    <div className="mb-4">
      <h3
        ref={headingRef}
        id="guardrails-enablement-title"
        tabIndex={-1}
        className={`text-sm font-semibold text-text-primary ${focusRingClassName}`}
      >
        {localize('com_ui_admin_guardrails_enablement_title')}
      </h3>
      <p id="guardrails-enablement-desc" className="mt-0.5 text-sm text-text-secondary">
        {localize('com_ui_admin_guardrails_enablement_desc')}
      </p>
      <p id="guardrails-enablement-scope" className="mt-1 text-sm text-text-secondary">
        {localize('com_ui_admin_guardrails_enablement_scope_notice')}
      </p>
      <p className="mt-1 text-sm text-text-secondary">
        {localize('com_ui_admin_guardrails_enablement_cache_notice')}
      </p>
    </div>
  );

  if (enablementQuery.isError) {
    return (
      <section
        aria-labelledby="guardrails-enablement-title"
        className="rounded-xl border border-border-light p-4"
      >
        {header}
        <p role="alert" className="mb-3 text-sm text-text-primary">
          {localize('com_ui_admin_guardrails_enablement_load_error')}
        </p>
        <Button
          onClick={() => enablementQuery.refetch()}
          disabled={enablementQuery.isFetching}
          className={focusRingClassName}
        >
          {localize('com_ui_retry')}
        </Button>
      </section>
    );
  }

  if (!saved) {
    return (
      <section
        aria-labelledby="guardrails-enablement-title"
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

  return (
    <section
      aria-labelledby="guardrails-enablement-title"
      className="bg-surface-secondary/40 rounded-xl border border-border-light p-4"
    >
      {header}

      <div className="grid gap-4 xl:grid-cols-2">
        {guardrailsEnablementClassifications.map((classification, index) => {
          const classificationLabel = localize(classificationLabelKeys[classification]);
          const inputId = `guardrails-enablement-${classification}`;
          const stateId = `${inputId}-state`;
          const isOn = draft[classification];
          return (
            // Native checkbox: Space toggles it and its checked state is announced; the visible
            // state text spells out On/Off so the status never relies on the box alone.
            <fieldset
              key={classification}
              aria-describedby="guardrails-enablement-desc guardrails-enablement-scope"
              className="rounded-lg border border-border-light bg-surface-primary px-4 pb-3 pt-2"
            >
              <legend className="px-1 text-sm font-semibold text-text-primary">
                {localize('com_ui_admin_guardrails_enablement_group_label', {
                  classification: classificationLabel,
                })}
              </legend>
              <div className="mt-1">
                {/* The wrapping label makes the box and its name one pointer target of at least
                    44 by 44 CSS pixels (WCAG 2.5.5). */}
                <label
                  htmlFor={inputId}
                  className="flex min-h-11 min-w-11 cursor-pointer items-center gap-3 text-sm font-medium text-text-primary"
                >
                  <input
                    ref={index === 0 ? firstCheckboxRef : undefined}
                    id={inputId}
                    type="checkbox"
                    checked={isOn}
                    onChange={(event) => updateSwitch(classification, event.target.checked)}
                    disabled={updateMutation.isLoading}
                    aria-describedby={stateId}
                    className={`size-5 shrink-0 ${focusRingClassName}`}
                  />
                  {localize('com_ui_admin_guardrails_enablement_toggle', {
                    classification: classificationLabel,
                  })}
                </label>
                <div>
                  <p id={stateId} className="text-sm text-text-primary">
                    {localize(
                      isOn
                        ? 'com_ui_admin_guardrails_enablement_state_on'
                        : 'com_ui_admin_guardrails_enablement_state_off',
                    )}
                  </p>
                </div>
              </div>
            </fieldset>
          );
        })}
      </div>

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
          {localize('com_ui_admin_guardrails_enablement_discard')}
        </Button>
        <p role="status" className="text-sm text-text-secondary">
          {statusMessage}
        </p>
      </div>

      {saveResult === 'error' ? (
        <p role="alert" className="mt-2 text-sm text-text-primary">
          {localize('com_ui_admin_guardrails_enablement_save_error')}
        </p>
      ) : null}

      {activeEdit && (saveResult === 'conflict' || serverChanged) ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border-medium p-3">
          <p role="alert" className="text-sm text-text-primary">
            {localize(
              saveResult === 'conflict'
                ? 'com_ui_admin_guardrails_enablement_conflict'
                : 'com_ui_admin_guardrails_enablement_server_changed',
            )}
          </p>
          <Button
            variant="outline"
            onClick={handleLoadSaved}
            disabled={isBusy}
            className={focusRingClassName}
          >
            {localize('com_ui_admin_guardrails_enablement_load_saved')}
          </Button>
        </div>
      ) : null}

      {(data?.updatedAt ?? updatedByLabel) ? (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
          {data?.updatedAt ? (
            <div>
              {localize('com_ui_admin_retention_updated', {
                date: new Date(data.updatedAt).toLocaleString(),
              })}
            </div>
          ) : null}
          {updatedByLabel ? (
            <div>
              {localize('com_ui_admin_guardrails_enablement_updated_by', { user: updatedByLabel })}
            </div>
          ) : null}
        </div>
      ) : null}

      <OGDialog
        open={pendingSave != null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingSave(null);
          }
        }}
      >
        {/* Cancel and Escape close it; the shared close button's name is English-only. */}
        <OGDialogContent
          className="max-w-md"
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            // No Radix trigger to return to: back to Save, or the heading while Save is disabled.
            event.preventDefault();
            const save = saveButtonRef.current;
            (save && !save.disabled ? save : headingRef.current)?.focus();
          }}
        >
          <OGDialogHeader>
            <OGDialogTitle>
              {localize('com_ui_admin_guardrails_enablement_confirm_title')}
            </OGDialogTitle>
            <OGDialogDescription>
              {localize('com_ui_admin_guardrails_enablement_confirm_desc')}
            </OGDialogDescription>
          </OGDialogHeader>
          <ul className="list-disc space-y-1 py-2 pl-5 text-sm text-text-primary">
            {pendingSave?.disabled.map(({ classification }) => (
              <li key={classification}>
                {localize('com_ui_admin_guardrails_enablement_confirm_change', {
                  classification: localize(classificationLabelKeys[classification]),
                })}
              </li>
            ))}
          </ul>
          <OGDialogFooter className="gap-2 sm:space-x-0">
            <Button
              variant="outline"
              onClick={() => setPendingSave(null)}
              className={focusRingClassName}
            >
              {localize('com_ui_cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => pendingSave && submit(pendingSave)}
              disabled={updateMutation.isLoading}
              className={focusRingClassName}
            >
              {localize('com_ui_admin_guardrails_enablement_confirm_save')}
            </Button>
          </OGDialogFooter>
        </OGDialogContent>
      </OGDialog>
    </section>
  );
}
