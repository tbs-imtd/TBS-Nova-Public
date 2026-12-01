import type { AgentGovernanceStatus, AgentVisibility } from 'librechat-data-provider';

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
