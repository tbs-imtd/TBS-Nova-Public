import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath } from '@xyflow/react';
import { ArrowRightLeft, X } from 'lucide-react';
import type { EdgeProps } from '@xyflow/react';
import { cn } from '~/utils';
import { useLocalize } from '~/hooks';

function HandoffEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps) {
  const localize = useLocalize();
  const edgeType = ((data as { edgeType?: string })?.edgeType ?? 'handoff') as string;
  const canToggleToChain = Boolean((data as { canToggleToChain?: boolean })?.canToggleToChain);
  const isChain = edgeType === 'chain';
  let edgeLabel = localize('com_agents_visual_edge_handoff');
  if (isChain) {
    edgeLabel = localize('com_agents_visual_edge_chain');
  } else if (edgeType === 'direct') {
    edgeLabel = localize('com_agents_visual_edge_direct');
  }
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        className={cn(
          'transition-colors',
          selected ? '!stroke-surface-submit !stroke-2' : '!stroke-border-medium',
        )}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan pointer-events-auto absolute flex items-center gap-1"
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[10px] font-medium',
              edgeType === 'handoff' && 'bg-purple-500/10 text-purple-700 dark:text-purple-400',
              edgeType === 'direct' && 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
              isChain && 'bg-green-500/10 text-green-700 dark:text-green-400',
            )}
          >
            {edgeLabel}
          </span>
          {selected && (
            <>
              {(isChain || canToggleToChain) && (
                <button
                  type="button"
                  className="flex size-5 items-center justify-center rounded-full bg-surface-tertiary text-text-secondary shadow-sm transition-transform hover:scale-110 hover:bg-surface-hover"
                  data-edge-toggle={id}
                  title={
                    isChain
                      ? localize('com_agents_visual_switch_to_handoff')
                      : localize('com_agents_visual_switch_to_chain')
                  }
                >
                  <ArrowRightLeft className="size-3" />
                </button>
              )}
              <button
                type="button"
                className="flex size-5 items-center justify-center rounded-full bg-red-500 text-white shadow-sm transition-transform hover:scale-110"
                data-edge-delete={id}
              >
                <X className="size-3" />
              </button>
            </>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

export default memo(HandoffEdge);
