import { useEffect, useMemo, useState } from 'react';
import { Permissions, PermissionTypes, SystemRoles, roleDefaults } from 'librechat-data-provider';
import {
  Button,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  Switch,
  useToastContext,
} from '@librechat/client';
import { Check, ChevronDown, ChevronRight, HelpCircle, X } from 'lucide-react';
import type { TRole } from 'librechat-data-provider';

import type { TranslationKeys } from '~/hooks/useLocalize';
import { NotificationSeverity } from '~/common';
import {
  useUpdateAgentPermissionsMutation,
  useGetStartupConfig,
  useUpdateMCPServersPermissionsMutation,
  useUpdateMarketplacePermissionsMutation,
  useUpdateMemoryPermissionsMutation,
  useUpdatePeoplePickerPermissionsMutation,
  useUpdatePromptPermissionsMutation,
} from '~/data-provider';
import { useAuthContext, useLocalize } from '~/hooks';
import { isAdminPermissionConfigEnabled } from '~/utils/adminPermissionAvailability';

type ManagedPermissionType =
  | PermissionTypes.PROMPTS
  | PermissionTypes.AGENTS
  | PermissionTypes.MEMORIES
  | PermissionTypes.PEOPLE_PICKER
  | PermissionTypes.MCP_SERVERS
  | PermissionTypes.MARKETPLACE;

type PermissionSection = {
  type: ManagedPermissionType;
  titleKey: TranslationKeys;
  permissions: { key: Permissions; labelKey: TranslationKeys; descriptionKey: TranslationKeys }[];
};

const permissionSections: PermissionSection[] = [
  {
    type: PermissionTypes.PROMPTS,
    titleKey: 'com_ui_prompts',
    permissions: [
      {
        key: Permissions.USE,
        labelKey: 'com_ui_prompts_allow_use',
        descriptionKey: 'com_ui_admin_roles_desc_prompts_use',
      },
      {
        key: Permissions.CREATE,
        labelKey: 'com_ui_prompts_allow_create',
        descriptionKey: 'com_ui_admin_roles_desc_prompts_create',
      },
      {
        key: Permissions.SHARE,
        labelKey: 'com_ui_prompts_allow_share',
        descriptionKey: 'com_ui_admin_roles_desc_prompts_share',
      },
      {
        key: Permissions.SHARE_PUBLIC,
        labelKey: 'com_ui_prompts_allow_share_public',
        descriptionKey: 'com_ui_admin_roles_desc_prompts_share_public',
      },
    ],
  },
  {
    type: PermissionTypes.AGENTS,
    titleKey: 'com_ui_agents',
    permissions: [
      {
        key: Permissions.USE,
        labelKey: 'com_ui_agents_allow_use',
        descriptionKey: 'com_ui_admin_roles_desc_agents_use',
      },
      {
        key: Permissions.CREATE,
        labelKey: 'com_ui_agents_allow_create',
        descriptionKey: 'com_ui_admin_roles_desc_agents_create',
      },
      {
        key: Permissions.SHARE,
        labelKey: 'com_ui_agents_allow_share',
        descriptionKey: 'com_ui_admin_roles_desc_agents_share',
      },
      {
        key: Permissions.SHARE_PUBLIC,
        labelKey: 'com_ui_agents_allow_share_public',
        descriptionKey: 'com_ui_admin_roles_desc_agents_share_public',
      },
    ],
  },
  {
    type: PermissionTypes.MEMORIES,
    titleKey: 'com_ui_memories',
    permissions: [
      {
        key: Permissions.USE,
        labelKey: 'com_ui_memories_allow_use',
        descriptionKey: 'com_ui_admin_roles_desc_memories_use',
      },
      {
        key: Permissions.CREATE,
        labelKey: 'com_ui_memories_allow_create',
        descriptionKey: 'com_ui_admin_roles_desc_memories_create',
      },
      {
        key: Permissions.UPDATE,
        labelKey: 'com_ui_memories_allow_update',
        descriptionKey: 'com_ui_admin_roles_desc_memories_update',
      },
      {
        key: Permissions.READ,
        labelKey: 'com_ui_memories_allow_read',
        descriptionKey: 'com_ui_admin_roles_desc_memories_read',
      },
      {
        key: Permissions.OPT_OUT,
        labelKey: 'com_ui_memories_allow_opt_out',
        descriptionKey: 'com_ui_admin_roles_desc_memories_opt_out',
      },
    ],
  },
  {
    type: PermissionTypes.PEOPLE_PICKER,
    titleKey: 'com_ui_people_picker',
    permissions: [
      {
        key: Permissions.VIEW_USERS,
        labelKey: 'com_ui_people_picker_allow_view_users',
        descriptionKey: 'com_ui_admin_roles_desc_people_picker_users',
      },
      {
        key: Permissions.VIEW_GROUPS,
        labelKey: 'com_ui_people_picker_allow_view_groups',
        descriptionKey: 'com_ui_admin_roles_desc_people_picker_groups',
      },
      {
        key: Permissions.VIEW_ROLES,
        labelKey: 'com_ui_people_picker_allow_view_roles',
        descriptionKey: 'com_ui_admin_roles_desc_people_picker_roles',
      },
    ],
  },
  {
    type: PermissionTypes.MCP_SERVERS,
    titleKey: 'com_ui_mcp_servers',
    permissions: [
      {
        key: Permissions.USE,
        labelKey: 'com_ui_mcp_servers_allow_use',
        descriptionKey: 'com_ui_admin_roles_desc_mcp_use',
      },
      {
        key: Permissions.CREATE,
        labelKey: 'com_ui_mcp_servers_allow_create',
        descriptionKey: 'com_ui_admin_roles_desc_mcp_create',
      },
      {
        key: Permissions.SHARE,
        labelKey: 'com_ui_mcp_servers_allow_share',
        descriptionKey: 'com_ui_admin_roles_desc_mcp_share',
      },
      {
        key: Permissions.SHARE_PUBLIC,
        labelKey: 'com_ui_mcp_servers_allow_share_public',
        descriptionKey: 'com_ui_admin_roles_desc_mcp_share_public',
      },
    ],
  },
  {
    type: PermissionTypes.MARKETPLACE,
    titleKey: 'com_ui_marketplace',
    permissions: [
      {
        key: Permissions.USE,
        labelKey: 'com_ui_marketplace_allow_use',
        descriptionKey: 'com_ui_admin_roles_desc_marketplace_use',
      },
    ],
  },
];

type PermissionSource =
  | TRole['permissions']
  | Partial<Record<PermissionTypes, Partial<Record<Permissions, boolean>>>>;
type PermissionDraft = Record<ManagedPermissionType, Record<Permissions, boolean>>;
type RolePermissions = Record<SystemRoles, PermissionDraft>;

type PermissionChange = {
  role: SystemRoles;
  type: ManagedPermissionType;
  permission: Permissions;
  from: boolean;
  to: boolean;
};

const buildDraft = (roleName: SystemRoles, rolePermissions?: PermissionSource): PermissionDraft => {
  const defaults = roleDefaults[roleName]?.permissions ?? {};
  return permissionSections.reduce((acc, section) => {
    const roleSection = rolePermissions?.[section.type] ?? {};
    const defaultSection = defaults?.[section.type] ?? {};
    acc[section.type] = section.permissions.reduce(
      (permAcc, permission) => {
        const value = roleSection?.[permission.key];
        if (typeof value === 'boolean') {
          permAcc[permission.key] = value;
        } else if (typeof defaultSection?.[permission.key] === 'boolean') {
          permAcc[permission.key] = defaultSection[permission.key] as boolean;
        } else {
          permAcc[permission.key] = false;
        }
        return permAcc;
      },
      {} as Record<Permissions, boolean>,
    );
    return acc;
  }, {} as PermissionDraft);
};

// Progress dots component
function ProgressDots({ enabled, total }: { enabled: number; total: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          className={`h-1.5 w-1.5 rounded-full ${
            i < enabled ? 'bg-emerald-500' : 'bg-surface-tertiary'
          }`}
        />
      ))}
    </div>
  );
}

export default function AdminCenterRoles() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { roles } = useAuthContext();
  const { data: startupConfig } = useGetStartupConfig();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Set<ManagedPermissionType>>(new Set());
  const disabledReason = localize('com_ui_admin_requires_server_configuration');

  // Build permissions for both roles
  const adminPermissions = roles?.[SystemRoles.ADMIN]?.permissions;
  const userPermissions = roles?.[SystemRoles.USER]?.permissions;

  const [baselinePermissions, setBaselinePermissions] = useState<RolePermissions>(() => ({
    [SystemRoles.ADMIN]: buildDraft(SystemRoles.ADMIN, adminPermissions),
    [SystemRoles.USER]: buildDraft(SystemRoles.USER, userPermissions),
  }));

  const [draftPermissions, setDraftPermissions] = useState<RolePermissions>(() => ({
    [SystemRoles.ADMIN]: buildDraft(SystemRoles.ADMIN, adminPermissions),
    [SystemRoles.USER]: buildDraft(SystemRoles.USER, userPermissions),
  }));

  useEffect(() => {
    const newBaseline = {
      [SystemRoles.ADMIN]: buildDraft(SystemRoles.ADMIN, adminPermissions),
      [SystemRoles.USER]: buildDraft(SystemRoles.USER, userPermissions),
    };
    setBaselinePermissions(newBaseline);
    setDraftPermissions(newBaseline);
  }, [adminPermissions, userPermissions]);

  const promptMutation = useUpdatePromptPermissionsMutation();
  const agentMutation = useUpdateAgentPermissionsMutation();
  const memoryMutation = useUpdateMemoryPermissionsMutation();
  const peoplePickerMutation = useUpdatePeoplePickerPermissionsMutation();
  const mcpServersMutation = useUpdateMCPServersPermissionsMutation();
  const marketplaceMutation = useUpdateMarketplacePermissionsMutation();

  const updateActions = [
    { type: PermissionTypes.PROMPTS, mutation: promptMutation },
    { type: PermissionTypes.AGENTS, mutation: agentMutation },
    { type: PermissionTypes.MEMORIES, mutation: memoryMutation },
    { type: PermissionTypes.PEOPLE_PICKER, mutation: peoplePickerMutation },
    { type: PermissionTypes.MCP_SERVERS, mutation: mcpServersMutation },
    { type: PermissionTypes.MARKETPLACE, mutation: marketplaceMutation },
  ] as const;

  const isMutating = updateActions.some(({ mutation }) => mutation.isLoading);

  // Compute all changes across both roles
  const changes = useMemo(() => {
    const list: PermissionChange[] = [];
    const rolesArray = [SystemRoles.ADMIN, SystemRoles.USER] as const;

    rolesArray.forEach((role) => {
      permissionSections.forEach((section) => {
        section.permissions.forEach((permission) => {
          const from = baselinePermissions?.[role]?.[section.type]?.[permission.key] ?? false;
          const to = draftPermissions?.[role]?.[section.type]?.[permission.key] ?? false;
          if (from !== to) {
            list.push({
              role,
              type: section.type,
              permission: permission.key,
              from,
              to,
            });
          }
        });
      });
    });
    return list;
  }, [baselinePermissions, draftPermissions]);

  const hasChanges = changes.length > 0;
  const hasAdminUseRemoval = changes.some(
    (change) =>
      change.role === SystemRoles.ADMIN &&
      change.permission === Permissions.USE &&
      change.to === false,
  );

  // Check if a specific cell has changed
  const isChanged = (role: SystemRoles, type: ManagedPermissionType, permission: Permissions) => {
    return changes.some((c) => c.role === role && c.type === type && c.permission === permission);
  };

  const handleToggle = (
    role: SystemRoles,
    type: ManagedPermissionType,
    permission: Permissions,
    value: boolean,
  ) => {
    setDraftPermissions((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        [type]: {
          ...prev[role][type],
          [permission]: value,
        },
      },
    }));
  };

  const handleEnableAll = (role: SystemRoles, type: ManagedPermissionType) => {
    const section = permissionSections.find((s) => s.type === type);
    if (!section) return;

    setDraftPermissions((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        [type]: section.permissions.reduce(
          (acc, p) => {
            const enabledInConfig = isAdminPermissionConfigEnabled(
              startupConfig?.interface,
              type,
              p.key,
            );
            acc[p.key] = enabledInConfig ? true : prev[role][type][p.key];
            return acc;
          },
          { ...prev[role][type] },
        ),
      },
    }));
  };

  const handleDisableAll = (role: SystemRoles, type: ManagedPermissionType) => {
    const section = permissionSections.find((s) => s.type === type);
    if (!section) return;

    setDraftPermissions((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        [type]: section.permissions.reduce(
          (acc, p) => {
            const enabledInConfig = isAdminPermissionConfigEnabled(
              startupConfig?.interface,
              type,
              p.key,
            );
            acc[p.key] = enabledInConfig ? false : prev[role][type][p.key];
            return acc;
          },
          { ...prev[role][type] },
        ),
      },
    }));
  };

  const toggleSection = (type: ManagedPermissionType) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(type)) {
        next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  };

  const handleReset = () => {
    setDraftPermissions(baselinePermissions);
  };

  const handleExport = () => {
    const payload = {
      roles: draftPermissions,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `permissions-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  };

  const handleApplyChanges = async () => {
    if (!hasChanges) {
      showToast({
        message: localize('com_ui_no_changes'),
        severity: NotificationSeverity.INFO,
      });
      return;
    }

    try {
      // Apply changes for each role
      for (const role of [SystemRoles.ADMIN, SystemRoles.USER] as const) {
        const roleChanges = changes.filter((c) => c.role === role);
        const changedTypes = new Set(roleChanges.map((c) => c.type));

        for (const action of updateActions) {
          if (!changedTypes.has(action.type)) continue;
          await action.mutation.mutateAsync({
            roleName: role,
            updates: draftPermissions[role][action.type],
          });
        }
      }

      setBaselinePermissions(draftPermissions);
      setConfirmOpen(false);
      showToast({
        message: localize('com_ui_permissions_updated_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch {
      showToast({
        message: localize('com_ui_permissions_failed_update'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  // Count enabled permissions for a role in a section
  const getEnabledCount = (role: SystemRoles, type: ManagedPermissionType) => {
    const section = permissionSections.find((s) => s.type === type);
    if (!section) return 0;
    return section.permissions.filter((p) => draftPermissions?.[role]?.[type]?.[p.key]).length;
  };

  return (
    <div className="flex flex-col gap-4 text-sm text-text-primary">
      {/* Header */}
      <div>
        <h2 className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_roles')}
        </h2>
        <p className="text-sm text-text-secondary">{localize('com_ui_admin_roles_desc')}</p>
      </div>

      {/* Action Bar */}
      <div className="bg-surface-secondary/30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-light p-4">
        <div className="flex items-center gap-3">
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              hasChanges
                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                : 'bg-surface-tertiary text-text-secondary'
            }`}
          >
            {hasChanges
              ? `${changes.length} change${changes.length > 1 ? 's' : ''} pending`
              : localize('com_ui_admin_roles_no_changes')}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={handleReset} disabled={!hasChanges || isMutating}>
            {localize('com_ui_reset_changes')}
          </Button>
          <Button variant="secondary" onClick={handleExport} disabled={isMutating}>
            {localize('com_ui_export_permissions_json')}
          </Button>
          <Button
            variant="submit"
            onClick={() => setConfirmOpen(true)}
            disabled={!hasChanges || isMutating}
          >
            {isMutating ? <Spinner className="h-4 w-4" /> : localize('com_ui_save_changes')}
          </Button>
        </div>
      </div>

      {/* Permission Matrix */}
      <div className="overflow-hidden rounded-xl border border-border-light">
        {/* Matrix Header */}
        <div className="bg-surface-secondary/50 grid grid-cols-[1fr_120px_120px] border-b border-border-light px-4 py-3 text-xs font-medium uppercase tracking-wider text-text-secondary">
          <div>{localize('com_ui_permissions')}</div>
          <div className="text-center">{localize('com_ui_admin')}</div>
          <div className="text-center">{localize('com_ui_user')}</div>
        </div>

        {/* Matrix Body */}
        <div className="divide-y divide-border-light">
          {permissionSections.map((section) => {
            const isCollapsed = collapsedSections.has(section.type);
            const adminEnabled = getEnabledCount(SystemRoles.ADMIN, section.type);
            const userEnabled = getEnabledCount(SystemRoles.USER, section.type);
            const total = section.permissions.length;
            const hasConfigEnabledPermissions = section.permissions.some((permission) =>
              isAdminPermissionConfigEnabled(
                startupConfig?.interface,
                section.type,
                permission.key,
              ),
            );

            return (
              <div key={section.type}>
                {/* Section Header */}
                <div
                  onClick={() => toggleSection(section.type)}
                  className="bg-surface-secondary/30 hover:bg-surface-tertiary/50 group grid cursor-pointer grid-cols-[1fr_120px_120px] items-center px-4 py-3 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    {isCollapsed ? (
                      <ChevronRight className="h-4 w-4 text-text-secondary" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-text-secondary" />
                    )}
                    <span className="font-semibold text-text-primary">
                      {localize(section.titleKey)}
                    </span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <ProgressDots enabled={adminEnabled} total={total} />
                    <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEnableAll(SystemRoles.ADMIN, section.type);
                        }}
                        disabled={!hasConfigEnabledPermissions || isMutating}
                        className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
                        title={!hasConfigEnabledPermissions ? disabledReason : undefined}
                      >
                        {localize('com_ui_all')}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDisableAll(SystemRoles.ADMIN, section.type);
                        }}
                        disabled={!hasConfigEnabledPermissions || isMutating}
                        className="rounded bg-surface-tertiary px-1.5 py-0.5 text-[10px] text-text-secondary hover:bg-surface-hover"
                        title={!hasConfigEnabledPermissions ? disabledReason : undefined}
                      >
                        {localize('com_ui_none')}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <ProgressDots enabled={userEnabled} total={total} />
                    <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEnableAll(SystemRoles.USER, section.type);
                        }}
                        disabled={!hasConfigEnabledPermissions || isMutating}
                        className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
                        title={!hasConfigEnabledPermissions ? disabledReason : undefined}
                      >
                        {localize('com_ui_all')}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDisableAll(SystemRoles.USER, section.type);
                        }}
                        disabled={!hasConfigEnabledPermissions || isMutating}
                        className="rounded bg-surface-tertiary px-1.5 py-0.5 text-[10px] text-text-secondary hover:bg-surface-hover"
                        title={!hasConfigEnabledPermissions ? disabledReason : undefined}
                      >
                        {localize('com_ui_none')}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Permission Rows */}
                {!isCollapsed && (
                  <div className="divide-border-light/50 divide-y">
                    {section.permissions.map((permission, index) => {
                      const enabledInConfig = isAdminPermissionConfigEnabled(
                        startupConfig?.interface,
                        section.type,
                        permission.key,
                      );
                      const adminValue =
                        draftPermissions?.[SystemRoles.ADMIN]?.[section.type]?.[permission.key] ??
                        false;
                      const userValue =
                        draftPermissions?.[SystemRoles.USER]?.[section.type]?.[permission.key] ??
                        false;
                      const adminChanged = isChanged(
                        SystemRoles.ADMIN,
                        section.type,
                        permission.key,
                      );
                      const userChanged = isChanged(SystemRoles.USER, section.type, permission.key);

                      return (
                        <div
                          key={`${section.type}-${permission.key}`}
                          className={`grid grid-cols-[1fr_120px_120px] items-center px-4 py-2.5 ${
                            index % 2 === 0 ? 'bg-surface-primary' : 'bg-surface-secondary/20'
                          }`}
                        >
                          {/* Permission Name with Description */}
                          <div className="flex items-center gap-2 pl-6">
                            <span className="text-sm text-text-primary">
                              {localize(permission.labelKey)}
                            </span>
                            <span
                              title={localize(permission.descriptionKey)}
                              className="cursor-help text-text-tertiary transition-colors hover:text-text-secondary"
                            >
                              <HelpCircle className="h-3.5 w-3.5" />
                            </span>
                          </div>

                          {/* Admin Toggle */}
                          <div className="flex justify-center">
                            <div
                              className={`rounded-lg p-1 transition-all ${
                                adminChanged ? 'bg-amber-500/10 ring-2 ring-amber-400/50' : ''
                              }`}
                              title={!enabledInConfig ? disabledReason : undefined}
                            >
                              <Switch
                                checked={adminValue}
                                onCheckedChange={(checked) =>
                                  handleToggle(
                                    SystemRoles.ADMIN,
                                    section.type,
                                    permission.key,
                                    checked,
                                  )
                                }
                                disabled={isMutating || !enabledInConfig}
                                aria-label={localize('com_ui_admin_roles_admin_permission_toggle', {
                                  0: localize(permission.labelKey),
                                })}
                              />
                            </div>
                          </div>

                          {/* User Toggle */}
                          <div className="flex justify-center">
                            <div
                              className={`rounded-lg p-1 transition-all ${
                                userChanged ? 'bg-amber-500/10 ring-2 ring-amber-400/50' : ''
                              }`}
                              title={!enabledInConfig ? disabledReason : undefined}
                            >
                              <Switch
                                checked={userValue}
                                onCheckedChange={(checked) =>
                                  handleToggle(
                                    SystemRoles.USER,
                                    section.type,
                                    permission.key,
                                    checked,
                                  )
                                }
                                disabled={isMutating || !enabledInConfig}
                                aria-label={localize('com_ui_admin_roles_user_permission_toggle', {
                                  0: localize(permission.labelKey),
                                })}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Confirmation Dialog */}
      <OGDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <OGDialogTemplate
          title={localize('com_ui_confirm_change')}
          description={localize('com_ui_permissions_review_desc')}
          className="max-w-[600px]"
          main={
            <div className="flex flex-col gap-3">
              {hasAdminUseRemoval && (
                <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                  <X className="h-4 w-4 flex-shrink-0" />
                  <span>{localize('com_ui_admin_roles_admin_use_warning')}</span>
                </div>
              )}

              {changes.length === 0 ? (
                <p className="text-sm text-text-secondary">
                  {localize('com_ui_admin_roles_no_changes_apply')}
                </p>
              ) : (
                <div className="max-h-80 divide-y divide-border-light overflow-y-auto rounded-lg border border-border-light">
                  {changes.map((change, idx) => {
                    const section = permissionSections.find((s) => s.type === change.type);
                    const permission = section?.permissions.find(
                      (p) => p.key === change.permission,
                    );
                    if (!section || !permission) return null;

                    return (
                      <div key={idx} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                              change.role === SystemRoles.ADMIN
                                ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                : 'bg-surface-tertiary text-text-secondary'
                            }`}
                          >
                            {change.role}
                          </span>
                          <span className="text-xs text-text-secondary">
                            {localize(section.titleKey)}
                          </span>
                          <span className="text-sm text-text-primary">
                            {localize(permission.labelKey)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {change.from ? (
                            <Check className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <X className="h-4 w-4 text-text-tertiary" />
                          )}
                          <span className="text-text-tertiary">→</span>
                          {change.to ? (
                            <Check className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <X className="h-4 w-4 text-text-tertiary" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          }
          selection={{
            selectHandler: handleApplyChanges,
            selectClasses: 'bg-primary text-white transition-all duration-200 hover:bg-primary/80',
            selectText: isMutating
              ? localize('com_ui_admin_roles_saving')
              : localize('com_ui_save_changes'),
          }}
        />
      </OGDialog>
    </div>
  );
}
