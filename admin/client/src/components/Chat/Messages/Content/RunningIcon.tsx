import { cn } from '~/utils';

export default function RunningIcon({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        // This compact badge keeps the running state lightweight and brand-consistent.
        'relative flex size-4 items-center justify-center rounded-full border border-gc-navy/25 bg-surface-primary text-gc-navy dark:border-gc-navy-light/35 dark:bg-surface-tertiary dark:text-gc-navy-light',
        className,
      )}
      data-testid="tool-call-running-icon"
    >
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        // Use transform-only motion for smooth, low-cost animation.
        className="size-2.5 [animation-duration:2.4s] motion-safe:animate-spin"
      >
        <path d="M12 2.75L14.1 9.9 21.25 12 14.1 14.1 12 21.25 9.9 14.1 2.75 12 9.9 9.9 12 2.75Z" />
      </svg>
    </span>
  );
}
