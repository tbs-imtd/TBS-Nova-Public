import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import debounce from 'lodash/debounce';
import { PrincipalType } from 'librechat-data-provider';
import type { TPrincipalSearchResult, TAdminImportedGroup } from 'librechat-data-provider';
import {
  Button,
  Dropdown,
  Input,
  Spinner,
  useToastContext,
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
} from '@librechat/client';
import { Search, RefreshCw, Users, UserCircle, X, ChevronRight } from 'lucide-react';
import {
  useAdminImportEntraGroupsMutation,
  useAdminSyncEntraGroupMembersMutation,
  useGetAdminEntraPrincipalsQuery,
  useGetAdminGroupsQuery,
  useGetAdminGroupMembersQuery,
} from '~/data-provider';
import { useAuthContext, useLocalize } from '~/hooks';
import { NotificationSeverity } from '~/common';

// Generate initials from name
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

// Format relative time
function formatRelativeTime(
  dateString: string,
  localize: ReturnType<typeof useLocalize>,
  locale: string,
): string {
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
  if (diffDays < 30)
    return localize('com_ui_admin_relative_weeks_ago', { count: Math.floor(diffDays / 7) });
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

export default function AdminCenterDirectory() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { user } = useAuthContext();
  const locale = Intl.DateTimeFormat().resolvedOptions().locale;

  // Search state
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'users' | 'groups'>('all');

  // Drawer state
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  // Operation state
  const [importingGroupId, setImportingGroupId] = useState<string | null>(null);
  const [syncingGroupId, setSyncingGroupId] = useState<string | null>(null);

  const isEntraLogin = user?.provider === 'openid';
  const searchEnabled = search.trim().length >= 2;

  // Queries
  const groupsQuery = useGetAdminGroupsQuery({
    enabled: isEntraLogin,
  });

  const searchParams = useMemo(
    () => ({
      query: search,
      type: typeFilter,
      limit: 25,
    }),
    [search, typeFilter],
  );

  const principalsQuery = useGetAdminEntraPrincipalsQuery(searchParams, {
    enabled: searchEnabled && isEntraLogin,
  });

  const groupMembersQuery = useGetAdminGroupMembersQuery(selectedGroupId ?? '', {
    enabled: !!selectedGroupId,
  });

  // Mutations
  const importGroupsMutation = useAdminImportEntraGroupsMutation();
  const syncGroupMutation = useAdminSyncEntraGroupMembersMutation();

  // Debounced search
  const handleSearchChange = useCallback((value: string) => {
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

  // Check if a group is already imported
  const importedGroupIds = useMemo(() => {
    const ids = new Set<string>();
    groupsQuery.data?.groups?.forEach((g) => {
      if (g.idOnTheSource) ids.add(g.idOnTheSource);
    });
    return ids;
  }, [groupsQuery.data]);

  // Handlers
  const handleImportGroup = async (group: TPrincipalSearchResult) => {
    if (!group?.idOnTheSource) return;

    setImportingGroupId(group.idOnTheSource);
    try {
      await importGroupsMutation.mutateAsync({ groups: [group] });
      groupsQuery.refetch();
      showToast({
        message: localize('com_ui_admin_directory_import_success_named', { name: group.name }),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_directory_import_error'),
        severity: NotificationSeverity.ERROR,
      });
    } finally {
      setImportingGroupId(null);
    }
  };

  const handleSyncGroup = async (group: TAdminImportedGroup) => {
    if (!group?.idOnTheSource) return;

    setSyncingGroupId(group._id);
    try {
      await syncGroupMutation.mutateAsync(group.idOnTheSource);
      groupsQuery.refetch();
      if (selectedGroupId === group._id) {
        groupMembersQuery.refetch();
      }
      showToast({
        message: localize('com_ui_admin_directory_sync_success_named', { name: group.name }),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_admin_directory_sync_error'),
        severity: NotificationSeverity.ERROR,
      });
    } finally {
      setSyncingGroupId(null);
    }
  };

  const handleSyncAll = async () => {
    const groups = groupsQuery.data?.groups ?? [];
    for (const group of groups) {
      await handleSyncGroup(group);
    }
  };

  const typeOptions = [
    { value: 'all', label: localize('com_ui_all') },
    { value: 'users', label: localize('com_ui_user') },
    { value: 'groups', label: localize('com_ui_group') },
  ];

  const results = principalsQuery.data?.results ?? [];
  const importedGroups = groupsQuery.data?.groups ?? [];

  return (
    <div className="flex flex-col gap-6 text-sm text-text-primary">
      {/* Header */}
      <div>
        <h2 className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_directory')}
        </h2>
        <p className="text-sm text-text-secondary">{localize('com_ui_admin_directory_desc')}</p>
      </div>

      {!isEntraLogin && (
        <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4 text-sm text-text-secondary">
          {localize('com_ui_admin_directory_requires_entra')}
        </div>
      )}

      {isEntraLogin && (
        <>
          {/* Imported Groups Section */}
          <div className="bg-surface-secondary/30 rounded-xl border border-border-light">
            <div className="flex items-center justify-between border-b border-border-light px-4 py-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-text-secondary" />
                <span className="font-medium text-text-primary">
                  {localize('com_ui_admin_directory_imported_groups')}
                </span>
                <span className="rounded-full bg-surface-tertiary px-2 py-0.5 text-xs text-text-secondary">
                  {importedGroups.length}
                </span>
              </div>
              {importedGroups.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleSyncAll}
                  disabled={syncGroupMutation.isLoading}
                >
                  <RefreshCw className="mr-1 h-3 w-3" />
                  {localize('com_ui_admin_directory_sync_all')}
                </Button>
              )}
            </div>

            {groupsQuery.isLoading && (
              <div className="flex items-center gap-2 p-4 text-text-secondary">
                <Spinner className="h-4 w-4" />
                {localize('com_ui_admin_directory_loading_groups')}
              </div>
            )}

            {!groupsQuery.isLoading && importedGroups.length === 0 && (
              <div className="p-6 text-center text-text-secondary">
                <Users className="mx-auto mb-2 h-8 w-8 opacity-50" />
                <p>{localize('com_ui_admin_directory_no_imported_groups')}</p>
                <p className="mt-1 text-xs">
                  {localize('com_ui_admin_directory_import_groups_hint')}
                </p>
              </div>
            )}

            {importedGroups.length > 0 && (
              <div className="divide-y divide-border-light">
                {importedGroups.map((group) => (
                  <div
                    key={group._id}
                    onClick={() => setSelectedGroupId(group._id)}
                    className="hover:bg-surface-tertiary/50 group flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors"
                  >
                    {/* Avatar */}
                    <div
                      className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${getAvatarColor(group.name)} text-sm font-medium text-white`}
                    >
                      {getInitials(group.name)}
                    </div>

                    {/* Group info */}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-text-primary">{group.name}</div>
                      <div className="flex items-center gap-2 text-xs text-text-secondary">
                        <span>
                          {localize('com_ui_admin_directory_member_count', {
                            count: group.memberCount,
                          })}
                        </span>
                        <span>·</span>
                        <span>
                          {localize('com_ui_admin_directory_synced', {
                            value: formatRelativeTime(group.lastSynced, localize, locale),
                          })}
                        </span>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSyncGroup(group);
                        }}
                        disabled={syncingGroupId === group._id}
                        className="opacity-0 transition-opacity group-hover:opacity-100"
                      >
                        {syncingGroupId === group._id ? (
                          <Spinner className="h-4 w-4" />
                        ) : (
                          <RefreshCw className="h-4 w-4" />
                        )}
                      </Button>
                      <ChevronRight className="h-4 w-4 text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Search Directory Section */}
          <div className="bg-surface-secondary/30 rounded-xl border border-border-light">
            <div className="border-b border-border-light px-4 py-3">
              <span className="font-medium text-text-primary">
                {localize('com_ui_admin_directory_search_title')}
              </span>
            </div>

            <div className="p-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
                  <Input
                    value={searchInput}
                    placeholder={localize('com_ui_admin_directory_search_placeholder')}
                    onChange={(e) => {
                      const value = e.target.value;
                      setSearchInput(value);
                      debouncedSearchChange(value);
                    }}
                    className="pl-9"
                  />
                </div>
                <Dropdown
                  value={typeFilter}
                  options={typeOptions}
                  onChange={(value) => setTypeFilter(value as 'all' | 'users' | 'groups')}
                  sizeClasses="w-32"
                />
              </div>

              <p className="mt-2 text-xs text-text-secondary">
                {localize('com_ui_admin_directory_search_hint')}
              </p>
            </div>

            {/* Search Results */}
            {searchEnabled && (
              <div className="border-t border-border-light">
                {principalsQuery.isLoading && (
                  <div className="flex items-center gap-2 p-4 text-text-secondary">
                    <Spinner className="h-4 w-4" />
                    {localize('com_ui_admin_directory_searching')}
                  </div>
                )}

                {principalsQuery.isError && (
                  <div className="p-4 text-sm text-text-secondary">
                    {localize('com_ui_admin_directory_error')}
                  </div>
                )}

                {!principalsQuery.isLoading && !principalsQuery.isError && (
                  <>
                    <div className="border-b border-border-light px-4 py-2 text-xs text-text-secondary">
                      {localize('com_ui_admin_directory_results_found', { count: results.length })}
                    </div>

                    {results.length === 0 && (
                      <div className="p-4 text-sm text-text-secondary">
                        {localize('com_ui_admin_directory_no_results_for', { search })}
                      </div>
                    )}

                    <div className="divide-y divide-border-light">
                      {results.map((principal) => {
                        const isGroup = principal.type === PrincipalType.GROUP;
                        const isImported =
                          isGroup &&
                          principal.idOnTheSource != null &&
                          importedGroupIds.has(principal.idOnTheSource);
                        const isImporting = importingGroupId === principal.idOnTheSource;
                        let action: ReactNode;

                        if (!isGroup) {
                          action = <span className="text-xs text-text-tertiary">—</span>;
                        } else if (isImported) {
                          action = (
                            <span className="rounded-full border border-border-light bg-surface-primary px-2 py-1 text-xs text-text-secondary">
                              {localize('com_ui_imported')}
                            </span>
                          );
                        } else {
                          action = (
                            <Button
                              size="sm"
                              variant="submit"
                              onClick={() => handleImportGroup(principal)}
                              disabled={isImporting}
                            >
                              {isImporting ? (
                                <Spinner className="h-4 w-4" />
                              ) : (
                                localize('com_ui_import')
                              )}
                            </Button>
                          );
                        }

                        return (
                          <div
                            key={`${principal.type}-${principal.idOnTheSource ?? principal.email ?? principal.name}`}
                            className="flex items-center gap-3 px-4 py-3"
                          >
                            {/* Avatar */}
                            <div
                              className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${
                                isGroup
                                  ? getAvatarColor(principal.name ?? 'group')
                                  : 'bg-surface-tertiary'
                              } ${isGroup ? 'text-white' : 'text-text-secondary'} text-sm font-medium`}
                            >
                              {isGroup ? (
                                getInitials(principal.name)
                              ) : (
                                <UserCircle className="h-5 w-5" />
                              )}
                            </div>

                            {/* Info */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-text-primary">
                                  {principal.name}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-xs ${
                                    isGroup
                                      ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                                      : 'bg-surface-tertiary text-text-secondary'
                                  }`}
                                >
                                  {isGroup ? localize('com_ui_group') : localize('com_ui_user')}
                                </span>
                              </div>
                              <div className="truncate text-xs text-text-secondary">
                                {principal.email ??
                                  principal.description ??
                                  principal.idOnTheSource}
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="flex items-center gap-2">{action}</div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Group Members Drawer */}
      <OGDialog open={!!selectedGroupId} onOpenChange={(open) => !open && setSelectedGroupId(null)}>
        <OGDialogContent className="max-w-md">
          <OGDialogHeader>
            <div className="flex items-center justify-between">
              <OGDialogTitle>
                {groupMembersQuery.data?.group?.name ??
                  localize('com_ui_admin_directory_group_members')}
              </OGDialogTitle>
              <Button variant="ghost" size="sm" onClick={() => setSelectedGroupId(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </OGDialogHeader>

          <div className="mt-4">
            {groupMembersQuery.isLoading && (
              <div className="flex items-center justify-center py-8">
                <Spinner className="h-6 w-6" />
              </div>
            )}

            {groupMembersQuery.data && (
              <>
                <div className="mb-4 text-sm text-text-secondary">
                  {localize('com_ui_admin_directory_members_found_in_nova', {
                    resolved: groupMembersQuery.data.resolvedMembers,
                    total: groupMembersQuery.data.totalMembers,
                  })}
                </div>

                {groupMembersQuery.data.members.length === 0 ? (
                  <div className="py-8 text-center text-text-secondary">
                    <UserCircle className="mx-auto mb-2 h-8 w-8 opacity-50" />
                    <p>{localize('com_ui_admin_directory_no_members_in_nova')}</p>
                    <p className="mt-1 text-xs">
                      {localize('com_ui_admin_directory_members_after_sign_in')}
                    </p>
                  </div>
                ) : (
                  <div className="max-h-96 divide-y divide-border-light overflow-y-auto rounded-lg border border-border-light">
                    {groupMembersQuery.data.members.map((member) => (
                      <div key={member._id} className="flex items-center gap-3 px-3 py-2">
                        <div
                          className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${getAvatarColor(member.email ?? member.name)} text-xs font-medium text-white`}
                        >
                          {getInitials(member.name, member.email)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-text-primary">
                            {member.name ?? member.username ?? localize('com_ui_unknown')}
                          </div>
                          <div className="truncate text-xs text-text-secondary">{member.email}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-4 flex justify-end">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      const group = importedGroups.find((g) => g._id === selectedGroupId);
                      if (group) {
                        handleSyncGroup(group);
                      }
                    }}
                    disabled={syncGroupMutation.isLoading}
                  >
                    {syncGroupMutation.isLoading ? (
                      <Spinner className="mr-2 h-4 w-4" />
                    ) : (
                      <RefreshCw className="mr-2 h-4 w-4" />
                    )}
                    {localize('com_ui_admin_directory_sync')}
                  </Button>
                </div>
              </>
            )}
          </div>
        </OGDialogContent>
      </OGDialog>
    </div>
  );
}
