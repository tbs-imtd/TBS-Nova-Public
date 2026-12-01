import React, { useRef } from 'react';
import { render, screen, waitFor } from '@testing-library/react';

import useSvgProcessing from '../useSvgProcessing';

jest.mock('~/hooks', () => ({
  useDebouncedMermaid: () => ({
    svg: '<svg width="400" height="200"></svg>',
    isLoading: false,
    error: null,
  }),
}));

jest.mock('~/utils/mermaid', () => ({
  fixSubgraphTitleContrast: jest.fn(),
}));

class MockResizeObserver implements ResizeObserver {
  static instances: MockResizeObserver[] = [];

  readonly observed: Element[] = [];

  constructor(_callback: ResizeObserverCallback) {
    MockResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.push(target);
  }

  unobserve(): void {}

  disconnect(): void {}
}

function TestComponent() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { blobUrl } = useSvgProcessing({
    content: 'graph TD; A-->B',
    retryCount: 0,
    containerRef,
    fillContainer: true,
  });

  return blobUrl ? <div ref={containerRef} data-testid="diagram-container" /> : null;
}

describe('useSvgProcessing', () => {
  beforeAll(() => {
    global.ResizeObserver = MockResizeObserver;
    URL.createObjectURL = jest.fn(() => 'blob:mermaid');
    URL.revokeObjectURL = jest.fn();
  });

  beforeEach(() => {
    MockResizeObserver.instances = [];
  });

  it('observes the diagram container after the blob URL mounts it', async () => {
    render(<TestComponent />);

    const container = await screen.findByTestId('diagram-container');

    await waitFor(() => {
      expect(MockResizeObserver.instances).toHaveLength(1);
      expect(MockResizeObserver.instances[0].observed).toEqual([container]);
    });
  });
});
