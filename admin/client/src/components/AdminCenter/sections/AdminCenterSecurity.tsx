import { useState, useMemo, useCallback, useEffect } from 'react';
import { Users, Ban, Key, Search, Check, Info } from 'lucide-react';
import {
  Button,
  Input,
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  Spinner,
  Switch,
  useToastContext,
} from '@librechat/client';
import { AgentCapabilities } from 'librechat-data-provider';
import type { TAdminBannedUser } from 'librechat-data-provider';
import {
  useGetAdminSecurityOverviewQuery,
  useAdminUnbanUserMutation,
  useGetAdminProtectedBQuery,
  useGetAdminRetentionPolicyQuery,
  useAdminUpdateProtectedBMutation,
  useAdminUpdateRetentionPolicyMutation,
} from '~/data-provider';
import {
  JailbreakPolicySection,
  GuardrailsEnablementSection,
  ContentSafetyThresholdsSection,
  GuardrailReviewerModelsSection,
} from './security';
import { useGetAgentsConfig, useLocalize } from '~/hooks';
import { MetricCard } from '../components';
import { cn } from '~/utils';

function formatRelativeTime(
  dateString: string | null | undefined,
  localize: ReturnType<typeof useLocalize>,
): string {
  if (!dateString) return localize('com_ui_unknown');
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return localize('com_ui_admin_date_today');
  if (diffDays === 1) return localize('com_ui_admin_date_yesterday');
  if (diffDays < 7) return localize('com_ui_admin_relative_days_ago', { count: diffDays });
  if (diffDays < 30) {
    return localize('com_ui_admin_relative_weeks_ago', { count: Math.floor(diffDays / 7) });
  }
  return date.toLocaleDateString();
}

function formatBanExpiry(
  dateString: string | null | undefined,
  localize: ReturnType<typeof useLocalize>,
): string {
  if (!dateString) return localize('com_ui_admin_ban_permanent');
  const date = new Date(dateString);
  const now = new Date();
  if (date <= now) return localize('com_ui_admin_ban_expired');
  return date.toLocaleDateString();
}

function getInitials(name: string | undefined, email: string): string {
  if (name) {
    const parts = name.split(' ');
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  return email.slice(0, 2).toUpperCase();
}

function getAvatarColor(str: string): string {
  const colors = [
    'bg-blue-500',
    'bg-emerald-500',
    'bg-purple-500',
    'bg-amber-500',
    'bg-rose-500',
    'bg-cyan-500',
    'bg-indigo-500',
    'bg-teal-500',
  ];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

// Banned Users Section Component
function BannedUsersSection({
  bannedUsers,
  bannedUsersCount,
  isLoading,
  onUnban,
  isUnbanning,
}: {
  bannedUsers: TAdminBannedUser[];
  bannedUsersCount: number;
  isLoading: boolean;
  onUnban: (userId: string) => void;
  isUnbanning: boolean;
}) {
  const localize = useLocalize();
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmUnban, setConfirmUnban] = useState<TAdminBannedUser | null>(null);

  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return bannedUsers;
    const query = searchQuery.toLowerCase();
    return bannedUsers.filter(
      (user) =>
        user.name?.toLowerCase().includes(query) ||
        user.email.toLowerCase().includes(query) ||
        user.username?.toLowerCase().includes(query),
    );
  }, [bannedUsers, searchQuery]);

  const handleUnbanClick = (user: TAdminBannedUser) => {
    setConfirmUnban(user);
  };

  const handleConfirmUnban = () => {
    if (confirmUnban) {
      onUnban(confirmUnban._id);
      setConfirmUnban(null);
    }
  };

  return (
    <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-primary">
          {localize('com_ui_admin_banned_users')}
        </h3>
        <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-xs font-medium text-red-500">
          {bannedUsersCount}
        </span>
      </div>

      {isLoading && (
        <div className="space-y-2">
          <div className="h-9 animate-pulse rounded-lg bg-surface-tertiary" />
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-surface-tertiary" />
          ))}
        </div>
      )}

      {!isLoading && bannedUsersCount === 0 && (
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20">
            <Check className="h-6 w-6 text-emerald-500" />
          </div>
          <p className="text-sm font-medium text-text-primary">
            {localize('com_ui_admin_no_banned_users')}
          </p>
          <p className="text-xs text-text-secondary">
            {localize('com_ui_admin_all_users_have_access')}
          </p>
        </div>
      )}

      {!isLoading && bannedUsersCount > 0 && (
        <>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
            <input
              type="text"
              placeholder={localize('com_ui_admin_search_banned_users')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-border-light bg-surface-primary py-2 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-tertiary focus:border-border-heavy focus:outline-none"
            />
          </div>

          <div className="max-h-64 space-y-1 overflow-y-auto">
            {filteredUsers.length > 0 ? (
              filteredUsers.map((user) => (
                <div
                  key={user._id}
                  className="flex items-center justify-between rounded-lg p-2 hover:bg-surface-secondary"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-medium text-white',
                        getAvatarColor(user.email),
                      )}
                    >
                      {getInitials(user.name, user.email)}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-text-primary">
                        {user.name || user.email}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-text-secondary">
                        <span>{user.email}</span>
                        <span>·</span>
                        <span>
                          {localize('com_ui_admin_banned_relative', {
                            value: formatRelativeTime(user.bannedAt, localize),
                          })}
                        </span>
                        <span>·</span>
                        <span
                          className={cn(!user.banExpires ? 'text-red-500' : 'text-text-secondary')}
                        >
                          {formatBanExpiry(user.banExpires, localize)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleUnbanClick(user)}
                    disabled={isUnbanning}
                    className="ml-2 flex-shrink-0"
                  >
                    {localize('com_ui_admin_unban_user')}
                  </Button>
                </div>
              ))
            ) : (
              <div className="py-4 text-center text-sm text-text-secondary">
                {localize('com_ui_admin_no_users_match_search')}
              </div>
            )}
          </div>
        </>
      )}

      {/* Unban Confirmation Dialog */}
      <OGDialog open={!!confirmUnban} onOpenChange={() => setConfirmUnban(null)}>
        <OGDialogContent className="max-w-md">
          <OGDialogHeader>
            <OGDialogTitle>{localize('com_ui_admin_unban_user')}</OGDialogTitle>
          </OGDialogHeader>
          <div className="py-4">
            <p className="text-sm text-text-secondary">
              {localize('com_ui_admin_unban_confirm_message_prefix')}{' '}
              <span className="font-medium text-text-primary">
                {confirmUnban?.name || confirmUnban?.email}
              </span>
              ? {localize('com_ui_admin_unban_confirm_message_suffix')}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmUnban(null)}>
              {localize('com_ui_cancel')}
            </Button>
            <Button variant="submit" onClick={handleConfirmUnban} disabled={isUnbanning}>
              {isUnbanning ? <Spinner className="h-4 w-4" /> : localize('com_ui_admin_unban_user')}
            </Button>
          </div>
        </OGDialogContent>
      </OGDialog>
    </div>
  );
}

// Auth Settings Section Component
function AuthSettingsSection() {
  const localize = useLocalize();
  return (
    <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
      <h3 className="mb-3 text-sm font-semibold text-text-primary">
        {localize('com_ui_authentication')}
      </h3>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-500/20">
              <Key className="h-5 w-5 text-blue-500" />
            </div>
            <div>
              <div className="text-sm font-medium text-text-primary">
                {localize('com_ui_admin_identity_provider')}
              </div>
              <div className="text-xs text-text-secondary">
                {localize('com_ui_admin_identity_provider_value')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2 py-1">
            <div className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
              {localize('com_ui_admin_connected')}
            </span>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-lg bg-blue-500/10 p-3">
          <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-500" />
          <div className="text-xs text-text-secondary">
            <p className="mb-1 font-medium text-text-primary">
              {localize('com_ui_admin_mfa_enforced')}
            </p>
            <p>{localize('com_ui_admin_mfa_enforced_desc')}</p>
          </div>
        </div>

        <div className="border-t border-border-light pt-4">
          <div className="text-xs font-medium uppercase tracking-wide text-text-secondary">
            {localize('com_ui_admin_session_management')}
          </div>
          <ul className="mt-2 space-y-1.5 text-sm text-text-secondary">
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-1 w-1 flex-shrink-0 rounded-full bg-text-tertiary" />
              <span>{localize('com_ui_admin_sessions_revoke_from_users')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-1 w-1 flex-shrink-0 rounded-full bg-text-tertiary" />
              <span>{localize('com_ui_admin_ban_revokes_sessions')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-1 w-1 flex-shrink-0 rounded-full bg-text-tertiary" />
              <span>{localize('com_ui_admin_session_tokens_expire')}</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function RetentionPolicySection() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const retentionQuery = useGetAdminRetentionPolicyQuery();
  const updateMutation = useAdminUpdateRetentionPolicyMutation();
  const [draftValue, setDraftValue] = useState('30');

  useEffect(() => {
    if (retentionQuery.data?.standardConversationRetentionDays != null) {
      setDraftValue(String(retentionQuery.data.standardConversationRetentionDays));
    }
  }, [retentionQuery.data?.standardConversationRetentionDays]);

  const parsedValue = Number(draftValue);
  const isValid = Number.isInteger(parsedValue) && parsedValue >= 1 && parsedValue <= 365;
  const isDirty =
    String(retentionQuery.data?.standardConversationRetentionDays ?? '30') !== draftValue.trim();

  const handleSave = () => {
    if (!isValid) {
      showToast({
        status: 'error',
        message: localize('com_ui_admin_retention_invalid', {
          defaultValue: 'Retention must be a whole number between 1 and 365 days.',
        }),
      });
      return;
    }

    updateMutation.mutate(
      { standardConversationRetentionDays: parsedValue },
      {
        onSuccess: () => {
          showToast({
            status: 'success',
            message: localize('com_ui_admin_retention_saved', {
              defaultValue: 'Retention settings saved.',
            }),
          });
        },
        onError: () => {
          showToast({
            status: 'error',
            message: localize('com_ui_admin_retention_save_error', {
              defaultValue: 'Failed to save retention settings.',
            }),
          });
        },
      },
    );
  };

  return (
    <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-text-primary">
          {localize('com_ui_admin_retention_title', { defaultValue: 'Chat Retention' })}
        </h3>
        <p className="mt-0.5 text-sm text-text-secondary">
          {localize('com_ui_admin_retention_desc', {
            defaultValue:
              'Set how many days standard conversations remain available before automatic deletion.',
          })}
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-[180px,auto] lg:items-end">
        <div>
          <label
            htmlFor="retention-days"
            className="mb-1 block text-xs uppercase tracking-wide text-text-secondary"
          >
            {localize('com_ui_admin_retention_days_label', { defaultValue: 'Retention Days' })}
          </label>
          <Input
            id="retention-days"
            type="number"
            min="1"
            max="365"
            step="1"
            value={draftValue}
            onChange={(e) => setDraftValue(e.target.value)}
            disabled={retentionQuery.isLoading || updateMutation.isLoading}
          />
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="submit"
            onClick={handleSave}
            disabled={retentionQuery.isLoading || updateMutation.isLoading || !isDirty || !isValid}
          >
            {updateMutation.isLoading ? <Spinner className="h-4 w-4" /> : localize('com_ui_save')}
          </Button>
          {retentionQuery.data?.updatedAt ? (
            <div className="text-xs text-text-secondary">
              {localize('com_ui_admin_retention_updated', {
                defaultValue: 'Last updated: {{date}}',
                date: new Date(retentionQuery.data.updatedAt).toLocaleString(),
              })}
            </div>
          ) : null}
        </div>
      </div>

      <p className="mt-2 text-xs text-text-secondary">
        {localize('com_ui_admin_retention_notice_preview', {
          defaultValue: 'Users will see this limit in the chat composer in English and French.',
        })}
      </p>

      {retentionQuery.isError && (
        <div className="mt-3 text-sm text-text-secondary">
          {localize('com_ui_admin_retention_load_error', {
            defaultValue: 'Failed to load retention settings.',
          })}
        </div>
      )}
    </div>
  );
}

type ClassificationKey = 'protected_b' | 'unclassified';

type ClassificationPolicyDraft = {
  enabled: boolean;
  allowedModels: Record<string, string[]>;
  allowedTools: string[];
  allowActions: boolean;
  defaultAgentId?: string | null;
};

const emptyClassificationPolicy: ClassificationPolicyDraft = {
  enabled: false,
  allowedModels: {},
  allowedTools: [],
  allowActions: false,
  defaultAgentId: null,
};

const hasExplicitModelPolicy = (policy: ClassificationPolicyDraft, endpoint: string) =>
  Object.prototype.hasOwnProperty.call(policy.allowedModels, endpoint);

export function ClassificationPoliciesSection() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { agentsConfig } = useGetAgentsConfig();
  const protectedBQuery = useGetAdminProtectedBQuery();
  const updateMutation = useAdminUpdateProtectedBMutation();
  const [policies, setPolicies] = useState<Record<ClassificationKey, ClassificationPolicyDraft>>({
    protected_b: { ...emptyClassificationPolicy, defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026' },
    unclassified: { ...emptyClassificationPolicy, enabled: true },
  });
  const [cabinetConfidenceCaveatEnabled, setCabinetConfidenceCaveatEnabled] = useState(false);
  const actionsCapabilityEnabled =
    agentsConfig?.capabilities.includes(AgentCapabilities.actions) ?? false;
  const actionsDisabledReason = localize('com_ui_admin_requires_server_configuration', {
    defaultValue: 'This must be enabled in the server configuration.',
  });

  useEffect(() => {
    if (!protectedBQuery.data?.policies) {
      return;
    }

    setPolicies({
      protected_b: protectedBQuery.data.policies.protected_b ?? {
        ...emptyClassificationPolicy,
        defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
      },
      unclassified: {
        ...(protectedBQuery.data.policies.unclassified ?? { ...emptyClassificationPolicy }),
        enabled: true,
      },
    });
    setCabinetConfidenceCaveatEnabled(protectedBQuery.data.cabinetConfidenceCaveatEnabled === true);
  }, [protectedBQuery.data]);

  const updatePolicy = (
    classification: ClassificationKey,
    updater: (current: ClassificationPolicyDraft) => ClassificationPolicyDraft,
  ) => {
    setPolicies((current) => ({
      ...current,
      [classification]: updater(current[classification]),
    }));
  };

  const togglePolicyTool = (classification: ClassificationKey, toolId: string) => {
    updatePolicy(classification, (current) => ({
      ...current,
      allowedTools: current.allowedTools.includes(toolId)
        ? current.allowedTools.filter((tool) => tool !== toolId)
        : [...current.allowedTools, toolId],
    }));
  };

  const togglePolicyModel = (
    classification: ClassificationKey,
    endpoint: string,
    endpointModels: string[],
    model: string,
  ) => {
    updatePolicy(classification, (current) => {
      const currentModels =
        classification === 'unclassified' && !hasExplicitModelPolicy(current, endpoint)
          ? endpointModels
          : (current.allowedModels[endpoint] ?? []);
      const nextModelSet = new Set(currentModels);

      if (nextModelSet.has(model)) {
        nextModelSet.delete(model);
      } else {
        nextModelSet.add(model);
      }

      const nextModels = [...nextModelSet];
      const nextAllowedModels = { ...current.allowedModels };

      if (
        classification === 'unclassified' &&
        nextModels.length === endpointModels.length &&
        endpointModels.every((value) => nextModelSet.has(value))
      ) {
        delete nextAllowedModels[endpoint];
      } else {
        nextAllowedModels[endpoint] = nextModels;
      }

      return {
        ...current,
        allowedModels: nextAllowedModels,
      };
    });
  };

  const handleSave = () => {
    updateMutation.mutate(
      {
        policies,
        cabinetConfidenceCaveatEnabled,
      },
      {
        onSuccess: () => {
          showToast({
            status: 'success',
            message: localize('com_ui_admin_protected_b_saved', {
              defaultValue: 'Protected B settings saved.',
            }),
          });
        },
        onError: () => {
          showToast({
            status: 'error',
            message: localize('com_ui_admin_protected_b_save_error', {
              defaultValue: 'Failed to save Protected B settings.',
            }),
          });
        },
      },
    );
  };

  const availableModels = protectedBQuery.data?.availableModels ?? {};
  const availableTools = protectedBQuery.data?.availableTools ?? [];
  const classificationKeys: ClassificationKey[] = ['protected_b', 'unclassified'];
  const updatedByLabel =
    protectedBQuery.data?.updatedByName && protectedBQuery.data?.updatedByEmail
      ? `${protectedBQuery.data.updatedByName} (${protectedBQuery.data.updatedByEmail})`
      : (protectedBQuery.data?.updatedByName ??
        protectedBQuery.data?.updatedByEmail ??
        protectedBQuery.data?.updatedBy);
  const sectionHeader = (
    <div className="mb-4">
      <h3 className="text-sm font-semibold text-text-primary">
        {localize('com_ui_admin_classification_policies_title', {
          defaultValue: 'Classification Policies',
        })}
      </h3>
      <p className="mt-0.5 text-sm text-text-secondary">
        {localize('com_ui_admin_classification_policies_desc', {
          defaultValue:
            'Configure which models, tools, and agent actions are available for each classification.',
        })}
      </p>
    </div>
  );

  if (protectedBQuery.isError) {
    return (
      <div className="rounded-xl border border-border-light p-4">
        {sectionHeader}
        <p role="alert">{localize('com_ui_admin_classification_models_load_error')}</p>
        <Button onClick={() => protectedBQuery.refetch()} disabled={protectedBQuery.isFetching}>
          {localize('com_ui_retry')}
        </Button>
      </div>
    );
  }

  if (protectedBQuery.data?.policies == null) {
    return (
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        {sectionHeader}
        <div className="flex items-center gap-2 text-sm text-text-secondary" role="status">
          <Spinner className="h-4 w-4" />
          <span>{localize('com_ui_loading')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
      {sectionHeader}

      <div className="grid gap-4 xl:grid-cols-2">
        {classificationKeys.map((classification) => {
          const policy = policies[classification];
          const visibleTools =
            classification === 'protected_b'
              ? availableTools.filter((toolId) => toolId !== 'web_search')
              : availableTools;
          const classificationLabel =
            classification === 'protected_b'
              ? localize('com_ui_classification_protected_b')
              : localize('com_ui_classification_unclassified');
          const enabledLabel = localize('com_ui_admin_protected_b_enabled', {
            defaultValue: 'Enable Protected B globally',
          });

          return (
            <div
              key={classification}
              className="rounded-lg border border-border-light bg-surface-primary p-4"
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-text-primary">
                    {classificationLabel}
                  </div>
                  <p className="mt-1 text-xs text-text-secondary">
                    {classification === 'protected_b'
                      ? localize('com_ui_admin_protected_b_desc', {
                          defaultValue:
                            'Configure the models and tools that can be used in Protected B chats and Protected B agents.',
                        })
                      : localize('com_ui_admin_unclassified_desc', {
                          defaultValue:
                            'Unclassified stays enabled. Models remain available by default unless you explicitly limit an endpoint here.',
                        })}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs text-text-secondary">
                  {classification === 'protected_b' ? (
                    <Switch
                      checked={policy.enabled}
                      onCheckedChange={(checked) =>
                        updatePolicy(classification, (current) => ({
                          ...current,
                          enabled: checked,
                        }))
                      }
                      aria-label={enabledLabel}
                    />
                  ) : null}
                </div>
              </div>

              <div
                className={`mb-4 flex items-center justify-between rounded-lg border border-border-light px-3 py-2 ${
                  actionsCapabilityEnabled ? '' : 'opacity-60'
                }`}
                title={!actionsCapabilityEnabled ? actionsDisabledReason : undefined}
              >
                <div>
                  <div className="text-sm font-medium text-text-primary">
                    {localize('com_ui_admin_allow_builder_actions', {
                      defaultValue: 'Allow actions in agent builder',
                    })}
                  </div>
                  <div className="text-xs text-text-secondary">
                    {localize('com_ui_admin_allow_builder_actions_desc', {
                      defaultValue:
                        'Controls whether admins and users can add API actions to agents in this classification.',
                    })}
                  </div>
                </div>
                <Switch
                  checked={policy.allowActions}
                  onCheckedChange={(checked) =>
                    updatePolicy(classification, (current) => ({
                      ...current,
                      allowActions: checked,
                    }))
                  }
                  disabled={!actionsCapabilityEnabled}
                  aria-label={localize('com_ui_admin_allow_builder_actions', {
                    defaultValue: 'Allow actions in agent builder',
                  })}
                />
              </div>

              {classification === 'protected_b' ? (
                <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-border-light px-3 py-2">
                  <div>
                    <div
                      id="cabinet-confidence-caveat-label"
                      className="text-sm font-medium text-text-primary"
                    >
                      {localize('com_ui_admin_cabinet_confidence_caveat')}
                    </div>
                    <div
                      id="cabinet-confidence-caveat-description"
                      className="text-xs text-text-secondary"
                    >
                      {localize('com_ui_admin_cabinet_confidence_caveat_desc')}
                    </div>
                  </div>
                  <Switch
                    checked={cabinetConfidenceCaveatEnabled}
                    onCheckedChange={setCabinetConfidenceCaveatEnabled}
                    aria-labelledby="cabinet-confidence-caveat-label"
                    aria-describedby="cabinet-confidence-caveat-description"
                  />
                </div>
              ) : null}

              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {localize('com_ui_admin_protected_b_models', {
                      defaultValue: 'Allowed Models',
                    })}
                  </div>
                  <div className="max-h-72 space-y-3 overflow-y-auto rounded-lg border border-border-light p-3">
                    {Object.entries(availableModels).map(([endpoint, models]) => (
                      <div key={`${classification}-${endpoint}`}>
                        <div className="mb-1 text-xs font-medium text-text-primary">{endpoint}</div>
                        <div className="space-y-1">
                          {models.map((model) => {
                            const checked =
                              classification === 'unclassified' &&
                              !hasExplicitModelPolicy(policy, endpoint)
                                ? true
                                : (policy.allowedModels[endpoint] ?? []).includes(model);

                            return (
                              <label
                                key={`${classification}-${endpoint}-${model}`}
                                className="flex items-center gap-2 text-sm"
                              >
                                <Switch
                                  checked={checked}
                                  onCheckedChange={() =>
                                    togglePolicyModel(classification, endpoint, models, model)
                                  }
                                  aria-label={`${classificationLabel} ${endpoint} ${model}`}
                                />
                                <span>{model}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {localize('com_ui_admin_protected_b_tools', { defaultValue: 'Allowed Tools' })}
                  </div>
                  <div className="space-y-1 rounded-lg border border-border-light p-3">
                    {visibleTools.map((toolId) => (
                      <label
                        key={`${classification}-${toolId}`}
                        className="flex items-center gap-2 text-sm"
                      >
                        <Switch
                          checked={policy.allowedTools.includes(toolId)}
                          onCheckedChange={() => togglePolicyTool(classification, toolId)}
                          aria-label={`${classificationLabel} ${toolId}`}
                        />
                        <span>{toolId}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex items-center gap-3">
        <Button
          variant="submit"
          onClick={handleSave}
          disabled={updateMutation.isLoading || protectedBQuery.isFetching}
        >
          {updateMutation.isLoading ? <Spinner className="h-4 w-4" /> : localize('com_ui_save')}
        </Button>
        <div className="text-xs text-text-secondary">
          {localize('com_ui_admin_classification_status', {
            defaultValue: 'Protected B: {{protectedB}} | Unclassified: {{unclassified}}',
            protectedB: policies.protected_b.enabled
              ? localize('com_ui_enabled', { defaultValue: 'Enabled' })
              : localize('com_ui_disabled', { defaultValue: 'Disabled' }),
            unclassified: policies.unclassified.enabled
              ? localize('com_ui_enabled', { defaultValue: 'Enabled' })
              : localize('com_ui_disabled', { defaultValue: 'Disabled' }),
          })}
        </div>
      </div>

      {(protectedBQuery.data?.updatedAt ?? updatedByLabel) ? (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
          {protectedBQuery.data?.updatedAt ? (
            <div>
              {localize('com_ui_admin_retention_updated', {
                defaultValue: 'Last updated: {{date}}',
                date: new Date(protectedBQuery.data.updatedAt).toLocaleString(),
              })}
            </div>
          ) : null}
          {updatedByLabel ? (
            <div>
              {localize('com_ui_admin_protected_b_updated_by', {
                defaultValue: 'Last changed by: {{user}}',
                user: updatedByLabel,
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// Main Security Component
export default function AdminCenterSecurity() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const securityQuery = useGetAdminSecurityOverviewQuery();
  const unbanMutation = useAdminUnbanUserMutation();

  const data = securityQuery.data;
  const isLoading = securityQuery.isLoading;

  const handleUnban = useCallback(
    (userId: string) => {
      unbanMutation.mutate(userId, {
        onSuccess: () => {
          showToast({ message: localize('com_ui_admin_unban_success'), status: 'success' });
          securityQuery.refetch();
        },
        onError: () => {
          showToast({ message: localize('com_ui_admin_unban_error'), status: 'error' });
        },
      });
    },
    [localize, unbanMutation, showToast, securityQuery],
  );

  return (
    <div className="flex flex-col gap-4 text-sm text-text-primary">
      {/* Header */}
      <div>
        <h2 className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_security')}
        </h2>
        <p className="text-sm text-text-secondary">{localize('com_ui_admin_security_desc')}</p>
      </div>

      {/* Error State */}
      {securityQuery.isError && (
        <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4 text-sm text-text-secondary">
          {localize('com_ui_admin_security_error')}
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <MetricCard
          label={localize('com_ui_admin_overview_users')}
          value={data?.totalUsers ?? 0}
          icon={Users}
          isLoading={isLoading}
        />
        <div
          className={cn(
            'bg-surface-secondary/40 hover:bg-surface-secondary/60 flex flex-col gap-1 rounded-xl border p-4 transition-colors',
            (data?.bannedUsersCount ?? 0) > 0 ? 'border-red-500/50' : 'border-border-light',
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_banned_users')}
            </span>
            <Ban
              className={cn(
                'h-4 w-4',
                (data?.bannedUsersCount ?? 0) > 0 ? 'text-red-500' : 'text-text-tertiary',
              )}
            />
          </div>
          <div className="mt-1">
            {isLoading ? (
              <div className="h-8 w-12 animate-pulse rounded bg-surface-tertiary" />
            ) : (
              <span
                className={cn(
                  'text-2xl font-semibold tabular-nums',
                  (data?.bannedUsersCount ?? 0) > 0 ? 'text-red-500' : 'text-text-primary',
                )}
              >
                {data?.bannedUsersCount ?? 0}
              </span>
            )}
          </div>
        </div>
        <MetricCard
          label={localize('com_ui_admin_auth_provider')}
          value="Entra ID"
          subtitle={localize('com_ui_admin_mfa_enforced')}
          icon={Key}
          isLoading={isLoading}
        />
      </div>

      {/* Grid: Banned Users + Auth Settings */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Banned Users Section */}
        <BannedUsersSection
          bannedUsers={data?.bannedUsers ?? []}
          bannedUsersCount={data?.bannedUsersCount ?? 0}
          isLoading={isLoading}
          onUnban={handleUnban}
          isUnbanning={unbanMutation.isLoading}
        />

        {/* Auth Settings Section */}
        <AuthSettingsSection />
      </div>

      <RetentionPolicySection />
      <ClassificationPoliciesSection />
      <GuardrailsEnablementSection />
      <GuardrailReviewerModelsSection />
      <ContentSafetyThresholdsSection />
      <JailbreakPolicySection />
    </div>
  );
}
