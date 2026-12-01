import { useState, useMemo } from 'react';
import { Search, ChevronRight } from 'lucide-react';
import type { TAdminUsageUser } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { formatCredits } from '~/utils';
import { cn } from '~/utils';

type TopConsumersListProps = {
  users: TAdminUsageUser[];
  totalUsers?: number;
  onUserClick?: (user: TAdminUsageUser) => void;
  onViewAllClick?: () => void;
  isLoading?: boolean;
};

function getUsageColor(percentage: number): string {
  if (percentage >= 100) return 'bg-red-500';
  if (percentage >= 90) return 'bg-amber-500';
  return 'bg-emerald-500';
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

function UserRow({
  user,
  rank,
  onClick,
}: {
  user: TAdminUsageUser;
  rank: number;
  onClick?: () => void;
}) {
  const quota = user.quota ?? 0;
  const usage = user.usage ?? 0;
  const percentage = quota > 0 ? Math.round((usage / quota) * 100) : 0;
  const barWidth = Math.min(100, percentage);

  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors',
        onClick ? 'cursor-pointer hover:bg-surface-secondary' : 'cursor-default',
      )}
    >
      <span className="w-5 text-xs font-medium text-text-tertiary">{rank}.</span>

      <div
        className={cn(
          'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-medium text-white',
          getAvatarColor(user.email),
        )}
      >
        {getInitials(user.name, user.email)}
      </div>

      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-text-primary">
          {user.name || user.email}
        </div>
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-tertiary">
            <div
              className={cn('h-full transition-all', getUsageColor(percentage))}
              style={{ width: `${barWidth}%` }}
            />
          </div>
          <span className="w-12 text-right text-xs tabular-nums text-text-secondary">
            {percentage}%
          </span>
        </div>
      </div>

      <div className="text-right">
        <div className="text-sm font-medium tabular-nums text-text-primary">
          {formatCredits(usage)}
        </div>
        <div className="text-xs text-text-tertiary">/ {formatCredits(quota)}</div>
      </div>

      {onClick && <ChevronRight className="h-4 w-4 flex-shrink-0 text-text-tertiary" />}
    </button>
  );
}

export default function TopConsumersList({
  users,
  totalUsers,
  onUserClick,
  onViewAllClick,
  isLoading,
}: TopConsumersListProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const localize = useLocalize();

  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return users;
    const query = searchQuery.toLowerCase();
    return users.filter(
      (user) =>
        user.name?.toLowerCase().includes(query) || user.email.toLowerCase().includes(query),
    );
  }, [users, searchQuery]);

  if (isLoading) {
    return (
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        <div className="mb-3 h-5 w-32 animate-pulse rounded bg-surface-tertiary" />
        <div className="mb-3 h-9 animate-pulse rounded-lg bg-surface-tertiary" />
        <div className="space-y-1">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-surface-tertiary" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
      <h3 className="mb-3 text-sm font-semibold text-text-primary">
        {localize('com_ui_admin_top_consumers')}
      </h3>

      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
        <input
          type="text"
          placeholder={localize('com_ui_admin_search_users_placeholder')}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full rounded-lg border border-border-light bg-surface-primary py-2 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-tertiary focus:border-border-heavy focus:outline-none"
        />
      </div>

      <div className="-mx-1 space-y-0.5">
        {filteredUsers.length > 0 ? (
          filteredUsers.map((user, index) => (
            <UserRow
              key={user.userId}
              user={user}
              rank={index + 1}
              onClick={onUserClick ? () => onUserClick(user) : undefined}
            />
          ))
        ) : (
          <div className="py-6 text-center text-sm text-text-secondary">
            {searchQuery
              ? localize('com_ui_admin_no_users_match_search')
              : localize('com_ui_admin_no_usage_data')}
          </div>
        )}
      </div>

      {onViewAllClick && totalUsers && totalUsers > users.length && (
        <button
          onClick={onViewAllClick}
          className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg border border-border-light py-2 text-sm text-text-secondary transition-colors hover:bg-surface-secondary hover:text-text-primary"
        >
          {localize('com_ui_admin_view_all_users', { count: totalUsers })}
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
