import { memo, useEffect, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { ArrowRightLeft, Plus, Trash2 } from 'lucide-react';
import { ControlCombobox } from '@librechat/client';
import type { Node, NodeProps } from '@xyflow/react';
import { cn, renderAgentAvatar } from '~/utils';
import { useLocalize } from '~/hooks';
import type { AgentNodeData } from './useAutoLayout';

type AgentFlowNode = Node<AgentNodeData, 'agent'>;

function AgentNode({ data, selected }: NodeProps<AgentFlowNode>) {
  const localize = useLocalize();
  const [isAddChainOpen, setIsAddChainOpen] = useState(false);
  const {
    agent,
    label,
    isCurrent,
    isChainMember,
    connectionType,
    canToggleToChain,
    onDeleteConnection,
    onToggleConnectionType,
    onAddChainAfter,
    chainAddOptions,
  } = data;
  const providerLabel =
    typeof agent?.provider === 'string'
      ? agent.provider
      : ((agent?.provider as { label?: string })?.label ?? '');
  const modelBadge = [providerLabel, agent?.model].filter(Boolean).join(' / ');
  const canToggleConnectionType = connectionType === 'chain' || Boolean(canToggleToChain);
  const showNodeActions = selected && !isCurrent && Boolean(connectionType);
  const showAddChainControl = showNodeActions && isChainMember && Boolean(onAddChainAfter);
  const chainOptions = chainAddOptions ?? [];

  useEffect(() => {
    if (!selected) {
      setIsAddChainOpen(false);
    }
  }, [selected]);

  return (
    <div
      className={cn(
        'relative overflow-visible rounded-xl border bg-surface-primary px-4 py-3 shadow-sm transition-shadow hover:shadow-md',
        isCurrent && 'ring-surface-submit/30 border-surface-submit ring-2',
        !isCurrent && isChainMember && 'border-green-400 ring-1 ring-green-400/30',
        !isCurrent && !isChainMember && 'border-border-light',
      )}
      style={{ width: 200 }}
    >
      {showNodeActions && (
        <div className="nodrag nopan absolute -right-12 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-2">
          {canToggleConnectionType && (
            <button
              type="button"
              className="flex size-8 items-center justify-center rounded-full border border-border-light bg-surface-primary text-text-secondary shadow-sm transition hover:scale-105 hover:bg-surface-hover"
              onClick={() => onToggleConnectionType?.(agent?.id ?? '')}
              title={
                connectionType === 'chain'
                  ? localize('com_agents_visual_switch_to_handoff')
                  : localize('com_agents_visual_switch_to_chain')
              }
            >
              <ArrowRightLeft className="size-4" />
            </button>
          )}
          {showAddChainControl && (
            <button
              type="button"
              className="flex size-8 items-center justify-center rounded-full border border-border-light bg-surface-primary text-text-secondary shadow-sm transition hover:scale-105 hover:bg-surface-hover"
              onClick={() => setIsAddChainOpen((open) => !open)}
              title={localize('com_agents_visual_add_chain_after')}
            >
              <Plus className="size-4" />
            </button>
          )}
          <button
            type="button"
            className="flex size-8 items-center justify-center rounded-full border border-red-200 bg-white text-red-500 shadow-sm transition hover:scale-105 hover:bg-red-50"
            onClick={() => onDeleteConnection?.(agent?.id ?? '')}
            title={localize('com_ui_delete')}
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      )}
      <Handle type="target" position={Position.Top} className="!bg-border-medium" />
      <div className="flex items-center gap-2.5">
        {renderAgentAvatar(agent, { size: 'sm' })}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-text-primary">{label}</p>
          {modelBadge && <p className="truncate text-[10px] text-text-tertiary">{modelBadge}</p>}
        </div>
      </div>
      {isCurrent && (
        <div className="mt-1.5 text-center text-[10px] font-medium uppercase tracking-wider text-surface-submit">
          {localize('com_agents_visual_current')}
        </div>
      )}
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={isCurrent}
        className="!bg-border-medium"
      />
      {showAddChainControl && isAddChainOpen && chainOptions.length > 0 && (
        <div className="nodrag nopan absolute left-1/2 top-full z-10 mt-3 w-56 -translate-x-1/2">
          <ControlCombobox
            isCollapsed={false}
            selectedValue=""
            setValue={(nextAgentId) => {
              if (!nextAgentId) {
                return;
              }
              onAddChainAfter?.(agent?.id ?? '', nextAgentId);
              setIsAddChainOpen(false);
            }}
            items={chainOptions}
            ariaLabel={localize('com_agents_visual_add_chain_after')}
            selectPlaceholder={localize('com_agents_visual_add_chain_after')}
            searchPlaceholder={localize('com_ui_search')}
            className="border-border-medium bg-surface-primary shadow-lg"
          />
        </div>
      )}
    </div>
  );
}

export default memo(AgentNode);
