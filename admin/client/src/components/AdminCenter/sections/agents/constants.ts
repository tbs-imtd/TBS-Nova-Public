import type { AgentGovernanceStatus, AgentVisibility } from 'librechat-data-provider';

export const STATUS_OPTIONS: AgentGovernanceStatus[] = [
  'draft',
  'in_review',
  'published',
  'archived',
  'disabled',
  'deleted',
];

export const VISIBILITY_OPTIONS: AgentVisibility[] = ['private', 'shared_only', 'marketplace'];

export type BadgeConfig = {
  labelKey: string;
  bg: string;
  text: string;
  border: string;
};

export const STATUS_CONFIG: Record<AgentGovernanceStatus, BadgeConfig> = {
  draft: {
    labelKey: 'com_ui_admin_agents_status_draft',
    bg: 'bg-surface-tertiary',
    text: 'text-text-secondary',
    border: 'border border-border-medium',
  },
  in_review: {
    labelKey: 'com_ui_admin_agents_status_in_review',
    bg: 'bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-400',
    border: 'border border-amber-500/30',
  },
  published: {
    labelKey: 'com_ui_admin_agents_status_published',
    bg: 'bg-emerald-500/15',
    text: 'text-emerald-700 dark:text-emerald-400',
    border: 'border border-emerald-500/30',
  },
  disabled: {
    labelKey: 'com_ui_admin_agents_status_disabled',
    bg: 'bg-red-500/15',
    text: 'text-red-700 dark:text-red-400',
    border: 'border border-red-500/30',
  },
  archived: {
    labelKey: 'com_ui_admin_agents_status_archived',
    bg: 'bg-surface-tertiary',
    text: 'text-text-tertiary',
    border: 'border border-border-medium',
  },
  deleted: {
    labelKey: 'com_ui_admin_agents_status_deleted',
    bg: 'bg-red-950/15',
    text: 'text-red-900 dark:text-red-300',
    border: 'border border-red-900/30',
  },
};

const VISIBILITY_BADGE_BG = 'bg-blue-500/15';
const VISIBILITY_BADGE_TEXT = 'text-blue-700 dark:text-blue-400';
const VISIBILITY_BADGE_BORDER = 'border border-blue-500/30';

export const VISIBILITY_CONFIG: Record<AgentVisibility, BadgeConfig> = {
  private: {
    labelKey: 'com_ui_admin_agents_visibility_private',
    bg: VISIBILITY_BADGE_BG,
    text: VISIBILITY_BADGE_TEXT,
    border: VISIBILITY_BADGE_BORDER,
  },
  shared_only: {
    labelKey: 'com_ui_admin_agents_visibility_shared',
    bg: VISIBILITY_BADGE_BG,
    text: VISIBILITY_BADGE_TEXT,
    border: VISIBILITY_BADGE_BORDER,
  },
  marketplace: {
    labelKey: 'com_ui_admin_agents_visibility_marketplace',
    bg: VISIBILITY_BADGE_BG,
    text: VISIBILITY_BADGE_TEXT,
    border: VISIBILITY_BADGE_BORDER,
  },
};

export const GOVERNANCE_EVENT_LABEL_KEYS: Record<string, string> = {
  published: 'com_ui_admin_agents_event_published',
  submitted_for_review: 'com_ui_admin_agents_event_submitted_for_review',
  archived: 'com_ui_admin_agents_event_archived',
  disabled: 'com_ui_admin_agents_event_disabled',
  re_enabled: 'com_ui_admin_agents_event_re_enabled',
  official_added: 'com_ui_admin_agents_event_official_added',
  official_removed: 'com_ui_admin_agents_event_official_removed',
  ownership_transferred: 'com_ui_admin_agents_event_ownership_transferred',
  visibility_changed: 'com_ui_admin_agents_event_visibility_changed',
  public_share_requested: 'com_ui_admin_agents_event_public_share_requested',
  public_share_request_cleared: 'com_ui_admin_agents_event_public_share_request_cleared',
  soft_deleted: 'com_ui_admin_agents_event_soft_deleted',
};

export type ActionConfig = {
  key: string;
  labelKey: string;
  variant: 'submit' | 'outline' | 'destructive';
  payload: Record<string, unknown>;
  requiresReason?: boolean;
};

export const ACTIONS_BY_STATUS: Record<AgentGovernanceStatus, ActionConfig[]> = {
  draft: [
    {
      key: 'publish',
      labelKey: 'com_ui_admin_agents_publish_marketplace',
      variant: 'submit',
      payload: { status: 'published', visibility: 'marketplace', disabledReason: null },
    },
    {
      key: 'archive',
      labelKey: 'com_ui_admin_agents_archive',
      variant: 'outline',
      payload: { status: 'archived' },
    },
  ],
  in_review: [
    {
      key: 'approve',
      labelKey: 'com_ui_admin_agents_approve',
      variant: 'submit',
      payload: { status: 'published', visibility: 'marketplace', disabledReason: null },
    },
    {
      key: 'reject',
      labelKey: 'com_ui_admin_agents_reject',
      variant: 'outline',
      payload: { status: 'draft' },
    },
    {
      key: 'archive',
      labelKey: 'com_ui_admin_agents_archive',
      variant: 'outline',
      payload: { status: 'archived' },
    },
  ],
  published: [
    {
      key: 'disable',
      labelKey: 'com_ui_admin_agents_disable',
      variant: 'destructive',
      payload: { status: 'disabled' },
      requiresReason: true,
    },
    {
      key: 'archive',
      labelKey: 'com_ui_admin_agents_archive',
      variant: 'outline',
      payload: { status: 'archived' },
    },
  ],
  disabled: [
    {
      key: 'reenable',
      labelKey: 'com_ui_admin_agents_reenable',
      variant: 'submit',
      payload: { status: 'published', disabledReason: null },
    },
    {
      key: 'archive',
      labelKey: 'com_ui_admin_agents_archive',
      variant: 'outline',
      payload: { status: 'archived' },
    },
  ],
  archived: [
    {
      key: 'restore',
      labelKey: 'com_ui_admin_agents_restore',
      variant: 'outline',
      payload: { status: 'draft' },
    },
    {
      key: 'publish',
      labelKey: 'com_ui_admin_agents_publish_marketplace',
      variant: 'submit',
      payload: { status: 'published', visibility: 'marketplace', disabledReason: null },
    },
  ],
  deleted: [],
};
