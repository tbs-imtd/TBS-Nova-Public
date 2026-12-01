import type { GraphEdge } from 'librechat-data-provider';
import { MAX_SUBAGENTS } from 'librechat-data-provider';
import type { ConnectionKind } from './types';

export const MAX_VISUAL_HANDOFFS = 10;
export const MAX_VISUAL_CHAIN_AGENTS = 10;
export const MAX_VISUAL_SUBAGENTS = MAX_SUBAGENTS;

type VisualConnectionStatus = 'invalid' | 'duplicate' | 'max' | 'ok';

/**
 * Prompt used when migrating a deprecated `agent_ids` chain to explicit direct
 * edges. `{results}` is substituted at runtime with a buffer string of the
 * current run's messages and forces `excludeResults`, which reproduces the
 * behaviour of `createSequentialChainEdges`' prompt function
 * (packages/api/src/agents/chain.ts) without needing a non-serializable
 * closure. Braces other than `{results}` must not appear — the runtime feeds
 * this through a LangChain f-string template.
 */
export const CHAIN_MIGRATION_PROMPT =
  'Based on the following conversation and analysis from previous agents, please provide your insights:\n\n{results}\n\nPlease add your specific expertise and perspective to this discussion.';

export function toIdList(value: string | string[]): string[] {
  if (Array.isArray(value)) {
    return value.filter(Boolean);
  }

  return value ? [value] : [];
}

/** @deprecated Lossy — prefer {@link toIdList}. Retained for single-source call sites. */
export function getEdgeToId(to: string | string[]): string {
  return Array.isArray(to) ? to[0] : to;
}

/** @deprecated Lossy — prefer {@link toIdList}. Retained for single-source call sites. */
export function getEdgeFromId(from: string | string[]): string {
  return Array.isArray(from) ? from[0] : from;
}

export interface EdgeLeg {
  edgeIndex: number;
  fromId: string;
  toId: string;
  /** True when the owning `GraphEdge` used an array for `from` or `to`. */
  isFanOut: boolean;
}

/**
 * Expands a `GraphEdge` list into one leg per (from, to) pair. A multi-source or
 * multi-target edge produces several legs that all carry the same `edgeIndex`,
 * so the canvas can render and delete individual legs without collapsing the
 * whole fan-out.
 */
export function expandEdgeLegs(edges: GraphEdge[]): EdgeLeg[] {
  const legs: EdgeLeg[] = [];

  edges.forEach((edge, edgeIndex) => {
    const fromIds = toIdList(edge.from);
    const toIds = toIdList(edge.to);
    const isFanOut = Array.isArray(edge.from) || Array.isArray(edge.to);

    for (const fromId of fromIds) {
      for (const toId of toIds) {
        legs.push({ edgeIndex, fromId, toId, isFanOut });
      }
    }
  });

  return legs;
}

/** Collapses a single-element id list back to a scalar, matching how edges are authored. */
function narrowIds(ids: string[]): string | string[] {
  return ids.length === 1 ? ids[0] : ids;
}

/**
 * Removes one leg of a routed edge. For a scalar edge this drops the entry; for
 * a fan-out it removes just the named source or target and collapses the entry
 * only when nothing is left on either side.
 */
export function removeRoutedEdgeLeg(
  edges: GraphEdge[],
  edgeIndex: number,
  fromId: string,
  toId: string,
): GraphEdge[] {
  const edge = edges[edgeIndex];

  if (!edge) {
    return edges;
  }

  const fromIds = toIdList(edge.from);
  const toIds = toIdList(edge.to);

  if (!fromIds.includes(fromId) || !toIds.includes(toId)) {
    return edges;
  }

  /** Scalar → scalar: the leg *is* the edge. */
  if (fromIds.length <= 1 && toIds.length <= 1) {
    return edges.filter((_, index) => index !== edgeIndex);
  }

  if (fromIds.length > 1 && toIds.length > 1) {
    const otherSources = fromIds.filter((id) => id !== fromId);
    const otherTargets = toIds.filter((id) => id !== toId);
    const replacementEdges: GraphEdge[] = [
      {
        ...edge,
        from: narrowIds(otherSources),
        to: narrowIds(toIds),
      },
      {
        ...edge,
        from: fromId,
        to: narrowIds(otherTargets),
      },
    ];

    return [...edges.slice(0, edgeIndex), ...replacementEdges, ...edges.slice(edgeIndex + 1)];
  }

  let nextFromIds = fromIds;
  let nextToIds = toIds;

  if (toIds.length > 1) {
    nextToIds = toIds.filter((id) => id !== toId);
  } else if (fromIds.length > 1) {
    nextFromIds = fromIds.filter((id) => id !== fromId);
  }

  if (nextFromIds.length === 0 || nextToIds.length === 0) {
    return edges.filter((_, index) => index !== edgeIndex);
  }

  return edges.map((current, index) =>
    index === edgeIndex
      ? { ...current, from: narrowIds(nextFromIds), to: narrowIds(nextToIds) }
      : current,
  );
}

/** Patches a single entry of the edges array. */
export function updateEdgeAt(
  edges: GraphEdge[],
  edgeIndex: number,
  patch: Partial<GraphEdge>,
): GraphEdge[] {
  return edges.map((edge, index) => (index === edgeIndex ? { ...edge, ...patch } : edge));
}

export function getConnectedAgentIds(edges: GraphEdge[], currentAgentId: string): string[] {
  const ids = new Set<string>();

  for (const leg of expandEdgeLegs(edges)) {
    if (leg.fromId === currentAgentId) {
      ids.add(leg.toId);
    } else if (leg.toId === currentAgentId) {
      ids.add(leg.fromId);
    }
  }

  return Array.from(ids);
}

export function canToggleVisualEdgeToChain(edge: GraphEdge): boolean {
  if (Array.isArray(edge.from) || Array.isArray(edge.to)) {
    return false;
  }

  if ((edge.edgeType ?? 'handoff') !== 'handoff') {
    return false;
  }

  return !edge.description && !edge.prompt && !edge.promptKey && !edge.excludeResults;
}

export function getCurrentAgentHandoffCount(edges: GraphEdge[], currentAgentId: string): number {
  let count = 0;

  for (const edge of edges) {
    if (toIdList(edge.from).includes(currentAgentId)) {
      count += 1;
    }
  }

  return count;
}

export function getCurrentAgentHandoffTargetIds(
  edges: GraphEdge[],
  currentAgentId: string,
  excludeEdgeIndex?: number,
): Set<string> {
  const targetIds = new Set<string>();

  for (const leg of expandEdgeLegs(edges)) {
    if (excludeEdgeIndex === leg.edgeIndex) {
      continue;
    }

    if (leg.fromId === currentAgentId) {
      targetIds.add(leg.toId);
    }
  }

  return targetIds;
}

export function removeItemAtIndex<T>(items: T[], index: number): T[] {
  return items.filter((_, itemIndex) => itemIndex !== index);
}

export function getVisualHandoffStatus({
  currentAgentId,
  edges,
  chainAgentIds,
  targetAgentId,
  excludeChainIndex,
  excludeEdgeIndex,
}: {
  currentAgentId: string;
  edges: GraphEdge[];
  chainAgentIds: string[];
  targetAgentId: string;
  excludeChainIndex?: number;
  excludeEdgeIndex?: number;
}): VisualConnectionStatus {
  if (!currentAgentId || !targetAgentId || targetAgentId === currentAgentId) {
    return 'invalid';
  }

  const remainingChainAgentIds =
    excludeChainIndex == null ? chainAgentIds : removeItemAtIndex(chainAgentIds, excludeChainIndex);

  if (remainingChainAgentIds.includes(targetAgentId)) {
    return 'duplicate';
  }

  const handoffTargetIds = getCurrentAgentHandoffTargetIds(edges, currentAgentId, excludeEdgeIndex);
  if (handoffTargetIds.has(targetAgentId)) {
    return 'duplicate';
  }

  const handoffCount = getCurrentAgentHandoffCount(edges, currentAgentId);
  if (excludeEdgeIndex == null && handoffCount >= MAX_VISUAL_HANDOFFS) {
    return 'max';
  }

  return 'ok';
}

export function getVisualChainStatus({
  currentAgentId,
  edges,
  chainAgentIds,
  targetAgentId,
  excludeEdgeIndex,
}: {
  currentAgentId: string;
  edges: GraphEdge[];
  chainAgentIds: string[];
  targetAgentId: string;
  excludeEdgeIndex?: number;
}): VisualConnectionStatus {
  if (!currentAgentId || !targetAgentId || targetAgentId === currentAgentId) {
    return 'invalid';
  }

  if (chainAgentIds.includes(targetAgentId)) {
    return 'duplicate';
  }

  if (getCurrentAgentHandoffTargetIds(edges, currentAgentId, excludeEdgeIndex).has(targetAgentId)) {
    return 'duplicate';
  }

  if (chainAgentIds.length >= MAX_VISUAL_CHAIN_AGENTS) {
    return 'max';
  }

  return 'ok';
}

/**
 * Validates adding `targetAgentId` to `subagents.agent_ids`. Subagents are an
 * independent orchestration model, so an agent already reachable by a routed
 * edge is *not* a duplicate here — only another subagent entry is.
 */
export function getVisualSubagentStatus({
  currentAgentId,
  subagentIds,
  targetAgentId,
}: {
  currentAgentId: string;
  subagentIds: string[];
  targetAgentId: string;
}): VisualConnectionStatus {
  if (!currentAgentId || !targetAgentId || targetAgentId === currentAgentId) {
    return 'invalid';
  }

  if (subagentIds.includes(targetAgentId)) {
    return 'duplicate';
  }

  if (subagentIds.length >= MAX_VISUAL_SUBAGENTS) {
    return 'max';
  }

  return 'ok';
}

/** Dispatches connection validation by the field the connection writes to. */
export function getVisualConnectionStatus({
  kind,
  currentAgentId,
  edges,
  chainAgentIds,
  subagentIds,
  targetAgentId,
}: {
  kind: ConnectionKind;
  currentAgentId: string;
  edges: GraphEdge[];
  chainAgentIds: string[];
  subagentIds: string[];
  targetAgentId: string;
}): VisualConnectionStatus {
  if (kind === 'spawn') {
    return getVisualSubagentStatus({ currentAgentId, subagentIds, targetAgentId });
  }

  return getVisualHandoffStatus({ currentAgentId, edges, chainAgentIds, targetAgentId });
}

/**
 * Rewrites a deprecated `agent_ids` chain as explicit sequential `direct` edges,
 * mirroring the runtime fallback in `packages/api/src/agents/discovery.ts`.
 * Chain `[a, b]` under agent `X` becomes `X -> a -> b`. Only links already
 * represented by an equivalent migrated edge are skipped; other edge types can
 * share endpoints without reproducing the chain's execution semantics.
 */
export function chainToDirectEdges({
  currentAgentId,
  chainAgentIds,
  edges,
}: {
  currentAgentId: string;
  chainAgentIds: string[];
  edges: GraphEdge[];
}): GraphEdge[] {
  const sequence = [currentAgentId, ...chainAgentIds.filter((id) => id && id !== currentAgentId)];
  const existingMigrated = new Set<string>();
  const migrated: GraphEdge[] = [];

  for (const edge of edges) {
    if (
      edge.edgeType !== 'direct' ||
      edge.prompt !== CHAIN_MIGRATION_PROMPT ||
      edge.excludeResults !== true
    ) {
      continue;
    }

    for (const fromId of toIdList(edge.from)) {
      for (const toId of toIdList(edge.to)) {
        existingMigrated.add(`${fromId}->${toId}`);
      }
    }
  }

  for (let index = 0; index < sequence.length - 1; index += 1) {
    const from = sequence[index];
    const to = sequence[index + 1];
    const key = `${from}->${to}`;

    if (existingMigrated.has(key)) {
      continue;
    }

    existingMigrated.add(key);
    migrated.push({
      from,
      to,
      edgeType: 'direct',
      prompt: CHAIN_MIGRATION_PROMPT,
      excludeResults: true,
    });
  }

  return [...edges, ...migrated];
}
