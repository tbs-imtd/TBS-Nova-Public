/**
 * Minimal `@xyflow/react` stand-in for jsdom tests.
 *
 * The real library measures the DOM and uses ResizeObserver, so it renders
 * nothing useful under jsdom. This mock renders each node and edge as a plain
 * element carrying its id, type, and label, which is enough to assert on graph
 * shape, and still invokes the registered node/edge components so their own
 * markup and handlers are exercised.
 *
 * Usage:
 *   jest.mock('@xyflow/react', () => require('../testUtils/reactFlowStub'));
 */
/* eslint-disable i18next/no-literal-string -- test double, never user-facing */
import React from 'react';

export const Position = {
  Left: 'left',
  Right: 'right',
  Top: 'top',
  Bottom: 'bottom',
} as const;

interface MockNode {
  id: string;
  type?: string;
  data?: Record<string, unknown>;
  position?: { x: number; y: number };
  parentId?: string;
  draggable?: boolean;
}

interface MockEdge {
  id: string;
  type?: string;
  source: string;
  target: string;
  data?: Record<string, unknown>;
}

interface ReactFlowProps {
  nodes?: MockNode[];
  edges?: MockEdge[];
  nodeTypes?: Record<string, React.ComponentType<Record<string, unknown>>>;
  edgeTypes?: Record<string, React.ComponentType<Record<string, unknown>>>;
  onNodeClick?: (event: unknown, node: MockNode) => void;
  onEdgeClick?: (event: unknown, edge: MockEdge) => void;
  onPaneClick?: () => void;
  children?: React.ReactNode;
  [key: string]: unknown;
}

/** Selection is driven by the test clicking a node/edge, mirroring the real API. */
export function ReactFlow({
  nodes = [],
  edges = [],
  nodeTypes = {},
  edgeTypes = {},
  onNodeClick,
  onEdgeClick,
  onPaneClick,
  children,
}: ReactFlowProps) {
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  return (
    <div data-testid="rf-canvas">
      <button type="button" data-testid="rf-pane" onClick={() => onPaneClick?.()}>
        pane
      </button>
      <div data-testid="rf-nodes">
        {nodes.map((node) => {
          const NodeComponent = node.type ? nodeTypes[node.type] : undefined;
          return (
            <div
              key={node.id}
              data-testid={`rf-node-${node.id}`}
              data-node-type={node.type}
              data-parent-id={node.parentId ?? ''}
              data-node-x={node.position?.x}
              data-node-y={node.position?.y}
            >
              <button
                type="button"
                data-testid={`rf-node-click-${node.id}`}
                onClick={() => {
                  setSelectedId(node.id);
                  onNodeClick?.({}, node);
                }}
              >
                select {node.id}
              </button>
              {NodeComponent && (
                <NodeComponent
                  id={node.id}
                  data={node.data ?? {}}
                  selected={selectedId === node.id}
                  type={node.type}
                />
              )}
            </div>
          );
        })}
      </div>
      <div data-testid="rf-edges">
        {edges.map((edge) => {
          const EdgeComponent = edge.type ? edgeTypes[edge.type] : undefined;
          return (
            <div
              key={edge.id}
              data-testid={`rf-edge-${edge.id}`}
              data-edge-type={edge.type}
              data-edge-source={edge.source}
              data-edge-target={edge.target}
            >
              <button
                type="button"
                data-testid={`rf-edge-click-${edge.id}`}
                onClick={() => {
                  setSelectedId(edge.id);
                  onEdgeClick?.({}, edge);
                }}
              >
                select {edge.id}
              </button>
              {EdgeComponent && (
                <EdgeComponent
                  id={edge.id}
                  source={edge.source}
                  target={edge.target}
                  sourceX={0}
                  sourceY={0}
                  targetX={100}
                  targetY={100}
                  sourcePosition={Position.Right}
                  targetPosition={Position.Left}
                  data={edge.data ?? {}}
                  selected={selectedId === edge.id}
                />
              )}
            </div>
          );
        })}
      </div>
      {children}
    </div>
  );
}

export const ReactFlowProvider = ({ children }: { children?: React.ReactNode }) => <>{children}</>;

export const Background = () => <div data-testid="rf-background" />;
export const MiniMap = () => <div data-testid="rf-minimap" />;
export const Controls = ({ children }: { children?: React.ReactNode }) => (
  <div data-testid="rf-controls">{children}</div>
);
export const ControlButton = ({
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...props}>
    {children}
  </button>
);

export const Handle = () => null;
export const BaseEdge = () => null;
export const EdgeLabelRenderer = ({ children }: { children?: React.ReactNode }) => <>{children}</>;

export const getBezierPath = () => ['M0,0', 50, 50] as [string, number, number];

export const fitViewMock = jest.fn();
export const setViewportMock = jest.fn();
export const useReactFlow = () => ({ fitView: fitViewMock, setViewport: setViewportMock });

/**
 * Minimal `useNodesState`/`useEdgesState`: the pane keeps the derived graph as
 * the source of truth and pushes it in via effect, so the stub only needs to
 * hold whatever it is handed.
 */
function useItemsState<T>(initial: T[]): [T[], (next: T[]) => void, () => void] {
  const [items, setItems] = React.useState<T[]>(initial);
  const onChange = React.useCallback(() => {}, []);
  return [items, setItems, onChange];
}

export const useNodesState = <T,>(initial: T[]) => useItemsState<T>(initial);
export const useEdgesState = <T,>(initial: T[]) => useItemsState<T>(initial);

/** The stub renders synchronously, so nodes are always "measured". */
export const useNodesInitialized = () => true;

export type Node<T = Record<string, unknown>, U extends string = string> = MockNode & {
  data: T;
  type?: U;
};
export type Edge<T = Record<string, unknown>, U extends string = string> = MockEdge & {
  data?: T;
  type?: U;
};
export type NodeProps<T = unknown> = {
  id: string;
  data: T extends { data: infer D } ? D : Record<string, unknown>;
  selected?: boolean;
};
export type EdgeProps<T = unknown> = Record<string, unknown> & {
  data?: T extends { data?: infer D } ? D : Record<string, unknown>;
};
export type OnConnect = (connection: { source: string | null; target: string | null }) => void;
export type EdgeMouseHandler = (event: unknown, edge: MockEdge) => void;
