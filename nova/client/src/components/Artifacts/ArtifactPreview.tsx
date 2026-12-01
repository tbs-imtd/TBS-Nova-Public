import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { Artifact } from '~/common';
import Mermaid from '~/components/Messages/Content/Mermaid/Mermaid';
import { TOOL_ARTIFACT_TYPES } from '~/utils/artifacts';
import {
  normalizeInteractiveSitePreview,
  resolveGeneratedSiteNavigation,
} from '~/utils/htmlPreview';
import { normalizeOfficePreviewHtml } from '~/utils/officePreview';
import { SITE_NAVIGATION_MESSAGE } from '~/utils/previewRuntime';
import ArtifactMarkdownPreview from './ArtifactMarkdownPreview';
import PresentationPreview from './PresentationPreview';
import { useLocalize } from '~/hooks';

export interface ArtifactPreviewHandle {
  refresh: () => void;
}

interface SiteLocation {
  artifactId: string;
  entryPath: string;
  path: string;
  hash: string;
}

const OFFICE_TYPES = new Set<string>([
  TOOL_ARTIFACT_TYPES.DOCX,
  TOOL_ARTIFACT_TYPES.SPREADSHEET,
  TOOL_ARTIFACT_TYPES.PRESENTATION,
]);

const HTML_TYPES = new Set<string>(['text/html', 'application/vnd.code-html']);

export const ArtifactPreview = memo(function ArtifactPreview({
  artifact,
  currentCode,
  previewRef,
}: {
  artifact: Artifact;
  currentCode?: string;
  previewRef: MutableRefObject<ArtifactPreviewHandle | undefined>;
}) {
  const localize = useLocalize();
  const [revision, setRevision] = useState(0);
  const entryPath = artifact.site?.entryPath ?? 'index.html';
  const [storedSiteLocation, setSiteLocation] = useState<SiteLocation>(() => ({
    artifactId: artifact.id,
    entryPath,
    path: entryPath,
    hash: '',
  }));
  const siteLocation =
    storedSiteLocation.artifactId === artifact.id && storedSiteLocation.entryPath === entryPath
      ? storedSiteLocation
      : { artifactId: artifact.id, entryPath, path: entryPath, hash: '' };
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const content = currentCode ?? artifact.content ?? '';

  useEffect(() => {
    previewRef.current = { refresh: () => setRevision((value) => value + 1) };
    return () => {
      previewRef.current = undefined;
    };
  }, [previewRef]);

  const interactiveFiles = useMemo(() => {
    if (!artifact.site) {
      return { 'index.html': currentCode ?? content };
    }
    if (currentCode == null) {
      return artifact.site.files;
    }
    return { ...artifact.site.files, [artifact.site.entryPath]: currentCode };
  }, [artifact.site, content, currentCode]);
  const currentSitePath = Object.hasOwn(interactiveFiles, siteLocation.path)
    ? siteLocation.path
    : (artifact.site?.entryPath ?? 'index.html');
  const interactiveContent = interactiveFiles[currentSitePath] ?? '';

  useEffect(() => {
    const handleSiteNavigation = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) {
        return;
      }
      const data = event.data;
      if (
        typeof data !== 'object' ||
        data == null ||
        !('type' in data) ||
        !('href' in data) ||
        data.type !== SITE_NAVIGATION_MESSAGE ||
        typeof data.href !== 'string'
      ) {
        return;
      }
      const resolved = resolveGeneratedSiteNavigation(interactiveFiles, currentSitePath, data.href);
      if (resolved && /\.html?$/i.test(resolved.path)) {
        setSiteLocation({ artifactId: artifact.id, entryPath, ...resolved });
      }
    };

    window.addEventListener('message', handleSiteNavigation);
    return () => window.removeEventListener('message', handleSiteNavigation);
  }, [artifact.id, currentSitePath, entryPath, interactiveFiles]);

  const officeHtml = useMemo(
    () => (OFFICE_TYPES.has(artifact.type ?? '') ? normalizeOfficePreviewHtml(content) : ''),
    [artifact.type, content],
  );
  const interactiveHtml = useMemo(
    () =>
      HTML_TYPES.has(artifact.type ?? '')
        ? normalizeInteractiveSitePreview({
            content: interactiveContent,
            currentPath: currentSitePath,
            files: interactiveFiles,
            initialHash: siteLocation.hash,
          })
        : '',
    [artifact.type, currentSitePath, interactiveContent, interactiveFiles, siteLocation.hash],
  );

  if (artifact.type === TOOL_ARTIFACT_TYPES.PRESENTATION) {
    return (
      <PresentationPreview
        key={`${artifact.id}:${artifact.fileId ?? ''}:${revision}`}
        artifact={artifact}
      />
    );
  }
  if (!content && !interactiveContent) {
    return null;
  }
  if (OFFICE_TYPES.has(artifact.type ?? '')) {
    return (
      <iframe
        key={revision}
        title={`${localize('com_ui_preview')}: ${artifact.title}`}
        className="h-full w-full border-0"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={officeHtml}
      />
    );
  }
  if (HTML_TYPES.has(artifact.type ?? '')) {
    return (
      <iframe
        ref={iframeRef}
        key={revision}
        title={`${localize('com_ui_preview')}: ${artifact.title}`}
        className="h-full w-full border-0"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={interactiveHtml}
      />
    );
  }
  if (artifact.type === TOOL_ARTIFACT_TYPES.MARKDOWN || artifact.type === 'text/md') {
    return <ArtifactMarkdownPreview key={revision} content={content} />;
  }
  if (artifact.type === TOOL_ARTIFACT_TYPES.MERMAID) {
    return (
      <div key={revision} className="h-full min-h-0 overflow-auto p-4">
        <Mermaid id={`artifact-${artifact.id}`} fillContainer>
          {content}
        </Mermaid>
      </div>
    );
  }
  return null;
});
