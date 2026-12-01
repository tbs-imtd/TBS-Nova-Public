import { describe, expect, it } from '@jest/globals';
import type { GraphEdge } from 'librechat-data-provider';
import {
  CHAIN_MIGRATION_PROMPT,
  canToggleVisualEdgeToChain,
  chainToDirectEdges,
  expandEdgeLegs,
  getVisualChainStatus,
  getVisualHandoffStatus,
  getVisualSubagentStatus,
  MAX_VISUAL_CHAIN_AGENTS,
  MAX_VISUAL_HANDOFFS,
  MAX_VISUAL_SUBAGENTS,
  removeItemAtIndex,
  removeRoutedEdgeLeg,
} from '../canvasUtils';

describe('canvasUtils', () => {
  describe('canToggleVisualEdgeToChain', () => {
    it('allows plain handoff edges', () => {
      const edge: GraphEdge = {
        from: 'agent_a',
        to: 'agent_b',
        edgeType: 'handoff',
      };

      expect(canToggleVisualEdgeToChain(edge)).toBe(true);
    });

    it('rejects direct and configured edges', () => {
      expect(
        canToggleVisualEdgeToChain({
          from: 'agent_a',
          to: 'agent_b',
          edgeType: 'direct',
        }),
      ).toBe(false);

      expect(
        canToggleVisualEdgeToChain({
          from: 'agent_a',
          to: 'agent_b',
          edgeType: 'handoff',
          description: 'Keep this metadata',
        }),
      ).toBe(false);
    });
  });

  describe('getVisualHandoffStatus', () => {
    it('rejects duplicate handoff targets across edges and chains', () => {
      const edges: GraphEdge[] = [
        { from: 'primary', to: 'agent_b', edgeType: 'handoff' },
        { from: 'other', to: 'agent_c', edgeType: 'handoff' },
      ];

      expect(
        getVisualHandoffStatus({
          currentAgentId: 'primary',
          edges,
          chainAgentIds: [],
          targetAgentId: 'agent_b',
        }),
      ).toBe('duplicate');

      expect(
        getVisualHandoffStatus({
          currentAgentId: 'primary',
          edges,
          chainAgentIds: ['agent_d'],
          targetAgentId: 'agent_d',
        }),
      ).toBe('duplicate');
    });

    it('enforces the handoff limit', () => {
      const edges = Array.from({ length: MAX_VISUAL_HANDOFFS }, (_, index) => ({
        from: 'primary',
        to: `agent_${index}`,
        edgeType: 'handoff' as const,
      }));

      expect(
        getVisualHandoffStatus({
          currentAgentId: 'primary',
          edges,
          chainAgentIds: [],
          targetAgentId: 'agent_overflow',
        }),
      ).toBe('max');
    });
  });

  describe('getVisualChainStatus', () => {
    it('rejects duplicates from existing visual connections', () => {
      const edges: GraphEdge[] = [{ from: 'primary', to: 'agent_b', edgeType: 'handoff' }];

      expect(
        getVisualChainStatus({
          currentAgentId: 'primary',
          edges,
          chainAgentIds: [],
          targetAgentId: 'agent_b',
        }),
      ).toBe('duplicate');

      expect(
        getVisualChainStatus({
          currentAgentId: 'primary',
          edges: [],
          chainAgentIds: ['agent_c'],
          targetAgentId: 'agent_c',
        }),
      ).toBe('duplicate');
    });

    it('allows converting the current handoff edge into a chain entry', () => {
      const edges: GraphEdge[] = [
        { from: 'primary', to: 'agent_b', edgeType: 'handoff' },
        { from: 'primary', to: 'agent_c', edgeType: 'handoff' },
      ];

      expect(
        getVisualChainStatus({
          currentAgentId: 'primary',
          edges,
          chainAgentIds: [],
          targetAgentId: 'agent_b',
          excludeEdgeIndex: 0,
        }),
      ).toBe('ok');
    });

    it('enforces the chain limit', () => {
      const chainAgentIds = Array.from(
        { length: MAX_VISUAL_CHAIN_AGENTS },
        (_, index) => `agent_${index}`,
      );

      expect(
        getVisualChainStatus({
          currentAgentId: 'primary',
          edges: [],
          chainAgentIds,
          targetAgentId: 'agent_overflow',
        }),
      ).toBe('max');
    });
  });

  describe('removeItemAtIndex', () => {
    it('removes only the targeted entry', () => {
      expect(removeItemAtIndex(['agent_a', 'agent_b', 'agent_b'], 1)).toEqual([
        'agent_a',
        'agent_b',
      ]);
    });
  });

  describe('expandEdgeLegs', () => {
    it('expands a fan-out into one leg per source/target pair', () => {
      const edges: GraphEdge[] = [
        { from: 'primary', to: ['agent_b', 'agent_c'], edgeType: 'direct' },
        { from: 'agent_d', to: 'primary', edgeType: 'handoff' },
      ];

      expect(expandEdgeLegs(edges)).toEqual([
        { edgeIndex: 0, fromId: 'primary', toId: 'agent_b', isFanOut: true },
        { edgeIndex: 0, fromId: 'primary', toId: 'agent_c', isFanOut: true },
        { edgeIndex: 1, fromId: 'agent_d', toId: 'primary', isFanOut: false },
      ]);
    });
  });

  describe('removeRoutedEdgeLeg', () => {
    it('drops the whole entry for a scalar edge', () => {
      const edges: GraphEdge[] = [
        { from: 'primary', to: 'agent_b', edgeType: 'handoff' },
        { from: 'primary', to: 'agent_c', edgeType: 'handoff' },
      ];

      expect(removeRoutedEdgeLeg(edges, 0, 'primary', 'agent_b')).toEqual([edges[1]]);
    });

    it('removes only the named leg of a multi-target edge', () => {
      const edges: GraphEdge[] = [
        { from: 'primary', to: ['agent_b', 'agent_c', 'agent_d'], edgeType: 'direct' },
      ];

      expect(removeRoutedEdgeLeg(edges, 0, 'primary', 'agent_c')).toEqual([
        { from: 'primary', to: ['agent_b', 'agent_d'], edgeType: 'direct' },
      ]);
    });

    it('collapses a remaining single target back to a scalar', () => {
      const edges: GraphEdge[] = [{ from: 'primary', to: ['agent_b', 'agent_c'] }];

      expect(removeRoutedEdgeLeg(edges, 0, 'primary', 'agent_c')).toEqual([
        { from: 'primary', to: 'agent_b' },
      ]);
    });

    it('narrows the source side for a multi-source edge', () => {
      const edges: GraphEdge[] = [{ from: ['agent_a', 'agent_b'], to: 'primary' }];

      expect(removeRoutedEdgeLeg(edges, 0, 'agent_a', 'primary')).toEqual([
        { from: 'agent_b', to: 'primary' },
      ]);
    });

    it('preserves every other leg when both sides fan out', () => {
      const edges: GraphEdge[] = [
        {
          from: ['agent_a', 'agent_b'],
          to: ['agent_c', 'agent_d'],
          edgeType: 'direct',
          description: 'Preserve metadata',
        },
      ];

      expect(removeRoutedEdgeLeg(edges, 0, 'agent_a', 'agent_c')).toEqual([
        {
          from: 'agent_b',
          to: ['agent_c', 'agent_d'],
          edgeType: 'direct',
          description: 'Preserve metadata',
        },
        {
          from: 'agent_a',
          to: 'agent_d',
          edgeType: 'direct',
          description: 'Preserve metadata',
        },
      ]);
    });

    it('removes the entry once a side would be emptied', () => {
      const edges: GraphEdge[] = [{ from: ['agent_a'], to: ['primary'] }];

      expect(removeRoutedEdgeLeg(edges, 0, 'agent_a', 'primary')).toEqual([]);
    });

    it('leaves the list untouched for an unknown index', () => {
      const edges: GraphEdge[] = [{ from: 'primary', to: 'agent_b' }];

      expect(removeRoutedEdgeLeg(edges, 7, 'primary', 'agent_b')).toBe(edges);
    });

    it('leaves the list untouched for an unknown leg', () => {
      const edges: GraphEdge[] = [{ from: 'primary', to: ['agent_b', 'agent_c'] }];

      expect(removeRoutedEdgeLeg(edges, 0, 'primary', 'agent_d')).toBe(edges);
    });
  });

  describe('getVisualSubagentStatus', () => {
    it('treats an existing subagent as a duplicate but ignores routed targets', () => {
      expect(
        getVisualSubagentStatus({
          currentAgentId: 'primary',
          subagentIds: ['agent_b'],
          targetAgentId: 'agent_b',
        }),
      ).toBe('duplicate');

      /** Subagents are an independent model: a handoff target may also be spawned. */
      expect(
        getVisualSubagentStatus({
          currentAgentId: 'primary',
          subagentIds: [],
          targetAgentId: 'agent_b',
        }),
      ).toBe('ok');
    });

    it('rejects the agent itself and enforces the subagent cap', () => {
      expect(
        getVisualSubagentStatus({
          currentAgentId: 'primary',
          subagentIds: [],
          targetAgentId: 'primary',
        }),
      ).toBe('invalid');

      const subagentIds = Array.from(
        { length: MAX_VISUAL_SUBAGENTS },
        (_, index) => `agent_${index}`,
      );

      expect(
        getVisualSubagentStatus({
          currentAgentId: 'primary',
          subagentIds,
          targetAgentId: 'agent_overflow',
        }),
      ).toBe('max');
    });
  });

  describe('chainToDirectEdges', () => {
    it('rewrites the chain as sequential direct edges with a results prompt', () => {
      const result = chainToDirectEdges({
        currentAgentId: 'primary',
        chainAgentIds: ['agent_b', 'agent_c'],
        edges: [],
      });

      expect(result).toEqual([
        {
          from: 'primary',
          to: 'agent_b',
          edgeType: 'direct',
          prompt: CHAIN_MIGRATION_PROMPT,
          excludeResults: true,
        },
        {
          from: 'agent_b',
          to: 'agent_c',
          edgeType: 'direct',
          prompt: CHAIN_MIGRATION_PROMPT,
          excludeResults: true,
        },
      ]);
      /** `{results}` is what makes the string prompt equivalent to the runtime closure. */
      expect(CHAIN_MIGRATION_PROMPT).toContain('{results}');
    });

    it('preserves a same-endpoint handoff and adds the distinct chain behavior', () => {
      const existing: GraphEdge[] = [{ from: 'primary', to: 'agent_b', edgeType: 'handoff' }];

      const result = chainToDirectEdges({
        currentAgentId: 'primary',
        chainAgentIds: ['agent_b'],
        edges: existing,
      });

      expect(result).toEqual([
        ...existing,
        {
          from: 'primary',
          to: 'agent_b',
          edgeType: 'direct',
          prompt: CHAIN_MIGRATION_PROMPT,
          excludeResults: true,
        },
      ]);
    });

    it('skips a link already represented by an equivalent migrated edge', () => {
      const existing: GraphEdge[] = [
        {
          from: 'primary',
          to: 'agent_b',
          edgeType: 'direct',
          prompt: CHAIN_MIGRATION_PROMPT,
          excludeResults: true,
        },
      ];

      const result = chainToDirectEdges({
        currentAgentId: 'primary',
        chainAgentIds: ['agent_b'],
        edges: existing,
      });

      expect(result).toEqual(existing);
    });
  });
});
