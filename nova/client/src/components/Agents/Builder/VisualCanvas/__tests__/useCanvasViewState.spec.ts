/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import type { Node } from '@xyflow/react';
import useCanvasViewState from '../useCanvasViewState';
import { readCanvasViewState } from '../canvasStorage';
import type { CanvasNode } from '../types';

const AGENT_ID = 'agent_root';

const graphNodes = [
  { id: 'agent_root', type: 'agent', position: { x: 0, y: 0 }, data: {} },
  { id: 'agent_peer', type: 'agent', position: { x: 300, y: 0 }, data: {} },
  {
    id: 'skill:agent_root:s1',
    type: 'skill',
    position: { x: 16, y: 100 },
    data: { ownerAgentId: 'agent_root' },
  },
] as unknown as CanvasNode[];

const dragged = (id: string, x: number, y: number) =>
  ({ id, type: 'agent', position: { x, y } }) as unknown as Node;

beforeEach(() => {
  window.localStorage.clear();
});

describe('useCanvasViewState', () => {
  it('layers a dragged position over the computed layout', () => {
    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    expect(result.current.hasManualLayout).toBe(false);

    act(() => {
      result.current.onNodeDragStop({}, dragged('agent_peer', 420, 88));
    });

    expect(result.current.hasManualLayout).toBe(true);
    const positioned = result.current.applyPositions(graphNodes);
    expect(positioned.find((node) => node.id === 'agent_peer')?.position).toEqual({
      x: 420,
      y: 88,
    });
    /** Untouched nodes keep the computed position. */
    expect(positioned.find((node) => node.id === 'agent_root')?.position).toEqual({ x: 0, y: 0 });
  });

  it('survives a rebuild of the graph nodes', () => {
    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    act(() => {
      result.current.onNodeDragStop({}, dragged('agent_peer', 500, 200));
    });

    /** A new node array with a fresh dagre position, as happens after an edit. */
    const rebuilt = graphNodes.map((node) =>
      node.id === 'agent_peer' ? ({ ...node, position: { x: 999, y: 999 } } as CanvasNode) : node,
    );

    expect(
      result.current.applyPositions(rebuilt).find((n) => n.id === 'agent_peer')?.position,
    ).toEqual({ x: 500, y: 200 });
  });

  it('ignores drags of attachment nodes, which follow their agent', () => {
    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    act(() => {
      result.current.onNodeDragStop({}, {
        id: 'skill:agent_root:s1',
        type: 'skill',
        position: { x: 1, y: 2 },
      } as unknown as Node);
    });

    expect(result.current.hasManualLayout).toBe(false);
  });

  it('shifts an agent’s attachments by the same delta when it is dragged', () => {
    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    act(() => {
      result.current.onNodeDragStop({}, dragged('agent_root', 500, 400));
    });

    const positioned = result.current.applyPositions(graphNodes);
    expect(positioned.find((node) => node.id === 'agent_root')?.position).toEqual({
      x: 500,
      y: 400,
    });
    /** Skill was at (16, 100) with its agent at (0, 0), so it moves by (+500, +400). */
    expect(positioned.find((node) => node.id === 'skill:agent_root:s1')?.position).toEqual({
      x: 516,
      y: 500,
    });
  });

  it('leaves attachments of undragged agents alone', () => {
    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    act(() => {
      result.current.onNodeDragStop({}, dragged('agent_peer', 900, 900));
    });

    expect(
      result.current.applyPositions(graphNodes).find((n) => n.id === 'skill:agent_root:s1')
        ?.position,
    ).toEqual({ x: 16, y: 100 });
  });

  it('resetLayout returns to the computed layout', () => {
    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    act(() => {
      result.current.onNodeDragStop({}, dragged('agent_peer', 420, 88));
    });
    act(() => {
      result.current.resetLayout();
    });

    expect(result.current.hasManualLayout).toBe(false);
    expect(
      result.current.applyPositions(graphNodes).find((node) => node.id === 'agent_peer')?.position,
    ).toEqual({ x: 300, y: 0 });
  });

  it('persists positions and expansion per agent and restores them on remount', () => {
    const first = renderHook(() => useCanvasViewState(AGENT_ID));

    act(() => {
      first.result.current.onNodeDragStop({}, dragged('agent_peer', 420, 88));
    });
    act(() => {
      first.result.current.toggleExpanded('agent_peer');
    });

    expect(readCanvasViewState(AGENT_ID)).toEqual({
      positions: { agent_peer: { x: 420, y: 88 } },
      expandedAgentIds: ['agent_peer'],
    });

    first.unmount();
    const second = renderHook(() => useCanvasViewState(AGENT_ID));

    expect(second.result.current.expandedAgentIds.has('agent_peer')).toBe(true);
    expect(second.result.current.hasManualLayout).toBe(true);

    /** A different agent starts clean. */
    const other = renderHook(() => useCanvasViewState('agent_other'));
    expect(other.result.current.hasManualLayout).toBe(false);
    expect(other.result.current.expandedAgentIds.size).toBe(0);
  });

  it('keeps unsaved draft layout ephemeral when no persisted agent ID exists', () => {
    const { result } = renderHook(() => useCanvasViewState(''));

    act(() => {
      result.current.onNodeDragStop({}, dragged('self_placeholder', 420, 88));
      result.current.toggleExpanded('agent_peer');
    });

    expect(result.current.hasManualLayout).toBe(true);
    expect(result.current.expandedAgentIds.has('agent_peer')).toBe(true);
    expect(window.localStorage.length).toBe(0);
  });

  it('toggleExpanded collapses an already expanded agent', () => {
    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    act(() => {
      result.current.toggleExpanded('agent_peer');
    });
    act(() => {
      result.current.toggleExpanded('agent_peer');
    });

    expect(result.current.expandedAgentIds.size).toBe(0);
    /** An empty view state clears its storage entry rather than persisting noise. */
    expect(window.localStorage.getItem(`nova:agent-canvas-layout:${AGENT_ID}`)).toBeNull();
  });

  it('tolerates corrupt stored state', () => {
    window.localStorage.setItem(`nova:agent-canvas-layout:${AGENT_ID}`, '{not json');

    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    expect(result.current.hasManualLayout).toBe(false);
    expect(result.current.expandedAgentIds.size).toBe(0);
  });

  it('drops stored positions that are not finite numbers', () => {
    window.localStorage.setItem(
      `nova:agent-canvas-layout:${AGENT_ID}`,
      JSON.stringify({ positions: { agent_peer: { x: 'left', y: 3 } }, expandedAgentIds: [] }),
    );

    const { result } = renderHook(() => useCanvasViewState(AGENT_ID));

    expect(result.current.hasManualLayout).toBe(false);
  });
});
