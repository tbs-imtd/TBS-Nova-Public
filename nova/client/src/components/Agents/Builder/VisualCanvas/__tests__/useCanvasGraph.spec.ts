import { describe, expect, it } from '@jest/globals';
import type { GraphEdge } from 'librechat-data-provider';
import {
  MIN_FIT_ZOOM,
  MIN_LEGIBLE_ZOOM,
  buildCanvasGraph,
  fitPaddingFor,
  computeFitViewport,
  groupTools,
  measureCanvasBounds,
} from '../useCanvasGraph';
import type {
  AgentFrame,
  CanvasGraph,
  CanvasGraphInput,
  CanvasVisibility,
} from '../useCanvasGraph';
import type { AgentNodeData } from '../types';
import { COMFORTABLE_GEOMETRY } from '../geometry';

/** Attachments live on the agent node now, so tests read them from there. */
const rootAttachments = (graph: CanvasGraph) =>
  (graph.nodes.find((node) => node.id === ROOT)?.data as AgentNodeData).attachments;
const attachmentsOf = (graph: CanvasGraph, agentId: string) =>
  (graph.nodes.find((node) => node.id === agentId)?.data as AgentNodeData).attachments;

const ROOT = 'agent_root';

const ALL_VISIBLE: CanvasVisibility = {
  skills: true,
  tools: true,
  capabilities: true,
  chain: true,
  subagents: true,
};

function agentsLookup(
  entries: Record<string, { name?: string; canEdit?: boolean }>,
): CanvasGraphInput['agents'] {
  const map = new Map(
    Object.entries(entries).map(([id, value]) => [
      id,
      {
        id,
        name: value.name,
        visual: {} as never,
        canEdit: value.canEdit === true,
        isKnown: true,
      },
    ]),
  );

  return {
    get: (agentId: string) => map.get(agentId),
    all: Array.from(map.values()),
    isLoading: false,
  };
}

function buildGraph({ root: rootOverride, ...overrides }: Partial<CanvasGraphInput> = {}) {
  const root: AgentFrame = {
    agentId: ROOT,
    edges: [],
    chainAgentIds: [],
    ...(rootOverride ?? {}),
  };

  return buildCanvasGraph({
    rootAgentId: ROOT,
    childFrames: new Map(),
    expandedAgentIds: new Set(),
    loadingAgentIds: new Set(),
    agents: agentsLookup({ [ROOT]: { name: 'Root agent', canEdit: true } }),
    skillMetadata: new Map(),
    toolLabels: new Map(),
    mcpServerMeta: new Map(),
    visibility: ALL_VISIBLE,
    localize: (key: string) => key,
    ...overrides,
    root,
  });
}

const agentNodes = (graph: CanvasGraph) => graph.nodes.filter((node) => node.type === 'agent');

describe('buildCanvasGraph', () => {
  it('returns an empty graph without a root agent id', () => {
    expect(buildGraph({ rootAgentId: '' })).toEqual({
      nodes: [],
      edges: [],
      bounds: { x: 0, y: 0, width: 0, height: 0 },
    });
  });

  it('renders inbound routed edges, not only outbound ones', () => {
    const edges: GraphEdge[] = [{ from: 'agent_upstream', to: ROOT, edgeType: 'handoff' }];

    const graph = buildGraph({
      root: { agentId: ROOT, edges, chainAgentIds: [] },
      agents: agentsLookup({
        [ROOT]: { name: 'Root agent', canEdit: true },
        agent_upstream: { name: 'Upstream', canEdit: true },
      }),
    });

    const routed = graph.edges.filter((edge) => edge.type === 'routed');
    expect(routed).toHaveLength(1);
    expect(routed[0]).toMatchObject({ source: 'agent_upstream', target: ROOT });
    expect(agentNodes(graph)).toHaveLength(2);
  });

  it('emits one edge per leg of a fan-out and keeps a single node per agent', () => {
    const edges: GraphEdge[] = [{ from: ROOT, to: ['agent_b', 'agent_c'], edgeType: 'direct' }];

    const graph = buildGraph({ root: { agentId: ROOT, edges, chainAgentIds: [] } });
    const routed = graph.edges.filter((edge) => edge.type === 'routed');

    expect(routed).toHaveLength(2);
    expect(routed.every((edge) => (edge.data as { isFanOut: boolean }).isFanOut)).toBe(true);
    expect(new Set(routed.map((edge) => edge.id)).size).toBe(2);
    expect(agentNodes(graph)).toHaveLength(3);
  });

  it('keeps a handoff and a chain link to the same agent as distinct edges', () => {
    const edges: GraphEdge[] = [{ from: ROOT, to: 'agent_b', edgeType: 'handoff' }];

    const graph = buildGraph({
      root: { agentId: ROOT, edges, chainAgentIds: ['agent_b'] },
    });

    expect(graph.edges.filter((edge) => edge.type === 'routed')).toHaveLength(1);
    expect(graph.edges.filter((edge) => edge.type === 'chain')).toHaveLength(1);
    /** Previously the chain entry overwrote the handoff for the same target. */
    expect(agentNodes(graph)).toHaveLength(2);
    const target = graph.nodes.find((node) => node.id === 'agent_b')?.data as AgentNodeData;
    expect(target.relations).toEqual(['handoff', 'chain']);
    expect(target.connectionCount).toBe(2);
  });

  it('carries edit permission and counts only removable outbound relationships', () => {
    const graph = buildGraph({
      root: {
        agentId: ROOT,
        edges: [
          { from: ROOT, to: 'agent_view_only', edgeType: 'handoff' },
          { from: 'agent_upstream', to: ROOT, edgeType: 'handoff' },
        ],
        chainAgentIds: [],
      },
      agents: agentsLookup({
        [ROOT]: { name: 'Root agent', canEdit: true },
        agent_view_only: { name: 'View only', canEdit: false },
        agent_upstream: { name: 'Upstream', canEdit: true },
      }),
    });

    const viewOnly = graph.nodes.find((node) => node.id === 'agent_view_only')
      ?.data as AgentNodeData;
    const upstream = graph.nodes.find((node) => node.id === 'agent_upstream')
      ?.data as AgentNodeData;
    const rootNode = graph.nodes.find((node) => node.id === ROOT)?.data as AgentNodeData;

    expect(viewOnly.canEdit).toBe(false);
    expect(viewOnly.connectionCount).toBe(1);
    expect(upstream.canEdit).toBe(true);
    expect(upstream.connectionCount).toBe(0);
    expect(rootNode.relations).toEqual(['current']);
  });

  it('renders subagents as spawn edges and allowSelf as a self-loop', () => {
    const graph = buildGraph({
      root: {
        agentId: ROOT,
        edges: [],
        chainAgentIds: [],
        subagents: { enabled: true, allowSelf: true, agent_ids: ['agent_child'] },
      },
    });

    const spawn = graph.edges.filter((edge) => edge.type === 'spawn');
    expect(spawn).toHaveLength(1);
    expect(spawn[0]).toMatchObject({ source: ROOT, target: 'agent_child' });

    const rootNode = graph.nodes.find((node) => node.id === ROOT)?.data as AgentNodeData;
    expect(rootNode.hasSelfSpawn).toBe(true);
    expect(rootNode.subagentCount).toBe(2);
  });

  it('omits subagents entirely when the capability is disabled', () => {
    const graph = buildGraph({
      root: {
        agentId: ROOT,
        edges: [],
        chainAgentIds: [],
        subagents: { enabled: true, agent_ids: ['agent_child'] },
      },
      visibility: { ...ALL_VISIBLE, subagents: false },
    });

    expect(graph.edges.filter((edge) => edge.type === 'spawn')).toHaveLength(0);
    expect(agentNodes(graph)).toHaveLength(1);
  });

  it('omits the deprecated chain when the chain capability is disabled', () => {
    const graph = buildGraph({
      root: { agentId: ROOT, edges: [], chainAgentIds: ['agent_b'] },
      visibility: { ...ALL_VISIBLE, chain: false },
    });

    expect(graph.edges.filter((edge) => edge.type === 'chain')).toHaveLength(0);
  });

  describe('skills tri-state', () => {
    it('renders nothing when skills are disabled', () => {
      const graph = buildGraph({
        root: { agentId: ROOT, edges: [], chainAgentIds: [], skillsEnabled: false, skills: ['s1'] },
      });

      expect(rootAttachments(graph)?.skills).toHaveLength(0);
      expect(rootAttachments(graph)?.allSkills).toBe(false);
    });

    it('marks the whole catalogue when enabled with an empty allowlist', () => {
      const graph = buildGraph({
        root: { agentId: ROOT, edges: [], chainAgentIds: [], skillsEnabled: true, skills: [] },
      });

      expect(rootAttachments(graph)?.allSkills).toBe(true);
      expect(rootAttachments(graph)?.skills).toHaveLength(0);
      /** No extra nodes: skills are summarized on the agent. */
      expect(graph.nodes).toHaveLength(1);
    });

    it('summarizes each allowlisted skill and flags unresolved ids', () => {
      const graph = buildGraph({
        root: {
          agentId: ROOT,
          edges: [],
          chainAgentIds: [],
          skillsEnabled: true,
          skills: ['skill_known', 'skill_missing'],
        },
        skillMetadata: new Map([['skill_known', { name: 'Known skill', source: 'deployment' }]]),
      });

      const skills = rootAttachments(graph)?.skills ?? [];
      expect(skills).toHaveLength(2);
      expect(graph.nodes).toHaveLength(1);

      expect(skills.find((skill) => skill.id === 'skill_known')).toMatchObject({
        label: 'Known skill',
        source: 'deployment',
      });
      expect(skills.find((skill) => skill.id === 'skill_missing')?.isUnresolved).toBe(true);
    });
  });

  describe('expansion', () => {
    it('marks agents without edit access as not expandable', () => {
      const graph = buildGraph({
        root: {
          agentId: ROOT,
          edges: [{ from: ROOT, to: 'agent_view_only', edgeType: 'handoff' }],
          chainAgentIds: [],
        },
        agents: agentsLookup({
          [ROOT]: { name: 'Root agent', canEdit: true },
          agent_view_only: { name: 'View only', canEdit: false },
        }),
      });

      const node = graph.nodes.find((item) => item.id === 'agent_view_only')?.data as AgentNodeData;
      expect(node.expansion).toBe('forbidden');
    });

    it("adds an expanded child's own skills and edges to the canvas", () => {
      const graph = buildGraph({
        root: {
          agentId: ROOT,
          edges: [{ from: ROOT, to: 'agent_child', edgeType: 'handoff' }],
          chainAgentIds: [],
        },
        expandedAgentIds: new Set(['agent_child']),
        childFrames: new Map([
          [
            'agent_child',
            {
              agentId: 'agent_child',
              edges: [{ from: 'agent_child', to: 'agent_grandchild', edgeType: 'direct' }],
              chainAgentIds: [],
              skillsEnabled: true,
              skills: ['skill_child'],
            } satisfies AgentFrame,
          ],
        ]),
        skillMetadata: new Map([['skill_child', { name: 'Child skill' }]]),
        agents: agentsLookup({
          [ROOT]: { name: 'Root agent', canEdit: true },
          agent_child: { name: 'Child', canEdit: true },
          agent_grandchild: { name: 'Grandchild', canEdit: true },
        }),
      });

      expect(agentNodes(graph).map((node) => (node.data as AgentNodeData).agentId)).toEqual(
        expect.arrayContaining([ROOT, 'agent_child', 'agent_grandchild']),
      );

      /** The child's own skills are summarized on the child's node. */
      expect(attachmentsOf(graph, 'agent_child')?.skills).toEqual([
        expect.objectContaining({ id: 'skill_child', label: 'Child skill' }),
      ]);
      expect(rootAttachments(graph)?.skills).toHaveLength(0);

      const grandchildEdge = graph.edges.find((edge) => edge.target === 'agent_grandchild');
      expect((grandchildEdge?.data as { editable: boolean }).editable).toBe(false);
    });

    it('does not recreate an expanded agent after its root connection is removed', () => {
      const graph = buildGraph({
        expandedAgentIds: new Set(['agent_disconnected']),
        childFrames: new Map([
          [
            'agent_disconnected',
            {
              agentId: 'agent_disconnected',
              edges: [
                {
                  from: 'agent_disconnected',
                  to: 'agent_nested',
                  edgeType: 'handoff',
                },
              ],
              chainAgentIds: [],
            } satisfies AgentFrame,
          ],
        ]),
        agents: agentsLookup({
          [ROOT]: { name: 'Root agent', canEdit: true },
          agent_disconnected: { name: 'Disconnected', canEdit: true },
          agent_nested: { name: 'Nested', canEdit: true },
        }),
      });

      expect(graph.nodes.map((node) => node.id)).toEqual([ROOT]);
      expect(graph.edges).toHaveLength(0);
    });

    it('processes an expanded grandchild once its expanded parent makes it reachable', () => {
      const graph = buildGraph({
        root: {
          agentId: ROOT,
          edges: [{ from: ROOT, to: 'agent_child', edgeType: 'handoff' }],
          chainAgentIds: [],
        },
        expandedAgentIds: new Set(['agent_child', 'agent_grandchild']),
        childFrames: new Map([
          [
            'agent_child',
            {
              agentId: 'agent_child',
              edges: [{ from: 'agent_child', to: 'agent_grandchild', edgeType: 'direct' }],
              chainAgentIds: [],
            } satisfies AgentFrame,
          ],
          [
            'agent_grandchild',
            {
              agentId: 'agent_grandchild',
              edges: [{ from: 'agent_grandchild', to: 'agent_leaf', edgeType: 'direct' }],
              chainAgentIds: [],
            } satisfies AgentFrame,
          ],
        ]),
        agents: agentsLookup({
          [ROOT]: { name: 'Root agent', canEdit: true },
          agent_child: { name: 'Child', canEdit: true },
          agent_grandchild: { name: 'Grandchild', canEdit: true },
          agent_leaf: { name: 'Leaf', canEdit: true },
        }),
      });

      expect(graph.nodes.map((node) => node.id)).toEqual(
        expect.arrayContaining([ROOT, 'agent_child', 'agent_grandchild', 'agent_leaf']),
      );
    });

    it("does not let a child's edges restyle a node's relation to the root", () => {
      const graph = buildGraph({
        root: {
          agentId: ROOT,
          edges: [],
          chainAgentIds: [],
          subagents: { enabled: true, allowSelf: false, agent_ids: ['agent_a', 'agent_b'] },
        },
        expandedAgentIds: new Set(['agent_a']),
        childFrames: new Map([
          [
            'agent_a',
            {
              agentId: 'agent_a',
              /** `agent_b` is a root subagent; a handoff here must not recolour it. */
              edges: [{ from: 'agent_a', to: 'agent_b', edgeType: 'handoff' }],
              chainAgentIds: [],
            } satisfies AgentFrame,
          ],
        ]),
        agents: agentsLookup({
          [ROOT]: { name: 'Root agent', canEdit: true },
          agent_a: { name: 'A', canEdit: true },
          agent_b: { name: 'B', canEdit: true },
        }),
      });

      const nodeB = graph.nodes.find((node) => node.id === 'agent_b')?.data as AgentNodeData;
      expect(nodeB.relation).toBe('spawn');
    });

    it('terminates when an expanded child points back at the root', () => {
      const graph = buildGraph({
        root: {
          agentId: ROOT,
          edges: [{ from: ROOT, to: 'agent_child', edgeType: 'handoff' }],
          chainAgentIds: [],
        },
        expandedAgentIds: new Set(['agent_child']),
        childFrames: new Map([
          [
            'agent_child',
            {
              agentId: 'agent_child',
              edges: [{ from: 'agent_child', to: ROOT, edgeType: 'handoff' }],
              chainAgentIds: [],
            } satisfies AgentFrame,
          ],
        ]),
        agents: agentsLookup({
          [ROOT]: { name: 'Root agent', canEdit: true },
          agent_child: { name: 'Child', canEdit: true },
        }),
      });

      expect(agentNodes(graph)).toHaveLength(2);
      expect(graph.edges.filter((edge) => edge.type === 'routed')).toHaveLength(2);
      /** The root keeps its own relation despite the inbound child edge. */
      expect((graph.nodes[0].data as AgentNodeData).relation).toBe('current');
    });
  });

  describe('tools and capabilities', () => {
    it('summarizes MCP servers as one entry each, plus regular tools', () => {
      const graph = buildGraph({
        root: {
          agentId: ROOT,
          edges: [],
          chainAgentIds: [],
          tools: ['calculator', 'search_mcp_brave', 'fetch_mcp_brave'],
        },
        toolLabels: new Map([['calculator', 'Calculator']]),
        mcpServerMeta: new Map([
          ['brave', { iconUrl: 'https://icon.test/brave.png', isConnected: true }],
        ]),
      });

      const tools = rootAttachments(graph)?.tools ?? [];
      /** One MCP entry for the server, one for the regular tool — not three. */
      expect(tools).toHaveLength(2);
      expect(graph.nodes).toHaveLength(1);

      expect(tools.find((tool) => tool.serverName === 'brave')).toMatchObject({
        groupCount: 2,
        iconUrl: 'https://icon.test/brave.png',
        isConnected: true,
      });

      const regular = tools.find((tool) => tool.id === 'calculator');
      expect(regular).toMatchObject({ label: 'Calculator' });
      expect(regular?.serverName).toBeUndefined();
    });

    it('omits tools when the tools visibility flag is off', () => {
      const graph = buildGraph({
        root: { agentId: ROOT, edges: [], chainAgentIds: [], tools: ['calculator'] },
        visibility: { ...ALL_VISIBLE, tools: false },
      });

      expect(rootAttachments(graph)?.tools).toHaveLength(0);
    });

    it('summarizes each enabled capability, with knowledge and actions', () => {
      const graph = buildGraph({
        root: {
          agentId: ROOT,
          edges: [],
          chainAgentIds: [],
          executeCode: true,
          webSearch: true,
          fileSearch: false,
          artifacts: 'default',
          knowledgeCount: 3,
          actionCount: 1,
        },
      });

      const capabilities = (rootAttachments(graph)?.capabilities ?? []).map(
        (item) => item.capability,
      );

      expect(capabilities).toEqual([
        'execute_code',
        'web_search',
        'artifacts',
        'knowledge',
        'actions',
      ]);
      expect(capabilities).not.toContain('file_search');
      expect(graph.nodes).toHaveLength(1);
    });

    it('omits capabilities when the capabilities flag is off', () => {
      const graph = buildGraph({
        root: { agentId: ROOT, edges: [], chainAgentIds: [], executeCode: true },
        visibility: { ...ALL_VISIBLE, capabilities: false },
      });

      expect(rootAttachments(graph)?.capabilities).toHaveLength(0);
    });
  });

  it('falls back to a localized label rather than exposing a raw agent id', () => {
    const graph = buildGraph({
      root: {
        agentId: ROOT,
        edges: [{ from: ROOT, to: 'agent_unknown', edgeType: 'handoff' }],
        chainAgentIds: [],
      },
    });

    const node = graph.nodes.find((item) => item.id === 'agent_unknown')?.data as AgentNodeData;
    expect(node.label).toBe('com_agents_visual_unknown_agent');
  });

  it('puts only agents on the canvas, whatever is attached to them', () => {
    const graph = buildGraph({
      root: {
        agentId: ROOT,
        edges: [],
        chainAgentIds: [],
        skillsEnabled: true,
        skills: ['skill_a', 'skill_b'],
        tools: ['calculator', 'search_mcp_brave'],
        executeCode: true,
        knowledgeCount: 4,
      },
    });

    /**
     * Nine nodes for one agent is what made this unreadable on a laptop; a
     * fully-loaded agent is a single node now.
     */
    expect(graph.nodes).toHaveLength(1);
    expect(graph.nodes.every((node) => node.type === 'agent')).toBe(true);
    expect(graph.edges).toHaveLength(0);

    const attachments = rootAttachments(graph);
    expect(attachments?.skills).toHaveLength(2);
    expect(attachments?.tools).toHaveLength(2);
    expect(attachments?.capabilities.map((item) => item.capability)).toEqual([
      'execute_code',
      'knowledge',
    ]);
  });
});

describe('measureCanvasBounds', () => {
  it('spans every node including its rendered size', () => {
    const graph = buildGraph({
      root: {
        agentId: ROOT,
        edges: [{ from: ROOT, to: 'agent_b', edgeType: 'handoff' }],
        chainAgentIds: [],
        skillsEnabled: true,
        skills: [],
      },
    });

    const bounds = measureCanvasBounds(graph.nodes);
    expect(bounds).toEqual(graph.bounds);
    expect(bounds.width).toBeGreaterThanOrEqual(COMFORTABLE_GEOMETRY.nodeWidth);
    expect(bounds.height).toBeGreaterThan(0);

    /** Every node must sit inside the reported bounds. */
    for (const node of graph.nodes) {
      expect(node.position.x).toBeGreaterThanOrEqual(bounds.x);
      expect(node.position.y).toBeGreaterThanOrEqual(bounds.y);
      expect(node.position.x).toBeLessThanOrEqual(bounds.x + bounds.width);
      expect(node.position.y).toBeLessThanOrEqual(bounds.y + bounds.height);
    }
  });

  it('is empty for an empty graph', () => {
    expect(measureCanvasBounds([])).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

describe('computeFitViewport', () => {
  it('centres bounds that already fit, without zooming past 1', () => {
    const viewport = computeFitViewport({
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      viewWidth: 1000,
      viewHeight: 600,
    });

    expect(viewport).toEqual({ zoom: 1, x: 400, y: 250 });
  });

  it('zooms out to fit while it can stay legible', () => {
    const viewport = computeFitViewport({
      bounds: { x: 0, y: 0, width: 1000, height: 100 },
      viewWidth: 1000,
      viewHeight: 600,
    });

    /** Padding is proportional to the viewport, not a fixed 48px. */
    const padding = fitPaddingFor(1000, 600);
    const ideal = (1000 - padding * 2) / 1000;
    expect(ideal).toBeGreaterThan(MIN_LEGIBLE_ZOOM);
    expect(viewport?.zoom).toBeCloseTo(ideal, 5);
  });

  it('refuses to shrink below the legible floor, anchoring instead of centring', () => {
    const bounds = { x: 0, y: 0, width: 4000, height: 100 };
    const viewport = computeFitViewport({ bounds, viewWidth: 1000, viewHeight: 600 });

    /**
     * A 14px title at 0.45 zoom renders near 6px. Users on 150% OS scaling chose
     * larger text, so the graph overflows and is panned instead.
     */
    expect(viewport?.zoom).toBe(MIN_LEGIBLE_ZOOM);
    /** Anchored to the left edge so the root agent is what you see first. */
    expect(viewport?.x).toBe(fitPaddingFor(1000, 600));
  });

  it('still centres a graph that overflows only on one axis', () => {
    const viewport = computeFitViewport({
      bounds: { x: 0, y: 0, width: 4000, height: 100 },
      viewWidth: 1000,
      viewHeight: 600,
    });

    /** Vertically it fits, so that axis stays centred. */
    const expectedY = (600 - 100 * MIN_LEGIBLE_ZOOM) / 2;
    expect(viewport?.y).toBeCloseTo(expectedY, 5);
  });

  it('lets an explicit fit-all request go below the legible floor', () => {
    const viewport = computeFitViewport({
      bounds: { x: 0, y: 0, width: 4000, height: 100 },
      viewWidth: 1000,
      viewHeight: 600,
      minZoom: MIN_FIT_ZOOM,
    });

    expect(viewport?.zoom).toBeLessThan(MIN_LEGIBLE_ZOOM);
    expect(viewport && viewport.x + 4000 * viewport.zoom).toBeLessThanOrEqual(1000);
  });

  it('offsets bounds that do not start at the origin', () => {
    const viewport = computeFitViewport({
      bounds: { x: 500, y: 300, width: 200, height: 100 },
      viewWidth: 1000,
      viewHeight: 600,
    });

    /** Content centre lands on the viewport centre. */
    expect(viewport && viewport.x + (500 + 100) * viewport.zoom).toBeCloseTo(500, 5);
    expect(viewport && viewport.y + (300 + 50) * viewport.zoom).toBeCloseTo(300, 5);
  });

  it('never zooms out past the absolute floor even for fit-all', () => {
    const viewport = computeFitViewport({
      bounds: { x: 0, y: 0, width: 100000, height: 100 },
      viewWidth: 800,
      viewHeight: 600,
      minZoom: MIN_FIT_ZOOM,
    });

    expect(viewport?.zoom).toBe(MIN_FIT_ZOOM);
  });

  it('returns null when there is nothing to fit', () => {
    expect(
      computeFitViewport({
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        viewWidth: 800,
        viewHeight: 600,
      }),
    ).toBeNull();
    expect(
      computeFitViewport({
        bounds: { x: 0, y: 0, width: 100, height: 100 },
        viewWidth: 0,
        viewHeight: 0,
      }),
    ).toBeNull();
  });

  it('keeps the graph clear of a right-edge overlay such as the inspector', () => {
    const bounds = { x: 0, y: 0, width: 400, height: 100 };
    const withoutPanel = computeFitViewport({ bounds, viewWidth: 1000, viewHeight: 600 });
    const withPanel = computeFitViewport({
      bounds,
      viewWidth: 1000,
      viewHeight: 600,
      insetRight: 320,
    });

    /** Centred in the remaining 680px rather than the full width. */
    expect(withPanel?.x).toBeLessThan(withoutPanel!.x);
    expect(withPanel && withPanel.x + bounds.width * withPanel.zoom).toBeLessThanOrEqual(680);
  });

  it('zooms out further when the overlay leaves too little room', () => {
    const bounds = { x: 0, y: 0, width: 700, height: 100 };
    const withPanel = computeFitViewport({
      bounds,
      viewWidth: 1000,
      viewHeight: 600,
      insetRight: 320,
    });

    const padding = fitPaddingFor(1000 - 320, 600);
    expect(withPanel?.zoom).toBeCloseTo((1000 - 320 - padding * 2) / 700, 5);
  });

  it('honours a raised maxZoom for focusing a subset', () => {
    const viewport = computeFitViewport({
      bounds: { x: 0, y: 0, width: 100, height: 50 },
      viewWidth: 1000,
      viewHeight: 600,
      maxZoom: 1.2,
    });

    expect(viewport?.zoom).toBe(1.2);
  });
});

describe('groupTools', () => {
  it('groups MCP tools by server and keeps regular tools separate', () => {
    expect(
      groupTools(['calculator', 'search_mcp_brave', 'fetch_mcp_brave', 'read_mcp_files']),
    ).toEqual({
      regular: ['calculator'],
      mcpServers: [
        { name: 'brave', count: 2 },
        { name: 'files', count: 1 },
      ],
    });
  });
});
