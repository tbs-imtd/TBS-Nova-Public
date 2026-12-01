import { describe, expect, it } from '@jest/globals';
import type { GraphEdge } from 'librechat-data-provider';
import {
  canToggleVisualEdgeToChain,
  getVisualChainStatus,
  getVisualHandoffStatus,
  MAX_VISUAL_CHAIN_AGENTS,
  MAX_VISUAL_HANDOFFS,
  removeItemAtIndex,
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
});
