import { createContext, useContext } from 'react';

/**
 * Node and layout dimensions for the canvas.
 *
 * Compact mode tightens *spacing and box sizes only* — never type sizes. Many
 * users run 1080p Windows laptops at 150% OS scaling (an effective ~1080x650
 * viewport) precisely because they want larger text, so shrinking text to
 * reclaim pixels would work against the setting they chose.
 */
export interface CanvasGeometry {
  nodeWidth: number;
  nodeHeight: number;
  attachmentWidth: number;
  attachmentHeight: number;
  attachmentGap: number;
  /** Gap between an agent and the first of its attachments. */
  attachmentOffset: number;
  /** dagre separation between nodes in the same rank. */
  nodeSep: number;
  /** dagre separation between ranks. */
  rankSep: number;
  /** dagre outer margin. */
  margin: number;
}

export const COMFORTABLE_GEOMETRY: CanvasGeometry = {
  nodeWidth: 200,
  nodeHeight: 80,
  attachmentWidth: 168,
  attachmentHeight: 52,
  attachmentGap: 8,
  attachmentOffset: 20,
  nodeSep: 48,
  rankSep: 140,
  margin: 40,
};

export const COMPACT_GEOMETRY: CanvasGeometry = {
  nodeWidth: 168,
  nodeHeight: 72,
  attachmentWidth: 148,
  attachmentHeight: 46,
  attachmentGap: 6,
  attachmentOffset: 14,
  nodeSep: 28,
  rankSep: 96,
  margin: 16,
};

const CanvasGeometryContext = createContext<CanvasGeometry>(COMFORTABLE_GEOMETRY);

export const CanvasGeometryProvider = CanvasGeometryContext.Provider;

/** Node components read their box size from here rather than fixed constants. */
export function useCanvasGeometry(): CanvasGeometry {
  return useContext(CanvasGeometryContext);
}
