import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import { GitBranch, Sparkles, Users, Wrench } from 'lucide-react';
import { EModelEndpoint, Permissions, PermissionTypes } from 'librechat-data-provider';
import { ControlCombobox, useToastContext } from '@librechat/client';
import { useFormContext, useWatch } from 'react-hook-form';
import type { OnConnect, EdgeMouseHandler } from '@xyflow/react';
import type { GraphEdge, TMessage } from 'librechat-data-provider';
import type { AgentForm, OptionWithIcon } from '~/common';
import MessageIcon from '~/components/Share/MessageIcon';
import { useAgentsMapContext, useAgentPanelContext } from '~/Providers';
import { useHasAccess, useLocalize } from '~/hooks';
import { useListSkillsQuery } from '~/data-provider';
import useAgentCapabilities from '~/hooks/Agents/useAgentCapabilities';
import useAutoLayout from './useAutoLayout';
import NodePropertiesPanel from './NodePropertiesPanel';
import AgentNode from './AgentNode';
import HandoffEdge from './HandoffEdge';
import {
  getVisualChainStatus,
  getVisualHandoffStatus,
  MAX_VISUAL_CHAIN_AGENTS,
  MAX_VISUAL_HANDOFFS,
  removeItemAtIndex,
} from './canvasUtils';
import '@xyflow/react/dist/style.css';

const nodeTypes = { agent: AgentNode };
const edgeTypes = { handoff: HandoffEdge };

function VisualCapabilitySummary() {
  const localize = useLocalize();
  const { agentsConfig } = useAgentPanelContext();
  const { skillsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);
  const hasSkillsAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const skillsActive = useWatch<AgentForm, 'skills_enabled'>({ name: 'skills_enabled' });
  const rawSkills = useWatch<AgentForm, 'skills'>({ name: 'skills' });
  const subagents = useWatch<AgentForm, 'subagents'>({ name: 'subagents' });
  const tools = useWatch<AgentForm, 'tools'>({ name: 'tools' });
  const chainAgentIds = useWatch<AgentForm, 'agent_ids'>({ name: 'agent_ids' });
  const handoffEdges = useWatch<AgentForm, 'edges'>({ name: 'edges' });
  const executeCode = useWatch<AgentForm, 'execute_code'>({ name: 'execute_code' });
  const webSearch = useWatch<AgentForm, 'web_search'>({ name: 'web_search' });
  const fileSearch = useWatch<AgentForm, 'file_search'>({ name: 'file_search' });
  const artifacts = useWatch<AgentForm, 'artifacts'>({ name: 'artifacts' });
  const selectedSkillIds = useMemo(() => (Array.isArray(rawSkills) ? rawSkills : []), [rawSkills]);
  const canResolveSkillNames = skillsActive === true && skillsEnabled && hasSkillsAccess;
  const { data: skillsData } = useListSkillsQuery(
    { limit: 100 },
    { enabled: canResolveSkillNames && selectedSkillIds.length > 0 },
  );
  const skillNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const skill of skillsData?.skills ?? []) {
      map.set(skill._id, skill.name);
    }
    return map;
  }, [skillsData?.skills]);
  const selectedSkillNames = useMemo(
    () => selectedSkillIds.map((skillId) => skillNameMap.get(skillId) ?? skillId),
    [selectedSkillIds, skillNameMap],
  );

  const skillsValue =
    skillsActive === true
      ? selectedSkillNames.length > 0
        ? selectedSkillNames.join(', ')
        : `${localize('com_ui_enabled')} / ${localize('com_ui_all_proper')}`
      : localize('com_ui_disabled');
  const subagentIds = subagents?.agent_ids ?? [];
  const subagentsValue =
    subagents?.enabled === true
      ? [
          subagents.allowSelf !== false ? localize('com_ui_agent_subagents_allow_self') : null,
          subagentIds.length > 0 ? localize('com_ui_x_selected', { 0: subagentIds.length }) : null,
        ]
          .filter((value): value is string => value != null)
          .join(' / ') || localize('com_agents_builder_subagents_no_delegates')
      : localize('com_ui_disabled');
  const toolCount = tools?.length ?? 0;
  const capabilityCount = [executeCode, webSearch, fileSearch, artifacts].filter(Boolean).length;
  const workflowCount = (chainAgentIds?.length ?? 0) + (handoffEdges?.length ?? 0);

  return (
    <div className="bg-surface-primary/90 pointer-events-none absolute left-4 top-4 z-10 w-80 rounded-xl border border-border-light p-3 shadow-sm backdrop-blur">
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-text-tertiary">
        {localize('com_agents_builder_visual_summary_title')}
      </p>
      <div className="space-y-2">
        <VisualCapabilityRow
          icon={<Sparkles className="size-4" aria-hidden="true" />}
          label={localize('com_ui_skills')}
          value={skillsValue}
        />
        <VisualCapabilityRow
          icon={<Users className="size-4" aria-hidden="true" />}
          label={localize('com_ui_agent_subagents')}
          value={subagentsValue}
        />
        <VisualCapabilityRow
          icon={<Wrench className="size-4" aria-hidden="true" />}
          label={localize('com_agents_builder_tools_title')}
          value={
            toolCount > 0
              ? localize('com_ui_x_selected', { 0: toolCount })
              : localize('com_agents_builder_summary_no_tools')
          }
        />
        <VisualCapabilityRow
          icon={<GitBranch className="size-4" aria-hidden="true" />}
          label={localize('com_agents_builder_visual_workflow')}
          value={
            workflowCount > 0
              ? localize('com_ui_x_selected', { 0: workflowCount })
              : localize('com_ui_none')
          }
        />
        <VisualCapabilityRow
          icon={<Sparkles className="size-4" aria-hidden="true" />}
          label={localize('com_agents_builder_preview_capabilities')}
          value={
            capabilityCount > 0
              ? localize('com_ui_x_selected', { 0: capabilityCount })
              : localize('com_agents_builder_review_none_enabled')
          }
        />
      </div>
    </div>
  );
}

function VisualCapabilityRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="font-medium text-text-primary">{label}</p>
        <p className="truncate text-xs text-text-secondary" title={value}>
          {value}
        </p>
      </div>
    </div>
  );
}

function VisualCanvasInner({
  onSwitchTab,
}: {
  onSwitchTab: (tab: 'describe' | 'configure' | 'visual') => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { setValue } = useFormContext<AgentForm>();
  const currentAgentId = useWatch<AgentForm, 'id'>({ name: 'id' }) ?? '';
  const rawEdges = useWatch<AgentForm, 'edges'>({ name: 'edges' });
  const formEdges = useMemo<GraphEdge[]>(() => rawEdges ?? [], [rawEdges]);
  const rawChainIds = useWatch<AgentForm, 'agent_ids'>({ name: 'agent_ids' });
  const chainAgentIds = useMemo<string[]>(() => rawChainIds ?? [], [rawChainIds]);
  const agentsMap = useAgentsMapContext();
  const { fitView } = useReactFlow();

  const { nodes: layoutNodes, flowEdges } = useAutoLayout(
    formEdges,
    chainAgentIds,
    currentAgentId,
    agentsMap,
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(layoutNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(flowEdges);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  useEffect(() => {
    setEdges(flowEdges);
    const fitViewTimeout = window.setTimeout(
      () => fitView({ padding: 0.4, maxZoom: 1, duration: 300 }),
      50,
    );

    return () => window.clearTimeout(fitViewTimeout);
  }, [flowEdges, setEdges, fitView]);

  const agents = useMemo(() => (agentsMap ? Object.values(agentsMap) : []), [agentsMap]);
  const connectedAgentIds = useMemo(() => {
    const connectedIds = new Set(chainAgentIds);

    for (const edge of formEdges) {
      if (edge.from === currentAgentId && !Array.isArray(edge.to)) {
        connectedIds.add(edge.to);
      }
    }

    return connectedIds;
  }, [chainAgentIds, currentAgentId, formEdges]);

  const selectableAgents = useMemo(
    () =>
      agents
        .filter(
          (agent) => agent?.id && agent.id !== currentAgentId && !connectedAgentIds.has(agent.id),
        )
        .map(
          (agent) =>
            ({
              label: agent?.name ?? '',
              value: agent?.id ?? '',
              icon: (
                <MessageIcon
                  message={
                    {
                      endpoint: EModelEndpoint.agents,
                      isCreatedByUser: false,
                      iconURL: agent?.avatar?.filepath,
                    } as TMessage
                  }
                />
              ),
            }) as OptionWithIcon,
        ),
    [agents, connectedAgentIds, currentAgentId],
  );

  const nodeConnectionMap = useMemo(() => {
    const connectionMap = new Map<
      string,
      {
        connectionType: 'chain' | 'handoff' | 'direct';
        edgeIndex?: number;
        chainIndex?: number;
        canToggleToChain: boolean;
      }
    >();

    formEdges.forEach((edge, edgeIndex) => {
      const from = Array.isArray(edge.from) ? edge.from[0] : edge.from;
      const to = Array.isArray(edge.to) ? edge.to[0] : edge.to;

      if (from !== currentAgentId || !to || connectionMap.has(to)) {
        return;
      }

      const edgeType = edge.edgeType ?? 'handoff';
      connectionMap.set(to, {
        connectionType: edgeType,
        edgeIndex,
        canToggleToChain:
          edgeType === 'handoff' && !Array.isArray(edge.from) && !Array.isArray(edge.to),
      });
    });

    chainAgentIds.forEach((agentId, chainIndex) => {
      connectionMap.set(agentId, {
        connectionType: 'chain',
        chainIndex,
        canToggleToChain: true,
      });
    });

    return connectionMap;
  }, [chainAgentIds, currentAgentId, formEdges]);

  const showLimitToast = useCallback(
    (type: 'handoff' | 'chain') => {
      showToast({
        message:
          type === 'handoff'
            ? localize('com_ui_agent_handoff_max', { 0: MAX_VISUAL_HANDOFFS })
            : localize('com_ui_agent_chain_max', { 0: MAX_VISUAL_CHAIN_AGENTS }),
        status: 'warning',
      });
    },
    [localize, showToast],
  );

  const showDuplicateToast = useCallback(() => {
    showToast({
      message: localize('com_agents_visual_connection_exists'),
      status: 'warning',
    });
  }, [localize, showToast]);

  const handleConnect: OnConnect = useCallback(
    (connection) => {
      if (!connection.source || !connection.target || connection.source !== currentAgentId) {
        return;
      }

      const handoffStatus = getVisualHandoffStatus({
        currentAgentId,
        edges: formEdges,
        chainAgentIds,
        targetAgentId: connection.target,
      });

      if (handoffStatus === 'duplicate') {
        showDuplicateToast();
        return;
      }

      if (handoffStatus === 'max') {
        showLimitToast('handoff');
        return;
      }

      if (handoffStatus !== 'ok') {
        return;
      }

      const newEdge: GraphEdge = {
        from: currentAgentId,
        to: connection.target,
        edgeType: 'handoff',
      };
      setValue('edges', [...formEdges, newEdge], { shouldDirty: true });
    },
    [chainAgentIds, currentAgentId, formEdges, setValue, showDuplicateToast, showLimitToast],
  );

  const handleDeleteConnection = useCallback(
    (agentId: string) => {
      const connection = nodeConnectionMap.get(agentId);

      if (!connection) {
        return;
      }

      if (connection.connectionType === 'chain') {
        const nextChain = removeItemAtIndex(chainAgentIds, connection.chainIndex ?? -1);
        setValue('agent_ids', nextChain, { shouldDirty: true });
        return;
      }

      const nextEdges = formEdges.filter((_, index) => index !== connection.edgeIndex);
      setValue('edges', nextEdges, { shouldDirty: true });
    },
    [chainAgentIds, formEdges, nodeConnectionMap, setValue],
  );

  const handleToggleConnectionType = useCallback(
    (agentId: string) => {
      const connection = nodeConnectionMap.get(agentId);

      if (!connection) {
        return;
      }

      if (connection.connectionType === 'chain') {
        const handoffStatus = getVisualHandoffStatus({
          currentAgentId,
          edges: formEdges,
          chainAgentIds,
          targetAgentId: agentId,
          excludeChainIndex: connection.chainIndex,
        });

        if (handoffStatus === 'duplicate') {
          showDuplicateToast();
          return;
        }

        if (handoffStatus === 'max') {
          showLimitToast('handoff');
          return;
        }

        if (handoffStatus !== 'ok') {
          return;
        }

        const nextChain = removeItemAtIndex(chainAgentIds, connection.chainIndex ?? -1);
        setValue('agent_ids', nextChain, { shouldDirty: true });
        setValue(
          'edges',
          [...formEdges, { from: currentAgentId, to: agentId, edgeType: 'handoff' }],
          { shouldDirty: true },
        );
        return;
      }

      if (!connection.canToggleToChain) {
        return;
      }

      const chainStatus = getVisualChainStatus({
        currentAgentId,
        edges: formEdges,
        chainAgentIds,
        targetAgentId: agentId,
        excludeEdgeIndex: connection.edgeIndex,
      });

      if (chainStatus === 'duplicate') {
        showDuplicateToast();
        return;
      }

      if (chainStatus === 'max') {
        showLimitToast('chain');
        return;
      }

      if (chainStatus !== 'ok') {
        return;
      }

      const nextEdges = formEdges.filter((_, index) => index !== connection.edgeIndex);
      setValue('edges', nextEdges, { shouldDirty: true });
      setValue('agent_ids', [...chainAgentIds, agentId], { shouldDirty: true });
    },
    [
      chainAgentIds,
      currentAgentId,
      formEdges,
      nodeConnectionMap,
      setValue,
      showDuplicateToast,
      showLimitToast,
    ],
  );

  const handleAddChainAfter = useCallback(
    (agentId: string, nextAgentId: string) => {
      const connection = nodeConnectionMap.get(agentId);

      if (connection?.connectionType !== 'chain') {
        return;
      }

      const chainStatus = getVisualChainStatus({
        currentAgentId,
        edges: formEdges,
        chainAgentIds,
        targetAgentId: nextAgentId,
      });

      if (chainStatus === 'duplicate') {
        showDuplicateToast();
        return;
      }

      if (chainStatus === 'max') {
        showLimitToast('chain');
        return;
      }

      if (chainStatus !== 'ok') {
        return;
      }

      const insertIndex = (connection.chainIndex ?? -1) + 1;
      const nextChainIds = [
        ...chainAgentIds.slice(0, insertIndex),
        nextAgentId,
        ...chainAgentIds.slice(insertIndex),
      ];
      setValue('agent_ids', nextChainIds, { shouldDirty: true });
    },
    [
      chainAgentIds,
      currentAgentId,
      formEdges,
      nodeConnectionMap,
      setValue,
      showDuplicateToast,
      showLimitToast,
    ],
  );

  const handleEdgeClick: EdgeMouseHandler = useCallback(
    (_event, edge) => {
      const target = _event.target as HTMLElement;
      const targetAgentId = edge.target;

      if (target.closest('[data-edge-toggle]')) {
        handleToggleConnectionType(targetAgentId);
        return;
      }

      if (target.closest('[data-edge-delete]')) {
        handleDeleteConnection(targetAgentId);
      }
    },
    [handleDeleteConnection, handleToggleConnectionType],
  );

  const handleAddAgent = useCallback(
    (agentId: string) => {
      if (!agentId) {
        return;
      }

      const handoffStatus = getVisualHandoffStatus({
        currentAgentId,
        edges: formEdges,
        chainAgentIds,
        targetAgentId: agentId,
      });

      if (handoffStatus === 'duplicate') {
        showDuplicateToast();
        return;
      }

      if (handoffStatus === 'max') {
        showLimitToast('handoff');
        return;
      }

      if (handoffStatus !== 'ok') {
        return;
      }

      const newEdge: GraphEdge = {
        from: currentAgentId,
        to: agentId,
        edgeType: 'handoff',
      };
      setValue('edges', [...formEdges, newEdge], { shouldDirty: true });
    },
    [chainAgentIds, currentAgentId, formEdges, setValue, showDuplicateToast, showLimitToast],
  );

  const interactiveLayoutNodes = useMemo(
    () =>
      layoutNodes.map((node) => {
        const connection = nodeConnectionMap.get(node.id);

        return {
          ...node,
          data: {
            ...node.data,
            connectionType: connection?.connectionType,
            edgeIndex: connection?.edgeIndex,
            chainIndex: connection?.chainIndex,
            canToggleToChain: connection?.canToggleToChain,
            onDeleteConnection: handleDeleteConnection,
            onToggleConnectionType: handleToggleConnectionType,
            onAddChainAfter: handleAddChainAfter,
            chainAddOptions: selectableAgents,
          },
        };
      }),
    [
      handleAddChainAfter,
      handleDeleteConnection,
      handleToggleConnectionType,
      layoutNodes,
      nodeConnectionMap,
      selectableAgents,
    ],
  );

  useEffect(() => {
    setNodes(interactiveLayoutNodes);
  }, [interactiveLayoutNodes, setNodes]);

  const selectedAgent = selectedNodeId ? agentsMap?.[selectedNodeId] : undefined;

  return (
    <div className="relative flex h-full" data-visual-canvas="">
      <div className="min-w-0 flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onEdgeClick={handleEdgeClick}
          onNodeClick={(_e, node) => setSelectedNodeId(node.id)}
          onPaneClick={() => setSelectedNodeId(null)}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          fitViewOptions={{ padding: 0.4, maxZoom: 1 }}
          proOptions={{ hideAttribution: true }}
          className="bg-presentation"
        >
          <Background gap={16} size={1} className="!stroke-border-light" />
          <Controls
            className="!border-border-light !bg-surface-primary !shadow-sm [&>button]:!border-border-light [&>button]:!bg-surface-primary [&>button]:!text-text-secondary"
            style={{ bottom: 100 }}
          />
          <MiniMap
            className="!border-border-light !bg-surface-secondary"
            nodeStrokeColor="var(--border-medium)"
            nodeColor="var(--surface-primary)"
            maskColor="rgba(0,0,0,0.08)"
            style={{ bottom: 100 }}
          />
        </ReactFlow>
        <VisualCapabilitySummary />
        <div className="absolute bottom-20 left-1/2 z-10 w-64 -translate-x-1/2">
          <ControlCombobox
            isCollapsed={false}
            selectedValue=""
            setValue={handleAddAgent}
            items={selectableAgents}
            selectPlaceholder={localize('com_agents_visual_add_connection')}
            searchPlaceholder={localize('com_ui_search')}
            className="bg-surface-primary/90 border-border-medium shadow-sm backdrop-blur"
            ariaLabel={localize('com_agents_visual_add_connection')}
          />
        </div>
      </div>
      {selectedNodeId && selectedAgent && (
        <NodePropertiesPanel
          agent={selectedAgent}
          isCurrent={selectedNodeId === currentAgentId}
          onClose={() => setSelectedNodeId(null)}
          onGoToConfigure={() => onSwitchTab('configure')}
        />
      )}
    </div>
  );
}

export default function VisualCanvasPane({
  onSwitchTab,
}: {
  onSwitchTab: (tab: 'describe' | 'configure' | 'visual') => void;
}) {
  return (
    <ReactFlowProvider>
      <VisualCanvasInner onSwitchTab={onSwitchTab} />
    </ReactFlowProvider>
  );
}
