import { memo } from 'react';
import { BaseEdge, getBezierPath } from '@xyflow/react';
import { ArrowRight, ArrowRightLeft, MessageSquareQuote, Split, X } from 'lucide-react';
import type { EdgeProps } from '@xyflow/react';
import { cn } from '~/utils';
import { useLocalize } from '~/hooks';
import type { RoutedFlowEdge } from '../types';
import EdgeLabel, { EdgeActionButton } from './EdgeLabel';

function RoutedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<RoutedFlowEdge>) {
  const localize = useLocalize();
  const edgeType = data?.edgeType ?? 'handoff';
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });

  const label = localize(
    edgeType === 'direct' ? 'com_agents_visual_edge_direct' : 'com_agents_visual_edge_handoff',
  );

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
      <EdgeLabel
        tone={edgeType}
        label={label}
        detail={data?.description}
        labelX={labelX}
        labelY={labelY}
        /**
         * The routing difference is consequential — a handoff hands control over
         * when the model decides to, a direct edge always continues and can run
         * in parallel — so it gets a glyph rather than living only in a tooltip.
         */
        icon={
          edgeType === 'direct' ? (
            <Split className="size-2.5" aria-hidden="true" />
          ) : (
            <ArrowRight className="size-2.5" aria-hidden="true" />
          )
        }
      >
        {data?.hasPrompt === true && (
          <span
            className="flex size-4 items-center justify-center text-text-tertiary"
            title={localize('com_ui_agent_handoff_prompt')}
            aria-label={localize('com_ui_agent_handoff_prompt')}
          >
            <MessageSquareQuote className="size-3" aria-hidden="true" />
          </span>
        )}
        {selected === true && data?.editable === true && (
          <>
            {data.isFanOut !== true && (
              <EdgeActionButton
                onClick={() => data.onToggleEdgeType?.(data)}
                label={localize(
                  edgeType === 'direct'
                    ? 'com_agents_visual_switch_to_handoff'
                    : 'com_agents_visual_switch_to_direct',
                )}
              >
                <ArrowRightLeft className="size-3" aria-hidden="true" />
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

export default memo(RoutedEdge);
