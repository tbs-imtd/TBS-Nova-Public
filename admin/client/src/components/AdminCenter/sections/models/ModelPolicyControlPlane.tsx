import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useRecoilValue } from 'recoil';
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  History,
  LayoutList,
  Library,
  RefreshCw,
  Workflow,
} from 'lucide-react';
import {
  Button,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToastContext,
} from '@librechat/client';
import type {
  ModelAssignment,
  ModelAssignmentKey,
  ModelPolicyValidationResult,
} from 'librechat-data-provider';
import {
  useAdminDiscardModelPolicyDraftMutation,
  useAdminPublishModelPolicyMutation,
  useAdminRollbackModelPolicyMutation,
  useAdminSaveModelPolicyDraftMutation,
  useAdminValidateModelPolicyMutation,
  useGetAdminModelPolicyCatalogueQuery,
  useGetAdminModelPolicyHistoryQuery,
  useGetAdminModelPolicyStateQuery,
} from '~/data-provider';
import { NotificationSeverity } from '~/common';
import { useLocalize } from '~/hooks';
import store from '~/store';
import ModelPolicyAssignments from './ModelPolicyAssignments';
import ModelMetadataSettings from './ModelMetadataSettings';
import ModelPolicyCatalogue from './ModelPolicyCatalogue';
import ModelPolicyHistory from './ModelPolicyHistory';
import ModelPolicyPricing from './ModelPolicyPricing';
import { validationIssueLabel } from './modelPolicyLabels';
import {
  createDraftSaveRequest,
  createEditableModelPolicyDraft,
  createValidationRequest,
  updateAssignment,
  updatePricing,
} from './modelPolicyDraft';
import type { EditableModelPolicyDraft, ModelPricingDraft } from './modelPolicyDraft';

const tabClassName =
  'rounded-t-md border-b-2 border-transparent px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary data-[state=active]:border-gc-navy data-[state=active]:bg-transparent data-[state=active]:text-text-primary data-[state=active]:shadow-none';

export default function ModelPolicyControlPlane() {
  const localize = useLocalize();
  const language = useRecoilValue(store.lang);
  const isFrench = language.toLowerCase().startsWith('fr');
  const { showToast } = useToastContext();
  const catalogueQuery = useGetAdminModelPolicyCatalogueQuery();
  const stateQuery = useGetAdminModelPolicyStateQuery();
  const historyQuery = useGetAdminModelPolicyHistoryQuery();
  const validateMutation = useAdminValidateModelPolicyMutation();
  const saveMutation = useAdminSaveModelPolicyDraftMutation();
  const discardMutation = useAdminDiscardModelPolicyDraftMutation();
  const publishMutation = useAdminPublishModelPolicyMutation();
  const rollbackMutation = useAdminRollbackModelPolicyMutation();
  const [draft, setDraft] = useState<EditableModelPolicyDraft | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [validation, setValidation] = useState<ModelPolicyValidationResult | null>(null);
  const [validatedDraftIdentity, setValidatedDraftIdentity] = useState<string | null>(null);
  const [incompleteModelIds, setIncompleteModelIds] = useState<string[]>([]);
  const validationGenerationRef = useRef(0);

  const catalogueResponse = catalogueQuery.data;
  const state = stateQuery.data;

  useEffect(() => {
    if (catalogueResponse == null || state == null || isDirty) {
      return;
    }
    setDraft(createEditableModelPolicyDraft(catalogueResponse.catalogue, state));
    validationGenerationRef.current += 1;
    setValidation(null);
    setValidatedDraftIdentity(null);
  }, [catalogueResponse, isDirty, state]);

  const markChanged = (nextDraft: EditableModelPolicyDraft) => {
    setDraft(nextDraft);
    setIsDirty(true);
    validationGenerationRef.current += 1;
    setValidation(null);
    setValidatedDraftIdentity(null);
    setIncompleteModelIds([]);
  };

  const handleAssignmentChange = (
    assignmentKey: ModelAssignmentKey,
    assignment: ModelAssignment,
  ) => {
    if (draft == null) {
      return;
    }
    markChanged(updateAssignment(draft, assignmentKey, assignment));
  };

  const handlePricingChange = (modelId: string, update: Partial<ModelPricingDraft>) => {
    if (draft == null) {
      return;
    }
    markChanged(updatePricing(draft, modelId, update));
  };

  const handleValidate = async () => {
    if (draft == null || catalogueResponse == null) {
      return;
    }
    if (draft.catalogueVersion !== catalogueResponse.catalogue.catalogueVersion) {
      return;
    }
    const request = createValidationRequest(draft);
    setIncompleteModelIds(request.incompleteModelIds);
    if (request.incompleteModelIds.length > 0) {
      setValidation(null);
      return;
    }
    const requestGeneration = validationGenerationRef.current + 1;
    validationGenerationRef.current = requestGeneration;
    const serverDraft = stateQuery.data?.draft;
    const serverDraftIdentity =
      serverDraft == null
        ? null
        : `${serverDraft.version}:${serverDraft.updatedAt}:${serverDraft.catalogueVersion}`;
    const requestDraftIdentity =
      draft.expectedVersion != null && draft.expectedUpdatedAt != null
        ? `${draft.expectedVersion}:${draft.expectedUpdatedAt}:${draft.catalogueVersion}`
        : null;
    const validatedServerDraftIdentity =
      !isDirty && requestDraftIdentity === serverDraftIdentity ? requestDraftIdentity : null;
    try {
      const result = await validateMutation.mutateAsync(request.payload);
      if (validationGenerationRef.current !== requestGeneration) {
        return;
      }
      setValidation(result.validation);
      setValidatedDraftIdentity(result.validation.valid ? validatedServerDraftIdentity : null);
    } catch {
      if (validationGenerationRef.current !== requestGeneration) {
        return;
      }
      showToast({
        message: localize('com_ui_admin_model_policy_validation_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleSave = async () => {
    if (draft == null || catalogueResponse == null) {
      return;
    }
    if (draft.changeSummary.trim() === '') {
      showToast({
        message: localize('com_ui_admin_model_policy_summary_required'),
        severity: NotificationSeverity.WARNING,
      });
      return;
    }
    if (draft.catalogueVersion !== catalogueResponse.catalogue.catalogueVersion) {
      return;
    }
    const request = createDraftSaveRequest(draft);
    setIncompleteModelIds(request.incompleteModelIds);
    if (request.incompleteModelIds.length > 0) {
      return;
    }
    validationGenerationRef.current += 1;
    try {
      const result = await saveMutation.mutateAsync(request.payload);
      setDraft(
        createEditableModelPolicyDraft(catalogueResponse.catalogue, {
          draft: result.policy,
          published: state?.published ?? null,
        }),
      );
      setIsDirty(false);
      setValidation(null);
      setValidatedDraftIdentity(null);
      showToast({
        message: localize('com_ui_admin_model_policy_draft_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_model_policy_save_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handlePublish = async () => {
    const serverDraft = stateQuery.data?.draft;
    const serverDraftIdentity =
      serverDraft == null
        ? null
        : `${serverDraft.version}:${serverDraft.updatedAt}:${serverDraft.catalogueVersion}`;
    if (
      serverDraft == null ||
      catalogueResponse == null ||
      serverDraft.catalogueVersion !== catalogueResponse.catalogue.catalogueVersion ||
      isDirty ||
      validation?.valid !== true ||
      validatedDraftIdentity !== serverDraftIdentity
    ) {
      return;
    }
    try {
      await publishMutation.mutateAsync({
        expectedVersion: serverDraft.version,
        expectedUpdatedAt: serverDraft.updatedAt,
      });
      setValidation(null);
      setValidatedDraftIdentity(null);
      setIsDirty(false);
      showToast({
        message: localize('com_ui_admin_model_policy_published_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (error) {
      const messageKey =
        axios.isAxiosError<{ error_code?: string }>(error) &&
        error.response?.data.error_code === 'MODEL_POLICY_ATOMIC_WRITE_UNAVAILABLE'
          ? 'com_ui_admin_model_policy_atomic_write_unavailable'
          : 'com_ui_admin_model_policy_publish_error';
      showToast({
        message: localize(messageKey),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleDiscardLocalChanges = () => {
    if (catalogueResponse == null || state == null) {
      return;
    }
    setDraft(createEditableModelPolicyDraft(catalogueResponse.catalogue, state));
    setIsDirty(false);
    validationGenerationRef.current += 1;
    setValidation(null);
    setValidatedDraftIdentity(null);
    setIncompleteModelIds([]);
  };

  const handleRebaseCatalogue = () => {
    if (draft == null || catalogueResponse == null) {
      return;
    }
    markChanged({
      ...draft,
      catalogueVersion: catalogueResponse.catalogue.catalogueVersion,
    });
  };

  const handleDiscardServerDraft = async () => {
    const serverDraft = stateQuery.data?.draft;
    if (serverDraft == null || isDirty) {
      return;
    }
    if (!window.confirm(localize('com_ui_admin_model_policy_discard_draft_confirm'))) {
      return;
    }
    validationGenerationRef.current += 1;
    try {
      await discardMutation.mutateAsync({
        expectedVersion: serverDraft.version,
        expectedUpdatedAt: serverDraft.updatedAt,
      });
      setValidation(null);
      setValidatedDraftIdentity(null);
      showToast({
        message: localize('com_ui_admin_model_policy_discard_draft_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_model_policy_discard_draft_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleRollback = async (targetVersion: number, changeSummary: string) => {
    const publishedVersion = stateQuery.data?.published?.version;
    if (publishedVersion == null) {
      return false;
    }
    try {
      await rollbackMutation.mutateAsync({
        targetVersion,
        expectedPublishedVersion: publishedVersion,
        changeSummary,
      });
      showToast({
        message: localize('com_ui_admin_model_policy_rollback_success'),
        severity: NotificationSeverity.SUCCESS,
      });
      return true;
    } catch {
      showToast({
        message: localize('com_ui_admin_model_policy_rollback_error'),
        severity: NotificationSeverity.ERROR,
      });
      return false;
    }
  };

  const refresh = () => {
    catalogueQuery.refetch();
    stateQuery.refetch();
    historyQuery.refetch();
  };

  const statusLabel = useMemo(() => {
    if (state?.draft != null) {
      return localize('com_ui_admin_model_policy_draft_version', { version: state.draft.version });
    }
    if (state?.published != null) {
      return localize('com_ui_admin_model_policy_published_version', {
        version: state.published.version,
      });
    }
    return localize('com_ui_admin_model_policy_not_published');
  }, [localize, state]);

  const isLoading = catalogueQuery.isLoading || stateQuery.isLoading || draft == null;
  const hasError = catalogueQuery.isError || stateQuery.isError;
  const catalogueChanged =
    draft?.catalogueVersion !== catalogueResponse?.catalogue.catalogueVersion;
  const serverDraftIdentity =
    state?.draft == null
      ? null
      : `${state.draft.version}:${state.draft.updatedAt}:${state.draft.catalogueVersion}`;
  const canPublish =
    !isDirty &&
    !catalogueChanged &&
    validation?.valid === true &&
    validatedDraftIdentity != null &&
    validatedDraftIdentity === serverDraftIdentity;

  if (isLoading && !hasError) {
    return (
      <div className="flex min-h-64 items-center justify-center" role="status">
        <Spinner className="size-8" />
        <span className="sr-only">{localize('com_ui_admin_model_policy_loading')}</span>
      </div>
    );
  }

  if (hasError || catalogueResponse == null || state == null || draft == null) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 dark:border-red-900 dark:bg-red-950/30">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 size-5 text-red-600" aria-hidden="true" />
          <div>
            <h2 className="font-semibold text-red-900 dark:text-red-100">
              {localize('com_ui_admin_model_policy_load_error')}
            </h2>
            <Button type="button" variant="outline" className="mt-4" onClick={refresh}>
              <RefreshCw className="mr-2 size-4" aria-hidden="true" />
              {localize('com_ui_admin_model_policy_retry')}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  let historyContent = (
    <ModelPolicyHistory
      policies={historyQuery.data?.policies ?? []}
      publishedVersion={state.published?.version}
      canRollback={state.draft == null}
      isRollingBack={rollbackMutation.isLoading}
      onRollback={handleRollback}
    />
  );
  if (historyQuery.isLoading) {
    historyContent = (
      <div className="flex min-h-32 items-center justify-center" role="status">
        <Spinner className="size-6" />
      </div>
    );
  } else if (historyQuery.isError) {
    historyContent = (
      <p className="text-sm text-red-600" role="alert">
        {localize('com_ui_admin_model_policy_history_error')}
      </p>
    );
  }

  const renderDiscardButton = () => {
    if (isDirty) {
      return (
        <Button type="button" variant="outline" onClick={handleDiscardLocalChanges}>
          {localize('com_ui_admin_model_policy_discard_changes')}
        </Button>
      );
    }
    if (state.draft != null) {
      return (
        <Button
          type="button"
          variant="outline"
          disabled={discardMutation.isLoading}
          onClick={handleDiscardServerDraft}
        >
          {localize('com_ui_admin_model_policy_discard_draft')}
        </Button>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 border-b border-border-light pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold text-text-primary">
              {localize('com_ui_admin_model_policy_title')}
            </h2>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                catalogueResponse.deploymentStatus.state === 'ready'
                  ? 'bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-200'
                  : 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
              }`}
            >
              {catalogueResponse.deploymentStatus.state === 'ready'
                ? localize('com_ui_admin_model_policy_deployment_ready')
                : localize('com_ui_admin_model_policy_deployment_degraded')}
            </span>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">
            {localize('com_ui_admin_model_policy_desc')}
          </p>
          <p className="mt-2 text-xs font-medium text-text-tertiary">
            {statusLabel}
            {isDirty ? ` · ${localize('com_ui_admin_model_policy_unsaved')}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={refresh}
            aria-label={localize('com_ui_admin_model_policy_refresh')}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={validateMutation.isLoading || catalogueChanged}
            onClick={handleValidate}
          >
            {localize('com_ui_admin_model_policy_validate')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!isDirty || saveMutation.isLoading || catalogueChanged}
            onClick={handleSave}
          >
            {localize('com_ui_admin_model_policy_save_draft')}
          </Button>
          {renderDiscardButton()}
          <Button
            type="button"
            className="bg-gc-navy text-white hover:bg-gc-navy/90"
            disabled={!canPublish || publishMutation.isLoading}
            onClick={handlePublish}
          >
            {localize('com_ui_admin_model_policy_publish')}
          </Button>
        </div>
      </header>

      {catalogueChanged && (
        <div
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
          role="alert"
        >
          <p className="font-semibold">{localize('com_ui_admin_model_policy_catalogue_changed')}</p>
          <p className="mt-1 text-sm">
            {localize('com_ui_admin_model_policy_catalogue_changed_desc')}
          </p>
          <Button type="button" variant="outline" className="mt-3" onClick={handleRebaseCatalogue}>
            {localize('com_ui_admin_model_policy_rebase_catalogue')}
          </Button>
        </div>
      )}

      <div className="rounded-lg border border-border-light bg-surface-secondary p-4">
        <label className="block text-sm font-medium text-text-primary">
          {localize('com_ui_admin_model_policy_change_summary')}
          <Textarea
            className="mt-1.5 min-h-20 bg-surface-primary"
            maxLength={500}
            value={draft.changeSummary}
            onChange={(event) => markChanged({ ...draft, changeSummary: event.target.value })}
            placeholder={localize('com_ui_admin_model_policy_change_summary_hint')}
          />
        </label>
      </div>

      {validation != null && (
        <div
          className={`rounded-lg border p-4 ${
            validation.valid
              ? 'border-green-200 bg-green-50 text-green-900 dark:border-green-900 dark:bg-green-950/30 dark:text-green-100'
              : 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100'
          }`}
          role="status"
        >
          <div className="flex items-start gap-2">
            {validation.valid ? (
              <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            )}
            <div>
              <p className="font-semibold">
                {validation.valid
                  ? localize('com_ui_admin_model_policy_validation_valid')
                  : localize('com_ui_admin_model_policy_validation_invalid')}
              </p>
              {validation.issues.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {validation.issues.map((issue, index) => (
                    <li key={`${issue.code}-${index}`}>
                      {validationIssueLabel(issue.code, localize)}
                      {issue.modelId == null ? '' : ` — ${issue.modelId}`}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      <Tabs defaultValue="assignments">
        <TabsList className="grid w-full grid-cols-2 gap-1 border-b border-border-light bg-transparent p-0 pb-px sm:flex sm:justify-start">
          <TabsTrigger value="assignments" className={tabClassName}>
            <Workflow className="mr-2 size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_admin_model_policy_tab_assignments')}
          </TabsTrigger>
          <TabsTrigger value="pricing" className={tabClassName}>
            <Coins className="mr-2 size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_admin_model_policy_tab_pricing')}
          </TabsTrigger>
          <TabsTrigger value="metadata" className={tabClassName}>
            <LayoutList className="mr-2 size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_admin_model_policy_tab_metadata')}
          </TabsTrigger>
          <TabsTrigger value="catalogue" className={tabClassName}>
            <Library className="mr-2 size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_admin_model_policy_tab_catalogue')}
          </TabsTrigger>
          <TabsTrigger value="history" className={tabClassName}>
            <History className="mr-2 size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_admin_model_policy_tab_history')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="assignments" className="pt-5">
          <ModelPolicyAssignments
            catalogue={catalogueResponse.catalogue}
            assignments={draft.assignments}
            isFrench={isFrench}
            onChange={handleAssignmentChange}
          />
        </TabsContent>
        <TabsContent value="pricing" className="pt-5">
          <ModelPolicyPricing
            catalogue={catalogueResponse.catalogue}
            pricingByModelId={draft.pricingByModelId}
            incompleteModelIds={incompleteModelIds}
            isFrench={isFrench}
            onChange={handlePricingChange}
          />
        </TabsContent>
        <TabsContent value="metadata" className="pt-5">
          <ModelMetadataSettings catalogue={catalogueResponse.catalogue} isFrench={isFrench} />
        </TabsContent>
        <TabsContent value="catalogue" className="pt-5">
          <ModelPolicyCatalogue response={catalogueResponse} isFrench={isFrench} />
        </TabsContent>
        <TabsContent value="history" className="pt-5">
          {historyContent}
        </TabsContent>
      </Tabs>
    </div>
  );
}
