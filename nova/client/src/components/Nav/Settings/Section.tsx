import type { ReactNode } from 'react';
import { cn } from '~/utils';

interface SectionProps {
  heading: string;
  danger?: boolean;
  children: ReactNode;
}

export default function Section({ heading, danger, children }: SectionProps) {
  return (
    <section className="mb-7">
      <h4
        className={cn(
          'mb-2 px-1 text-xs font-semibold uppercase tracking-wide',
          danger ? 'text-red-800 dark:text-red-300' : 'text-text-secondary',
        )}
      >
        {heading}
      </h4>
      <div
        className={cn(
          'divide-y divide-border-light overflow-hidden rounded-xl border text-sm text-text-primary',
          danger ? 'border-red-500/30' : 'border-border-light',
        )}
      >
        {children}
      </div>
    </section>
  );
}
