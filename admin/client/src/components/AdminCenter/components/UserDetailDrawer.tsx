import { useEffect, useRef } from 'react';
import { X, Mail, User } from 'lucide-react';
import type { TAdminUsageUser } from 'librechat-data-provider';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { formatCredits } from '~/utils';
import { cn } from '~/utils';

type UserDetailDrawerProps = {
  user: TAdminUsageUser | null;
  onClose: () => void;
  onAdjustQuota?: (user: TAdminUsageUser) => void;
  onViewProfile?: (user: TAdminUsageUser) => void;
};

type UsageStatus = 'over' | 'near' | 'on_track';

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

function getUsageColor(percentage: number): string {
  if (percentage >= 100) return 'text-red-500';
  if (percentage >= 90) return 'text-amber-500';
  return 'text-emerald-500';
}

function getBarColor(percentage: number): string {
  if (percentage >= 100) return 'bg-red-500';
  if (percentage >= 90) return 'bg-amber-500';
  return 'bg-emerald-500';
}

function getUsageStatus(percentage: number): UsageStatus {
  if (percentage >= 100) return 'over';
  if (percentage >= 90) return 'near';
  return 'on_track';
}

export default function UserDetailDrawer({
  user,
  onClose,
  onAdjustQuota,
  onViewProfile,
}: UserDetailDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const localize = useLocalize();

  // Close on escape key
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    if (user) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [user, onClose]);

  // Close on click outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (drawerRef.current && !drawerRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    if (user) {
      // Delay adding listener to prevent immediate close
      const timeout = setTimeout(() => {
        document.addEventListener('mousedown', handleClickOutside);
      }, 100);
      return () => {
        clearTimeout(timeout);
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [user, onClose]);

  if (!user) return null;

  const quota = user.quota ?? 0;
  const usage = user.usage ?? 0;
  const percentage = quota > 0 ? Math.round((usage / quota) * 100) : 0;
  const barWidth = Math.min(100, percentage);
  const usageStatus = getUsageStatus(percentage);
  const statusConfig = {
    over: {
      dotClassName: 'bg-red-500',
      textClassName: 'text-red-500',
      label: localize('com_ui_admin_over_quota_status'),
    },
    near: {
      dotClassName: 'bg-amber-500',
      textClassName: 'text-amber-500',
      label: localize('com_ui_admin_near_quota_status'),
    },
    on_track: {
      dotClassName: 'bg-emerald-500',
      textClassName: 'text-emerald-500',
      label: localize('com_ui_admin_on_track'),
    },
  }[usageStatus];

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-black/50 transition-opacity" />

      {/* Drawer */}
      <div
        ref={drawerRef}
        className="fixed bottom-0 right-0 top-0 z-50 w-full max-w-md overflow-y-auto bg-surface-primary shadow-2xl"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border-light bg-surface-primary px-6 py-4">
          <h2 className="text-lg font-semibold text-text-primary">
            {localize('com_ui_admin_user_details')}
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-text-secondary transition-colors hover:bg-surface-secondary hover:text-text-primary"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6">
          {/* User Info */}
          <div className="mb-6 flex items-center gap-4">
            <div
              className={cn(
                'flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-full text-xl font-semibold text-white',
                getAvatarColor(user.email),
              )}
            >
              {getInitials(user.name, user.email)}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-lg font-semibold text-text-primary">
                {user.name || localize('com_ui_admin_unknown_user')}
              </h3>
              <div className="flex items-center gap-1 text-sm text-text-secondary">
                <Mail className="h-3.5 w-3.5" />
                <span className="truncate">{user.email}</span>
              </div>
              {user.accountType && (
                <div className="mt-1">
                  <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-medium text-text-secondary">
                    {user.accountType}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Usage Stats */}
          <div className="bg-surface-secondary/40 mb-6 rounded-xl border border-border-light p-4">
            <h4 className="mb-3 text-xs font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_current_usage')}
            </h4>

            <div className="mb-3 flex items-baseline justify-between">
              <span className={cn('text-3xl font-bold tabular-nums', getUsageColor(percentage))}>
                {percentage}%
              </span>
              <span className="text-sm text-text-secondary">
                {localize('com_ui_admin_of_quota_used')}
              </span>
            </div>

            <div className="mb-3 h-3 overflow-hidden rounded-full bg-surface-tertiary">
              <div
                className={cn('h-full transition-all duration-500', getBarColor(percentage))}
                style={{ width: `${barWidth}%` }}
              />
            </div>

            <div className="flex justify-between text-sm">
              <span className="text-text-secondary">{localize('com_ui_used')}</span>
              <span className="font-medium tabular-nums text-text-primary">
                {formatCredits(usage)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-text-secondary">{localize('com_ui_admin_quota')}</span>
              <span className="font-medium tabular-nums text-text-primary">
                {formatCredits(quota)}
              </span>
            </div>
            <div className="mt-2 flex justify-between border-t border-border-light pt-2 text-sm">
              <span className="text-text-secondary">{localize('com_ui_admin_remaining')}</span>
              <span className="font-medium tabular-nums text-text-primary">
                {formatCredits(Math.max(0, quota - usage))}
              </span>
            </div>
          </div>

          {/* Status */}
          <div className="bg-surface-secondary/40 mb-6 rounded-xl border border-border-light p-4">
            <h4 className="mb-3 text-xs font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_status')}
            </h4>
            <div className="flex items-center gap-2">
              <div className={cn('h-2.5 w-2.5 rounded-full', statusConfig.dotClassName)} />
              <span className={cn('text-sm font-medium', statusConfig.textClassName)}>
                {statusConfig.label}
              </span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-2">
            {onAdjustQuota && (
              <Button variant="outline" className="w-full" onClick={() => onAdjustQuota(user)}>
                {localize('com_ui_admin_adjust_quota')}
              </Button>
            )}
            {onViewProfile && (
              <Button variant="outline" className="w-full" onClick={() => onViewProfile(user)}>
                <User className="mr-2 h-4 w-4" />
                {localize('com_ui_admin_view_full_profile')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
