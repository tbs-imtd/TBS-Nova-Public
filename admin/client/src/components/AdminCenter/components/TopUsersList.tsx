import { User } from 'lucide-react';
import type { TAdminTopUser } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

type TopUsersListProps = {
  users: TAdminTopUser[];
  isLoading?: boolean;
};

function formatTokens(value: number): string {
  if (value >= 1000000) {
    return `${(value / 1000000).toFixed(1)}M`;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}K`;
  }
  return value.toString();
}

function getUsageBadgeClassName(isOverQuota: boolean, percent: number): string {
  if (isOverQuota) {
    return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
  }

  if (percent >= 80) {
    return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400';
  }

  return 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400';
}

export default function TopUsersList({ users, isLoading }: TopUsersListProps) {
  const localize = useLocalize();

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="h-8 w-8 animate-pulse rounded-full bg-surface-tertiary" />
            <div className="flex-1">
              <div className="h-4 w-32 animate-pulse rounded bg-surface-tertiary" />
              <div className="mt-1 h-3 w-20 animate-pulse rounded bg-surface-tertiary" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!users || users.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center text-sm text-text-secondary">
        {localize('com_ui_admin_no_user_data')}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {users.map((user) => {
        const percent = user.quota > 0 ? Math.round((user.usage / user.quota) * 100) : 0;
        const isOverQuota = user.usage > user.quota;

        return (
          <div
            key={user.userId}
            className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-surface-hover"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-tertiary text-text-secondary">
              <User className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-text-primary">
                {user.name || user.email}
              </div>
              <div className="text-xs text-text-secondary">
                {formatTokens(user.usage)} / {formatTokens(user.quota)}
              </div>
            </div>
            <div
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${getUsageBadgeClassName(
                isOverQuota,
                percent,
              )}`}
            >
              {percent}%
            </div>
          </div>
        );
      })}
    </div>
  );
}
