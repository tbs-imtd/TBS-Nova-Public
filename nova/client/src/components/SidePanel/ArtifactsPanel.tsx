import { useRef, useEffect, memo } from 'react';
import { ResizableHandleAlt, ResizablePanel } from '@librechat/client';
import type { PanelImperativeHandle } from 'react-resizable-panels';
import { useLocalize } from '~/hooks';

interface ArtifactsPanelProps {
  artifacts: React.ReactNode | null;
  currentLayout: number[];
  minSizeMain: number;
  shouldRender: boolean;
  onRenderChange: (shouldRender: boolean) => void;
}

const asPercentSize = (size: number | undefined) => (size == null ? undefined : `${size}%`);

/**
 * ArtifactsPanel component - memoized to prevent unnecessary re-renders
 * Only re-renders when artifacts visibility or layout changes
 */
const ArtifactsPanel = memo(function ArtifactsPanel({
  artifacts,
  currentLayout,
  minSizeMain,
  shouldRender,
  onRenderChange,
}: ArtifactsPanelProps) {
  const localize = useLocalize();
  // Stable heading id makes the artifacts region discoverable in heading navigation.
  const artifactsHeadingId = 'artifacts-panel-heading';
  const artifactsPanelRef = useRef<PanelImperativeHandle | null>(null);

  useEffect(() => {
    if (artifacts != null) {
      onRenderChange(true);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          artifactsPanelRef.current?.expand();
        });
      });
    } else if (shouldRender) {
      onRenderChange(false);
    }
  }, [artifacts, shouldRender, onRenderChange]);

  if (!shouldRender) {
    return null;
  }

  return (
    <>
      <ResizableHandleAlt
        withHandle
        className={`bg-border-medium text-text-primary ${
          artifacts == null ? 'pointer-events-none opacity-0' : ''
        }`}
      />
      <ResizablePanel
        panelRef={artifactsPanelRef}
        defaultSize={asPercentSize(artifacts != null ? currentLayout[1] : 0)}
        minSize={asPercentSize(minSizeMain)}
        maxSize="70%"
        collapsible={true}
        collapsedSize="0%"
        id="artifacts-panel"
        role="region"
        aria-label={localize('com_ui_artifacts')}
        aria-labelledby={artifactsHeadingId}
      >
        {/* Hidden heading gives assistive tech users a named artifacts region. */}
        <h2 id={artifactsHeadingId} className="sr-only">
          {localize('com_ui_artifacts')}
        </h2>
        <div data-tour-anchor="artifact-panel" className="h-full min-w-[400px] overflow-hidden">
          {artifacts}
        </div>
      </ResizablePanel>
    </>
  );
});

ArtifactsPanel.displayName = 'ArtifactsPanel';

export default ArtifactsPanel;
