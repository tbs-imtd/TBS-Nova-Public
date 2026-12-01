import type { Node, Edge } from '@xyflow/react';
import type { Agent, SkillSource } from 'librechat-data-provider';
import type { OptionWithIcon } from '~/common';

/**
 * How an agent node relates to the agent that owns it on the canvas.
 * - `current`  — the agent being edited
 * - `handoff`  — reachable via a `GraphEdge` with `edgeType: 'handoff'`
 * - `direct`   — reachable via a `GraphEdge` with `edgeType: 'direct'`
 * - `spawn`    — listed in `subagents.agent_ids` (isolated context, not routed)
 * - `chain`    — member of the deprecated `agent_ids` sequential chain
 */
export type AgentRelation = 'current' | 'handoff' | 'direct' | 'spawn' | 'chain';

/** Which agent field a canvas mutation writes back to. */
export type ConnectionKind = 'handoff' | 'direct' | 'spawn';

export const CANVAS_NODE_WIDTH = 200;
export const CANVAS_NODE_HEIGHT = 80;

/** Capability flags summarized on an agent node. */
export type AgentCapabilityKey =
  | 'execute_code'
  | 'web_search'
  | 'file_search'
  | 'artifacts'
  | 'actions'
  | 'knowledge';

export interface AgentSkillSummary {
  id: string;
  label: string;
  /** `'deployment'` marks an official skill, matching `SkillOfficialBadge`. */
  source?: SkillSource;
  /** True when the id could not be resolved to a skill document. */
  isUnresolved?: boolean;
}

export interface AgentToolSummary {
  id: string;
  label: string;
  /** Set when this represents an MCP server rather than a single tool. */
  serverName?: string;
  /** Tools grouped under an MCP server. */
  groupCount?: number;
  iconUrl?: string;
  /** `false` marks a configured MCP server that is not currently connected. */
  isConnected?: boolean;
}

export interface AgentCapabilitySummary {
  capability: AgentCapabilityKey;
  label: string;
  detail?: string;
}

export interface AgentAttachments {
  skills: AgentSkillSummary[];
  /** Skills enabled with an empty allowlist grants the entire catalogue. */
  allSkills: boolean;
  tools: AgentToolSummary[];
  capabilities: AgentCapabilitySummary[];
}

export interface AgentNodeData {
  [key: string]: unknown;
  kind: 'agent';
  /** Same value as the react-flow node id; carried so handlers need only `data`. */
  agentId: string;
  agent: Agent | undefined;
  label: string;
  /** Model/provider badge text; empty when unknown. */
  modelBadge: string;
  /** Every root-level relationship represented by this de-duplicated node. */
  relations: AgentRelation[];
  /** Whether the current user may open this agent in its builder. */
  canEdit: boolean;
  relation: AgentRelation;
  isCurrent: boolean;
  /** Number of removable relationships owned by the current root agent. */
  connectionCount: number;
  /** True when this node is an expanded child's internal node, not the root agent's own. */
  ownerAgentId?: string;
  /** Display name of `ownerAgentId`, so the inspector never shows a raw id. */
  ownerAgentLabel?: string;
  /** Position in the deprecated chain, when `relation === 'chain'`. */
  chainIndex?: number;
  /** True when the agent may spawn itself (`subagents.allowSelf`). */
  hasSelfSpawn?: boolean;
  /** Expansion affordance state. `undefined` means "not expandable". */
  expansion?: 'collapsed' | 'expanded' | 'loading' | 'forbidden';
  /**
   * What the agent is made of, rendered as chips inside the node.
   *
   * Deliberately not separate canvas nodes: a skill or tool does not route or
   * hand off, so giving each one a node and an edge tripled the node count and
   * filled the canvas with boxes that carried no relational meaning.
   */
  attachments?: AgentAttachments;
  /** Number of subagents including a self-spawn, shown as a count chip. */
  subagentCount?: number;
  onToggleExpand?: (agentId: string) => void;
  onOpenAgent?: (agentId: string) => void;
  onRemove?: (agentId: string) => void;
}

/** Only agents are nodes; everything else is summarized on the agent itself. */
export type CanvasNodeData = AgentNodeData;

export type AgentFlowNode = Node<AgentNodeData, 'agent'>;
export type CanvasNode = AgentFlowNode;

/**
 * Routed edges map 1:1 onto an entry of `agent.edges`. A single `GraphEdge` with
 * array `from`/`to` fans out into several routed edges that all share
 * `edgeIndex` — `fromId`/`toId` identify which leg of the fan-out this is, so a
 * delete can remove one leg instead of the whole entry.
 */
export interface RoutedEdgeData {
  [key: string]: unknown;
  kind: 'routed';
  edgeType: 'handoff' | 'direct';
  /** Index into the owning agent's `edges` array. */
  edgeIndex: number;
  fromId: string;
  toId: string;
  /** True when the owning `GraphEdge` has array `from` or `to`. */
  isFanOut: boolean;
  description?: string;
  hasPrompt: boolean;
  /** False for edges belonging to an expanded child agent. */
  editable: boolean;
  ownerAgentId: string;
  /**
   * Handlers are injected by the pane rather than looked up from the DOM. The
   * previous implementation dispatched via `closest('[data-edge-delete]')` and
   * resolved the action by `edge.target`, which collided whenever two edges
   * shared a target.
   */
  onDelete?: (edge: RoutedEdgeData) => void;
  onToggleEdgeType?: (edge: RoutedEdgeData) => void;
}

export interface SpawnEdgeData {
  [key: string]: unknown;
  kind: 'spawn';
  /** Index into `subagents.agent_ids`; -1 for the `allowSelf` self-loop. */
  subagentIndex: number;
  isSelf: boolean;
  editable: boolean;
  ownerAgentId: string;
  onDelete?: (edge: SpawnEdgeData) => void;
}

export interface ChainEdgeData {
  [key: string]: unknown;
  kind: 'chain';
  /** Index of the *target* agent within `agent_ids`. */
  chainIndex: number;
  editable: boolean;
  ownerAgentId: string;
  /** Rewrites the whole chain as explicit `direct` edges. */
  onMigrateChain?: () => void;
  onDelete?: (edge: ChainEdgeData) => void;
}

export type CanvasEdgeData = RoutedEdgeData | SpawnEdgeData | ChainEdgeData;

export type RoutedFlowEdge = Edge<RoutedEdgeData, 'routed'>;
export type SpawnFlowEdge = Edge<SpawnEdgeData, 'spawn'>;
export type ChainFlowEdge = Edge<ChainEdgeData, 'chain'>;
export type CanvasEdge = RoutedFlowEdge | SpawnFlowEdge | ChainFlowEdge;

/** Stable id for a routed flow edge leg. */
export function routedEdgeId(
  ownerAgentId: string,
  edgeIndex: number,
  fromId: string,
  toId: string,
): string {
  return `routed:${ownerAgentId}:${edgeIndex}:${fromId}->${toId}`;
}

export function spawnEdgeId(ownerAgentId: string, targetId: string): string {
  return `spawn:${ownerAgentId}:${targetId}`;
}

export function chainEdgeId(ownerAgentId: string, fromId: string, toId: string): string {
  return `chain:${ownerAgentId}:${fromId}->${toId}`;
}

/** What the inspector is currently showing. */
export type CanvasSelection = { type: 'node'; id: string } | { type: 'edge'; id: string } | null;

/** Options passed down to nodes for the "add agent after" style combobox. */
export type AgentPickerOptions = OptionWithIcon[];
