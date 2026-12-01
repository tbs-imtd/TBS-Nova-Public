import { cn } from '~/utils';

interface PreviewBadgeProps {
  label: string;
  className?: string;
}

export default function PreviewBadge({ label, className }: PreviewBadgeProps) {
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none inline-flex whitespace-nowrap rounded-full border border-[#b7caff] bg-[#e3efff] px-1.5 py-0.5 text-[8px] font-bold uppercase leading-none tracking-wide text-[#365cbe] shadow-sm dark:border-[#8eaaf5]/40 dark:bg-[#304574] dark:text-[#d8e4ff]',
        className,
      )}
    >
      {label}
    </span>
  );
}
