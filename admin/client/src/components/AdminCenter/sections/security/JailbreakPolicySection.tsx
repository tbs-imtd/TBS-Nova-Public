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
  jailbreakPolicyLevels,
  normalizeJailbreakPolicy,
  isJailbreakPolicyLoosened,
  getJailbreakPolicyChanges,
  JAILBREAK_POLICY_CONFLICT,
  jailbreakPolicyClassifications,
} from 'librechat-data-provider';
import type {
  TJailbreakPolicy,
  TJailbreakPolicyLevel,
  TJailbreakPolicyChange,
  TAdminJailbreakPolicyResponse,
  TJailbreakPolicyClassification,
} from 'librechat-data-provider';
import {
  useGetAdminJailbreakPolicyQuery,
  useAdminUpdateJailbreakPolicyMutation,
} from '~/data-provider';
import { focusRingClassName } from '../email/utils';
import { useLocalize } from '~/hooks';

const classificationLabelKeys: Record<TJailbreakPolicyClassification, string> = {
  unclassified: 'com_ui_classification_unclassified',
  protected_b: 'com_ui_classification_protected_b',
};

const levelLabelKeys: Record<TJailbreakPolicyLevel, string> = {
  standard: 'com_ui_admin_jailbreak_level_standard',
  strict: 'com_ui_admin_jailbreak_level_strict',
};

const levelEffectKeys: Record<TJailbreakPolicyLevel, string> = {
  standard: 'com_ui_admin_jailbreak_effect_standard',
  strict: 'com_ui_admin_jailbreak_effect_strict',
};

const defaultPolicy = normalizeJailbreakPolicy(undefined);

/** Unsaved edits plus the server version they started from, so refetches never overwrite them. */
type PolicyEdit = {
  base: TAdminJailbreakPolicyResponse;
  policy: TJailbreakPolicy;
};

/** What the admin confirmed: the levels and the server version they were compared against. */
type PendingSave = {
  policy: TJailbreakPolicy;
  expectedUpdatedAt: string | null;
  loosened: TJailbreakPolicyChange[];
};

const hasEdits = (edit: PolicyEdit | null): edit is PolicyEdit =>
  edit != null && getJailbreakPolicyChanges(edit.base.policy, edit.policy).length > 0;

const isConflictError = (error: unknown) =>
  axios.isAxiosError<{ error_code?: string }>(error) &&
  error.response?.status === 409 &&
  error.response.data?.error_code === JAILBREAK_POLICY_CONFLICT;

/**
 * Prompt Shields reports only whether an attack was detected, so there is no severity to tune:
 * the setting chooses where a detection blocks. Standard is Nova's current enforcement and the
 * weakest choice; there is no option that blocks less. Leaving Strict asks for confirmation.
 */
export default function JailbreakPolicySection() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const policyQuery = useGetAdminJailbreakPolicyQuery();
  const updateMutation = useAdminUpdateJailbreakPolicyMutation();
  const data = policyQuery.data;
  const saved = data?.policy;
  const [edit, setEdit] = useState<PolicyEdit | null>(null);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [saveResult, setSaveResult] = useState<'success' | 'error' | 'conflict' | null>(null);
  const firstRadioRef = useRef<HTMLInputElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [focusAfterSave, setFocusAfterSave] = useState<'save' | 'heading' | null>(null);

  // A refetch can show that the server already holds the draft; drop the edit and its notice.
  if (edit != null && saved != null && getJailbreakPolicyChanges(saved, edit.policy).length === 0) {
    setEdit(null);
    setSaveResult(null);
  }

  const activeEdit = hasEdits(edit) ? edit : null;
  const draft = activeEdit?.policy ?? saved ?? defaultPolicy;
  const changes = useMemo(
    () => (saved ? getJailbreakPolicyChanges(saved, draft) : []),
    [saved, draft],
  );
  const isDirty = changes.length > 0;
  const isBusy = updateMutation.isLoading || policyQuery.isFetching;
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

  const updateLevel = (
    classification: TJailbreakPolicyClassification,
    level: TJailbreakPolicyLevel,
  ) => {
    if (!data) {
      return;
    }
    setSaveResult(null);
    setEdit((current) => {
      const base = hasEdits(current) ? current : { base: data, policy: data.policy };
      return { base: base.base, policy: { ...base.policy, [classification]: level } };
    });
  };

  const submit = ({ policy, expectedUpdatedAt }: PendingSave) => {
    setPendingSave(null);
    updateMutation.mutate(
      { policy, expectedUpdatedAt },
      {
        onSuccess: () => {
          setEdit(null);
          setFocusAfterSave('heading');
          setSaveResult('success');
          showToast({ status: 'success', message: localize('com_ui_admin_jailbreak_saved') });
        },
        onError: (error) => {
          // Keep the draft so the admin can re-apply it against the newer saved policy.
          const conflict = isConflictError(error);
          setSaveResult(conflict ? 'conflict' : 'error');
          setFocusAfterSave('save');
          showToast({
            status: 'error',
            message: localize(
              conflict ? 'com_ui_admin_jailbreak_conflict' : 'com_ui_admin_jailbreak_save_error',
            ),
          });
          if (conflict) {
            void policyQuery.refetch();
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
      policy: draft,
      expectedUpdatedAt: data.updatedAt,
      loosened: changes.filter(isJailbreakPolicyLoosened),
    };
    if (pending.loosened.length > 0) {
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
    void policyQuery.refetch();
    firstRadioRef.current?.focus();
  };

  const updatedByLabel =
    data?.updatedByName && data.updatedByEmail
      ? `${data.updatedByName} (${data.updatedByEmail})`
      : (data?.updatedByName ?? data?.updatedByEmail ?? data?.updatedBy);
  let statusMessage = '';
  if (saveResult === 'success') {
    statusMessage = localize('com_ui_admin_jailbreak_saved');
  } else if (isDirty) {
    statusMessage = localize('com_ui_admin_jailbreak_unsaved');
  }

  const header = (
    <div className="mb-4">
      <h3
        ref={headingRef}
        id="jailbreak-policy-title"
        tabIndex={-1}
        className={`text-sm font-semibold text-text-primary ${focusRingClassName}`}
      >
        {localize('com_ui_admin_jailbreak_title')}
      </h3>
      <p id="jailbreak-policy-desc" className="mt-0.5 text-sm text-text-secondary">
        {localize('com_ui_admin_jailbreak_desc')}
      </p>
      <p id="jailbreak-policy-scope" className="mt-1 text-sm text-text-secondary">
        {localize('com_ui_admin_jailbreak_scope_notice')}
      </p>
      <p className="mt-1 text-sm text-text-secondary">
        {localize('com_ui_admin_jailbreak_cache_notice')}
      </p>
    </div>
  );

  if (policyQuery.isError) {
    return (
      <section
        aria-labelledby="jailbreak-policy-title"
        className="rounded-xl border border-border-light p-4"
      >
        {header}
        <p role="alert" className="mb-3 text-sm text-text-primary">
          {localize('com_ui_admin_jailbreak_load_error')}
        </p>
        <Button
          onClick={() => policyQuery.refetch()}
          disabled={policyQuery.isFetching}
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
        aria-labelledby="jailbreak-policy-title"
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
      aria-labelledby="jailbreak-policy-title"
      className="bg-surface-secondary/40 rounded-xl border border-border-light p-4"
    >
      {header}

      <div className="grid gap-4 xl:grid-cols-2">
        {jailbreakPolicyClassifications.map((classification, groupIndex) => (
          // Native radio groups: arrow keys move between levels and the legend names the group.
          <fieldset
            key={classification}
            aria-describedby="jailbreak-policy-desc jailbreak-policy-scope"
            className="rounded-lg border border-border-light bg-surface-primary px-4 pb-3 pt-2"
          >
            <legend className="px-1 text-sm font-semibold text-text-primary">
              {localize('com_ui_admin_jailbreak_group_label', {
                classification: localize(classificationLabelKeys[classification]),
              })}
            </legend>
            <div className="mt-1 space-y-3">
              {jailbreakPolicyLevels.map((level, levelIndex) => {
                const inputId = `jailbreak-policy-${classification}-${level}`;
                const effectId = `${inputId}-effect`;
                return (
                  <div key={level} className="flex items-start gap-2">
                    <input
                      ref={groupIndex === 0 && levelIndex === 0 ? firstRadioRef : undefined}
                      id={inputId}
                      type="radio"
                      name={`jailbreak-policy-${classification}`}
                      value={level}
                      checked={draft[classification] === level}
                      onChange={() => updateLevel(classification, level)}
                      disabled={updateMutation.isLoading}
                      aria-describedby={effectId}
                      className={`mt-1 h-4 w-4 ${focusRingClassName}`}
                    />
                    <div>
                      <label htmlFor={inputId} className="text-sm font-medium text-text-primary">
                        {localize(levelLabelKeys[level])}
                      </label>
                      <p id={effectId} className="text-xs text-text-secondary">
                        {localize(levelEffectKeys[level])}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          ref={saveButtonRef}
          variant="submit"
          onClick={handleSave}
          disabled={isBusy || !isDirty}
          className={focusRingClassName}
        >
          {updateMutation.isLoading ? (
            <Spinner className="h-4 w-4 motion-reduce:hidden" />
          ) : (
            localize('com_ui_save')
          )}
        </Button>
        <Button
          variant="outline"
          onClick={handleDiscard}
          disabled={isBusy || !isDirty}
          className={focusRingClassName}
        >
          {localize('com_ui_admin_jailbreak_discard')}
        </Button>
        <p role="status" className="text-sm text-text-secondary">
          {statusMessage}
        </p>
      </div>

      {saveResult === 'error' ? (
        <p role="alert" className="mt-2 text-sm text-text-primary">
          {localize('com_ui_admin_jailbreak_save_error')}
        </p>
      ) : null}

      {activeEdit && (saveResult === 'conflict' || serverChanged) ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border-medium p-3">
          <p role="alert" className="text-sm text-text-primary">
            {localize(
              saveResult === 'conflict'
                ? 'com_ui_admin_jailbreak_conflict'
                : 'com_ui_admin_jailbreak_server_changed',
            )}
          </p>
          <Button
            variant="outline"
            onClick={handleLoadSaved}
            disabled={isBusy}
            className={focusRingClassName}
          >
            {localize('com_ui_admin_jailbreak_load_saved')}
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
            <div>{localize('com_ui_admin_jailbreak_updated_by', { user: updatedByLabel })}</div>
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
            <OGDialogTitle>{localize('com_ui_admin_jailbreak_confirm_title')}</OGDialogTitle>
            <OGDialogDescription>
              {localize('com_ui_admin_jailbreak_confirm_desc')}
            </OGDialogDescription>
          </OGDialogHeader>
          <ul className="list-disc space-y-1 py-2 pl-5 text-sm text-text-primary">
            {pendingSave?.loosened.map(({ classification, from, to }) => (
              <li key={classification}>
                {localize('com_ui_admin_jailbreak_confirm_change', {
                  classification: localize(classificationLabelKeys[classification]),
                  from: localize(levelLabelKeys[from]),
                  to: localize(levelLabelKeys[to]),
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
              {localize('com_ui_admin_jailbreak_confirm_save')}
            </Button>
          </OGDialogFooter>
        </OGDialogContent>
      </OGDialog>
    </section>
  );
}
