import { useCallback, useEffect, useMemo, useState } from 'react';
import debounce from 'lodash/debounce';
import { ChevronRight, Search } from 'lucide-react';
import {
  OGDialog,
  OGDialogTemplate,
  OGDialogTrigger,
  Button,
  Input,
  Spinner,
  useToastContext,
} from '@librechat/client';
import {
  useAdminResetAllUsageMutation,
  useAdminBulkResetUsageMutation,
  useAdminBulkBanUsersMutation,
  useGetAdminUsersQuery,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import { NotificationSeverity } from '~/common';
import { formatCredits } from '~/utils';
import AdminUserDrawer from '../AdminUserDrawer';
import { TablePagination, TableFilters, BulkActionBar, SortableHeader } from '../components';
import type { FilterConfig, BulkAction } from '../components';

type SortField =
  | 'createdAt'
  | 'email'
  | 'name'
  | 'role'
  | 'lastSeen'
  | 'monthlyUsage'
  | 'monthlyQuota';
type SortDirection = 'asc' | 'desc';

const DEFAULT_PAGE_SIZE = 50;

// Generate initials from name or email
function getInitials(name?: string, email?: string): string {
  if (name) {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  if (email) {
    return email.slice(0, 2).toUpperCase();
  }
  return '??';
}

// Generate a consistent color based on string
function getAvatarColor(str: string): string {
  const colors = [
    'bg-blue-600',
    'bg-emerald-600',
    'bg-violet-600',
    'bg-amber-600',
    'bg-rose-600',
    'bg-cyan-600',
    'bg-indigo-600',
    'bg-teal-600',
  ];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

function getUsageBarColor(percent: number): string {
  if (percent >= 90) return 'bg-red-500';
  if (percent >= 75) return 'bg-amber-500';
  return 'bg-emerald-500';
}

// Format relative time
function formatRelativeTime(dateString: string, localize: ReturnType<typeof useLocalize>): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return localize('com_ui_admin_relative_just_now');
  if (diffMins < 60) return localize('com_ui_admin_relative_minutes_ago', { count: diffMins });
  if (diffHours < 24) return localize('com_ui_admin_relative_hours_ago', { count: diffHours });
  if (diffDays < 7) return localize('com_ui_admin_relative_days_ago', { count: diffDays });
  if (diffDays < 30) {
    return localize('com_ui_admin_relative_weeks_ago', { count: Math.floor(diffDays / 7) });
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function AdminCenterUsers() {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  // Search & Filter state
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({
    role: '',
    accountType: '',
    provider: '',
    emailVerified: '',
  });

  // Pagination state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Sort state
  const [sortField, setSortField] = useState<SortField>('createdAt');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  // Selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // UI state
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [resetAllOpen, setResetAllOpen] = useState(false);
  const [bulkResetOpen, setBulkResetOpen] = useState(false);
  const [bulkBanOpen, setBulkBanOpen] = useState(false);

  // Query params
  const queryParams = useMemo(
    () => ({
      search,
      page,
      limit: pageSize,
      sortField,
      sortDirection,
      ...(filters.role && { role: filters.role }),
      ...(filters.accountType && { accountType: filters.accountType }),
      ...(filters.provider && { provider: filters.provider }),
      ...(filters.emailVerified && { emailVerified: filters.emailVerified === 'true' }),
    }),
    [search, page, pageSize, sortField, sortDirection, filters],
  );

  const usersQuery = useGetAdminUsersQuery(queryParams, {
    keepPreviousData: true,
  });

  const resetAllUsageMutation = useAdminResetAllUsageMutation();
  const bulkResetMutation = useAdminBulkResetUsageMutation();
  const bulkBanMutation = useAdminBulkBanUsersMutation();

  const users = usersQuery.data?.users ?? [];
  const pagination = usersQuery.data?.pagination;
  const totalUsers = pagination?.total ?? 0;
  const totalPages = pagination?.pages ?? 1;

  // Clear selection when data changes
  useEffect(() => {
    setSelectedIds(new Set());
  }, [page, search, filters, sortField, sortDirection]);

  // Search handling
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

  // Filter handling
  const handleFilterChange = (key: string, value: string) => {
    setPage(1);
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  // Sort handling
  const handleSort = (field: string, direction: SortDirection) => {
    setPage(1);
    setSortField(field as SortField);
    setSortDirection(direction);
  };

  // Page handling
  const handlePageChange = (newPage: number) => {
    setPage(newPage);
  };

  const handlePageSizeChange = (newSize: number) => {
    setPage(1);
    setPageSize(newSize);
  };

  // Selection handling
  const toggleSelect = (e: React.MouseEvent, userId: string) => {
    e.stopPropagation(); // Prevent row click
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === users.length && users.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(users.map((u) => u._id)));
    }
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  // Row click handler
  const handleRowClick = (userId: string) => {
    setSelectedUserId(userId);
  };

  // Bulk actions
  const handleBulkResetUsage = async () => {
    try {
      const result = await bulkResetMutation.mutateAsync({
        userIds: Array.from(selectedIds),
      });
      setBulkResetOpen(false);
      clearSelection();
      showToast({
        message: result.message,
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_bulk_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const handleBulkBan = async () => {
    try {
      const result = await bulkBanMutation.mutateAsync({
        userIds: Array.from(selectedIds),
      });
      setBulkBanOpen(false);
      clearSelection();
      showToast({
        message: result.message,
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_bulk_error'),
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
    } catch (_error) {
      showToast({
        message: localize('com_ui_usage_admin_reset_all_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  // Filter configuration
  const filterConfigs: FilterConfig[] = [
    {
      key: 'role',
      labelKey: 'com_ui_admin_filter_role',
      options: [
        { value: 'USER', label: 'User' },
        { value: 'ADMIN', label: 'Admin' },
      ],
    },
    {
      key: 'accountType',
      labelKey: 'com_ui_admin_filter_tier',
      options: [
        { value: 'Plus', label: 'Plus' },
        { value: 'Pro', label: 'Pro' },
      ],
    },
    {
      key: 'provider',
      labelKey: 'com_ui_admin_filter_provider',
      options: [
        { value: 'local', label: 'Local' },
        { value: 'openid', label: 'OpenID' },
        { value: 'google', label: 'Google' },
      ],
    },
  ];

  // Bulk action configuration
  const bulkActions: BulkAction[] = [
    {
      key: 'reset',
      labelKey: 'com_ui_admin_bulk_reset_usage',
      variant: 'secondary',
      isLoading: bulkResetMutation.isLoading,
      onClick: () => setBulkResetOpen(true),
    },
    {
      key: 'ban',
      labelKey: 'com_ui_admin_bulk_ban',
      variant: 'destructive',
      isLoading: bulkBanMutation.isLoading,
      onClick: () => setBulkBanOpen(true),
    },
  ];

  const allSelected = selectedIds.size === users.length && users.length > 0;
  const someSelected = selectedIds.size > 0 && selectedIds.size < users.length;

  return (
    <div className="flex flex-col gap-4 text-sm text-text-primary">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">
            {localize('com_ui_admin_users_title')}
          </h2>
          <p className="text-sm text-text-secondary">{localize('com_ui_admin_users_desc')}</p>
        </div>
        <OGDialog open={resetAllOpen} onOpenChange={setResetAllOpen}>
          <OGDialogTrigger asChild>
            <Button variant="destructive" disabled={resetAllUsageMutation.isLoading}>
              {localize('com_ui_usage_admin_reset_all')}
            </Button>
          </OGDialogTrigger>
          <OGDialogTemplate
            showCloseButton={false}
            title={localize('com_ui_usage_admin_reset_all_title')}
            className="max-w-[450px]"
            main={
              <p className="text-sm text-text-secondary">
                {localize('com_ui_usage_admin_reset_all_confirm')}
              </p>
            }
            selection={{
              selectHandler: handleResetAllUsage,
              selectClasses:
                'bg-destructive text-white transition-all duration-200 hover:bg-destructive/80',
              selectText: resetAllUsageMutation.isLoading ? <Spinner /> : localize('com_ui_reset'),
            }}
          />
        </OGDialog>
      </div>

      {/* Search and Filters */}
      <div className="rounded-xl border border-border-light bg-surface-primary-alt p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search */}
          <div className="relative w-full lg:max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
            <Input
              value={searchInput}
              placeholder={localize('com_ui_usage_admin_search_placeholder')}
              onChange={(event) => {
                const nextValue = event.target.value;
                setSearchInput(nextValue);
                debouncedSearchChange(nextValue);
              }}
              className="pl-10"
            />
          </div>

          {/* Filters */}
          <TableFilters
            filters={filters}
            filterConfigs={filterConfigs}
            onChange={handleFilterChange}
            disabled={usersQuery.isLoading}
          />
        </div>

        {/* Result count */}
        <div className="mt-3 flex items-center gap-2 text-xs text-text-secondary">
          {usersQuery.isLoading ? (
            <>
              <Spinner className="h-3 w-3" />
              <span>{localize('com_ui_loading')}</span>
            </>
          ) : (
            <span>{localize('com_ui_admin_users_found', { count: totalUsers })}</span>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-border-light bg-surface-primary-alt">
        {/* Table Header */}
        <div className="bg-surface-secondary/50 flex items-center gap-3 border-b border-border-light px-4 py-2.5">
          {/* Checkbox */}
          <div className="w-8 flex-shrink-0">
            <input
              type="checkbox"
              checked={allSelected}
              ref={(el) => {
                if (el) el.indeterminate = someSelected;
              }}
              onChange={toggleSelectAll}
              className="h-4 w-4 rounded border-border-medium text-primary focus:ring-primary focus:ring-offset-0"
              disabled={users.length === 0}
            />
          </div>

          {/* User column */}
          <div className="min-w-0 flex-[2]">
            <SortableHeader
              label={localize('com_ui_user')}
              sortKey="name"
              currentSortField={sortField}
              currentSortDirection={sortDirection}
              onSort={handleSort}
            />
          </div>

          {/* Role */}
          <div className="w-20 flex-shrink-0">
            <SortableHeader
              label={localize('com_ui_role')}
              sortKey="role"
              currentSortField={sortField}
              currentSortDirection={sortDirection}
              onSort={handleSort}
            />
          </div>

          {/* Tier */}
          <div className="w-16 flex-shrink-0 text-xs uppercase text-text-secondary">
            {localize('com_ui_usage_admin_tier')}
          </div>

          {/* Usage */}
          <div className="w-36 flex-shrink-0">
            <SortableHeader
              label={localize('com_ui_usage_admin_usage')}
              sortKey="monthlyUsage"
              currentSortField={sortField}
              currentSortDirection={sortDirection}
              onSort={handleSort}
            />
          </div>

          {/* Last Seen */}
          <div className="w-24 flex-shrink-0">
            <SortableHeader
              label={localize('com_ui_usage_admin_last_seen')}
              sortKey="lastSeen"
              currentSortField={sortField}
              currentSortDirection={sortDirection}
              onSort={handleSort}
            />
          </div>

          {/* Arrow spacer */}
          <div className="w-6 flex-shrink-0" />
        </div>

        {/* Loading state */}
        {usersQuery.isLoading && (
          <div className="flex items-center justify-center gap-2 py-16 text-text-secondary">
            <Spinner className="h-5 w-5" />
            <span>{localize('com_ui_loading')}</span>
          </div>
        )}

        {/* Empty state */}
        {!usersQuery.isLoading && users.length === 0 && (
          <div className="py-16 text-center text-text-secondary">
            {localize('com_ui_usage_empty')}
          </div>
        )}

        {/* Table Body */}
        {!usersQuery.isLoading &&
          users.map((user) => {
            const usage = user.monthlyUsage ?? 0;
            const quota = user.monthlyQuota ?? 0;
            const percent = quota > 0 ? Math.min(100, Math.round((usage / quota) * 100)) : 0;
            const isSelected = selectedIds.has(user._id);
            const initials = getInitials(user.name, user.email);
            const avatarColor = getAvatarColor(user.email || user._id);

            const barColor = getUsageBarColor(percent);

            return (
              <div
                key={user._id}
                onClick={() => handleRowClick(user._id)}
                className={`group flex cursor-pointer items-center gap-3 border-b border-border-light px-4 py-3 transition-colors last:border-b-0 ${
                  isSelected ? 'bg-surface-tertiary' : 'hover:bg-surface-hover'
                }`}
              >
                {/* Checkbox */}
                <div className="w-8 flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onClick={(e) => toggleSelect(e, user._id)}
                    onChange={() => {}} // Controlled by onClick
                    className="h-4 w-4 rounded border-border-medium text-primary focus:ring-primary focus:ring-offset-0"
                  />
                </div>

                {/* User info with avatar */}
                <div className="flex min-w-0 flex-[2] items-center gap-3">
                  <div
                    className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${avatarColor}`}
                  >
                    {initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-text-primary">
                      {user.name || user.email}
                    </div>
                    <div className="truncate text-xs text-text-tertiary">{user.email}</div>
                  </div>
                </div>

                {/* Role badge */}
                <div className="w-20 flex-shrink-0">
                  <span
                    className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${
                      user.role === 'ADMIN'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-surface-tertiary text-text-secondary'
                    }`}
                  >
                    {user.role}
                  </span>
                </div>

                {/* Tier */}
                <div className="w-16 flex-shrink-0">
                  {user.accountType ? (
                    <span
                      className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${
                        user.accountType === 'Pro'
                          ? 'bg-violet-500/15 text-violet-600 dark:text-violet-400'
                          : 'bg-surface-tertiary text-text-secondary'
                      }`}
                    >
                      {user.accountType}
                    </span>
                  ) : (
                    <span className="text-xs text-text-tertiary">—</span>
                  )}
                </div>

                {/* Usage bar */}
                <div className="w-36 flex-shrink-0">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-tertiary">
                      <div
                        className={`h-full transition-all ${barColor}`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <span className="w-8 text-right text-xs tabular-nums text-text-secondary">
                      {percent}%
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums text-text-tertiary">
                    {formatCredits(usage)} / {formatCredits(quota)}
                  </div>
                </div>

                {/* Last seen */}
                <div className="w-24 flex-shrink-0 text-xs text-text-secondary">
                  {user.lastSeen ? formatRelativeTime(user.lastSeen, localize) : '—'}
                </div>

                {/* Arrow indicator */}
                <div className="w-6 flex-shrink-0">
                  <ChevronRight className="h-4 w-4 text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
              </div>
            );
          })}
      </div>

      {/* Pagination */}
      {pagination && (
        <TablePagination
          page={page}
          totalPages={totalPages}
          totalItems={totalUsers}
          pageSize={pageSize}
          pageSizeOptions={[25, 50, 100]}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          isLoading={usersQuery.isLoading}
        />
      )}

      {/* Bulk Action Bar */}
      <BulkActionBar
        selectedCount={selectedIds.size}
        actions={bulkActions}
        onClear={clearSelection}
      />

      {/* Bulk Reset Dialog */}
      <OGDialog open={bulkResetOpen} onOpenChange={setBulkResetOpen}>
        <OGDialogTemplate
          showCloseButton={false}
          title={localize('com_ui_admin_bulk_reset_usage')}
          className="max-w-[450px]"
          main={
            <p className="text-sm text-text-secondary">
              {localize('com_ui_admin_bulk_reset_confirm', { count: selectedIds.size })}
            </p>
          }
          selection={{
            selectHandler: handleBulkResetUsage,
            selectClasses: 'bg-primary text-white transition-all duration-200 hover:bg-primary/80',
            selectText: bulkResetMutation.isLoading ? <Spinner /> : localize('com_ui_reset'),
          }}
        />
      </OGDialog>

      {/* Bulk Ban Dialog */}
      <OGDialog open={bulkBanOpen} onOpenChange={setBulkBanOpen}>
        <OGDialogTemplate
          showCloseButton={false}
          title={localize('com_ui_admin_bulk_ban')}
          className="max-w-[450px]"
          main={
            <p className="text-sm text-text-secondary">
              {localize('com_ui_admin_bulk_ban_confirm', { count: selectedIds.size })}
            </p>
          }
          selection={{
            selectHandler: handleBulkBan,
            selectClasses:
              'bg-destructive text-white transition-all duration-200 hover:bg-destructive/80',
            selectText: bulkBanMutation.isLoading ? <Spinner /> : localize('com_ui_admin_ban_user'),
          }}
        />
      </OGDialog>

      {/* User Drawer */}
      <AdminUserDrawer userId={selectedUserId} onClose={() => setSelectedUserId(null)} />
    </div>
  );
}
