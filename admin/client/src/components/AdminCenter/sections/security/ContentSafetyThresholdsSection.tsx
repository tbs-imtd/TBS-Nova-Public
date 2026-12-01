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
  contentSafetyStrength,
  contentSafetyTextCutoff,
  contentSafetyImageCutoff,
  CONTENT_SAFETY_MAX_STRENGTH,
  contentSafetyClassifications,
  contentSafetyLevelForStrength,
  isContentSafetyThresholdLoosened,
  getContentSafetyThresholdChanges,
  normalizeContentSafetyThresholds,
  CONTENT_SAFETY_THRESHOLDS_CONFLICT,
} from 'librechat-data-provider';
import type {
  TContentSafetyCategory,
  TContentSafetyThresholds,
  TContentSafetySeverityLevel,
  TContentSafetyClassification,
  TContentSafetyThresholdChange,
  TAdminContentSafetyThresholdsResponse,
} from 'librechat-data-provider';
import {
  useGetAdminContentSafetyThresholdsQuery,
  useAdminUpdateContentSafetyThresholdsMutation,
} from '~/data-provider';
import { focusRingClassName } from '../email/utils';
import { useLocalize } from '~/hooks';

const categoryLabelKeys: Record<TContentSafetyCategory, string> = {
  hate: 'com_ui_admin_content_safety_category_hate',
  sexual: 'com_ui_admin_content_safety_category_sexual',
  violence: 'com_ui_admin_content_safety_category_violence',
  selfHarm: 'com_ui_admin_content_safety_category_self_harm',
};

const classificationLabelKeys: Record<TContentSafetyClassification, string> = {
  unclassified: 'com_ui_classification_unclassified',
  protected_b: 'com_ui_classification_protected_b',
};

/**
 * Rows follow Azure AI Content Safety Studio. Per-category enable/disable checkboxes from that
 * design are intentionally omitted: screening cannot be turned off at any strength.
 */
const categoryDisplayOrder: readonly TContentSafetyCategory[] = [
  'violence',
  'selfHarm',
  'sexual',
  'hate',
];

const defaultThresholds = normalizeContentSafetyThresholds(undefined);

/** Unsaved edits plus the server version they started from, so refetches never overwrite them. */
type ThresholdsEdit = {
  base: TAdminContentSafetyThresholdsResponse;
  thresholds: TContentSafetyThresholds;
};

/** What the admin confirmed: the values and the server version the comparison was made against. */
type PendingSave = {
  thresholds: TContentSafetyThresholds;
  expectedUpdatedAt: string | null;
  loosened: TContentSafetyThresholdChange[];
};

const hasEdits = (edit: ThresholdsEdit | null): edit is ThresholdsEdit =>
  edit != null &&
  getContentSafetyThresholdChanges(edit.base.thresholds, edit.thresholds).length > 0;

const isConflictError = (error: unknown) =>
  axios.isAxiosError<{ error_code?: string }>(error) &&
  error.response?.status === 409 &&
  error.response.data?.error_code === CONTENT_SAFETY_THRESHOLDS_CONFLICT;

export default function ContentSafetyThresholdsSection() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const thresholdsQuery = useGetAdminContentSafetyThresholdsQuery();
  const updateMutation = useAdminUpdateContentSafetyThresholdsMutation();
  const data = thresholdsQuery.data;
  const saved = data?.thresholds;
  const [edit, setEdit] = useState<ThresholdsEdit | null>(null);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [saveResult, setSaveResult] = useState<'success' | 'error' | 'conflict' | null>(null);
  const firstSliderRef = useRef<HTMLInputElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [focusAfterSave, setFocusAfterSave] = useState<'save' | 'heading' | null>(null);

  // A refetch (for example after a 409) can show that the server already holds the draft's values.
  // Nothing is left to save or reconcile, so drop the edit and its conflict or error notice during
  // render, before a stale alert is committed and announced.
  if (
    edit != null &&
    saved != null &&
    getContentSafetyThresholdChanges(saved, edit.thresholds).length === 0
  ) {
    setEdit(null);
    setSaveResult(null);
  }

  // Without real edits the sliders follow the server, so a refetch shows fresh values; with
  // edits the draft is kept even when the server version changes underneath it.
  const activeEdit = hasEdits(edit) ? edit : null;
  const draft = activeEdit?.thresholds ?? saved ?? defaultThresholds;
  const changes = useMemo(
    () => (saved ? getContentSafetyThresholdChanges(saved, draft) : []),
    [saved, draft],
  );
  const isDirty = changes.length > 0;
  const isBusy = updateMutation.isLoading || thresholdsQuery.isFetching;
  const serverChanged =
    activeEdit != null && data != null && activeEdit.base.updatedAt !== data.updatedAt;

  // Save is disabled while saving and refetching, which drops keyboard focus. Once settled, move
  // focus from the page body, Save or the heading to Save (to retry) or the heading (saved).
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

  /** Starts or continues an edit; a fresh edit is based on the current server version. */
  const editDraft = (next: (current: TContentSafetyThresholds) => TContentSafetyThresholds) => {
    if (!data) {
      return;
    }
    setSaveResult(null);
    setEdit((current) =>
      hasEdits(current)
        ? { base: current.base, thresholds: next(current.thresholds) }
        : { base: data, thresholds: next(data.thresholds) },
    );
  };

  const updateCell = (
    classification: TContentSafetyClassification,
    category: TContentSafetyCategory,
    level: TContentSafetySeverityLevel,
  ) =>
    editDraft((current) => ({
      ...current,
      [classification]: { ...current[classification], [category]: level },
    }));

  const submit = ({ thresholds, expectedUpdatedAt }: PendingSave) => {
    setPendingSave(null);
    updateMutation.mutate(
      { thresholds, expectedUpdatedAt },
      {
        onSuccess: () => {
          setEdit(null);
          setFocusAfterSave('heading');
          setSaveResult('success');
          showToast({
            status: 'success',
            message: localize('com_ui_admin_content_safety_saved'),
          });
        },
        onError: (error) => {
          // Keep the draft so the admin can re-apply it against the newer saved values.
          const conflict = isConflictError(error);
          setSaveResult(conflict ? 'conflict' : 'error');
          setFocusAfterSave('save');
          showToast({
            status: 'error',
            message: localize(
              conflict
                ? 'com_ui_admin_content_safety_conflict'
                : 'com_ui_admin_content_safety_save_error',
            ),
          });
          if (conflict) {
            void thresholdsQuery.refetch();
          }
        },
      },
    );
  };

  const handleSave = () => {
    if (!data) {
      return;
    }
    // Compared with the server values shown now; the version makes a newer save fail with 409.
    const pending: PendingSave = {
      thresholds: draft,
      expectedUpdatedAt: data.updatedAt,
      loosened: changes.filter(isContentSafetyThresholdLoosened),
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
    void thresholdsQuery.refetch();
    // The notice holding this button disappears, so move focus to the reloaded values.
    firstSliderRef.current?.focus();
  };

  const handleRestoreDefaults = () => editDraft(() => defaultThresholds);

  const updatedByLabel =
    data?.updatedByName && data.updatedByEmail
      ? `${data.updatedByName} (${data.updatedByEmail})`
      : (data?.updatedByName ?? data?.updatedByEmail ?? data?.updatedBy);
  let statusMessage = '';
  if (saveResult === 'success') {
    statusMessage = localize('com_ui_admin_content_safety_saved');
  } else if (isDirty) {
    statusMessage = localize('com_ui_admin_content_safety_unsaved');
  }

  const header = (
    <div className="mb-4">
      <h3
        ref={headingRef}
        id="content-safety-thresholds-title"
        tabIndex={-1}
        className={`text-sm font-semibold text-text-primary ${focusRingClassName}`}
      >
        {localize('com_ui_admin_content_safety_title')}
      </h3>
      <p id="content-safety-thresholds-desc" className="mt-0.5 text-sm text-text-secondary">
        {localize('com_ui_admin_content_safety_desc')}
      </p>
      {/* Nova reads the thresholds, uncached, when each request starts. */}
      <p className="mt-1 text-sm text-text-secondary">
        {localize('com_ui_admin_content_safety_cache_notice')}
      </p>
    </div>
  );

  if (thresholdsQuery.isError) {
    return (
      <section
        aria-labelledby="content-safety-thresholds-title"
        className="rounded-xl border border-border-light p-4"
      >
        {header}
        <p role="alert" className="mb-3 text-sm text-text-primary">
          {localize('com_ui_admin_content_safety_load_error')}
        </p>
        <Button
          onClick={() => thresholdsQuery.refetch()}
          disabled={thresholdsQuery.isFetching}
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
        aria-labelledby="content-safety-thresholds-title"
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
      aria-labelledby="content-safety-thresholds-title"
      className="bg-surface-secondary/40 rounded-xl border border-border-light p-4"
    >
      {header}

      {/* Stacked groups rather than tabs, so both classifications stay visible and comparable;
          they sit side by side only when the panel is wide enough. */}
      <div
        role="group"
        aria-labelledby="content-safety-thresholds-caption"
        aria-describedby="content-safety-thresholds-desc"
      >
        <p id="content-safety-thresholds-caption" className="sr-only">
          {localize('com_ui_admin_content_safety_caption')}
        </p>
        <div className="grid gap-4 xl:grid-cols-2">
          {contentSafetyClassifications.map((classification, groupIndex) => {
            const classificationLabel = localize(classificationLabelKeys[classification]);
            const headingId = `content-safety-${classification}-heading`;
            return (
              <div
                key={classification}
                role="group"
                aria-labelledby={headingId}
                className="rounded-lg border border-border-light bg-surface-primary px-4 pb-1 pt-3"
              >
                <h4 id={headingId} className="text-sm font-semibold text-text-primary">
                  {classificationLabel}
                </h4>
                <ul className="divide-y divide-border-light">
                  {categoryDisplayOrder.map((category, rowIndex) => {
                    const level = draft[classification][category];
                    const savedLevel = saved[classification][category];
                    const strength = contentSafetyStrength(level);
                    const strengthLabel = localize('com_ui_admin_content_safety_strength', {
                      strength,
                    });
                    const inputId = `content-safety-${classification}-${category}`;
                    const effectId = `${inputId}-effect`;
                    const savedId = `${inputId}-saved`;
                    const isChanged = level !== savedLevel;
                    return (
                      <li
                        key={category}
                        className="grid gap-x-4 py-3 sm:grid-cols-[8rem,minmax(0,1fr)] sm:items-center"
                      >
                        <label htmlFor={inputId} className="text-sm font-medium text-text-primary">
                          {localize(categoryLabelKeys[category])}
                        </label>
                        <div className="min-w-0">
                          {/* Shown so the level never depends on the thumb position or colour;
                              the slider's value text already announces it. */}
                          <p aria-hidden="true" className="text-sm font-semibold text-text-primary">
                            {strengthLabel}
                          </p>
                          <input
                            ref={groupIndex === 0 && rowIndex === 0 ? firstSliderRef : undefined}
                            id={inputId}
                            type="range"
                            min={1}
                            max={CONTENT_SAFETY_MAX_STRENGTH}
                            step={1}
                            value={strength}
                            data-strength={strength}
                            onChange={(event) =>
                              updateCell(
                                classification,
                                category,
                                contentSafetyLevelForStrength(Number(event.target.value)) ?? level,
                              )
                            }
                            disabled={updateMutation.isLoading}
                            aria-label={localize('com_ui_admin_content_safety_select_label', {
                              category: localize(categoryLabelKeys[category]),
                              classification: classificationLabel,
                            })}
                            aria-valuetext={strengthLabel}
                            aria-describedby={isChanged ? `${effectId} ${savedId}` : effectId}
                            className="content-safety-range"
                          />
                          {/* Pinned end labels give the direction; hidden from assistive technology
                              because the value text and effect already state it numerically. */}
                          <div
                            aria-hidden="true"
                            className="flex justify-between gap-4 text-xs text-text-secondary"
                          >
                            <span>{localize('com_ui_admin_content_safety_blocks_less')}</span>
                            <span className="text-end">
                              {localize('com_ui_admin_content_safety_blocks_more')}
                            </span>
                          </div>
                          <p id={effectId} className="text-xs text-text-secondary">
                            {localize('com_ui_admin_content_safety_effect', {
                              text: contentSafetyTextCutoff(level),
                              image: contentSafetyImageCutoff(level),
                            })}
                          </p>
                          {isChanged ? (
                            <p id={savedId} className="text-xs text-text-secondary">
                              {localize('com_ui_admin_content_safety_saved_value', {
                                strength: contentSafetyStrength(savedLevel),
                              })}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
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
          {localize('com_ui_admin_content_safety_discard')}
        </Button>
        <Button
          variant="outline"
          onClick={handleRestoreDefaults}
          disabled={isBusy}
          className={focusRingClassName}
        >
          {localize('com_ui_admin_content_safety_restore_defaults')}
        </Button>
        <p role="status" className="text-sm text-text-secondary">
          {statusMessage}
        </p>
      </div>

      {saveResult === 'error' ? (
        <p role="alert" className="mt-2 text-sm text-text-primary">
          {localize('com_ui_admin_content_safety_save_error')}
        </p>
      ) : null}

      {activeEdit && (saveResult === 'conflict' || serverChanged) ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border-medium p-3">
          <p role="alert" className="text-sm text-text-primary">
            {localize(
              saveResult === 'conflict'
                ? 'com_ui_admin_content_safety_conflict'
                : 'com_ui_admin_content_safety_server_changed',
            )}
          </p>
          <Button
            variant="outline"
            onClick={handleLoadSaved}
            disabled={isBusy}
            className={focusRingClassName}
          >
            {localize('com_ui_admin_content_safety_load_saved')}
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
              {localize('com_ui_admin_content_safety_updated_by', { user: updatedByLabel })}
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
            // There is no Radix trigger to return to. Cancel returns to Save; once confirmed,
            // Save is disabled while saving, so focus moves to the card heading instead.
            event.preventDefault();
            const save = saveButtonRef.current;
            (save && !save.disabled ? save : headingRef.current)?.focus();
          }}
        >
          <OGDialogHeader>
            <OGDialogTitle>{localize('com_ui_admin_content_safety_confirm_title')}</OGDialogTitle>
            <OGDialogDescription>
              {localize('com_ui_admin_content_safety_confirm_desc')}
            </OGDialogDescription>
          </OGDialogHeader>
          <ul className="list-disc space-y-1 py-2 pl-5 text-sm text-text-primary">
            {pendingSave?.loosened.map(({ classification, category, from, to }) => (
              <li key={`${classification}.${category}`}>
                {localize('com_ui_admin_content_safety_confirm_change', {
                  category: localize(categoryLabelKeys[category]),
                  classification: localize(classificationLabelKeys[classification]),
                  from: contentSafetyStrength(from),
                  to: contentSafetyStrength(to),
                  text: contentSafetyTextCutoff(to),
                  image: contentSafetyImageCutoff(to),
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
              {localize('com_ui_admin_content_safety_confirm_save')}
            </Button>
          </OGDialogFooter>
        </OGDialogContent>
      </OGDialog>
    </section>
  );
}
