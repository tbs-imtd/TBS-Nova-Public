import { Button } from '@librechat/client';
import { ExternalLink, Lock, Trash2, X } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { renderAgentAvatar } from '~/utils';
import type { AgentNodeData, AgentRelation, CanvasEdgeData, CanvasNodeData } from '../types';
import type { SkillMetadata } from '../useCanvasGraph';
import type { SummaryFocus } from '../CanvasToolbar';
import AgentInspector from './AgentInspector';
import EdgeInspector from './EdgeInspector';
import { InfoField } from './InspectorSection';

interface NodeInspectorProps {
  persistedRootAgentId: string;
  /** Selected node data, when a node is selected. */
  nodeData?: CanvasNodeData;
  /** Selected edge data, when an edge is selected. */
  edgeData?: CanvasEdgeData;
  edgeSourceLabel?: string;
  edgeTargetLabel?: string;
  skillMetadata: Map<string, SkillMetadata>;
  /** Section to auto-open, set when a toolbar summary pill is clicked. */
  focus?: SummaryFocus;
  /** Undo-aware skill removal, owned by the pane. */
  onRemoveSkill: (skillId: string) => void;
  onClose: () => void;
  onGoToConfigure: () => void;
  onOpenAgent: (agentId: string) => void;
  onRemoveAgent: (agentId: string) => void;
  onDeleteEdge: () => void;
  onToggleEdgeType: () => void;
  onMigrateChain: () => void;
}

const RELATION_LABEL_KEYS: Record<AgentRelation, string> = {
  current: 'com_agents_visual_current_agent',
  handoff: 'com_agents_visual_edge_handoff',
  direct: 'com_agents_visual_edge_direct',
  spawn: 'com_agents_visual_edge_spawn',
  chain: 'com_agents_visual_edge_chain',
};

export default function NodeInspector({
  persistedRootAgentId,
  nodeData,
  edgeData,
  edgeSourceLabel,
  edgeTargetLabel,
  skillMetadata,
  focus,
  onRemoveSkill,
  onClose,
  onGoToConfigure,
  onOpenAgent,
  onRemoveAgent,
  onDeleteEdge,
  onToggleEdgeType,
  onMigrateChain,
}: NodeInspectorProps) {
  const localize = useLocalize();
  const agentData = nodeData?.kind === 'agent' ? (nodeData as AgentNodeData) : undefined;

  const title = edgeData
    ? localize('com_agents_visual_connection_properties')
    : localize('com_agents_visual_node_properties');
  const childAttachments = !agentData?.isCurrent ? agentData?.attachments : undefined;
  const childSkills =
    childAttachments?.allSkills === true
      ? localize('com_agents_visual_all_skills')
      : childAttachments?.skills.map((skill) => skill.label).join(', ');
  const childTools = childAttachments?.tools.map((tool) => tool.label).join(', ');
  const childCapabilities = childAttachments?.capabilities
    .map((capability) => capability.label)
    .join(', ');
  const hasChildSummary =
    agentData?.canEdit === true &&
    (Boolean(childSkills) ||
      Boolean(childTools) ||
      Boolean(childCapabilities) ||
      (agentData.subagentCount ?? 0) > 0);
  const removeLabel = localize(
    (agentData?.connectionCount ?? 0) > 1
      ? 'com_agents_visual_remove_all_connections'
      : 'com_agents_visual_remove_connection',
  );

  return (
    <aside
      /**
       * Floats over the canvas rather than sitting beside it. As a flex sibling
       * it took 320px of a 1280px window, leaving the graph 592px and pushing
       * most nodes out of view.
       */
      className="absolute right-0 top-0 z-20 flex h-full w-80 flex-col border-l border-border-light bg-surface-primary shadow-2xl"
      aria-label={title}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border-light px-4 py-3">
        <h3 className="min-w-0 truncate text-sm font-semibold text-text-primary">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-text-secondary transition-colors hover:bg-surface-hover"
          aria-label={localize('com_ui_close')}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {edgeData && (
          <EdgeInspector
            data={edgeData}
            sourceLabel={edgeSourceLabel ?? ''}
            targetLabel={edgeTargetLabel ?? ''}
            onDelete={onDeleteEdge}
            onToggleEdgeType={onToggleEdgeType}
            onMigrateChain={onMigrateChain}
          />
        )}

        {agentData && (
          <div className="space-y-4">
            <div className="flex flex-col items-center">
              {renderAgentAvatar(agentData.agent, { size: 'lg' })}
              <p className="mt-2 text-center text-base font-semibold text-text-primary">
                {agentData.label}
              </p>
              <div className="mt-1 flex flex-wrap justify-center gap-1">
                {agentData.relations.map((relation) => (
                  <span
                    key={relation}
                    className="rounded-full bg-surface-secondary px-2.5 py-0.5 text-xs font-medium text-text-secondary"
                  >
                    {localize(RELATION_LABEL_KEYS[relation])}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-border-light bg-surface-secondary px-3 py-2.5">
              {agentData.modelBadge && (
                <InfoField
                  label={localize('com_agents_builder_preview_model')}
                  value={agentData.modelBadge}
                />
              )}
              {agentData.ownerAgentId && (
                <InfoField
                  label={localize('com_agents_visual_nested_under')}
                  value={agentData.ownerAgentLabel ?? agentData.ownerAgentId}
                />
              )}
            </div>

            {hasChildSummary && (
              <div className="space-y-2 rounded-xl border border-border-light px-3 py-2.5">
                {childSkills && <InfoField label={localize('com_ui_skills')} value={childSkills} />}
                {childTools && (
                  <InfoField
                    label={localize('com_agents_builder_tools_title')}
                    value={childTools}
                  />
                )}
                {childCapabilities && (
                  <InfoField
                    label={localize('com_agents_builder_capabilities_heading')}
                    value={childCapabilities}
                  />
                )}
                {(agentData.subagentCount ?? 0) > 0 && (
                  <InfoField
                    label={localize('com_ui_agent_subagents')}
                    value={String(agentData.subagentCount)}
                  />
                )}
              </div>
            )}

            {agentData.isCurrent ? (
              <AgentInspector
                agentId={persistedRootAgentId}
                skillMetadata={skillMetadata}
                focus={focus}
                onRemoveSkill={onRemoveSkill}
                onGoToConfigure={onGoToConfigure}
              />
            ) : (
              <div className="space-y-3">
                {!agentData.canEdit && (
                  <p className="flex items-start gap-2 rounded-lg border border-border-light bg-surface-secondary px-2.5 py-2 text-xs text-text-secondary">
                    <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {localize('com_agents_visual_expand_forbidden')}
                  </p>
                )}
                <p className="text-xs text-text-secondary">
                  {localize(
                    agentData.canEdit
                      ? 'com_agents_visual_child_readonly'
                      : 'com_agents_visual_child_view_only',
                  )}
                </p>
                {agentData.canEdit && (
                  <Button
                    variant="outline"
                    onClick={() => onOpenAgent(agentData.agentId)}
                    className="w-full rounded-xl"
                  >
                    <ExternalLink className="mr-1.5 size-3.5" aria-hidden="true" />
                    {localize('com_agents_visual_open_agent')}
                  </Button>
                )}
                {!agentData.ownerAgentId && agentData.connectionCount > 0 && (
                  <Button
                    variant="destructive"
                    onClick={() => onRemoveAgent(agentData.agentId)}
                    className="w-full rounded-xl"
                  >
                    <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                    {removeLabel}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
