import { useMemo } from 'react';
import dagre from '@dagrejs/dagre';
import { Constants } from 'librechat-data-provider';
import type { GraphEdge, AgentSubagentsConfig, SkillSource } from 'librechat-data-provider';
import type { CanvasAgentsLookup } from './useCanvasAgents';
import { chainEdgeId, routedEdgeId, spawnEdgeId } from './types';
import type {
  AgentAttachments,
  AgentCapabilityKey,
  AgentNodeData,
  AgentRelation,
  CanvasEdge,
  CanvasNode,
} from './types';
import { expandEdgeLegs } from './canvasUtils';
import { COMFORTABLE_GEOMETRY } from './geometry';
import type { CanvasGeometry } from './geometry';

/** Localizer signature — narrowed so the builder can be exercised with a stub. */
export type Localizer = (key: string, options?: Record<string, unknown>) => string;

/** The subset of an agent's configuration the canvas renders. */
export interface AgentFrame {
  agentId: string;
  edges: GraphEdge[];
  chainAgentIds: string[];
  subagents?: AgentSubagentsConfig;
  skills?: string[];
  skillsEnabled?: boolean;
  tools?: string[];
  /**
   * Number of OpenAPI actions. A count rather than the ids because neither the
   * client `Agent` type nor `AgentForm` exposes `actions` — it is only reachable
   * through the actions query / agent panel context.
   */
  actionCount?: number;
  artifacts?: string;
  executeCode?: boolean;
  webSearch?: boolean;
  fileSearch?: boolean;
  knowledgeCount?: number;
}

export interface CanvasVisibility {
  skills: boolean;
  tools: boolean;
  capabilities: boolean;
  /** `AgentCapabilities.chain` — when false the deprecated chain is not drawn. */
  chain: boolean;
  subagents: boolean;
}

export interface SkillMetadata {
  name: string;
  /** `'deployment'` marks an official skill. */
  source?: SkillSource;
}

export interface McpServerMeta {
  iconUrl?: string;
  isConnected?: boolean;
}

export interface CanvasGraphInput {
  rootAgentId: string;
  root: AgentFrame;
  /** Loaded configuration for each expanded child agent. */
  childFrames: Map<string, AgentFrame>;
  expandedAgentIds: Set<string>;
  loadingAgentIds: Set<string>;
  agents: CanvasAgentsLookup;
  skillMetadata: Map<string, SkillMetadata>;
  /** Pretty names for non-MCP tool ids. */
  toolLabels: Map<string, string>;
  /** Icon and connection state per MCP server name. */
  mcpServerMeta: Map<string, McpServerMeta>;
  visibility: CanvasVisibility;
  localize: Localizer;
  /** Box sizes and layout spacing; compact on small viewports. */
  geometry?: CanvasGeometry;
}

export interface CanvasBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasGraph {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  /**
   * Bounding box of the laid-out graph in flow coordinates.
   *
   * Computed here from known node geometry rather than read back from
   * react-flow: `fitView` depends on react-flow's asynchronous measurement pass
   * and was resolving to an identity transform, leaving the graph unfitted.
   */
  bounds: CanvasBounds;
}

export function measureCanvasBounds(
  nodes: CanvasNode[],
  geometry: CanvasGeometry = COMFORTABLE_GEOMETRY,
): CanvasBounds {
  if (nodes.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of nodes) {
    const { nodeWidth: width, nodeHeight: height } = geometry;
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
    maxX = Math.max(maxX, node.position.x + width);
    maxY = Math.max(maxY, node.position.y + height);
  }

  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Upper bound on the breathing room left around the graph when fitting. */
export const MAX_FIT_PADDING_PX = 48;
/** Lower bound, so a very small canvas still has a margin. */
export const MIN_FIT_PADDING_PX = 12;
/** Floor for an explicit "fit everything" request, where overview is the point. */
export const MIN_FIT_ZOOM = 0.25;
/**
 * Floor for automatic fitting. Below roughly this, a 14px node title renders
 * under ~12px, which is the wrong trade for users who run their OS at 150%
 * scaling precisely so text is bigger. When the graph will not fit at this zoom
 * it stays legible and the user pans instead.
 */
export const MIN_LEGIBLE_ZOOM = 0.85;

/**
 * Padding scaled to the viewport. A fixed 48px was 16% of the height on a
 * 587px-tall canvas — the size these 1080p-at-150% laptops actually get.
 */
export function fitPaddingFor(viewWidth: number, viewHeight: number): number {
  const proportional = Math.min(viewWidth, viewHeight) * 0.06;
  return Math.round(Math.max(MIN_FIT_PADDING_PX, Math.min(MAX_FIT_PADDING_PX, proportional)));
}

/**
 * Viewport that centres `bounds` inside a viewport of the given size.
 * Returns null when there is nothing meaningful to fit.
 */
export function computeFitViewport({
  bounds,
  viewWidth,
  viewHeight,
  maxZoom = 1,
  minZoom = MIN_LEGIBLE_ZOOM,
  insetRight = 0,
}: {
  bounds: CanvasBounds;
  viewWidth: number;
  viewHeight: number;
  maxZoom?: number;
  /** Lower bound on zoom; below it the graph overflows and is panned instead. */
  minZoom?: number;
  /**
   * Width of an overlay occupying the right edge, such as the open inspector.
   * The graph is fitted and centred within the remaining area so nothing ends
   * up hidden behind it.
   */
  insetRight?: number;
}): { x: number; y: number; zoom: number } | null {
  if (bounds.width <= 0 || bounds.height <= 0 || viewWidth <= 0 || viewHeight <= 0) {
    return null;
  }

  const availableWidth = Math.max(viewWidth - insetRight, 1);
  const padding = fitPaddingFor(availableWidth, viewHeight);
  const usableWidth = Math.max(availableWidth - padding * 2, 1);
  const usableHeight = Math.max(viewHeight - padding * 2, 1);
  const idealZoom = Math.min(maxZoom, usableWidth / bounds.width, usableHeight / bounds.height);
  const zoom = Math.max(minZoom, idealZoom);

  /**
   * When the floor forced us above the ideal zoom the graph no longer fits, so
   * anchor to its top-left with padding — starting at the root agent and letting
   * the user pan — rather than centring and cutting off both sides.
   */
  const overflows = zoom > idealZoom;
  const scaledWidth = bounds.width * zoom;
  const scaledHeight = bounds.height * zoom;

  return {
    zoom,
    x:
      overflows && scaledWidth > availableWidth
        ? padding - bounds.x * zoom
        : (availableWidth - scaledWidth) / 2 - bounds.x * zoom,
    y:
      overflows && scaledHeight > viewHeight
        ? padding - bounds.y * zoom
        : (viewHeight - scaledHeight) / 2 - bounds.y * zoom,
  };
}

const RELATION_PRECEDENCE: Record<AgentRelation, number> = {
  current: 0,
  handoff: 1,
  direct: 2,
  spawn: 3,
  chain: 4,
};

/**
 * Splits an agent's `tools` into regular tools and MCP server groups, using the
 * same delimiter convention as `client/src/hooks/MCP/useVisibleTools.ts`.
 */
export function groupTools(tools: string[]): {
  regular: string[];
  mcpServers: { name: string; count: number }[];
} {
  const regular: string[] = [];
  const servers = new Map<string, number>();

  for (const toolId of tools) {
    if (toolId.includes(Constants.mcp_delimiter)) {
      const serverName = toolId.split(Constants.mcp_delimiter)[1];
      if (serverName) {
        servers.set(serverName, (servers.get(serverName) ?? 0) + 1);
        continue;
      }
    }
    regular.push(toolId);
  }

  return {
    regular: regular.sort((a, b) => a.localeCompare(b)),
    mcpServers: Array.from(servers.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * Builds the unpositioned node and edge sets for the canvas.
 *
 * Every agent id resolves to exactly one node, so an agent reachable both by a
 * routed edge and as a subagent gets one node with two distinct edges — the
 * previous implementation let one relation silently overwrite the other.
 */
export function buildCanvasGraph(input: CanvasGraphInput): CanvasGraph {
  const {
    rootAgentId,
    root,
    childFrames,
    expandedAgentIds,
    loadingAgentIds,
    agents,
    skillMetadata,
    toolLabels,
    mcpServerMeta,
    visibility,
    localize,
    geometry = COMFORTABLE_GEOMETRY,
  } = input;

  if (!rootAgentId) {
    return { nodes: [], edges: [], bounds: { x: 0, y: 0, width: 0, height: 0 } };
  }

  const agentNodes = new Map<string, AgentNodeData>();
  const edges: CanvasEdge[] = [];
  const expandedFrames = new Map<string, AgentFrame>();
  const expandedFrameQueue: string[] = [];
  const queuedExpandedFrameIds = new Set<string>();
  const rootConnectionCounts = new Map<string, number>();
  const countRootConnection = (agentId: string) => {
    rootConnectionCounts.set(agentId, (rootConnectionCounts.get(agentId) ?? 0) + 1);
  };

  for (const leg of expandEdgeLegs(root.edges)) {
    if (leg.fromId === rootAgentId) {
      countRootConnection(leg.toId);
    }
  }

  if (root.subagents?.enabled === true) {
    for (const agentId of root.subagents.agent_ids ?? []) {
      countRootConnection(agentId);
    }
  }

  for (const agentId of root.chainAgentIds) {
    countRootConnection(agentId);
  }

  for (const agentId of expandedAgentIds) {
    const childFrame = childFrames.get(agentId);
    if (childFrame && agentId !== rootAgentId) {
      expandedFrames.set(agentId, childFrame);
    }
  }

  const enqueueExpandedFrame = (agentId: string) => {
    if (!expandedFrames.has(agentId) || queuedExpandedFrameIds.has(agentId)) {
      return;
    }

    queuedExpandedFrameIds.add(agentId);
    expandedFrameQueue.push(agentId);
  };

  /**
   * Registers an agent node, or returns the existing one. `upgradeRelation` is
   * false while walking an expanded child's config: a child's edges must not
   * restyle a node whose relation to the root agent is already established.
   */
  const ensureAgentNode = (
    agentId: string,
    relation: AgentRelation,
    {
      ownerAgentId,
      upgradeRelation = true,
    }: { ownerAgentId?: string; upgradeRelation?: boolean } = {},
  ): AgentNodeData | undefined => {
    if (!agentId) {
      return undefined;
    }

    const existing = agentNodes.get(agentId);

    if (existing) {
      enqueueExpandedFrame(agentId);
      if (upgradeRelation && !existing.isCurrent && !existing.relations.includes(relation)) {
        existing.relations = [...existing.relations, relation].sort(
          (a, b) => RELATION_PRECEDENCE[a] - RELATION_PRECEDENCE[b],
        );
      }
      if (
        upgradeRelation &&
        RELATION_PRECEDENCE[relation] < RELATION_PRECEDENCE[existing.relation]
      ) {
        existing.relation = relation;
      }
      return existing;
    }

    const meta = agents.get(agentId);
    const isCurrent = agentId === rootAgentId;
    const modelBadge = [meta?.provider, meta?.model].filter(Boolean).join(' / ');

    let expansion: AgentNodeData['expansion'];
    if (!isCurrent) {
      if (loadingAgentIds.has(agentId)) {
        expansion = 'loading';
      } else if (!meta?.canEdit) {
        expansion = 'forbidden';
      } else if (expandedAgentIds.has(agentId)) {
        expansion = 'expanded';
      } else {
        expansion = 'collapsed';
      }
    }

    const node: AgentNodeData = {
      kind: 'agent',
      agentId,
      agent: undefined,
      label: meta?.name ?? localize('com_agents_visual_unknown_agent'),
      modelBadge,
      relations: [isCurrent ? 'current' : relation],
      canEdit: isCurrent || meta?.canEdit === true,
      relation: isCurrent ? 'current' : relation,
      isCurrent,
      connectionCount: rootConnectionCounts.get(agentId) ?? 0,
      ownerAgentId,
      ownerAgentLabel: ownerAgentId ? agents.get(ownerAgentId)?.name : undefined,
      expansion,
    };

    /** `renderAgentAvatar` only needs the visual subset, which the meta carries. */
    node.agent = meta?.visual as AgentNodeData['agent'];
    agentNodes.set(agentId, node);
    enqueueExpandedFrame(agentId);
    return node;
  };

  const processFrame = (frame: AgentFrame, editable: boolean) => {
    const ownerId = frame.agentId;
    const nodeOptions = {
      ownerAgentId: editable ? undefined : ownerId,
      upgradeRelation: editable,
    };
    const ownerNode = editable
      ? ensureAgentNode(ownerId, 'current')
      : (agentNodes.get(ownerId) ?? ensureAgentNode(ownerId, 'handoff', nodeOptions));

    if (!ownerNode) {
      return;
    }

    /** Routed edges — both directions, so inbound relationships are visible. */
    for (const leg of expandEdgeLegs(frame.edges)) {
      const edge = frame.edges[leg.edgeIndex];
      const edgeType = edge.edgeType ?? 'handoff';

      ensureAgentNode(leg.fromId, edgeType, nodeOptions);
      ensureAgentNode(leg.toId, edgeType, nodeOptions);

      const id = routedEdgeId(ownerId, leg.edgeIndex, leg.fromId, leg.toId);

      if (edges.some((existing) => existing.id === id)) {
        continue;
      }

      edges.push({
        id,
        source: leg.fromId,
        target: leg.toId,
        type: 'routed',
        animated: edgeType === 'direct',
        data: {
          kind: 'routed',
          edgeType,
          edgeIndex: leg.edgeIndex,
          fromId: leg.fromId,
          toId: leg.toId,
          isFanOut: leg.isFanOut,
          description: edge.description,
          hasPrompt: typeof edge.prompt === 'string' && edge.prompt.length > 0,
          editable,
          ownerAgentId: ownerId,
        },
      } as CanvasEdge);
    }

    /** Subagents — isolated-context spawn targets, never routed. */
    if (visibility.subagents && frame.subagents?.enabled === true) {
      const subagentIds = frame.subagents.agent_ids ?? [];
      const allowSelf = frame.subagents.allowSelf !== false;

      ownerNode.hasSelfSpawn = allowSelf;
      ownerNode.subagentCount = subagentIds.length + (allowSelf ? 1 : 0);

      subagentIds.forEach((subagentId, subagentIndex) => {
        if (!subagentId) {
          return;
        }

        ensureAgentNode(subagentId, 'spawn', nodeOptions);
        const id = spawnEdgeId(ownerId, subagentId);

        if (edges.some((existing) => existing.id === id)) {
          return;
        }

        edges.push({
          id,
          source: ownerId,
          target: subagentId,
          type: 'spawn',
          data: {
            kind: 'spawn',
            subagentIndex,
            isSelf: false,
            editable,
            ownerAgentId: ownerId,
          },
        } as CanvasEdge);
      });
    }

    /** Deprecated sequential chain — rendered so nothing silently disappears. */
    if (visibility.chain && frame.chainAgentIds.length > 0) {
      const sequence = [ownerId, ...frame.chainAgentIds.filter((id) => id && id !== ownerId)];

      for (let index = 1; index < sequence.length; index += 1) {
        const fromId = sequence[index - 1];
        const toId = sequence[index];
        const node = ensureAgentNode(toId, 'chain', nodeOptions);

        if (node) {
          node.chainIndex = index - 1;
        }

        const id = chainEdgeId(ownerId, fromId, toId);

        if (edges.some((existing) => existing.id === id)) {
          continue;
        }

        edges.push({
          id,
          source: fromId,
          target: toId,
          type: 'chain',
          data: {
            kind: 'chain',
            chainIndex: index - 1,
            editable,
            ownerAgentId: ownerId,
          },
        } as CanvasEdge);
      }
    }

    /**
     * Everything below is summarized onto the agent node as chips rather than
     * becoming its own canvas node. A skill or tool does not route or hand off,
     * so giving each one a node and an edge tripled the node count for no
     * relational gain and made the graph unreadable on a small screen.
     */
    const attachments: AgentAttachments = {
      skills: [],
      allSkills: false,
      tools: [],
      capabilities: [],
    };

    /**
     * Skills are tri-state: enabled with an empty allowlist grants the entire
     * catalogue, which must not read as "no skills".
     */
    if (visibility.skills && frame.skillsEnabled === true) {
      const skillIds = frame.skills ?? [];

      if (skillIds.length === 0) {
        attachments.allSkills = true;
      } else {
        attachments.skills = skillIds.map((skillId) => {
          const metadata = skillMetadata.get(skillId);
          return {
            id: skillId,
            label: metadata?.name ?? localize('com_agents_visual_unknown_skill'),
            source: metadata?.source,
            isUnresolved: !metadata,
          };
        });
      }
    }

    /** Tools group by MCP server so a server reads as one chip rather than N. */
    if (visibility.tools && (frame.tools?.length ?? 0) > 0) {
      const { regular, mcpServers } = groupTools(frame.tools ?? []);

      attachments.tools = [
        ...mcpServers.map((server) => ({
          id: `mcp:${server.name}`,
          label: server.name,
          serverName: server.name,
          groupCount: server.count,
          iconUrl: mcpServerMeta.get(server.name)?.iconUrl,
          isConnected: mcpServerMeta.get(server.name)?.isConnected,
        })),
        ...regular.map((toolId) => ({
          id: toolId,
          label: toolLabels.get(toolId) ?? toolId,
        })),
      ];
    }

    if (visibility.capabilities) {
      const flags: { capability: AgentCapabilityKey; detail?: string }[] = [];

      if (frame.executeCode) {
        flags.push({ capability: 'execute_code' });
      }
      if (frame.webSearch) {
        flags.push({ capability: 'web_search' });
      }
      if (frame.fileSearch) {
        flags.push({ capability: 'file_search' });
      }
      if (frame.artifacts) {
        flags.push({ capability: 'artifacts', detail: frame.artifacts });
      }
      if ((frame.knowledgeCount ?? 0) > 0) {
        flags.push({
          capability: 'knowledge',
          detail: localize('com_ui_x_selected', { 0: frame.knowledgeCount }),
        });
      }
      if ((frame.actionCount ?? 0) > 0) {
        flags.push({
          capability: 'actions',
          detail: localize('com_ui_x_selected', { 0: frame.actionCount }),
        });
      }

      attachments.capabilities = flags.map(({ capability, detail }) => ({
        capability,
        label: localize(CAPABILITY_LABEL_KEYS[capability]),
        detail,
      }));
    }

    ownerNode.attachments = attachments;
  };

  processFrame(root, true);

  for (let index = 0; index < expandedFrameQueue.length; index += 1) {
    const childFrame = expandedFrames.get(expandedFrameQueue[index]);
    if (childFrame) {
      processFrame(childFrame, false);
    }
  }

  const positioned = layoutCanvasGraph({
    agentNodes,
    edges,
    rootAgentId,
    geometry,
  });

  return { nodes: positioned, edges, bounds: measureCanvasBounds(positioned, geometry) };
}

const CAPABILITY_LABEL_KEYS: Record<AgentCapabilityKey, string> = {
  execute_code: 'com_ui_run_code',
  web_search: 'com_ui_web_search',
  file_search: 'com_assistants_file_search',
  artifacts: 'com_ui_artifacts',
  actions: 'com_assistants_actions',
  knowledge: 'com_agents_builder_knowledge_heading',
};

/**
 * Positions agent nodes with dagre as a left-to-right spine.
 *
 * Only agents are nodes now, so there is no attachment stack to reserve vertical
 * space for and node heights are uniform — a considerable simplification over
 * the previous version, which inflated each agent's box by its attachment count.
 */
function layoutCanvasGraph({
  agentNodes,
  edges,
  rootAgentId,
  geometry,
}: {
  agentNodes: Map<string, AgentNodeData>;
  edges: CanvasEdge[];
  rootAgentId: string;
  geometry: CanvasGeometry;
}): CanvasNode[] {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({
    rankdir: 'LR',
    nodesep: geometry.nodeSep,
    ranksep: geometry.rankSep,
    marginx: geometry.margin,
    marginy: geometry.margin,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const agentId of agentNodes.keys()) {
    graph.setNode(agentId, { width: geometry.nodeWidth, height: geometry.nodeHeight });
  }

  for (const edge of edges) {
    /** Self-loops confuse dagre's ranking and carry no layout information. */
    if (edge.source === edge.target) {
      continue;
    }
    if (agentNodes.has(edge.source) && agentNodes.has(edge.target)) {
      graph.setEdge(edge.source, edge.target);
    }
  }

  dagre.layout(graph);

  const nodes: CanvasNode[] = [];

  for (const [agentId, data] of agentNodes) {
    const position = graph.node(agentId);
    nodes.push({
      id: agentId,
      type: 'agent',
      position: {
        x: (position?.x ?? 0) - geometry.nodeWidth / 2,
        y: (position?.y ?? 0) - geometry.nodeHeight / 2,
      },
      data,
    } as CanvasNode);
  }

  /** Root agent first keeps it at the top of react-flow's selection order. */
  return nodes.sort((a, b) => Number(b.id === rootAgentId) - Number(a.id === rootAgentId));
}

export default function useCanvasGraph(input: CanvasGraphInput): CanvasGraph {
  const {
    rootAgentId,
    root,
    childFrames,
    expandedAgentIds,
    loadingAgentIds,
    agents,
    skillMetadata,
    toolLabels,
    mcpServerMeta,
    visibility,
    localize,
    geometry = COMFORTABLE_GEOMETRY,
  } = input;

  return useMemo(
    () =>
      buildCanvasGraph({
        rootAgentId,
        root,
        childFrames,
        expandedAgentIds,
        loadingAgentIds,
        agents,
        skillMetadata,
        toolLabels,
        mcpServerMeta,
        visibility,
        localize,
        geometry,
      }),
    [
      rootAgentId,
      root,
      childFrames,
      expandedAgentIds,
      loadingAgentIds,
      agents,
      skillMetadata,
      toolLabels,
      mcpServerMeta,
      visibility,
      localize,
      geometry,
    ],
  );
}
