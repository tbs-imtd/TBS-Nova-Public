import { EdgeLabelRenderer } from '@xyflow/react';
import { cn } from '~/utils';

export type EdgeTone = 'handoff' | 'direct' | 'spawn' | 'chain';

const TONE_CLASSES: Record<EdgeTone, string> = {
  handoff: 'bg-purple-500/10 text-purple-700 dark:text-purple-400',
  direct: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  spawn: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  chain: 'bg-surface-tertiary text-text-secondary',
};

/**
 * Shared label + action rail for canvas edges. Actions are real buttons with
 * their own handlers, so no DOM-walking dispatch is needed on the canvas.
 */
export default function EdgeLabel({
  tone,
  label,
  labelX,
  labelY,
  detail,
  icon,
  children,
}: {
  tone: EdgeTone;
  label: string;
  labelX: number;
  labelY: number;
  /** Secondary text, e.g. a handoff description. */
  detail?: string;
  /** Glyph distinguishing the edge semantics at a glance. */
  icon?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <EdgeLabelRenderer>
      <div
        className="nodrag nopan pointer-events-auto absolute flex items-center gap-1"
        style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
      >
        <span
          className={cn(
            'flex max-w-[180px] items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium',
            TONE_CLASSES[tone],
          )}
          title={detail ? `${label} — ${detail}` : label}
        >
          {icon}
          <span className="truncate">
            {label}
            {detail ? ` · ${detail}` : ''}
          </span>
        </span>
        {children}
      </div>
    </EdgeLabelRenderer>
  );
}

export function EdgeActionButton({
  onClick,
  label,
  tone = 'neutral',
  children,
}: {
  onClick: () => void;
  label: string;
  tone?: 'neutral' | 'danger';
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={cn(
        'flex size-5 items-center justify-center rounded-full shadow-sm transition-transform hover:scale-110',
        tone === 'danger'
          ? 'bg-red-500 text-white'
          : 'bg-surface-tertiary text-text-secondary hover:bg-surface-hover',
      )}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}
