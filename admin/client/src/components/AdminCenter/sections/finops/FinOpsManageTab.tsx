import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  CircleDollarSign,
  History,
  Plus,
  Save,
  Send,
  Trash2,
  UserRoundCog,
} from 'lucide-react';
import { Button, Spinner, Textarea, useToastContext } from '@librechat/client';
import { Link } from 'react-router-dom';
import type {
  FinOpsPolicySettings,
  FinOpsPolicyValidationResult,
  TAdminFinOpsOverview,
} from 'librechat-data-provider';
import {
  useAdminDiscardFinOpsPolicyDraftMutation,
  useAdminPublishFinOpsPolicyMutation,
  useAdminRollbackFinOpsPolicyMutation,
  useAdminSaveFinOpsPolicyDraftMutation,
  useAdminValidateFinOpsPolicyMutation,
  useGetAdminFinOpsPolicyHistoryQuery,
  useGetAdminFinOpsPolicyStateQuery,
  useGetAdminUsersQuery,
} from '~/data-provider';
import { NotificationSeverity } from '~/common';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import FinOpsPolicyHistory from './FinOpsPolicyHistory';
import { formatCAD } from './finOpsUtils';
import {
  createEditableFinOpsPolicyDraft,
  createFinOpsPolicySaveRequest,
  createFinOpsPolicyValidationRequest,
  parseDelimitedList,
  parseOptionalCAD,
} from './finOpsPolicyDraft';
import type { EditableFinOpsPolicyDraft } from './finOpsPolicyDraft';

type Props = {
  data?: TAdminFinOpsOverview;
};

type BudgetKey = 'organization' | 'plus' | 'pro';
type ImpactState = 'unconfigured' | 'over' | 'watch' | 'healthy';

const getBudget = (settings: FinOpsPolicySettings, key: BudgetKey): number | null => {
  if (key === 'organization') {
    return settings.organizationMonthlyBudgetCAD;
  }
  return settings.tiers[key].monthlyBudgetCAD;
};

const updateBudget = (
  settings: FinOpsPolicySettings,
  key: BudgetKey,
  monthlyBudgetCAD: number | null,
): FinOpsPolicySettings => {
  if (key === 'organization') {
    return { ...settings, organizationMonthlyBudgetCAD: monthlyBudgetCAD };
  }
  return {
    ...settings,
    tiers: {
      ...settings.tiers,
      [key]: { monthlyBudgetCAD },
    },
  };
};

const getDraftIdentity = (version?: number, updatedAt?: string): string | null =>
  version != null && updatedAt != null ? `${version}:${updatedAt}` : null;

const getReplacedTierBudget = (
  accountType: string | undefined,
  plusBudget: number | null,
  proBudget: number | null,
): number => {
  if (accountType === 'plus') {
    return plusBudget ?? 0;
  }
  if (accountType === 'pro') {
    return proBudget ?? 0;
  }
  return 0;
};

const getImpactState = (organizationBudget: number | null, projectedSpend: number): ImpactState => {
  if (organizationBudget == null) {
    return 'unconfigured';
  }
  if (projectedSpend > organizationBudget) {
    return 'over';
  }
  return projectedSpend > organizationBudget * 0.8 ? 'watch' : 'healthy';
};

const getUtilizationBarClass = (utilization: number): string => {
  if (utilization > 100) {
    return 'bg-red-600';
  }
  return utilization > 80 ? 'bg-amber-500' : 'bg-blue-600';
};

const getImpactPanelClass = (impactState: ImpactState): string => {
  if (impactState === 'over') {
    return 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950';
  }
  if (impactState === 'watch') {
    return 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950';
  }
  return 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950';
};

export default function FinOpsManageTab({ data }: Props) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const stateQuery = useGetAdminFinOpsPolicyStateQuery();
  const historyQuery = useGetAdminFinOpsPolicyHistoryQuery();
  const usersQuery = useGetAdminUsersQuery({
    page: 1,
    limit: 100,
    sortField: 'name',
    sortDirection: 'asc',
  });
  const validateMutation = useAdminValidateFinOpsPolicyMutation();
  const saveMutation = useAdminSaveFinOpsPolicyDraftMutation();
  const discardMutation = useAdminDiscardFinOpsPolicyDraftMutation();
  const publishMutation = useAdminPublishFinOpsPolicyMutation();
  const rollbackMutation = useAdminRollbackFinOpsPolicyMutation();
  const [draft, setDraft] = useState<EditableFinOpsPolicyDraft>(() =>
    createEditableFinOpsPolicyDraft(),
  );
  const [isDirty, setIsDirty] = useState(false);
  const [validation, setValidation] = useState<FinOpsPolicyValidationResult | null>(null);
  const [validatedDraftIdentity, setValidatedDraftIdentity] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [overrideAmount, setOverrideAmount] = useState('');

  const state = stateQuery.data;
  const serverDraft = state?.draft;
  const published = state?.published;
  const serverDraftIdentity = getDraftIdentity(serverDraft?.version, serverDraft?.updatedAt);

  useEffect(() => {
    if (state == null || isDirty) {
      return;
    }
    setDraft(createEditableFinOpsPolicyDraft(state));
    setValidation(null);
    setValidatedDraftIdentity(null);
  }, [isDirty, state]);

  const markChanged = (nextDraft: EditableFinOpsPolicyDraft) => {
    setDraft(nextDraft);
    setIsDirty(true);
    setValidation(null);
    setValidatedDraftIdentity(null);
  };

  const tierActuals = useMemo(() => {
    const findTier = (tier: string) =>
      data?.byAccountType.find((item) => item.type.toLowerCase() === tier) ?? null;
    return { plus: findTier('plus'), pro: findTier('pro') };
  }, [data?.byAccountType]);

  const accountTypeCounts = usersQuery.data?.accountTypeCounts ?? {};
  const plusUsers = accountTypeCounts.Plus ?? accountTypeCounts.plus ?? 0;
  const proUsers = accountTypeCounts.Pro ?? accountTypeCounts.pro ?? 0;
  const plusBudget = draft.settings.tiers.plus.monthlyBudgetCAD;
  const proBudget = draft.settings.tiers.pro.monthlyBudgetCAD;
  const userAccountTypeById = useMemo(
    () =>
      new Map(
        (usersQuery.data?.users ?? []).map((user) => [user._id, user.accountType?.toLowerCase()]),
      ),
    [usersQuery.data?.users],
  );
  const projectedAllocation = draft.settings.userOverrides.reduce(
    (total, override) => {
      const accountType = userAccountTypeById.get(override.userId);
      const replacedTierBudget = getReplacedTierBudget(accountType, plusBudget, proBudget);
      return total - replacedTierBudget + override.monthlyBudgetCAD;
    },
    (plusBudget ?? 0) * plusUsers + (proBudget ?? 0) * proUsers,
  );
  const organizationBudget = draft.settings.organizationMonthlyBudgetCAD;
  const projectedOrganizationSpend = data?.projectedMonthEndCAD ?? 0;
  const impactState = getImpactState(organizationBudget, projectedOrganizationSpend);

  const updateSettings = (settings: FinOpsPolicySettings) => {
    markChanged({ ...draft, settings });
  };

  const handleBudgetChange = (key: BudgetKey, value: string) => {
    updateSettings(updateBudget(draft.settings, key, parseOptionalCAD(value)));
  };

  const handleAddOverride = () => {
    const monthlyBudgetCAD = parseOptionalCAD(overrideAmount);
    const user = usersQuery.data?.users.find((candidate) => candidate._id === selectedUserId);
    if (!user || monthlyBudgetCAD == null) {
      return;
    }

    const userOverrides = draft.settings.userOverrides.filter(
      (override) => override.userId !== user._id,
    );
    userOverrides.push({
      userId: user._id,
      email: user.email,
      ...(user.name ? { displayName: user.name } : {}),
      monthlyBudgetCAD,
    });
    updateSettings({ ...draft.settings, userOverrides });
    setSelectedUserId('');
    setOverrideAmount('');
  };

  const handleSave = async () => {
    if (draft.changeSummary.trim() === '') {
      showToast({
        message: localize('com_ui_admin_finops_policy_summary_required'),
        severity: NotificationSeverity.WARNING,
      });
      return;
    }

    try {
      const response = await saveMutation.mutateAsync(createFinOpsPolicySaveRequest(draft));
      setDraft(
        createEditableFinOpsPolicyDraft({
          draft: response.policy,
          published: published ?? null,
        }),
      );
      setIsDirty(false);
      setValidation(null);
      setValidatedDraftIdentity(null);
      showToast({
        message: localize('com_ui_admin_finops_policy_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_finops_policy_save_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleValidate = async () => {
    try {
      const response = await validateMutation.mutateAsync(
        createFinOpsPolicyValidationRequest(draft),
      );
      setValidation(response.validation);
      setValidatedDraftIdentity(!isDirty ? serverDraftIdentity : null);
    } catch {
      showToast({
        message: localize('com_ui_admin_finops_policy_validation_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handlePublish = async () => {
    if (
      serverDraft == null ||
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
      setIsDirty(false);
      setValidation(null);
      setValidatedDraftIdentity(null);
      showToast({
        message: localize('com_ui_admin_finops_policy_published'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (error) {
      const publishErrorKey =
        axios.isAxiosError<{ error_code?: string }>(error) &&
        error.response?.data.error_code === 'FINOPS_POLICY_ATOMIC_WRITE_UNAVAILABLE'
          ? 'com_ui_admin_finops_policy_atomic_write_unavailable'
          : 'com_ui_admin_finops_policy_publish_error';
      showToast({
        message: localize(publishErrorKey),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleDiscard = async () => {
    if (isDirty) {
      setDraft(createEditableFinOpsPolicyDraft(state));
      setIsDirty(false);
      setValidation(null);
      setValidatedDraftIdentity(null);
      return;
    }
    if (serverDraft == null) {
      return;
    }
    if (!window.confirm(localize('com_ui_admin_finops_policy_discard_confirm'))) {
      return;
    }

    try {
      await discardMutation.mutateAsync({
        expectedVersion: serverDraft.version,
        expectedUpdatedAt: serverDraft.updatedAt,
      });
      setDraft(createEditableFinOpsPolicyDraft({ draft: null, published: published ?? null }));
      setValidation(null);
      setValidatedDraftIdentity(null);
      showToast({
        message: localize('com_ui_admin_finops_policy_discarded'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_finops_policy_discard_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleRollback = async (targetVersion: number, changeSummary: string) => {
    if (published == null || serverDraft != null) {
      return false;
    }
    try {
      await rollbackMutation.mutateAsync({
        targetVersion,
        expectedPublishedVersion: published.version,
        changeSummary,
      });
      showToast({
        message: localize('com_ui_admin_finops_policy_restored'),
        severity: NotificationSeverity.SUCCESS,
      });
      return true;
    } catch {
      showToast({
        message: localize('com_ui_admin_finops_policy_restore_error'),
        severity: NotificationSeverity.ERROR,
      });
      return false;
    }
  };

  const canPublish =
    serverDraft != null &&
    !isDirty &&
    validation?.valid === true &&
    validatedDraftIdentity === serverDraftIdentity;
  const isBusy =
    saveMutation.isLoading ||
    validateMutation.isLoading ||
    publishMutation.isLoading ||
    discardMutation.isLoading;
  let policyBadgeClass = 'bg-surface-secondary text-text-secondary';
  let policyBadgeLabel = localize('com_ui_admin_finops_not_published');
  if (serverDraft) {
    policyBadgeClass = 'bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100';
    policyBadgeLabel = localize('com_ui_admin_finops_policy_draft_version', {
      version: serverDraft.version,
    });
  } else if (published) {
    policyBadgeClass = 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100';
    policyBadgeLabel = localize('com_ui_admin_finops_policy_published_version', {
      version: published.version,
    });
  }

  if (stateQuery.isLoading) {
    return <div className="h-[520px] animate-pulse rounded-xl bg-surface-secondary" />;
  }

  if (stateQuery.isError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
        {localize('com_ui_admin_finops_policy_load_error')}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[minmax(0,1fr)_330px] gap-4">
        <div className="space-y-4">
          <section className="rounded-xl border border-border-light bg-surface-primary p-5">
            <div className="flex items-start justify-between gap-6">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-blue-50 p-2.5 text-blue-700 dark:bg-blue-950 dark:text-blue-200">
                  <CircleDollarSign className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-text-primary">
                    {localize('com_ui_admin_finops_budget_governance')}
                  </h3>
                  <p className="mt-1 max-w-2xl text-sm text-text-secondary">
                    {localize('com_ui_admin_finops_policy_manage_desc')}
                  </p>
                </div>
              </div>
              <span
                className={cn('rounded-full px-2.5 py-1 text-xs font-medium', policyBadgeClass)}
              >
                {policyBadgeLabel}
              </span>
            </div>

            <div className="mt-5 divide-y divide-border-light rounded-xl border border-border-light">
              {(
                [
                  ['organization', localize('com_ui_admin_finops_organization')],
                  ['plus', localize('com_ui_admin_finops_plus')],
                  ['pro', localize('com_ui_admin_finops_pro')],
                ] as const
              ).map(([key, label]) => {
                const budget = getBudget(draft.settings, key);
                const actual =
                  key === 'organization'
                    ? (data?.totalSpendCAD ?? 0)
                    : (tierActuals[key]?.spendCAD ?? 0);
                const utilization = budget && budget > 0 ? (actual / budget) * 100 : 0;
                let userCount: number | null = null;
                if (key === 'plus') {
                  userCount = plusUsers;
                } else if (key === 'pro') {
                  userCount = proUsers;
                }
                return (
                  <div
                    key={key}
                    className="grid grid-cols-[190px_190px_minmax(0,1fr)_120px] items-center gap-4 px-4 py-3"
                  >
                    <div>
                      <div className="text-sm font-medium text-text-primary">{label}</div>
                      <div className="mt-0.5 text-xs text-text-secondary">
                        {userCount == null
                          ? localize('com_ui_admin_finops_per_month')
                          : localize('com_ui_admin_finops_registered_users_count', {
                              count: userCount,
                            })}
                      </div>
                    </div>
                    <label className="relative">
                      <span className="sr-only">
                        {localize('com_ui_admin_finops_monthly_budget_for', { name: label })}
                      </span>
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-secondary">
                        $
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={budget ?? ''}
                        placeholder={localize('com_ui_admin_finops_unlimited')}
                        onChange={(event) => handleBudgetChange(key, event.target.value)}
                        className="h-10 w-full rounded-lg border border-border-light bg-surface-primary pl-7 pr-12 text-sm tabular-nums text-text-primary outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-text-secondary">
                        CAD
                      </span>
                    </label>
                    <div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-tertiary">
                        <div
                          className={cn('h-full rounded-full', getUtilizationBarClass(utilization))}
                          style={{ width: `${Math.min(100, utilization)}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[11px] text-text-secondary">
                        {localize('com_ui_admin_finops_actual_vs_envelope', {
                          actual: formatCAD(actual),
                          budget: budget == null ? '—' : formatCAD(budget),
                        })}
                      </div>
                    </div>
                    <div className="text-right text-xs text-text-secondary">
                      {budget == null
                        ? localize('com_ui_admin_finops_unlimited')
                        : localize('com_ui_admin_finops_utilized', {
                            percent: utilization.toFixed(1),
                          })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-border-light bg-surface-primary p-5">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-violet-50 p-2.5 text-violet-700 dark:bg-violet-950 dark:text-violet-200">
                <UserRoundCog className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-text-primary">
                  {localize('com_ui_admin_finops_user_overrides')}
                </h3>
                <p className="mt-1 text-sm text-text-secondary">
                  {localize('com_ui_admin_finops_user_overrides_desc')}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-[minmax(0,1fr)_180px_auto] items-end gap-2 rounded-lg bg-surface-secondary p-3">
              <label className="text-xs font-medium text-text-secondary">
                {localize('com_ui_user')}
                <select
                  value={selectedUserId}
                  onChange={(event) => setSelectedUserId(event.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-border-light bg-surface-primary px-2.5 text-sm font-normal text-text-primary"
                >
                  <option value="">{localize('com_ui_admin_finops_select_user')}</option>
                  {(usersQuery.data?.users ?? [])
                    .filter(
                      (user) =>
                        !draft.settings.userOverrides.some(
                          (override) => override.userId === user._id,
                        ),
                    )
                    .map((user) => (
                      <option key={user._id} value={user._id}>
                        {user.name ? `${user.name} · ${user.email}` : user.email}
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-secondary">
                {localize('com_ui_admin_finops_monthly_budget_cad')}
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={overrideAmount}
                  onChange={(event) => setOverrideAmount(event.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-border-light bg-surface-primary px-2.5 text-sm font-normal tabular-nums text-text-primary"
                />
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!selectedUserId || parseOptionalCAD(overrideAmount) == null}
                onClick={handleAddOverride}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                {localize('com_ui_add')}
              </Button>
            </div>

            {draft.settings.userOverrides.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-border-medium p-5 text-center text-sm text-text-secondary">
                {localize('com_ui_admin_finops_no_user_overrides')}
              </div>
            ) : (
              <div className="mt-4 divide-y divide-border-light rounded-lg border border-border-light">
                {draft.settings.userOverrides.map((override, index) => (
                  <div
                    key={override.userId}
                    className="grid grid-cols-[minmax(0,1fr)_180px_auto] items-center gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-text-primary">
                        {override.displayName ?? override.email ?? override.userId}
                      </div>
                      {override.displayName && override.email && (
                        <div className="truncate text-xs text-text-secondary">{override.email}</div>
                      )}
                    </div>
                    <label className="relative">
                      <span className="sr-only">
                        {localize('com_ui_admin_finops_monthly_budget_cad')}
                      </span>
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-secondary">
                        $
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={override.monthlyBudgetCAD}
                        onChange={(event) => {
                          const value = parseOptionalCAD(event.target.value);
                          if (value == null) {
                            return;
                          }
                          const userOverrides = draft.settings.userOverrides.map(
                            (entry, entryIndex) =>
                              entryIndex === index ? { ...entry, monthlyBudgetCAD: value } : entry,
                          );
                          updateSettings({ ...draft.settings, userOverrides });
                        }}
                        className="h-9 w-full rounded-lg border border-border-light bg-surface-primary pl-7 pr-12 text-sm tabular-nums text-text-primary"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-text-secondary">
                        CAD
                      </span>
                    </label>
                    <button
                      type="button"
                      aria-label={localize('com_ui_admin_finops_remove_user_override')}
                      onClick={() =>
                        updateSettings({
                          ...draft.settings,
                          userOverrides: draft.settings.userOverrides.filter(
                            (entry) => entry.userId !== override.userId,
                          ),
                        })
                      }
                      className="rounded-md p-2 text-text-secondary hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-border-light bg-surface-primary p-5">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-amber-50 p-2.5 text-amber-700 dark:bg-amber-950 dark:text-amber-200">
                <BellRing className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-text-primary">
                  {localize('com_ui_admin_finops_alert_policy')}
                </h3>
                <p className="mt-1 text-sm text-text-secondary">
                  {localize('com_ui_admin_finops_alert_policy_desc')}
                </p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4">
              <label className="text-xs font-medium text-text-secondary">
                {localize('com_ui_admin_finops_alert_thresholds')}
                <input
                  type="text"
                  value={draft.settings.alerts.thresholdsPercent.join(', ')}
                  onChange={(event) => {
                    const thresholdsPercent = parseDelimitedList(event.target.value)
                      .map(Number)
                      .filter((value) => Number.isInteger(value) && value >= 1 && value <= 100);
                    updateSettings({
                      ...draft.settings,
                      alerts: { ...draft.settings.alerts, thresholdsPercent },
                    });
                  }}
                  className="mt-1 h-10 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary"
                />
                <span className="mt-1 block text-[11px] font-normal text-text-tertiary">
                  {localize('com_ui_admin_finops_alert_thresholds_hint')}
                </span>
              </label>
              <label className="text-xs font-medium text-text-secondary">
                {localize('com_ui_admin_finops_alert_recipients')}
                <Textarea
                  value={draft.settings.alerts.recipientEmails.join('\n')}
                  onChange={(event) =>
                    updateSettings({
                      ...draft.settings,
                      alerts: {
                        ...draft.settings.alerts,
                        recipientEmails: parseDelimitedList(event.target.value),
                      },
                    })
                  }
                  className="mt-1 min-h-[84px] text-sm"
                  placeholder="finops@example.com"
                />
              </label>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={draft.settings.alerts.forecastOverrunEnabled}
                onChange={(event) =>
                  updateSettings({
                    ...draft.settings,
                    alerts: {
                      ...draft.settings.alerts,
                      forecastOverrunEnabled: event.target.checked,
                    },
                  })
                }
                className="h-4 w-4 rounded border-border-medium text-blue-600"
              />
              {localize('com_ui_admin_finops_forecast_overrun_alerts')}
            </label>
          </section>

          <section className="rounded-xl border border-border-light bg-surface-primary p-5">
            <label className="block text-sm font-medium text-text-primary">
              {localize('com_ui_admin_finops_policy_change_summary')}
              <Textarea
                value={draft.changeSummary}
                maxLength={500}
                onChange={(event) => markChanged({ ...draft, changeSummary: event.target.value })}
                className="mt-1.5 min-h-20"
                placeholder={localize('com_ui_admin_finops_policy_change_summary_placeholder')}
              />
            </label>

            {validation && (
              <div
                className={cn(
                  'mt-3 rounded-lg border px-3 py-2.5 text-sm',
                  validation.valid
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100'
                    : 'border-red-200 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950 dark:text-red-100',
                )}
              >
                <div className="flex items-center gap-2 font-medium">
                  {validation.valid ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <AlertCircle className="h-4 w-4" />
                  )}
                  {validation.valid
                    ? localize('com_ui_admin_finops_policy_validation_passed')
                    : localize('com_ui_admin_finops_policy_validation_failed')}
                </div>
                {validation.issues.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                    {validation.issues.map((issue, index) => (
                      <li key={`${issue.code}:${index}`}>{localize(issue.messageKey)}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border-light pt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy || (!isDirty && serverDraft == null)}
                onClick={handleDiscard}
              >
                {localize('com_ui_admin_finops_policy_discard')}
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={handleValidate}
                >
                  {validateMutation.isLoading && <Spinner className="mr-1.5 h-4 w-4" />}
                  {localize('com_ui_admin_finops_policy_validate')}
                </Button>
                <Button type="button" size="sm" disabled={isBusy || !isDirty} onClick={handleSave}>
                  {saveMutation.isLoading ? (
                    <Spinner className="mr-1.5 h-4 w-4" />
                  ) : (
                    <Save className="mr-1.5 h-4 w-4" />
                  )}
                  {localize('com_ui_admin_finops_policy_save_draft')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isBusy || !canPublish}
                  onClick={handlePublish}
                >
                  {publishMutation.isLoading ? (
                    <Spinner className="mr-1.5 h-4 w-4" />
                  ) : (
                    <Send className="mr-1.5 h-4 w-4" />
                  )}
                  {localize('com_ui_admin_finops_policy_publish')}
                </Button>
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h3 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_admin_finops_impact_preview')}
            </h3>
            <div className={cn('mt-3 rounded-lg border p-3', getImpactPanelClass(impactState))}>
              <div className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                {localize('com_ui_admin_finops_projected_month_end')}
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">
                {formatCAD(projectedOrganizationSpend)}
              </div>
              <div className="mt-1 text-xs text-text-secondary">
                {organizationBudget == null
                  ? localize('com_ui_admin_finops_policy_no_org_envelope')
                  : localize('com_ui_admin_finops_policy_against_org_envelope', {
                      projected: formatCAD(projectedOrganizationSpend),
                      budget: formatCAD(organizationBudget),
                    })}
              </div>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_finops_registered_plus_users')}
                </dt>
                <dd className="font-medium tabular-nums text-text-primary">{plusUsers}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_finops_registered_pro_users')}
                </dt>
                <dd className="font-medium tabular-nums text-text-primary">{proUsers}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border-light pt-3">
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_finops_total_allocated_envelopes')}
                </dt>
                <dd className="font-medium tabular-nums text-text-primary">
                  {formatCAD(projectedAllocation)}
                </dd>
              </div>
            </dl>
            <div className="mt-4 rounded-lg bg-blue-50 px-3 py-2.5 text-xs leading-5 text-blue-950 dark:bg-blue-950 dark:text-blue-100">
              {localize('com_ui_admin_finops_soft_boundary_note')}
            </div>
          </section>

          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h3 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_admin_finops_model_costing_source')}
            </h3>
            <p className="mt-2 text-xs leading-5 text-text-secondary">
              {localize('com_ui_admin_finops_model_costing_source_desc')}
            </p>
            <Link
              to="/d/admin/models"
              className="mt-3 inline-flex items-center text-sm font-medium text-blue-600 hover:text-blue-700"
            >
              {localize('com_ui_admin_finops_open_models')}
              <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </section>

          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h3 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_admin_finops_policy_readiness')}
            </h3>
            <div className="mt-3 space-y-3 text-xs">
              {[
                [
                  localize('com_ui_admin_finops_envelope_contract'),
                  localize('com_ui_admin_finops_healthy'),
                ],
                [
                  localize('com_ui_admin_finops_soft_enforcement'),
                  localize('com_ui_admin_finops_configured'),
                ],
                [
                  localize('com_ui_admin_finops_alert_recipients'),
                  draft.settings.alerts.recipientEmails.length > 0
                    ? localize('com_ui_admin_finops_configured')
                    : localize('com_ui_admin_finops_action_required'),
                ],
              ].map(([label, status]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-text-secondary">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    {label}
                  </span>
                  <span className="font-medium text-text-primary">{status}</span>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>

      <section className="rounded-xl border border-border-light bg-surface-primary p-5">
        <div className="mb-4 flex items-start gap-3">
          <div className="rounded-lg bg-surface-secondary p-2.5 text-text-secondary">
            <History className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-text-primary">
              {localize('com_ui_admin_finops_policy_history')}
            </h3>
            <p className="mt-1 text-sm text-text-secondary">
              {localize('com_ui_admin_finops_policy_history_desc')}
            </p>
          </div>
        </div>
        <FinOpsPolicyHistory
          policies={historyQuery.data?.policies ?? []}
          publishedVersion={published?.version}
          canRollback={serverDraft == null && published != null}
          isRollingBack={rollbackMutation.isLoading}
          onRollback={handleRollback}
        />
      </section>
    </div>
  );
}
