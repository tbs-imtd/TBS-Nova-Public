import { describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react';
import { COMFORTABLE_GEOMETRY, COMPACT_GEOMETRY } from '../geometry';
import useCanvasGraph, {
  MAX_FIT_PADDING_PX,
  MIN_FIT_PADDING_PX,
  buildCanvasGraph,
  fitPaddingFor,
} from '../useCanvasGraph';
import type { AgentFrame, CanvasGraphInput } from '../useCanvasGraph';

const ROOT = 'agent_root';

function createGraphInput(geometry: CanvasGraphInput['geometry']): CanvasGraphInput {
  const root: AgentFrame = {
    agentId: ROOT,
    edges: [
      { from: ROOT, to: 'agent_b', edgeType: 'handoff' },
      { from: ROOT, to: 'agent_c', edgeType: 'direct' },
    ],
    chainAgentIds: [],
    skillsEnabled: true,
    skills: ['skill_a', 'skill_b'],
  };

  return {
    rootAgentId: ROOT,
    root,
    childFrames: new Map(),
    expandedAgentIds: new Set(),
    loadingAgentIds: new Set(),
    agents: {
      get: () => undefined,
      all: [],
      isLoading: false,
    },
    skillMetadata: new Map(),
    toolLabels: new Map(),
    mcpServerMeta: new Map(),
    visibility: { skills: true, tools: true, capabilities: true, chain: true, subagents: true },
    localize: (key: string) => key,
    geometry,
  };
}

function buildGraph(geometry: CanvasGraphInput['geometry']) {
  return buildCanvasGraph(createGraphInput(geometry));
}

describe('compact geometry', () => {
  it('shrinks boxes and spacing but is otherwise the same graph', () => {
    const comfortable = buildGraph(COMFORTABLE_GEOMETRY);
    const compact = buildGraph(COMPACT_GEOMETRY);

    expect(compact.nodes).toHaveLength(comfortable.nodes.length);
    expect(compact.edges).toHaveLength(comfortable.edges.length);

    /** The whole point: the same graph occupies less room. */
    expect(compact.bounds.width).toBeLessThan(comfortable.bounds.width);
    expect(compact.bounds.height).toBeLessThanOrEqual(comfortable.bounds.height);
  });

  it('keeps every compact dimension smaller than comfortable', () => {
    for (const key of Object.keys(COMFORTABLE_GEOMETRY) as (keyof typeof COMFORTABLE_GEOMETRY)[]) {
      expect(COMPACT_GEOMETRY[key]).toBeLessThan(COMFORTABLE_GEOMETRY[key]);
    }
  });

  it('measures bounds with the geometry the graph was laid out with', () => {
    const compact = buildGraph(COMPACT_GEOMETRY);
    const rightmost = compact.nodes.reduce((max, node) => Math.max(max, node.position.x), 0);

    /** Bounds must cover the rightmost node plus its own width. */
    expect(compact.bounds.x + compact.bounds.width).toBeGreaterThanOrEqual(
      rightmost + COMPACT_GEOMETRY.attachmentWidth,
    );
  });

  it('forwards geometry through the memoized hook', () => {
    const input = createGraphInput(COMFORTABLE_GEOMETRY);
    const { result, rerender } = renderHook(
      ({ geometry }) => useCanvasGraph({ ...input, geometry }),
      { initialProps: { geometry: COMFORTABLE_GEOMETRY } },
    );
    const comfortableWidth = result.current.bounds.width;

    rerender({ geometry: COMPACT_GEOMETRY });

    expect(result.current.bounds.width).toBeLessThan(comfortableWidth);
  });
});

describe('fitPaddingFor', () => {
  it('scales with the smaller viewport dimension', () => {
    /** A 587px-tall canvas is what a 1080x650 laptop actually gets. */
    expect(fitPaddingFor(1020, 587)).toBe(Math.round(587 * 0.06));
    expect(fitPaddingFor(587, 1020)).toBe(Math.round(587 * 0.06));
  });

  it('clamps to the documented bounds', () => {
    expect(fitPaddingFor(4000, 3000)).toBe(MAX_FIT_PADDING_PX);
    expect(fitPaddingFor(120, 90)).toBe(MIN_FIT_PADDING_PX);
  });

  it('leaves usable room on a small canvas', () => {
    const padding = fitPaddingFor(1020, 587);
    /** The old fixed 48px was 16% of the height; this must be well under that. */
    expect((padding * 2) / 587).toBeLessThan(0.13);
  });
});
