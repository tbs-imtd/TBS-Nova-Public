import { useEffect, useState } from 'react';
import {
  OGDialog,
  OGDialogTemplate,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dropdown,
  Input,
  Label,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToastContext,
} from '@librechat/client';
import { CheckCircle2, ChevronDown, X, XCircle } from 'lucide-react';
import {
  useAdminBanUserMutation,
  useAdminResetUserTwoFactorMutation,
  useAdminResetUserUsageMutation,
  useAdminRevokeUserSessionsMutation,
  useAdminSetAccountTypeMutation,
  useAdminSetCustomQuotaMutation,
  useAdminUnbanUserMutation,
  useGetAdminUserQuery,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import { NotificationSeverity } from '~/common';
import { formatCredits } from '~/utils';
import { formatDate } from '~/utils/files';

type AdminUserDrawerProps = {
  userId: string | null;
  onClose: () => void;
};

const tierOptions = [
  { value: 'Plus', label: 'Plus' },
  { value: 'Pro', label: 'Pro' },
];

const tabTriggerClassName =
  'w-full rounded-t-md border-b-2 border-transparent px-4 py-2.5 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary data-[state=active]:border-gc-navy data-[state=active]:bg-surface-secondary data-[state=active]:text-text-primary data-[state=active]:shadow-none';

const ConfirmDialog = ({
  open,
  onOpenChange,
  title,
  description,
  confirmText,
  onConfirm,
  isLoading,
  variant = 'destructive',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmText: string;
  onConfirm: () => void;
  isLoading?: boolean;
  variant?: 'destructive' | 'primary';
}) => (
  <OGDialog open={open} onOpenChange={onOpenChange}>
    <OGDialogTemplate
      showCloseButton={false}
      title={title}
      className="max-w-[450px]"
      main={<Label className="break-words">{description}</Label>}
      selection={{
        selectHandler: onConfirm,
        selectClasses:
          variant === 'destructive'
            ? 'bg-destructive text-white transition-all duration-200 hover:bg-destructive/80'
            : 'bg-primary text-white transition-all duration-200 hover:bg-primary/80',
        selectText: isLoading ? <Spinner /> : confirmText,
      }}
    />
  </OGDialog>
);

export default function AdminUserDrawer({ userId, onClose }: AdminUserDrawerProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { data: user, isLoading } = useGetAdminUserQuery(userId ?? '', {
    enabled: Boolean(userId),
  });

  const resetUserUsageMutation = useAdminResetUserUsageMutation();
  const setCustomQuotaMutation = useAdminSetCustomQuotaMutation();
  const setAccountTypeMutation = useAdminSetAccountTypeMutation();
  const revokeSessionsMutation = useAdminRevokeUserSessionsMutation();
  const resetTwoFactorMutation = useAdminResetUserTwoFactorMutation();
  const banUserMutation = useAdminBanUserMutation();
  const unbanUserMutation = useAdminUnbanUserMutation();

  const [customQuotaInput, setCustomQuotaInput] = useState('');
  const [selectedTier, setSelectedTier] = useState<'Plus' | 'Pro'>('Plus');
  const [banDurationInput, setBanDurationInput] = useState('');

  const [resetUsageOpen, setResetUsageOpen] = useState(false);
  const [revokeSessionsOpen, setRevokeSessionsOpen] = useState(false);
  const [resetTwoFactorOpen, setResetTwoFactorOpen] = useState(false);
  const [banOpen, setBanOpen] = useState(false);
  const [unbanOpen, setUnbanOpen] = useState(false);

  useEffect(() => {
    if (user?.accountType === 'Pro') {
      setSelectedTier('Pro');
    } else {
      setSelectedTier('Plus');
    }
  }, [user?.accountType]);

  const usage = user?.monthlyUsage ?? 0;
  const quota = user?.monthlyQuota ?? 0;
  const monthGrossUsage = user?.monthGrossUsage ?? 0;
  const resetCount = user?.resetCount ?? 0;
  const resetHistory = user?.resetHistory ?? [];
  const usageByModel = user?.usageByModel ?? [];
  const percent = quota > 0 ? Math.min(100, Math.round((usage / quota) * 100)) : 0;
  let barColor = 'bg-primary';
  if (percent >= 90) {
    barColor = 'bg-destructive';
  } else if (percent >= 80) {
    barColor = 'bg-amber-500';
  }
  const canResetTwoFactor = user?.provider === 'local' && Boolean(user?.twoFactorEnabled);

  const displayName = user?.name || user?.email || '';

  const canRender = Boolean(userId);

  const handleSetCustomQuota = async () => {
    if (!user) {
      return;
    }
    const credits = Number(customQuotaInput);
    if (!Number.isFinite(credits) || credits < 0) {
      showToast({
        message: localize('com_ui_usage_admin_quota_error'),
        severity: NotificationSeverity.ERROR,
      });
      return;
    }

    try {
      await setCustomQuotaMutation.mutateAsync({
        userId: user._id,
        quota: Math.round(credits),
      });
      setCustomQuotaInput('');
      showToast({
        message: localize('com_ui_usage_admin_quota_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_usage_admin_quota_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleSetAccountType = async () => {
    if (!user) {
      return;
    }

    try {
      await setAccountTypeMutation.mutateAsync({
        userId: user._id,
        accountType: selectedTier,
      });
      showToast({
        message: localize('com_ui_usage_admin_tier_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_usage_admin_tier_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleResetUserUsage = async () => {
    if (!user) {
      return;
    }

    try {
      await resetUserUsageMutation.mutateAsync(user._id);
      setResetUsageOpen(false);
      showToast({
        message: localize('com_ui_usage_admin_reset_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_usage_admin_reset_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleRevokeSessions = async () => {
    if (!user) {
      return;
    }

    try {
      await revokeSessionsMutation.mutateAsync(user._id);
      setRevokeSessionsOpen(false);
      showToast({
        message: localize('com_ui_admin_sessions_revoked'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_sessions_revoke_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleResetTwoFactor = async () => {
    if (!user) {
      return;
    }

    try {
      await resetTwoFactorMutation.mutateAsync(user._id);
      setResetTwoFactorOpen(false);
      showToast({
        message: localize('com_ui_admin_2fa_reset_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_2fa_reset_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleBanUser = async () => {
    if (!user) {
      return;
    }

    const minutes = Number(banDurationInput);
    const duration =
      Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes * 60 * 1000) : undefined;

    try {
      await banUserMutation.mutateAsync({ userId: user._id, duration });
      setBanOpen(false);
      showToast({
        message: localize('com_ui_admin_ban_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_ban_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleUnbanUser = async () => {
    if (!user) {
      return;
    }

    try {
      await unbanUserMutation.mutateAsync(user._id);
      setUnbanOpen(false);
      showToast({
        message: localize('com_ui_admin_unban_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_unban_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  if (!canRender) {
    return null;
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40"
        onClick={onClose}
        role="button"
        tabIndex={0}
      />
      <aside className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-border-light bg-surface-primary shadow-2xl">
        <div className="flex items-center justify-between border-b border-border-light px-5 py-4">
          <div>
            <div className="text-lg font-semibold text-text-primary">
              {localize('com_ui_admin_user_details')}
            </div>
            {user && <div className="text-sm text-text-secondary">{displayName}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
            aria-label={localize('com_ui_close')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading && (
            <div className="flex items-center gap-2 text-text-secondary">
              <Spinner className="h-4 w-4" />
              {localize('com_ui_loading')}
            </div>
          )}

          {!isLoading && user && (
            <Tabs defaultValue="information">
              <TabsList className="mb-5 grid w-full grid-cols-2 border-b border-border-light bg-transparent p-0 pb-px">
                <TabsTrigger value="information" className={tabTriggerClassName}>
                  {localize('com_ui_admin_user_tab_information')}
                </TabsTrigger>
                <TabsTrigger value="usage" className={tabTriggerClassName}>
                  {localize('com_ui_admin_user_tab_usage')}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="information" className="p-0">
                <div className="bg-surface-secondary/40 space-y-6 rounded-xl border border-border-light p-4">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-5">
                    <div className="col-span-2">
                      <dt className="text-xs font-semibold text-text-primary">
                        {localize('com_auth_email')}
                      </dt>
                      <dd className="mt-1 break-all text-sm text-text-secondary">{user.email}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-text-primary">
                        {localize('com_ui_admin_user_username')}
                      </dt>
                      <dd className="mt-1 text-sm text-text-secondary">
                        {user.username ?? localize('com_ui_unavailable')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-text-primary">
                        {localize('com_ui_admin_provider')}
                      </dt>
                      <dd className="mt-1 text-sm text-text-secondary">
                        {user.provider ?? localize('com_ui_unavailable')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-text-primary">
                        {localize('com_ui_admin_user_role')}
                      </dt>
                      <dd className="mt-1 text-sm text-text-secondary">{user.role}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-text-primary">
                        {localize('com_ui_admin_user_tier')}
                      </dt>
                      <dd className="mt-1 text-sm text-text-secondary">
                        {user.accountType ?? localize('com_ui_usage_admin_unknown')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-text-primary">
                        {localize('com_ui_admin_user_created')}
                      </dt>
                      <dd className="mt-1 text-sm text-text-secondary">
                        {formatDate(user.createdAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-text-primary">
                        {localize('com_ui_admin_user_last_seen')}
                      </dt>
                      <dd className="mt-1 text-sm text-text-secondary">
                        {user.lastSeen ? formatDate(user.lastSeen) : localize('com_ui_unavailable')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-text-primary">
                        {localize('com_ui_admin_user_last_reset')}
                      </dt>
                      <dd className="mt-1 text-sm text-text-secondary">
                        {user.lastResetDate
                          ? formatDate(user.lastResetDate)
                          : localize('com_ui_unavailable')}
                      </dd>
                    </div>
                    {user.provider === 'local' && (
                      <div>
                        <dt className="text-xs font-semibold text-text-primary">
                          {localize('com_ui_admin_email_verification')}
                        </dt>
                        <dd className="mt-1 flex items-center gap-1.5 text-sm text-text-secondary">
                          {user.emailVerified ? (
                            <CheckCircle2
                              className="h-4 w-4 shrink-0 text-green-600"
                              aria-hidden="true"
                            />
                          ) : (
                            <XCircle
                              className="h-4 w-4 shrink-0 text-destructive"
                              aria-hidden="true"
                            />
                          )}
                          {user.emailVerified
                            ? localize('com_ui_admin_email_verified')
                            : localize('com_ui_admin_email_unverified')}
                        </dd>
                      </div>
                    )}
                  </dl>

                  <div className="space-y-3 border-t border-border-light pt-5">
                    <Label className="text-sm font-semibold">
                      {localize('com_ui_admin_security')}
                    </Label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => setRevokeSessionsOpen(true)}
                        disabled={revokeSessionsMutation.isLoading}
                      >
                        {localize('com_ui_admin_sessions_revoke')}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => setResetTwoFactorOpen(true)}
                        disabled={!canResetTwoFactor || resetTwoFactorMutation.isLoading}
                      >
                        {localize('com_ui_admin_2fa_reset')}
                      </Button>
                    </div>
                    {!canResetTwoFactor && (
                      <p className="text-xs text-text-secondary">
                        {user.provider === 'local'
                          ? localize('com_ui_admin_2fa_reset_not_enabled')
                          : localize('com_ui_admin_2fa_reset_entra_unavailable')}
                      </p>
                    )}
                    <div className="border-t border-border-light pt-4">
                      <Label className="text-xs font-semibold text-text-primary">
                        {localize('com_ui_admin_ban_duration')}
                      </Label>
                    </div>
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      placeholder={localize('com_ui_admin_ban_duration_placeholder')}
                      value={banDurationInput}
                      onChange={(event) => setBanDurationInput(event.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="destructive"
                        onClick={() => setBanOpen(true)}
                        disabled={banUserMutation.isLoading}
                      >
                        {localize('com_ui_admin_ban_user')}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => setUnbanOpen(true)}
                        disabled={unbanUserMutation.isLoading}
                      >
                        {localize('com_ui_admin_unban_user')}
                      </Button>
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="usage" className="p-0">
                <div className="bg-surface-secondary/40 space-y-5 rounded-xl border border-border-light p-4">
                  <div className="border-b border-border-light pb-5">
                    <div className="text-xs font-semibold uppercase text-text-secondary">
                      {localize('com_ui_usage_admin_usage')}
                    </div>
                    <div className="mt-2 text-xs text-text-secondary">
                      {localize('com_ui_usage_admin_since_reset')}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-sm">
                      <span className="text-text-secondary">
                        {formatCredits(usage)} / {formatCredits(quota)}
                      </span>
                      <span className="text-text-primary">{percent}%</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary">
                      <div className={`h-full ${barColor}`} style={{ width: `${percent}%` }} />
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs text-text-secondary">
                      <span>{localize('com_ui_usage_admin_month_gross')}</span>
                      <span className="text-text-primary">{formatCredits(monthGrossUsage)}</span>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-border-light pt-4">
                      <div>
                        <div className="text-xs font-semibold text-text-primary">
                          {localize('com_ui_usage_admin_reset')}
                        </div>
                        <div className="mt-1 text-xs text-text-secondary">
                          {localize('com_ui_admin_user_reset_count')}: {resetCount}
                        </div>
                      </div>
                      <Button
                        variant="destructive"
                        onClick={() => setResetUsageOpen(true)}
                        disabled={resetUserUsageMutation.isLoading}
                      >
                        {localize('com_ui_reset')}
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-5">
                    <div>
                      <Label>{localize('com_ui_usage_admin_tier')}</Label>
                      <div className="mt-2 flex items-center gap-2">
                        <Dropdown
                          value={selectedTier}
                          options={tierOptions}
                          onChange={(value) => setSelectedTier(value as 'Plus' | 'Pro')}
                          sizeClasses="w-full"
                        />
                        <Button
                          variant="secondary"
                          onClick={handleSetAccountType}
                          disabled={setAccountTypeMutation.isLoading}
                        >
                          {setAccountTypeMutation.isLoading ? (
                            <Spinner />
                          ) : (
                            localize('com_ui_update')
                          )}
                        </Button>
                      </div>
                    </div>

                    <Collapsible className="border-t border-border-light pt-4">
                      <CollapsibleTrigger className="group flex w-full items-center justify-between text-left">
                        <span className="text-sm font-semibold text-text-primary">
                          {localize('com_ui_advanced')}
                        </span>
                        <ChevronDown
                          className="h-4 w-4 text-text-secondary transition-transform group-data-[state=open]:rotate-180"
                          aria-hidden="true"
                        />
                      </CollapsibleTrigger>
                      <CollapsibleContent className="pt-4">
                        <Label>{localize('com_ui_usage_admin_custom_quota')}</Label>
                        <div className="mt-2 flex items-center gap-2">
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            placeholder={localize('com_ui_usage_admin_quota_placeholder')}
                            value={customQuotaInput}
                            onChange={(event) => setCustomQuotaInput(event.target.value)}
                          />
                          <Button
                            variant="secondary"
                            onClick={handleSetCustomQuota}
                            disabled={setCustomQuotaMutation.isLoading}
                          >
                            {setCustomQuotaMutation.isLoading ? (
                              <Spinner />
                            ) : (
                              localize('com_ui_update')
                            )}
                          </Button>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>

                    {resetHistory.length > 0 && (
                      <Collapsible className="border-t border-border-light pt-4">
                        <CollapsibleTrigger className="group flex w-full items-center justify-between text-left">
                          <span className="text-sm font-semibold text-text-primary">
                            {localize('com_ui_usage_admin_reset_history')}
                          </span>
                          <ChevronDown
                            className="h-4 w-4 text-text-secondary transition-transform group-data-[state=open]:rotate-180"
                            aria-hidden="true"
                          />
                        </CollapsibleTrigger>
                        <CollapsibleContent className="pt-4">
                          <ul className="max-h-52 space-y-3 overflow-y-auto">
                            {resetHistory.map((entry) => (
                              <li
                                key={entry._id}
                                className="border-l-2 border-gc-navy py-1 pl-3 text-xs text-text-secondary"
                              >
                                <div className="font-semibold text-text-primary">
                                  {formatDate(entry.createdAt)}
                                </div>
                                <div className="mt-1">
                                  {localize('com_ui_usage_admin_reset_by')}:{' '}
                                  {entry.resetByName ||
                                    entry.resetByEmail ||
                                    localize('com_ui_unavailable')}
                                </div>
                                <div className="mt-1">
                                  {localize('com_ui_usage_admin_reset_previous')}:{' '}
                                  {formatCredits(entry.previousUsage)}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </CollapsibleContent>
                      </Collapsible>
                    )}

                    <div className="border-t border-border-light pt-5">
                      <div className="text-xs font-semibold uppercase text-text-secondary">
                        {localize('com_ui_usage_admin_models')}
                      </div>
                      {usageByModel.length === 0 ? (
                        <p className="mt-2 text-xs text-text-secondary">
                          {localize('com_ui_usage_admin_models_empty')}
                        </p>
                      ) : (
                        <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">
                          {usageByModel.map((entry) => (
                            <li
                              key={entry.model}
                              className="flex items-center justify-between border-b border-border-light pb-2 text-xs last:border-b-0 last:pb-0"
                            >
                              <span className="truncate text-text-secondary">{entry.model}</span>
                              <span className="ml-2 shrink-0 text-text-primary">
                                {formatCredits(entry.usage)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          )}
        </div>
      </aside>

      <ConfirmDialog
        open={resetUsageOpen}
        onOpenChange={setResetUsageOpen}
        title={localize('com_ui_usage_admin_reset_title')}
        description={localize('com_ui_usage_admin_reset_confirm', { 0: user?.email ?? '' })}
        confirmText={localize('com_ui_reset')}
        onConfirm={handleResetUserUsage}
        isLoading={resetUserUsageMutation.isLoading}
      />
      <ConfirmDialog
        open={revokeSessionsOpen}
        onOpenChange={setRevokeSessionsOpen}
        title={localize('com_ui_admin_sessions_revoke')}
        description={localize('com_ui_admin_sessions_revoke_confirm', { 0: user?.email ?? '' })}
        confirmText={localize('com_ui_confirm')}
        onConfirm={handleRevokeSessions}
        isLoading={revokeSessionsMutation.isLoading}
      />
      <ConfirmDialog
        open={resetTwoFactorOpen}
        onOpenChange={setResetTwoFactorOpen}
        title={localize('com_ui_admin_2fa_reset')}
        description={localize('com_ui_admin_2fa_reset_confirm', { 0: user?.email ?? '' })}
        confirmText={localize('com_ui_confirm')}
        onConfirm={handleResetTwoFactor}
        isLoading={resetTwoFactorMutation.isLoading}
      />
      <ConfirmDialog
        open={banOpen}
        onOpenChange={setBanOpen}
        title={localize('com_ui_admin_ban_user')}
        description={localize('com_ui_admin_ban_confirm', { 0: user?.email ?? '' })}
        confirmText={localize('com_ui_confirm')}
        onConfirm={handleBanUser}
        isLoading={banUserMutation.isLoading}
      />
      <ConfirmDialog
        open={unbanOpen}
        onOpenChange={setUnbanOpen}
        title={localize('com_ui_admin_unban_user')}
        description={localize('com_ui_admin_unban_confirm', { 0: user?.email ?? '' })}
        confirmText={localize('com_ui_confirm')}
        onConfirm={handleUnbanUser}
        isLoading={unbanUserMutation.isLoading}
        variant="primary"
      />
    </>
  );
}
