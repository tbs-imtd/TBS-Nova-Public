import { memo } from 'react';
import { BaseEdge, getBezierPath } from '@xyflow/react';
import { Wand2, X } from 'lucide-react';
import type { EdgeProps } from '@xyflow/react';
import { cn } from '~/utils';
import { useLocalize } from '~/hooks';
import type { ChainFlowEdge } from '../types';
import EdgeLabel, { EdgeActionButton } from './EdgeLabel';

/**
 * The deprecated `agent_ids` chain. Rendered muted and read-only — the canvas no
 * longer creates chain links — with a one-click migration to explicit `direct`
 * edges.
 */
function ChainEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<ChainFlowEdge>) {
  const localize = useLocalize();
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
        style={{ strokeDasharray: '2 5' }}
        className={cn(
          'transition-colors',
          selected ? '!stroke-surface-submit !stroke-2' : '!stroke-border-medium',
        )}
      />
      <EdgeLabel
        tone="chain"
        label={localize('com_agents_visual_edge_chain')}
        detail={localize('com_agents_visual_deprecated')}
        labelX={labelX}
        labelY={labelY}
      >
        {selected === true && data?.editable === true && (
          <>
            {typeof data.onMigrateChain === 'function' && (
              <EdgeActionButton
                onClick={() => data.onMigrateChain?.()}
                label={localize('com_agents_visual_convert_chain')}
              >
                <Wand2 className="size-3" aria-hidden="true" />
              </EdgeActionButton>
            )}
            <EdgeActionButton
              onClick={() => data.onDelete?.(data)}
              label={localize('com_agents_visual_remove_connection')}
              tone="danger"
            >
              <X className="size-3" aria-hidden="true" />
            </EdgeActionButton>
          </>
        )}
      </EdgeLabel>
    </>
  );
}

export default memo(ChainEdge);
