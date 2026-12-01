import filenamify from 'filenamify';
import React, { useMemo, useState } from 'react';
import { CircleCheckBig, FileDown } from 'lucide-react';
import type { Artifact } from '~/common';
import { Button, Spinner } from '@librechat/client';
import { useCodeState } from '~/Providers/EditorContext';
import { useLocalize } from '~/hooks';

const HTML_ARTIFACT_TYPES = new Set(['text/html', 'application/vnd.code-html']);
const isPdfExportEnabled = import.meta.env.VITE_ENABLE_PDF_EXPORT === 'true';

const ExportPdfArtifact = ({ artifact }: { artifact: Artifact }) => {
  const localize = useLocalize();
  const { currentCode } = useCodeState();
  const [isExporting, setIsExporting] = useState(false);
  const [isExported, setIsExported] = useState(false);

  const canExport = isPdfExportEnabled && HTML_ARTIFACT_TYPES.has(artifact.type ?? '');

  const filename = useMemo(() => {
    const base = filenamify(String(artifact.title || 'deck'));
    return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
  }, [artifact.title]);

  const handleExport = async () => {
    try {
      const html = currentCode ?? artifact.content ?? '';
      if (!html.trim()) {
        return;
      }

      setIsExporting(true);
      const response = await fetch('/api/artifacts/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html, title: artifact.title }),
      });

      if (!response.ok) {
        throw new Error(`Export failed: ${response.status}`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      setIsExported(true);
      setTimeout(() => setIsExported(false), 3000);
    } catch (error) {
      console.error('Export PDF failed:', error);
    } finally {
      setIsExporting(false);
    }
  };

  if (!canExport) {
    return null;
  }

  let icon = <FileDown size={16} aria-hidden="true" />;
  if (isExporting) {
    icon = <Spinner size={16} />;
  } else if (isExported) {
    icon = <CircleCheckBig size={16} aria-hidden="true" />;
  }

  return (
    <Button
      size="icon"
      variant="ghost"
      onClick={handleExport}
      disabled={isExporting}
      aria-label={localize('com_ui_export_pdf')}
    >
      {icon}
    </Button>
  );
};

export default ExportPdfArtifact;
