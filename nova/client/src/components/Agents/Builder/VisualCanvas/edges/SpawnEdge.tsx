import { memo } from 'react';
import { BaseEdge, getBezierPath } from '@xyflow/react';
import { X } from 'lucide-react';
import type { EdgeProps } from '@xyflow/react';
import { cn } from '~/utils';
import { useLocalize } from '~/hooks';
import type { SpawnFlowEdge } from '../types';
import EdgeLabel, { EdgeActionButton } from './EdgeLabel';

const SELF_LOOP_RADIUS = 34;

/**
 * Builds a closed loop above the node for `subagents.allowSelf`. `getBezierPath`
 * degenerates when source and target coincide, so the self-loop is drawn
 * explicitly.
 */
function selfLoopPath(x: number, y: number): [string, number, number] {
  const path = [
    `M ${x} ${y}`,
    `C ${x + SELF_LOOP_RADIUS * 1.6} ${y - SELF_LOOP_RADIUS}`,
    `${x - SELF_LOOP_RADIUS * 1.6} ${y - SELF_LOOP_RADIUS}`,
    `${x} ${y}`,
  ].join(' ');

  return [path, x, y - SELF_LOOP_RADIUS * 0.75];
}

function SpawnEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<SpawnFlowEdge>) {
  const localize = useLocalize();
  const isSelf = data?.isSelf === true || source === target;

  const [edgePath, labelX, labelY] = isSelf
    ? selfLoopPath(sourceX, sourceY)
    : getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{ strokeDasharray: '6 4' }}
        className={cn(
          'transition-colors',
          selected ? '!stroke-surface-submit !stroke-2' : '!stroke-amber-400',
        )}
      />
      <EdgeLabel
        tone="spawn"
        label={localize(
          isSelf ? 'com_ui_agent_subagents_allow_self' : 'com_agents_visual_edge_spawn',
        )}
        labelX={labelX}
        labelY={labelY}
      >
        {selected === true && data?.editable === true && (
          <EdgeActionButton
            onClick={() => data.onDelete?.(data)}
            label={localize('com_agents_visual_remove_subagent')}
            tone="danger"
          >
            <X className="size-3" aria-hidden="true" />
          </EdgeActionButton>
        )}
      </EdgeLabel>
    </>
  );
}

export default memo(SpawnEdge);
