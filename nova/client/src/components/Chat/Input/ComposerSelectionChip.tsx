import { X } from 'lucide-react';
import type { AriaRole, ReactNode } from 'react';
import { cn } from '~/utils';

export type ComposerSelectionTone = 'intent' | 'context' | 'comparison';

const toneClasses: Record<ComposerSelectionTone, string> = {
  intent: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  context:
    'border border-cyan-200/80 bg-cyan-50 text-cyan-800 dark:border-cyan-800/70 dark:bg-cyan-950/40 dark:text-cyan-200',
  comparison:
    'border border-gc-navy/15 bg-gc-navy/10 text-gc-navy dark:border-gc-navy-light/25 dark:bg-gc-navy-light/15 dark:text-gc-navy-light',
};

const removeHoverClasses: Record<ComposerSelectionTone, string> = {
  intent: 'hover:bg-blue-100 dark:hover:bg-blue-900/60',
  context: 'hover:bg-cyan-100 dark:hover:bg-cyan-900/60',
  comparison: 'hover:bg-gc-navy/10 dark:hover:bg-gc-navy-light/15',
};

export default function ComposerSelectionChip({
  icon,
  label,
  removeLabel,
  onRemove,
  suffix,
  title,
  tone = 'context',
  role,
  className,
}: {
  icon: ReactNode;
  label: string;
  removeLabel: string;
  onRemove: () => void;
  suffix?: ReactNode;
  title?: string;
  tone?: ComposerSelectionTone;
  role?: AriaRole;
  className?: string;
}) {
  return (
    <span
      role={role}
      className={cn(
        'inline-flex min-w-0 max-w-full items-center gap-1 rounded-full px-2 py-1 text-xs font-medium',
        toneClasses[tone],
        className,
      )}
    >
      <span className="flex shrink-0 items-center" aria-hidden="true">
        {icon}
      </span>
      <span className="max-w-[12rem] truncate" title={title ?? label}>
        {label}
      </span>
      {suffix}
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        className={cn(
          '-my-1 -mr-1 ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
          removeHoverClasses[tone],
        )}
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </span>
  );
}
