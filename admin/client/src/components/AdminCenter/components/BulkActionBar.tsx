import { X } from 'lucide-react';
import { Button, Spinner } from '@librechat/client';
import { useLocalize } from '~/hooks';

export type BulkAction = {
  key: string;
  labelKey: string;
  variant?: 'default' | 'destructive' | 'secondary' | 'submit';
  isLoading?: boolean;
  onClick: () => void;
};

type BulkActionBarProps = {
  selectedCount: number;
  actions: BulkAction[];
  onClear: () => void;
};

export default function BulkActionBar({ selectedCount, actions, onClear }: BulkActionBarProps) {
  const localize = useLocalize();

  if (selectedCount === 0) {
    return null;
  }

  return (
    <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 transform">
      <div className="flex items-center gap-3 rounded-xl border border-border-light bg-surface-primary px-4 py-3 shadow-lg">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-medium text-white">
            {selectedCount}
          </div>
          <span className="text-sm text-text-primary">
            {localize('com_ui_admin_users_selected', { count: selectedCount })}
          </span>
        </div>

        <div className="h-4 w-px bg-border-light" />

        <div className="flex items-center gap-2">
          {actions.map((action) => (
            <Button
              key={action.key}
              size="sm"
              variant={action.variant ?? 'secondary'}
              onClick={action.onClick}
              disabled={action.isLoading}
            >
              {action.isLoading ? (
                <Spinner className="h-4 w-4" />
              ) : (
                localize(action.labelKey as Parameters<typeof localize>[0])
              )}
            </Button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClear}
          className="ml-1 rounded-md p-1 text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
          aria-label={localize('com_ui_cancel')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
