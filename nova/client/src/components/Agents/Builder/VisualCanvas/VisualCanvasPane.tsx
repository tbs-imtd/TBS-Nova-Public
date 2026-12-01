import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import {
  ReactFlow,
  Background,
  ControlButton,
  Controls,
  MiniMap,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import { LayoutGrid, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  EModelEndpoint,
  Permissions,
  PermissionTypes,
  AGENT_SELF_REFERENCE,
} from 'librechat-data-provider';
import { useToastContext } from '@librechat/client';
import type { OnConnect } from '@xyflow/react';
import type { GraphEdge, TMessage, TPlugin } from 'librechat-data-provider';
import type { AgentForm, OptionWithIcon } from '~/common';
import { AGENT_BUILDER_TOUR_ANCHORS } from '~/components/Tour/registry/agentBuilder';
import MessageIcon from '~/components/Share/MessageIcon';
import { SHOW_MCP_SECTION, SHOW_TOOLS_SECTION } from '~/components/SidePanel/Agents/featureFlags';
import { useAgentPanelContext } from '~/Providers';
import { useHasAccess, useLocalize } from '~/hooks';
import { useListSkillsQuery } from '~/data-provider';
import useAgentCapabilities from '~/hooks/Agents/useAgentCapabilities';
import useBuilderAgentFiles from '../useBuilderAgentFiles';
import { useAgentBuilderState } from '../useAgentBuilderState';
import CanvasEmptyState from './CanvasEmptyState';
import CanvasToolbar from './CanvasToolbar';
import type { SummaryFocus } from './CanvasToolbar';
import AgentNode from './nodes/AgentNode';
import RoutedEdge from './edges/RoutedEdge';
import SpawnEdge from './edges/SpawnEdge';
import ChainEdge from './edges/ChainEdge';
import NodeInspector from './inspector/NodeInspector';
import useCanvasAgents from './useCanvasAgents';
import type { CanvasAgentMeta, CanvasAgentsLookup } from './useCanvasAgents';
import useCanvasGraph, {
  MIN_FIT_ZOOM,
  computeFitViewport,
  measureCanvasBounds,
} from './useCanvasGraph';
import type { AgentFrame, CanvasVisibility, McpServerMeta, SkillMetadata } from './useCanvasGraph';
import useCanvasUndo from './useCanvasUndo';
import useCanvasViewState from './useCanvasViewState';
import { CanvasGeometryProvider, COMFORTABLE_GEOMETRY, COMPACT_GEOMETRY } from './geometry';
import { useCollapsedSidebarWhileMounted, useIsCompactCanvas } from './useCompactCanvas';
import useExpandedAgents from './useExpandedAgents';
import {
  MAX_VISUAL_SUBAGENTS,
  MAX_VISUAL_HANDOFFS,
  chainToDirectEdges,
  expandEdgeLegs,
  getVisualConnectionStatus,
  removeItemAtIndex,
  removeRoutedEdgeLeg,
  updateEdgeAt,
} from './canvasUtils';
import type {
  AgentNodeData,
  CanvasEdge,
  CanvasEdgeData,
  CanvasNode,
  CanvasNodeData,
  ChainEdgeData,
  ConnectionKind,
  RoutedEdgeData,
  SpawnEdgeData,
} from './types';
import '@xyflow/react/dist/style.css';

const nodeTypes = { agent: AgentNode };

const edgeTypes = {
  routed: RoutedEdge,
  spawn: SpawnEdge,
  chain: ChainEdge,
};

type Selection = { type: 'node'; id: string } | { type: 'edge'; id: string } | null;

/** Duration of the fit transition, also the window in which moves are ignored. */
const FIT_ANIMATION_MS = 300;
/** Width of the floating inspector (`w-80`), reserved when fitting the graph. */
const INSPECTOR_WIDTH_PX = 320;

function VisualCanvasInner({
  onSwitchTab,
}: {
  onSwitchTab: (tab: 'describe' | 'configure' | 'visual') => void;
}) {
  const localize = useLocalize();
  const { openForEditInTab } = useAgentBuilderState();
  const { showToast } = useToastContext();
  const { setValue, getValues, reset, formState } = useFormContext<AgentForm>();
  const { setViewport, zoomIn, zoomOut } = useReactFlow();
  /**
   * Many users run 1080p Windows laptops at 150% OS scaling, an effective
   * ~1080x650 viewport. There the sidebar takes a third of the width and the
   * floating chrome covered a third of the canvas, hiding nodes behind it.
   */
  const isCompact = useIsCompactCanvas();
  const geometry = isCompact ? COMPACT_GEOMETRY : COMFORTABLE_GEOMETRY;
  useCollapsedSidebarWhileMounted();
  const flowWrapperRef = useRef<HTMLDivElement | null>(null);
  /** Read inside the fit callback without making it depend on selection state. */
  const isInspectorOpenRef = useRef(false);
  const { agentsConfig, regularTools, mcpServersMap, availableMCPServers, actions } =
    useAgentPanelContext();

  const persistedRootAgentId = useWatch<AgentForm, 'id'>({ name: 'id' }) ?? '';
  const rootAgentId = persistedRootAgentId || AGENT_SELF_REFERENCE;
  const rootName = useWatch<AgentForm, 'name'>({ name: 'name' });
  const rootNameEn = useWatch<AgentForm, 'name_en'>({ name: 'name_en' });
  const rootNameFr = useWatch<AgentForm, 'name_fr'>({ name: 'name_fr' });
  const rootProvider = useWatch<AgentForm, 'provider'>({ name: 'provider' });
  const rootModel = useWatch<AgentForm, 'model'>({ name: 'model' });
  const rootCategory = useWatch<AgentForm, 'category'>({ name: 'category' });
  const rootVisualMode = useWatch<AgentForm, 'visualMode'>({ name: 'visualMode' });
  const rootIconKey = useWatch<AgentForm, 'iconKey'>({ name: 'iconKey' });
  const rootAgent = useWatch<AgentForm, 'agent'>({ name: 'agent' });
  const rawEdges = useWatch<AgentForm, 'edges'>({ name: 'edges' });
  const rawChainIds = useWatch<AgentForm, 'agent_ids'>({ name: 'agent_ids' });
  const subagents = useWatch<AgentForm, 'subagents'>({ name: 'subagents' });
  const skills = useWatch<AgentForm, 'skills'>({ name: 'skills' });
  const skillsActive = useWatch<AgentForm, 'skills_enabled'>({ name: 'skills_enabled' });
  const tools = useWatch<AgentForm, 'tools'>({ name: 'tools' });
  const artifacts = useWatch<AgentForm, 'artifacts'>({ name: 'artifacts' });
  const executeCode = useWatch<AgentForm, 'execute_code'>({ name: 'execute_code' });
  const webSearch = useWatch<AgentForm, 'web_search'>({ name: 'web_search' });
  const fileSearch = useWatch<AgentForm, 'file_search'>({ name: 'file_search' });

  const formEdges = useMemo<GraphEdge[]>(() => rawEdges ?? [], [rawEdges]);
  const chainAgentIds = useMemo<string[]>(() => rawChainIds ?? [], [rawChainIds]);
  const subagentIds = useMemo(() => subagents?.agent_ids ?? [], [subagents?.agent_ids]);

  const {
    skillsEnabled,
    subagentsEnabled,
    toolsEnabled,
    chainEnabled,
    codeEnabled,
    webSearchEnabled,
    artifactsEnabled,
    actionsEnabled,
    contextEnabled,
    fileSearchEnabled,
  } = useAgentCapabilities(agentsConfig?.capabilities);

  const hasSkillsAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });

  const showSkills = hasSkillsAccess && skillsEnabled;
  const showTools =
    (SHOW_TOOLS_SECTION && toolsEnabled) ||
    (SHOW_MCP_SECTION && (availableMCPServers?.length ?? 0) > 0);

  const visibility = useMemo<CanvasVisibility>(
    () => ({
      skills: showSkills,
      tools: showTools,
      capabilities:
        actionsEnabled ||
        codeEnabled ||
        webSearchEnabled ||
        artifactsEnabled ||
        contextEnabled ||
        fileSearchEnabled,
      /** Matches the Configure tab, which hides chain editing behind the same capability. */
      chain: chainEnabled,
      subagents: subagentsEnabled,
    }),
    [
      actionsEnabled,
      artifactsEnabled,
      chainEnabled,
      codeEnabled,
      contextEnabled,
      fileSearchEnabled,
      showSkills,
      showTools,
      subagentsEnabled,
      webSearchEnabled,
    ],
  );

  const { data: skillsData } = useListSkillsQuery({ limit: 100 }, { enabled: showSkills });
  const skillMetadata = useMemo(() => {
    const map = new Map<string, SkillMetadata>();
    for (const skill of skillsData?.skills ?? []) {
      map.set(skill._id, { name: skill.name, source: skill.source });
    }
    return map;
  }, [skillsData?.skills]);

  const toolLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const plugin of (regularTools ?? []) as TPlugin[]) {
      if (plugin.pluginKey) {
        map.set(plugin.pluginKey, plugin.name ?? plugin.pluginKey);
      }
    }
    return map;
  }, [regularTools]);

  const mcpServerMeta = useMemo(() => {
    const map = new Map<string, McpServerMeta>();
    for (const [serverName, server] of mcpServersMap ?? []) {
      map.set(serverName, {
        iconUrl: server.metadata?.icon,
        isConnected: server.isConnected,
      });
    }
    return map;
  }, [mcpServersMap]);

  const { contextFiles, knowledgeFiles } = useBuilderAgentFiles(persistedRootAgentId);
  const actionCountsByAgentId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const action of actions ?? []) {
      counts.set(action.agent_id, (counts.get(action.agent_id) ?? 0) + 1);
    }
    return counts;
  }, [actions]);
  const actionCount = persistedRootAgentId
    ? (actionCountsByAgentId.get(persistedRootAgentId) ?? 0)
    : 0;

  const root = useMemo<AgentFrame>(
    () => ({
      agentId: rootAgentId,
      edges: formEdges,
      chainAgentIds,
      subagents,
      skills,
      skillsEnabled: skillsActive,
      tools,
      actionCount: actionCount,
      artifacts,
      executeCode,
      webSearch,
      fileSearch,
      knowledgeCount: contextFiles.length + knowledgeFiles.length,
    }),
    [
      actionCount,
      artifacts,
      chainAgentIds,
      contextFiles.length,
      executeCode,
      fileSearch,
      formEdges,
      knowledgeFiles.length,
      rootAgentId,
      skills,
      skillsActive,
      subagents,
      tools,
      webSearch,
    ],
  );

  const persistedAgents = useCanvasAgents();
  const agents = useMemo<CanvasAgentsLookup>(() => {
    if (persistedRootAgentId) {
      return persistedAgents;
    }

    const draftAgent = typeof rootAgent === 'string' ? undefined : rootAgent;
    const draftName =
      rootNameEn?.trim() || rootNameFr?.trim() || rootName?.trim() || localize('com_ui_agent');
    let draftProvider: string | undefined;
    if (typeof rootProvider === 'string') {
      draftProvider = rootProvider;
    } else if (typeof rootProvider?.value === 'string') {
      draftProvider = rootProvider.value;
    }
    const draftMeta: CanvasAgentMeta = {
      id: rootAgentId,
      name: draftName,
      visual: {
        name: draftName,
        avatar: draftAgent?.avatar ?? null,
        visualMode: rootVisualMode,
        iconKey: rootIconKey,
        category: rootCategory,
        governance: draftAgent?.governance,
      },
      provider: draftProvider,
      model: rootModel ?? undefined,
      canEdit: true,
      isKnown: true,
    };

    return {
      get: (agentId: string) =>
        agentId === rootAgentId ? draftMeta : persistedAgents.get(agentId),
      all: persistedAgents.all,
      isLoading: persistedAgents.isLoading,
    };
  }, [
    localize,
    persistedAgents,
    persistedRootAgentId,
    rootAgent,
    rootAgentId,
    rootCategory,
    rootIconKey,
    rootModel,
    rootName,
    rootNameEn,
    rootNameFr,
    rootProvider,
    rootVisualMode,
  ]);
  const undoStack = useCanvasUndo(rootAgentId);
  const [selection, setSelection] = useState<Selection>(null);
  const [connectionKind, setConnectionKind] = useState<ConnectionKind>('handoff');
  const [activeFocus, setActiveFocus] = useState<SummaryFocus | undefined>(undefined);
  /** Reported by the toolbar once it has measured itself. */
  const [isToolbarCondensed, setIsToolbarCondensed] = useState(false);

  /**
   * Ordering matters: expansion state is an input to the graph (it decides which
   * child agents to fetch), while manual positions are applied to its output.
   */
  const {
    expandedAgentIds,
    toggleExpanded,
    onNodeDragStop,
    resetLayout,
    hasManualLayout,
    applyPositions,
  } = useCanvasViewState(persistedRootAgentId);

  const { childFrames, loadingAgentIds } = useExpandedAgents(expandedAgentIds, rootAgentId);
  const childFramesWithActionCounts = useMemo(() => {
    const frames = new Map<string, AgentFrame>();
    for (const [agentId, frame] of childFrames) {
      frames.set(agentId, {
        ...frame,
        actionCount: actionCountsByAgentId.get(agentId) ?? 0,
      });
    }
    return frames;
  }, [actionCountsByAgentId, childFrames]);

  const graph = useCanvasGraph({
    rootAgentId,
    root,
    childFrames: childFramesWithActionCounts,
    expandedAgentIds,
    loadingAgentIds,
    agents,
    skillMetadata,
    toolLabels,
    mcpServerMeta,
    visibility,
    localize,
    geometry,
  });

  const layoutNodes = useMemo(() => applyPositions(graph.nodes), [applyPositions, graph.nodes]);

  const showLimitToast = useCallback(
    (kind: ConnectionKind) => {
      showToast({
        message:
          kind === 'spawn'
            ? localize('com_ui_agent_subagents_max', { 0: MAX_VISUAL_SUBAGENTS })
            : localize('com_ui_agent_handoff_max', { 0: MAX_VISUAL_HANDOFFS }),
        status: 'warning',
      });
    },
    [localize, showToast],
  );

  const showDuplicateToast = useCallback(() => {
    showToast({ message: localize('com_agents_visual_connection_exists'), status: 'warning' });
  }, [localize, showToast]);

  const addConnection = useCallback(
    (kind: ConnectionKind, targetAgentId: string) => {
      if (!targetAgentId || !rootAgentId) {
        return;
      }

      const status = getVisualConnectionStatus({
        kind,
        currentAgentId: rootAgentId,
        edges: formEdges,
        chainAgentIds,
        subagentIds,
        targetAgentId,
      });

      if (status === 'duplicate') {
        showDuplicateToast();
        return;
      }

      if (status === 'max') {
        showLimitToast(kind);
        return;
      }

      if (status !== 'ok') {
        return;
      }

      undoStack.record('com_agents_visual_undo_add_connection');

      if (kind === 'spawn') {
        setValue(
          'subagents',
          {
            enabled: true,
            allowSelf: subagents?.allowSelf ?? true,
            agent_ids: [...subagentIds, targetAgentId],
          },
          { shouldDirty: true },
        );
        return;
      }

      setValue('edges', [...formEdges, { from: rootAgentId, to: targetAgentId, edgeType: kind }], {
        shouldDirty: true,
      });
    },
    [
      chainAgentIds,
      formEdges,
      rootAgentId,
      setValue,
      showDuplicateToast,
      showLimitToast,
      subagentIds,
      subagents?.allowSelf,
      undoStack,
    ],
  );

  const handleConnect: OnConnect = useCallback(
    (connection) => {
      if (!connection.source || !connection.target || connection.source !== rootAgentId) {
        return;
      }
      addConnection(connectionKind, connection.target);
    },
    [addConnection, connectionKind, rootAgentId],
  );

  const deleteRoutedEdge = useCallback(
    (data: RoutedEdgeData) => {
      undoStack.record('com_agents_visual_undo_remove_connection');
      setValue('edges', removeRoutedEdgeLeg(formEdges, data.edgeIndex, data.fromId, data.toId), {
        shouldDirty: true,
      });
      setSelection(null);
    },
    [formEdges, setValue, undoStack],
  );

  const toggleEdgeType = useCallback(
    (data: RoutedEdgeData) => {
      undoStack.record('com_agents_visual_undo_change_type');
      setValue(
        'edges',
        updateEdgeAt(formEdges, data.edgeIndex, {
          edgeType: data.edgeType === 'direct' ? 'handoff' : 'direct',
        }),
        { shouldDirty: true },
      );
    },
    [formEdges, setValue, undoStack],
  );

  const deleteSpawnEdge = useCallback(
    (data: SpawnEdgeData) => {
      undoStack.record('com_agents_visual_undo_remove_subagent');

      if (data.isSelf) {
        setValue(
          'subagents',
          { enabled: true, allowSelf: false, agent_ids: subagentIds },
          { shouldDirty: true },
        );
        setSelection(null);
        return;
      }

      setValue(
        'subagents',
        {
          enabled: true,
          allowSelf: subagents?.allowSelf ?? true,
          agent_ids: removeItemAtIndex(subagentIds, data.subagentIndex),
        },
        { shouldDirty: true },
      );
      setSelection(null);
    },
    [setValue, subagentIds, subagents?.allowSelf, undoStack],
  );

  const deleteChainEdge = useCallback(
    (data: ChainEdgeData) => {
      undoStack.record('com_agents_visual_undo_remove_connection');
      setValue('agent_ids', removeItemAtIndex(chainAgentIds, data.chainIndex), {
        shouldDirty: true,
      });
      setSelection(null);
    },
    [chainAgentIds, setValue, undoStack],
  );

  const migrateChain = useCallback(() => {
    if (chainAgentIds.length === 0) {
      return;
    }

    undoStack.record('com_agents_visual_undo_convert_chain');
    setValue(
      'edges',
      chainToDirectEdges({ currentAgentId: rootAgentId, chainAgentIds, edges: formEdges }),
      {
        shouldDirty: true,
      },
    );
    setValue('agent_ids', [], { shouldDirty: true });
    setSelection(null);
    showToast({ message: localize('com_agents_visual_chain_converted') });
  }, [chainAgentIds, formEdges, localize, rootAgentId, setValue, showToast, undoStack]);

  /** Removes every root-level connection pointing at an agent. */
  const removeAgentConnections = useCallback(
    (agentId: string) => {
      const legs = expandEdgeLegs(formEdges).filter(
        (leg) => leg.fromId === rootAgentId && leg.toId === agentId,
      );
      const connectionCount =
        legs.length +
        (subagentIds.includes(agentId) ? 1 : 0) +
        (chainAgentIds.includes(agentId) ? 1 : 0);

      if (connectionCount === 0) {
        return;
      }

      if (
        connectionCount > 1 &&
        !window.confirm(
          localize('com_agents_visual_remove_all_connections_confirm', {
            0: connectionCount,
          }),
        )
      ) {
        return;
      }

      undoStack.record('com_agents_visual_undo_remove_connection');

      if (legs.length > 0) {
        /** Descending index so an entry removal can't shift a pending index. */
        let nextEdges = formEdges;
        for (const leg of [...legs].sort((a, b) => b.edgeIndex - a.edgeIndex)) {
          nextEdges = removeRoutedEdgeLeg(nextEdges, leg.edgeIndex, leg.fromId, leg.toId);
        }
        setValue('edges', nextEdges, { shouldDirty: true });
      }

      if (subagentIds.includes(agentId)) {
        setValue(
          'subagents',
          {
            enabled: true,
            allowSelf: subagents?.allowSelf ?? true,
            agent_ids: subagentIds.filter((id) => id !== agentId),
          },
          { shouldDirty: true },
        );
      }

      if (chainAgentIds.includes(agentId)) {
        setValue(
          'agent_ids',
          chainAgentIds.filter((id) => id !== agentId),
          { shouldDirty: true },
        );
      }

      setSelection(null);
    },
    [
      chainAgentIds,
      formEdges,
      localize,
      rootAgentId,
      setValue,
      subagentIds,
      subagents?.allowSelf,
      undoStack,
    ],
  );

  /**
   * Passed into the inspector so removals there are undoable too. When skills
   * were canvas nodes this lived on the node; the inspector had its own copy that
   * bypassed the undo stack.
   */
  const removeSkill = useCallback(
    (skillId: string) => {
      undoStack.record('com_agents_visual_undo_remove_skill');
      const current = getValues('skills') ?? [];
      setValue(
        'skills',
        current.filter((id) => id !== skillId),
        { shouldDirty: true },
      );
    },
    [getValues, setValue, undoStack],
  );

  const openAgent = useCallback(
    (agentId: string) => {
      if (!agentId) {
        return;
      }

      if (formState.isDirty) {
        if (!window.confirm(localize('com_agents_builder_unsaved_confirm'))) {
          return;
        }
        reset();
      }

      openForEditInTab(agentId, 'visual');
    },
    [formState.isDirty, localize, openForEditInTab, reset],
  );

  /** Injects handlers into the derived graph without rebuilding the layout. */
  const interactiveNodes = useMemo(
    () =>
      layoutNodes.map((node) => {
        const data = node.data as AgentNodeData;
        return {
          ...node,
          data: {
            ...data,
            onToggleExpand: toggleExpanded,
            onOpenAgent: openAgent,
            onRemove: data.ownerAgentId ? undefined : removeAgentConnections,
          },
        } as CanvasNode;
      }),
    [layoutNodes, openAgent, removeAgentConnections, toggleExpanded],
  );

  const interactiveEdges = useMemo(
    () =>
      graph.edges.map((edge) => {
        if (edge.type === 'routed') {
          return {
            ...edge,
            data: {
              ...(edge.data as RoutedEdgeData),
              onDelete: deleteRoutedEdge,
              onToggleEdgeType: toggleEdgeType,
            },
          } as CanvasEdge;
        }

        if (edge.type === 'spawn') {
          return {
            ...edge,
            data: { ...(edge.data as SpawnEdgeData), onDelete: deleteSpawnEdge },
          } as CanvasEdge;
        }

        if (edge.type === 'chain') {
          return {
            ...edge,
            data: {
              ...(edge.data as ChainEdgeData),
              onDelete: deleteChainEdge,
              onMigrateChain: migrateChain,
            },
          } as CanvasEdge;
        }

        return edge;
      }),
    [deleteChainEdge, deleteRoutedEdge, deleteSpawnEdge, graph.edges, migrateChain, toggleEdgeType],
  );

  const selectedNode = useMemo(
    () =>
      selection?.type === 'node'
        ? interactiveNodes.find((node) => node.id === selection.id)
        : undefined,
    [interactiveNodes, selection],
  );

  const selectedEdge = useMemo(
    () =>
      selection?.type === 'edge'
        ? interactiveEdges.find((edge) => edge.id === selection.id)
        : undefined,
    [interactiveEdges, selection],
  );

  /** Drop a selection whose node or edge no longer exists after an edit. */
  useEffect(() => {
    if (selection && !selectedNode && !selectedEdge) {
      setSelection(null);
    }
  }, [selectedEdge, selectedNode, selection]);

  /**
   * react-flow needs its own node/edge state to report measured dimensions back
   * through `onNodesChange`. Passing derived arrays straight to `<ReactFlow>`
   * without a change handler leaves every node's `measured` size undefined, so
   * `getNodesBounds` comes back empty and `fitView` silently does nothing.
   * The derived graph stays the source of truth and is pushed in on change.
   */
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState<CanvasNode>(interactiveNodes);
  const [flowEdges, setFlowEdges, onEdgesChange] = useEdgesState<CanvasEdge>(interactiveEdges);

  useEffect(() => {
    setFlowNodes(interactiveNodes);
  }, [interactiveNodes, setFlowNodes]);

  useEffect(() => {
    setFlowEdges(interactiveEdges);
  }, [interactiveEdges, setFlowEdges]);

  const selectableAgents = useMemo<OptionWithIcon[]>(() => {
    const connectedIds = new Set<string>([rootAgentId]);

    if (connectionKind === 'spawn') {
      subagentIds.forEach((id) => connectedIds.add(id));
    } else {
      for (const leg of expandEdgeLegs(formEdges)) {
        if (leg.fromId === rootAgentId) {
          connectedIds.add(leg.toId);
        }
      }
      chainAgentIds.forEach((id) => connectedIds.add(id));
    }

    return agents.all
      .filter((agent) => !connectedIds.has(agent.id))
      .map((agent) => ({
        label: agent.name ?? agent.id,
        value: agent.id,
        icon: (
          <MessageIcon
            message={
              {
                endpoint: EModelEndpoint.agents,
                isCreatedByUser: false,
                iconURL: (agent.visual.avatar as { filepath?: string } | null)?.filepath,
              } as TMessage
            }
          />
        ),
      }));
  }, [agents.all, chainAgentIds, connectionKind, formEdges, rootAgentId, subagentIds]);

  const availableKinds = useMemo<ConnectionKind[]>(
    () => (visibility.subagents ? ['handoff', 'direct', 'spawn'] : ['handoff', 'direct']),
    [visibility.subagents],
  );

  /** Keep the selected kind valid if the subagents capability disappears. */
  useEffect(() => {
    if (!availableKinds.includes(connectionKind)) {
      setConnectionKind('handoff');
    }
  }, [availableKinds, connectionKind]);

  /**
   * Centres a set of nodes using bounds computed from our own layout geometry.
   *
   * `fitView` was resolving to an identity transform here because it depends on
   * react-flow's asynchronous measurement pass; driving `setViewport` from known
   * geometry is deterministic and unit-testable.
   */
  const fitNodesIntoView = useCallback(
    (nodes: CanvasNode[], maxZoom = 1, minZoom?: number) => {
      const container = flowWrapperRef.current;

      if (!container || nodes.length === 0) {
        return;
      }

      const viewport = computeFitViewport({
        bounds: measureCanvasBounds(nodes, geometry),
        viewWidth: container.clientWidth,
        viewHeight: container.clientHeight,
        maxZoom,
        minZoom,
        /** Keep the graph clear of the inspector, which floats over the canvas. */
        insetRight: isInspectorOpenRef.current ? INSPECTOR_WIDTH_PX : 0,
      });

      if (!viewport) {
        return;
      }

      fitAnimationUntilRef.current = performance.now() + FIT_ANIMATION_MS + 100;
      void setViewport(viewport, { duration: FIT_ANIMATION_MS });
    },
    [geometry, setViewport],
  );

  const fitGraphIntoView = useCallback(() => {
    fitNodesIntoView(graph.nodes);
  }, [fitNodesIntoView, graph.nodes]);

  /**
   * Explicit "fit everything" is allowed to zoom below the legible floor the
   * automatic fit respects — the user asked for the overview.
   */
  const handleFitAll = useCallback(() => {
    hasUserMovedViewportRef.current = true;
    fitNodesIntoView(graph.nodes, 1, MIN_FIT_ZOOM);
  }, [fitNodesIntoView, graph.nodes]);

  /**
   * Skills, tools and capabilities no longer have nodes of their own, so those
   * rows select the root agent and open its inspector section. Only the
   * agent-shaped rows have anything to frame on the canvas.
   */
  const handleSummaryFocus = useCallback(
    (focus: SummaryFocus) => {
      setActiveFocus(focus);
      setSelection({ type: 'node', id: rootAgentId });

      if (focus === 'subagents') {
        const spawnNodes = interactiveNodes.filter(
          (node) => (node.data as AgentNodeData).relation === 'spawn',
        );
        if (spawnNodes.length > 0) {
          fitNodesIntoView(spawnNodes, 1.2);
        }
        return;
      }

      if (focus === 'connections') {
        fitNodesIntoView(interactiveNodes);
      }
    },
    [fitNodesIntoView, interactiveNodes, rootAgentId],
  );

  /** Only the root agent, with nothing attached or connected to it. */
  const isGraphEmpty = graph.nodes.length <= 1 && graph.edges.length === 0;

  const isInspectorOpen = Boolean(selectedNode || selectedEdge);
  useEffect(() => {
    isInspectorOpenRef.current = isInspectorOpen;
  }, [isInspectorOpen]);

  /**
   * Re-fit whenever the set of nodes changes — expanding an agent or adding a
   * connection otherwise drops new nodes outside the viewport — and when the
   * inspector opens or closes, since it covers part of the canvas. Suppressed
   * once the user pans or zooms by hand, so fitting never fights them.
   */
  const hasUserMovedViewportRef = useRef(false);
  /** Timestamp until which viewport moves are attributed to our own animation. */
  const fitAnimationUntilRef = useRef(0);

  const nodeSetSignature = useMemo(
    () =>
      interactiveNodes
        .map((node) => node.id)
        .sort()
        .join('|'),
    [interactiveNodes],
  );
  const fittedSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    if (nodeSetSignature === '' || fittedSignatureRef.current === nodeSetSignature) {
      return;
    }

    /**
     * The first fit has to happen here rather than through react-flow's
     * `fitView` prop: nodes arrive only once the agent query resolves, so at
     * init there is nothing to fit. Later changes re-fit unless the user has
     * chosen their own viewport.
     */
    if (fittedSignatureRef.current != null && hasUserMovedViewportRef.current) {
      return;
    }

    /**
     * Let react-flow measure the new nodes first. Fitting in the same tick uses
     * zero-sized bounds, which left the graph translated a few hundred pixels
     * off-centre with most of it outside the canvas. The signature is recorded
     * only once the fit actually runs, so a still-settling graph reschedules.
     */
    const pendingSignature = nodeSetSignature;
    const timeout = window.setTimeout(() => {
      fittedSignatureRef.current = pendingSignature;
      fitGraphIntoView();
    }, 150);

    return () => window.clearTimeout(timeout);
  }, [fitGraphIntoView, nodeSetSignature]);

  /**
   * Re-fit when responsive chrome changes the actual canvas dimensions. Node
   * signatures stay the same across a resize, so the graph-change effect above
   * cannot keep the root visible when the compact guidance docks below it.
   */
  useEffect(() => {
    const container = flowWrapperRef.current;

    if (!container || typeof ResizeObserver === 'undefined') {
      return;
    }

    let timeout: number | undefined;
    let previousWidth = container.clientWidth;
    let previousHeight = container.clientHeight;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);

      if (
        width <= 0 ||
        height <= 0 ||
        (width === previousWidth && height === previousHeight) ||
        fittedSignatureRef.current == null ||
        hasUserMovedViewportRef.current
      ) {
        return;
      }

      previousWidth = width;
      previousHeight = height;
      window.clearTimeout(timeout);
      timeout = window.setTimeout(fitGraphIntoView, 50);
    });

    observer.observe(container);

    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [fitGraphIntoView]);

  /** Re-centre when the inspector appears or disappears over the canvas. */
  const previousInspectorOpenRef = useRef(isInspectorOpen);
  useEffect(() => {
    if (previousInspectorOpenRef.current === isInspectorOpen) {
      return;
    }

    previousInspectorOpenRef.current = isInspectorOpen;

    if (hasUserMovedViewportRef.current || fittedSignatureRef.current == null) {
      return;
    }

    const timeout = window.setTimeout(fitGraphIntoView, 50);
    return () => window.clearTimeout(timeout);
  }, [fitGraphIntoView, isInspectorOpen]);

  /**
   * Only user-driven moves carry an event, but the animated `fitView` transition
   * can still emit them, so moves inside the animation window are ignored.
   * Without this the first fit marked the viewport as user-chosen and every
   * later re-fit was suppressed.
   */
  const handleMoveEnd = useCallback((event: MouseEvent | TouchEvent | null) => {
    if (event != null && performance.now() > fitAnimationUntilRef.current) {
      hasUserMovedViewportRef.current = true;
    }
  }, []);

  const handleRelayout = useCallback(() => {
    resetLayout();
    hasUserMovedViewportRef.current = false;
    window.setTimeout(fitGraphIntoView, 50);
  }, [fitGraphIntoView, resetLayout]);

  const deleteSelection = useCallback(() => {
    if (selectedEdge) {
      const data = selectedEdge.data as CanvasEdgeData | undefined;

      if (data?.kind === 'routed' && data.editable) {
        deleteRoutedEdge(data);
      } else if (data?.kind === 'spawn' && data.editable) {
        deleteSpawnEdge(data);
      } else if (data?.kind === 'chain' && data.editable) {
        deleteChainEdge(data);
      }
      return;
    }

    if (selectedNode?.type === 'agent') {
      const data = selectedNode.data as AgentNodeData;

      if (!data.isCurrent && !data.ownerAgentId) {
        removeAgentConnections(data.agentId);
      }
    }
  }, [
    deleteChainEdge,
    deleteRoutedEdge,
    deleteSpawnEdge,
    removeAgentConnections,
    selectedEdge,
    selectedNode,
  ]);

  const skillNames = useMemo(
    () => (skills ?? []).map((skillId) => skillMetadata.get(skillId)?.name ?? skillId),
    [skillMetadata, skills],
  );

  const edgeEndpointLabel = useCallback(
    (agentId: string | undefined) =>
      agentId ? (agents.get(agentId)?.name ?? localize('com_agents_visual_unknown_agent')) : '',
    [agents, localize],
  );

  return (
    <CanvasGeometryProvider value={geometry}>
      <div
        className="relative flex h-full flex-col"
        data-visual-canvas=""
        data-tour-anchor={AGENT_BUILDER_TOUR_ANCHORS.visualCanvas}
      >
        <CanvasToolbar
          visibility={visibility}
          skillNames={skillNames}
          onFocus={handleSummaryFocus}
          activeFocus={activeFocus}
          connectionKind={connectionKind}
          onConnectionKindChange={setConnectionKind}
          availableKinds={availableKinds}
          agents={selectableAgents}
          onSelectAgent={(agentId) => addConnection(connectionKind, agentId)}
          willEnableSubagents={subagents?.enabled !== true}
          onUndo={undoStack.undo}
          canUndo={undoStack.canUndo}
          pendingUndoLabelKey={undoStack.pendingLabelKey}
          onDensityChange={setIsToolbarCondensed}
        />
        <div
          className="relative flex min-h-0 flex-1 flex-col"
          onKeyDown={(event) => {
            const target = event.target as HTMLElement;
            /** Never hijack keys inside a text field. */
            if (target.closest('input, textarea, [contenteditable="true"]')) {
              return;
            }

            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
              if (undoStack.canUndo) {
                event.preventDefault();
                undoStack.undo();
              }
              return;
            }

            if (event.key === 'Delete' || event.key === 'Backspace') {
              event.preventDefault();
              deleteSelection();
            }
          }}
        >
          <div ref={flowWrapperRef} className="relative min-h-0 flex-1">
            <ReactFlow
              nodes={flowNodes}
              edges={flowEdges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={handleConnect}
              onNodeDragStop={onNodeDragStop}
              onMoveEnd={handleMoveEnd}
              onNodeClick={(_event, node) => {
                setActiveFocus(undefined);
                setSelection({ type: 'node', id: node.id });
              }}
              onEdgeClick={(_event, edge) => {
                setActiveFocus(undefined);
                setSelection({ type: 'edge', id: edge.id });
              }}
              onPaneClick={() => {
                setActiveFocus(undefined);
                setSelection(null);
              }}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              /** Delete is handled here so it can route to the right agent field. */
              deleteKeyCode={null}
              nodesConnectable
              nodesFocusable
              edgesFocusable
              proOptions={{ hideAttribution: true }}
              /**
               * react-flow puts focus on its own `.react-flow__node` wrapper, so the
               * focus ring has to be projected onto our node markup inside it.
               */
              className="bg-presentation [&_.react-flow__node:focus-visible>*]:ring-2 [&_.react-flow__node:focus-visible>*]:ring-surface-submit [&_.react-flow__node:focus-visible]:outline-none"
            >
              <Background gap={16} size={1} className="!stroke-border-light" />
              {/**
               * Zoom, fit and re-layout are view actions, so they sit on the canvas
               * rather than competing for toolbar width. Bottom-left keeps them clear
               * of the floating action bar.
               */}
              <Controls
                showZoom={false}
                showFitView={false}
                showInteractive={false}
                className="!border-border-light !bg-surface-primary !shadow-sm [&>button]:!border-border-light [&>button]:!bg-surface-primary [&>button]:!text-text-secondary"
                style={{ bottom: 100 }}
              >
                <ControlButton
                  onClick={() => void zoomOut({ duration: FIT_ANIMATION_MS })}
                  title={localize('com_ui_zoom_out')}
                  aria-label={localize('com_ui_zoom_out')}
                >
                  <ZoomOut />
                </ControlButton>
                <ControlButton
                  onClick={() => void zoomIn({ duration: FIT_ANIMATION_MS })}
                  title={localize('com_ui_zoom_in')}
                  aria-label={localize('com_ui_zoom_in')}
                >
                  <ZoomIn />
                </ControlButton>
                <ControlButton
                  onClick={handleFitAll}
                  title={localize('com_agents_visual_fit_all')}
                  aria-label={localize('com_agents_visual_fit_all')}
                >
                  <Maximize2 />
                </ControlButton>
                <ControlButton
                  onClick={handleRelayout}
                  title={localize('com_agents_visual_relayout')}
                  aria-label={localize('com_agents_visual_relayout')}
                  disabled={!hasManualLayout}
                >
                  <LayoutGrid />
                </ControlButton>
              </Controls>
              {/** The minimap costs 200x150 of a canvas that can be 712x587. */}
              {!isCompact && !isToolbarCondensed && (
                <MiniMap
                  className="!border-border-light !bg-surface-secondary"
                  nodeStrokeColor="var(--border-medium)"
                  nodeColor="var(--surface-primary)"
                  maskColor="rgba(0,0,0,0.08)"
                  style={{ bottom: 100 }}
                />
              )}
            </ReactFlow>
          </div>

          {isGraphEmpty && (
            <CanvasEmptyState
              showSubagents={visibility.subagents}
              showSkills={visibility.skills}
              compact={isCompact}
            />
          )}
        </div>

        {(selectedNode || selectedEdge) && (
          <NodeInspector
            persistedRootAgentId={persistedRootAgentId}
            nodeData={selectedNode?.data as CanvasNodeData | undefined}
            edgeData={selectedEdge?.data as CanvasEdgeData | undefined}
            edgeSourceLabel={edgeEndpointLabel(selectedEdge?.source)}
            edgeTargetLabel={edgeEndpointLabel(selectedEdge?.target)}
            skillMetadata={skillMetadata}
            focus={activeFocus}
            onRemoveSkill={removeSkill}
            onClose={() => {
              setActiveFocus(undefined);
              setSelection(null);
            }}
            onGoToConfigure={() => onSwitchTab('configure')}
            onOpenAgent={openAgent}
            onRemoveAgent={removeAgentConnections}
            onDeleteEdge={deleteSelection}
            onToggleEdgeType={() => {
              const data = selectedEdge?.data as CanvasEdgeData | undefined;
              if (data?.kind === 'routed') {
                toggleEdgeType(data);
              }
            }}
            onMigrateChain={migrateChain}
          />
        )}
      </div>
    </CanvasGeometryProvider>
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
