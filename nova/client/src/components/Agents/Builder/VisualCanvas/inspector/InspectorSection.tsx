import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '~/utils';

/** Collapsible block used to group inspector controls. */
export default function InspectorSection({
  title,
  icon,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className="rounded-xl border border-border-light bg-surface-secondary">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
      >
        {icon && (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-primary text-text-secondary">
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-text-primary">{title}</span>
          {summary && (
            <span className="block truncate text-xs text-text-secondary" title={summary}>
              {summary}
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            'size-4 shrink-0 text-text-secondary transition-transform',
            isOpen && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      {isOpen && <div className="border-t border-border-light px-3 py-3">{children}</div>}
    </div>
  );
}

export function InfoField({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-b border-border-light pb-2 last:border-b-0 last:pb-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">
        {label}
      </p>
      <p className="mt-0.5 break-words text-sm text-text-primary">{value}</p>
    </div>
  );
}
