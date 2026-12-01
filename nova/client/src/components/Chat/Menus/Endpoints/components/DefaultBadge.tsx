import React from 'react';
import { Pin } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export default function DefaultBadge({ className }: { className?: string }) {
  const localize = useLocalize();

  return (
    <span
      title={localize('com_ui_new_chat_default_label')}
      aria-label={localize('com_ui_new_chat_default_label')}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-border-light bg-surface-tertiary px-1.5 py-0.5 text-[10px] font-medium text-text-secondary',
        className,
      )}
    >
      <Pin className="size-3 shrink-0" aria-hidden="true" />
      <span className="capitalize">{localize('com_endpoint_default')}</span>
    </span>
  );
}
