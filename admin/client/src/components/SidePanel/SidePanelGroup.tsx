import { useState, useCallback, useMemo, memo } from 'react';
import throttle from 'lodash/throttle';
import { ResizablePanel, ResizablePanelGroup, useMediaQuery } from '@librechat/client';
import type { Layout } from 'react-resizable-panels';
import ArtifactsPanel from './ArtifactsPanel';
import { normalizeLayout } from '~/utils';

interface SidePanelProps {
  defaultLayout?: number[] | undefined;
  defaultCollapsed?: boolean;
  navCollapsedSize?: number;
  fullPanelCollapse?: boolean;
  artifacts?: React.ReactNode;
  children: React.ReactNode;
}

const asPercentSize = (size: number | undefined) => (size == null ? undefined : `${size}%`);

const SidePanelGroup = memo(({ defaultLayout = [60, 40], artifacts, children }: SidePanelProps) => {
  const [shouldRenderArtifacts, setShouldRenderArtifacts] = useState(artifacts != null);
  const isSmallScreen = useMediaQuery('(max-width: 767px)');

  const calculateLayout = useCallback(() => {
    if (artifacts == null) {
      return [100];
    }

    const storedArtifactsSize = defaultLayout.length > 1 ? defaultLayout[1] : 40;
    const artifactsSize = Math.min(70, Math.max(20, storedArtifactsSize ?? 40));
    const mainSize = Math.max(15, 100 - artifactsSize);

    return [mainSize, artifactsSize];
  }, [artifacts, defaultLayout]);

  const currentLayout = useMemo(() => normalizeLayout(calculateLayout()), [calculateLayout]);
  const currentGroupLayout = useMemo((): Layout => {
    if (artifacts == null) {
      return {
        'messages-view': currentLayout[0],
      };
    }

    return {
      'messages-view': currentLayout[0],
      'artifacts-panel': currentLayout[1],
    };
  }, [artifacts, currentLayout]);

  const throttledSaveLayout = useMemo(
    () =>
      throttle((sizes: number[]) => {
        const normalizedSizes = normalizeLayout(sizes);
        localStorage.setItem('react-resizable-panels:layout', JSON.stringify(normalizedSizes));
      }, 350),
    [],
  );
  const handleLayoutChanged = useCallback(
    (layout: Layout) => {
      const nextLayout =
        artifacts == null
          ? [layout['messages-view']]
          : [layout['messages-view'], layout['artifacts-panel']];

      if (nextLayout.every((size): size is number => typeof size === 'number')) {
        throttledSaveLayout(nextLayout);
      }
    },
    [artifacts, throttledSaveLayout],
  );

  const minSizeMain = useMemo(() => (artifacts != null ? 15 : 30), [artifacts]);

  return (
    <>
      <ResizablePanelGroup
        defaultLayout={currentGroupLayout}
        onLayoutChanged={handleLayoutChanged}
        className="transition-width relative h-full w-full flex-1 overflow-auto bg-presentation"
      >
        <ResizablePanel
          defaultSize={asPercentSize(currentLayout[0])}
          minSize={asPercentSize(minSizeMain)}
          id="messages-view"
        >
          {children}
        </ResizablePanel>

        {!isSmallScreen && (
          <ArtifactsPanel
            artifacts={artifacts}
            currentLayout={currentLayout}
            minSizeMain={minSizeMain}
            shouldRender={shouldRenderArtifacts}
            onRenderChange={setShouldRenderArtifacts}
          />
        )}
      </ResizablePanelGroup>
      {artifacts != null && isSmallScreen && (
        <div className="fixed inset-0 z-[100]">{artifacts}</div>
      )}
    </>
  );
});

SidePanelGroup.displayName = 'SidePanelGroup';

export default SidePanelGroup;
