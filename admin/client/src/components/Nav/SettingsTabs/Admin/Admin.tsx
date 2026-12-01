import { useCallback, useEffect, useMemo, useState } from 'react';
import debounce from 'lodash/debounce';
import {
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  OGDialogTemplate,
  OGDialogTrigger,
  Button,
  Input,
  Dropdown,
  Label,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type t from 'librechat-data-provider';
import {
  useAdminResetAllUsageMutation,
  useAdminResetUserUsageMutation,
  useAdminSetAccountTypeMutation,
  useAdminSetCustomQuotaMutation,
  useGetAdminUsersQuery,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import { NotificationSeverity } from '~/common';
import { formatDate } from '~/utils/files';
import { formatCredits } from '~/utils';

const PAGE_SIZE = 20;

const tierOptions = [
  { value: 'Plus', label: 'Plus' },
  { value: 'Pro', label: 'Pro' },
];

export default function Admin() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const creditsLabel = localize('com_ui_usage_credits');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [manageUser, setManageUser] = useState<t.TAdminUser | null>(null);
  const [resetUserTarget, setResetUserTarget] = useState<t.TAdminUser | null>(null);
  const [customQuotaInput, setCustomQuotaInput] = useState('');
  const [selectedTier, setSelectedTier] = useState<'Plus' | 'Pro'>('Plus');
  const [resetAllOpen, setResetAllOpen] = useState(false);

  const queryParams = useMemo(
    () => ({
      search,
      page,
      limit: PAGE_SIZE,
      sortField: 'createdAt' as const,
      sortDirection: 'desc' as const,
    }),
    [search, page],
  );

  const usersQuery = useGetAdminUsersQuery(queryParams, {
    keepPreviousData: true,
  });

  const resetAllUsageMutation = useAdminResetAllUsageMutation();
  const resetUserUsageMutation = useAdminResetUserUsageMutation();
  const setCustomQuotaMutation = useAdminSetCustomQuotaMutation();
  const setAccountTypeMutation = useAdminSetAccountTypeMutation();

  const users = usersQuery.data?.users ?? [];
  const pagination = usersQuery.data?.pagination;
  const accountTypeCounts = usersQuery.data?.accountTypeCounts ?? {};

  const handleSearchChange = useCallback((value: string) => {
    setPage(1);
    setSearch(value.trim());
  }, []);

  const debouncedSearchChange = useMemo(
    () => debounce(handleSearchChange, 300),
    [handleSearchChange],
  );

  useEffect(() => {
    return () => {
      debouncedSearchChange.cancel();
    };
  }, [debouncedSearchChange]);

  const openManageUser = (user: t.TAdminUser) => {
    setManageUser(user);
    setCustomQuotaInput('');
    setSelectedTier(user.accountType === 'Pro' ? 'Pro' : 'Plus');
  };

  const closeManageUser = () => {
    setManageUser(null);
    setCustomQuotaInput('');
  };

  const handleSetCustomQuota = async () => {
    if (!manageUser) {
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
        userId: manageUser._id,
        quota: Math.round(credits),
      });
      setCustomQuotaInput('');
      showToast({
        message: localize('com_ui_usage_admin_quota_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (error) {
      showToast({
        message: localize('com_ui_usage_admin_quota_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleSetAccountType = async () => {
    if (!manageUser) {
      return;
    }

    try {
      await setAccountTypeMutation.mutateAsync({
        userId: manageUser._id,
        accountType: selectedTier,
      });
      showToast({
        message: localize('com_ui_usage_admin_tier_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (error) {
      showToast({
        message: localize('com_ui_usage_admin_tier_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleResetUserUsage = async () => {
    if (!resetUserTarget) {
      return;
    }

    try {
      await resetUserUsageMutation.mutateAsync(resetUserTarget._id);
      setResetUserTarget(null);
      showToast({
        message: localize('com_ui_usage_admin_reset_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (error) {
      showToast({
        message: localize('com_ui_usage_admin_reset_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleResetAllUsage = async () => {
    try {
      await resetAllUsageMutation.mutateAsync();
      setResetAllOpen(false);
      showToast({
        message: localize('com_ui_usage_admin_reset_all_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (error) {
      showToast({
        message: localize('com_ui_usage_admin_reset_all_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const accountTypeBadges = Object.entries(accountTypeCounts).map(([type, count]) => ({
    type: type || localize('com_ui_usage_admin_unknown'),
    count,
  }));

  return (
    <div className="flex flex-col gap-4 p-4 text-sm text-text-primary">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex w-full flex-col gap-2 md:max-w-sm">
          <Label>{localize('com_ui_usage_admin_search')}</Label>
          <Input
            value={searchInput}
            placeholder={localize('com_ui_usage_admin_search_placeholder')}
            onChange={(event) => {
              const nextValue = event.target.value;
              setSearchInput(nextValue);
              debouncedSearchChange(nextValue);
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {accountTypeBadges.map((item) => (
            <span
              key={item.type}
              className="rounded-full border border-border-light bg-surface-secondary px-2 py-1 text-xs text-text-secondary"
            >
              {item.type}: {item.count}
            </span>
          ))}
          <OGDialog open={resetAllOpen} onOpenChange={setResetAllOpen}>
            <OGDialogTrigger asChild>
              <Button
                variant="destructive"
                onClick={() => setResetAllOpen(true)}
                disabled={resetAllUsageMutation.isLoading}
              >
                {localize('com_ui_usage_admin_reset_all')}
              </Button>
            </OGDialogTrigger>
            <OGDialogTemplate
              showCloseButton={false}
              title={localize('com_ui_usage_admin_reset_all_title')}
              className="max-w-[450px]"
              main={
                <Label className="break-words">
                  {localize('com_ui_usage_admin_reset_all_confirm')}
                </Label>
              }
              selection={{
                selectHandler: handleResetAllUsage,
                selectClasses:
                  'bg-destructive text-white transition-all duration-200 hover:bg-destructive/80',
                selectText: resetAllUsageMutation.isLoading ? (
                  <Spinner />
                ) : (
                  localize('com_ui_reset')
                ),
              }}
            />
          </OGDialog>
        </div>
      </div>

      <div className="bg-surface-secondary/30 rounded-xl border border-border-light p-3">
        <div className="grid grid-cols-12 gap-2 border-b border-border-light pb-2 text-xs uppercase text-text-secondary">
          <div className="col-span-4">{localize('com_ui_user')}</div>
          <div className="col-span-2">{localize('com_ui_usage_admin_tier')}</div>
          <div className="col-span-3">{localize('com_ui_usage_admin_usage')}</div>
          <div className="col-span-2">{localize('com_ui_usage_admin_last_seen')}</div>
          <div className="col-span-1 text-right">{localize('com_ui_manage')}</div>
        </div>

        {usersQuery.isLoading && (
          <div className="flex items-center gap-2 p-4 text-text-secondary">
            <Spinner className="h-4 w-4" />
            {localize('com_ui_loading')}
          </div>
        )}

        {!usersQuery.isLoading && users.length === 0 && (
          <div className="p-4 text-text-secondary">{localize('com_ui_usage_empty')}</div>
        )}

        {users.map((user) => {
          const usage = user.monthlyUsage ?? 0;
          const quota = user.monthlyQuota ?? 0;
          const percent = quota > 0 ? Math.min(100, Math.round((usage / quota) * 100)) : 0;
          const barColor =
            percent >= 90 ? 'bg-destructive' : percent >= 80 ? 'bg-amber-500' : 'bg-primary';

          return (
            <div
              key={user._id}
              className="grid grid-cols-12 items-center gap-2 border-b border-border-light py-3 text-sm last:border-b-0"
            >
              <div className="col-span-4">
                <div className="font-medium text-text-primary">{user.name || user.email}</div>
                <div className="text-xs text-text-secondary">{user.email}</div>
              </div>
              <div className="col-span-2 text-xs text-text-secondary">
                {user.accountType ?? localize('com_ui_usage_admin_unknown')}
              </div>
              <div className="col-span-3">
                <div className="flex items-center justify-between text-xs text-text-secondary">
                  <span>
                    {formatCredits(usage)} / {formatCredits(quota)}
                  </span>
                  <span>{percent}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary">
                  <div className={`h-full ${barColor}`} style={{ width: `${percent}%` }} />
                </div>
              </div>
              <div className="col-span-2 text-xs text-text-secondary">
                {user.lastSeen ? formatDate(user.lastSeen) : localize('com_ui_unavailable')}
              </div>
              <div className="col-span-1 text-right">
                <Button size="sm" variant="secondary" onClick={() => openManageUser(user)}>
                  {localize('com_ui_manage')}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {pagination && pagination.pages > 1 && (
        <div className="flex items-center justify-between text-xs text-text-secondary">
          <span>
            {localize('com_ui_page')} {pagination.page} / {pagination.pages}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={pagination.page <= 1}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            >
              {localize('com_ui_prev')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={pagination.page >= pagination.pages}
              onClick={() => setPage((prev) => Math.min(pagination.pages, prev + 1))}
            >
              {localize('com_ui_next')}
            </Button>
          </div>
        </div>
      )}

      <OGDialog open={!!manageUser} onOpenChange={(open) => !open && closeManageUser()}>
        <OGDialogContent className="w-11/12 max-w-md">
          <OGDialogHeader>
            <OGDialogTitle className="text-lg font-medium">
              {localize('com_ui_usage_admin_manage_user')}
            </OGDialogTitle>
          </OGDialogHeader>
          {manageUser && (
            <div className="space-y-4 text-sm">
              <div>
                <div className="font-medium text-text-primary">{manageUser.email}</div>
                <div className="text-xs text-text-secondary">
                  {localize('com_ui_usage_admin_current_usage')}:{' '}
                  {formatCredits(manageUser.monthlyUsage ?? 0)} /{' '}
                  {formatCredits(manageUser.monthlyQuota ?? 0)} {creditsLabel}
                </div>
              </div>

              <div className="space-y-2">
                <Label>{localize('com_ui_usage_admin_tier')}</Label>
                <div className="flex items-center gap-2">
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
                    {setAccountTypeMutation.isLoading ? <Spinner /> : localize('com_ui_update')}
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <Label>{localize('com_ui_usage_admin_custom_quota')}</Label>
                <div className="flex items-center gap-2">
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
                    {setCustomQuotaMutation.isLoading ? <Spinner /> : localize('com_ui_update')}
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <Label>{localize('com_ui_usage_admin_reset')}</Label>
                <Button
                  variant="destructive"
                  onClick={() => setResetUserTarget(manageUser)}
                  disabled={resetUserUsageMutation.isLoading}
                >
                  {localize('com_ui_reset')}
                </Button>
              </div>
            </div>
          )}
        </OGDialogContent>
      </OGDialog>

      <OGDialog open={!!resetUserTarget} onOpenChange={(open) => !open && setResetUserTarget(null)}>
        <OGDialogTemplate
          showCloseButton={false}
          title={localize('com_ui_usage_admin_reset_title')}
          className="max-w-[450px]"
          main={
            <Label className="break-words">
              {localize('com_ui_usage_admin_reset_confirm', {
                0: resetUserTarget?.email ?? '',
              })}
            </Label>
          }
          selection={{
            selectHandler: handleResetUserUsage,
            selectClasses:
              'bg-destructive text-white transition-all duration-200 hover:bg-destructive/80',
            selectText: resetUserUsageMutation.isLoading ? <Spinner /> : localize('com_ui_reset'),
          }}
        />
      </OGDialog>
    </div>
  );
}
