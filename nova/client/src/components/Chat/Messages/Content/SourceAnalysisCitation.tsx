import { memo, useCallback, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import { FileText } from 'lucide-react';
import { SourceHovercard } from '~/components/Web/SourceHovercard';
import FilePreviewDialog from './FilePreviewDialog';
import { useLocalize } from '~/hooks';

const SOURCE_ANALYSIS_KIND = 'protected_b_sources';
const SOURCE_ANALYSIS_TEXT_PATTERN =
  /\b(source analysis|protected b source analysis|selected protected b|web search disabled|public web search and external urls were not used)\b/i;
const SOURCE_REFERENCES_HEADING = 'source references';
const EVIDENCE_HEADING = 'evidence';

export type SourceAnalysisSourceMetadata = {
  citationNumber?: number | string;
  citationLabel?: string;
  fileBytes?: number;
  fileType?: string;
  filepath?: string;
  mimeType?: string;
  protectedBSource?: boolean;
  recordId?: string;
};

export type SourceAnalysisSource = {
  id?: string;
  type?: string;
  title?: string;
  snippet?: string;
  file_id?: string;
  knowledge_base_id?: string;
  metadata?: SourceAnalysisSourceMetadata;
};

export type SourceAnalysisEvidence = {
  source_id?: string;
  claim?: string;
  quote?: string;
  snippet?: string;
};

export type SourceAnalysisCitationData = {
  enabled: boolean;
  sources: SourceAnalysisSource[];
  evidence: SourceAnalysisEvidence[];
};

const isObject = (value: unknown): value is { [key: string]: unknown } =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const isSource = (value: unknown): value is SourceAnalysisSource => isObject(value);

const isEvidence = (value: unknown): value is SourceAnalysisEvidence => isObject(value);

const getStringValue = (value: unknown) => (typeof value === 'string' ? value : undefined);

export const hasSourceAnalysisCitationSignal = (value: unknown): boolean => {
  if (typeof value === 'string') {
    return SOURCE_ANALYSIS_TEXT_PATTERN.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(hasSourceAnalysisCitationSignal);
  }
  if (!isObject(value)) {
    return false;
  }
  return Object.values(value).some(hasSourceAnalysisCitationSignal);
};

const isSeparatorCell = (cell: string) => /^:?-{3,}:?$/.test(cell.trim());

const splitMarkdownTableRow = (line: string) => {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) {
    return [];
  }

  const cells = trimmed
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim().replaceAll('\\|', '|'));

  return cells.length > 0 && cells.every(isSeparatorCell) ? [] : cells;
};

const getMarkdownSectionLines = (content: string, heading: string) => {
  const lines = content.split('\n');
  const sectionLines: string[] = [];
  let isInSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = trimmed.match(/^#{1,6}\s+(.+?)\s*$/);

    if (headingMatch) {
      if (isInSection) {
        break;
      }
      isInSection = headingMatch[1].trim().toLowerCase() === heading;
      continue;
    }

    if (isInSection) {
      sectionLines.push(line);
    }
  }

  return sectionLines;
};

const getCitationNumberFromCell = (cell: string) => {
  const match = cell.trim().match(/^\[(\d+)\]/);
  if (!match?.[1]) {
    return undefined;
  }
  const citationNumber = Number(match[1]);
  return Number.isInteger(citationNumber) && citationNumber > 0 ? citationNumber : undefined;
};

const normalizeSourceType = (value: string) => {
  const type = value.trim().toLowerCase();
  if (type.includes('knowledge')) {
    return 'knowledge_base';
  }
  if (type.includes('file')) {
    return 'file';
  }
  return type || undefined;
};

const cleanTableCellText = (value: string) =>
  value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const inferEvidenceByCitation = (content: string) => {
  const evidenceByCitation = new Map<number, string>();
  const sectionLines = getMarkdownSectionLines(content, EVIDENCE_HEADING);

  for (const line of sectionLines) {
    const cells = splitMarkdownTableRow(line);
    if (cells.length < 2 || cells[0].toLowerCase() === 'source') {
      continue;
    }

    const citationNumber = getCitationNumberFromCell(cells[0]);
    if (!citationNumber || evidenceByCitation.has(citationNumber)) {
      continue;
    }

    const evidence = cleanTableCellText(cells.slice(1).join(' | '));
    if (evidence) {
      evidenceByCitation.set(citationNumber, evidence);
    }
  }

  return evidenceByCitation;
};

export function inferSourceAnalysisCitationDataFromMarkdown(
  content: string,
): SourceAnalysisCitationData {
  const evidenceByCitation = inferEvidenceByCitation(content);
  const sources: SourceAnalysisSource[] = [];
  const evidence: SourceAnalysisEvidence[] = [];
  const sectionLines = getMarkdownSectionLines(content, SOURCE_REFERENCES_HEADING);

  for (const line of sectionLines) {
    const cells = splitMarkdownTableRow(line);
    if (cells.length < 4 || cells[0].toLowerCase() === 'citation') {
      continue;
    }

    const citationNumber = getCitationNumberFromCell(cells[0]);
    if (!citationNumber) {
      continue;
    }

    const title = cleanTableCellText(cells[1]);
    const type = normalizeSourceType(cells[2]);
    const identifier = cleanTableCellText(cells.slice(3).join(' | '));
    const id = identifier || `source-analysis-${citationNumber}`;
    const quote = evidenceByCitation.get(citationNumber);
    const source: SourceAnalysisSource = {
      id,
      type,
      title,
      snippet: quote,
      metadata: {
        citationNumber,
        citationLabel: `[${citationNumber}]`,
        protectedBSource: true,
        recordId: identifier,
      },
    };

    if (type === 'file') {
      source.file_id = identifier;
    } else if (type === 'knowledge_base') {
      source.knowledge_base_id = identifier;
    }

    sources.push(source);
    if (quote) {
      evidence.push({ source_id: id, quote });
    }
  }

  return {
    enabled: sources.length > 0,
    sources,
    evidence,
  };
}

export function getSourceAnalysisCitationData(metadata?: unknown): SourceAnalysisCitationData {
  const metadataObject = isObject(metadata) ? metadata : undefined;
  const deepResearch = isObject(metadataObject?.deepResearch)
    ? metadataObject.deepResearch
    : undefined;
  const sources = Array.isArray(deepResearch?.sources) ? deepResearch.sources.filter(isSource) : [];
  const evidence = Array.isArray(deepResearch?.evidence)
    ? deepResearch.evidence.filter(isEvidence)
    : [];
  const enabled =
    deepResearch?.sourceAnalysis === true ||
    getStringValue(deepResearch?.researchKind) === SOURCE_ANALYSIS_KIND ||
    getStringValue(metadataObject?.researchKind) === SOURCE_ANALYSIS_KIND ||
    hasSourceAnalysisCitationSignal(deepResearch?.steps) ||
    sources.some(
      (source) =>
        (source.type === 'file' || source.type === 'knowledge_base') &&
        isObject(source.metadata) &&
        source.metadata.protectedBSource === true,
    );

  return {
    enabled,
    sources,
    evidence,
  };
}

function getCitationNumber(source: SourceAnalysisSource, fallback: number) {
  const number = Number(source.metadata?.citationNumber);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function getSourceIdentifier(source: SourceAnalysisSource) {
  return source.file_id || source.knowledge_base_id || source.id || source.metadata?.recordId || '';
}

function getSourceTitle(source: SourceAnalysisSource, fallback: string) {
  return source.title || getSourceIdentifier(source) || fallback;
}

function getSourceTypeLabel(
  sourceType: string | undefined,
  localize: ReturnType<typeof useLocalize>,
) {
  if (sourceType === 'file') {
    return localize('com_ui_source_analysis_citation_source_type_file');
  }
  if (sourceType === 'knowledge_base') {
    return localize('com_ui_source_analysis_citation_source_type_knowledge_base');
  }
  return localize('com_ui_source_analysis_citation_source_type_unknown');
}

function findSourceByCitationNumber(
  sources: SourceAnalysisSource[],
  citationNumber: number,
): SourceAnalysisSource | undefined {
  return sources.find((source, index) => getCitationNumber(source, index + 1) === citationNumber);
}

function scrollToSourceReferences() {
  const headings = Array.from(document.querySelectorAll('h2, h3'));
  const sourceReferences = headings.find(
    (heading) => heading.textContent?.trim().toLowerCase() === 'source references',
  );
  sourceReferences?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

export default memo(function SourceAnalysisCitation({
  citationNumber,
  evidence,
  sources,
}: {
  citationNumber: number;
  evidence: SourceAnalysisEvidence[];
  sources: SourceAnalysisSource[];
}) {
  const localize = useLocalize();
  const [previewOpen, setPreviewOpen] = useState(false);
  const source = useMemo(
    () => findSourceByCitationNumber(sources, citationNumber),
    [citationNumber, sources],
  );
  const evidenceItem = useMemo(() => {
    if (!source?.id) {
      return undefined;
    }
    return evidence.find((item) => item.source_id === source.id);
  }, [evidence, source?.id]);
  const canPreviewFile = source?.type === 'file' && typeof source.file_id === 'string';
  const handleClick = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (canPreviewFile) {
        setPreviewOpen(true);
        return;
      }
      scrollToSourceReferences();
    },
    [canPreviewFile],
  );

  if (!source) {
    return <span>[{citationNumber}]</span>;
  }

  const label = `[${citationNumber}]`;
  const title = getSourceTitle(source, `Source ${citationNumber}`);
  const identifier = getSourceIdentifier(source);
  const excerpt =
    evidenceItem?.quote ||
    evidenceItem?.snippet ||
    source.snippet ||
    localize('com_ui_source_analysis_citation_no_excerpt');
  const typeLabel = getSourceTypeLabel(source.type, localize);

  return (
    <>
      <span data-tour-anchor="source-analysis-citation">
        <SourceHovercard
          source={{
            link: `#source-analysis-source-${citationNumber}`,
            title,
            attribution: title,
            snippet: excerpt,
          }}
          label={label}
          isFile={true}
          onClick={handleClick}
        >
          <div className="space-y-2">
            <div className="flex items-start gap-2">
              <FileText className="mt-0.5 size-4 shrink-0 text-text-secondary" aria-hidden="true" />
              <div className="min-w-0">
                <div className="break-words text-sm font-semibold text-text-primary">{title}</div>
                <div className="mt-0.5 text-xs text-text-secondary">{typeLabel}</div>
              </div>
            </div>
            <dl className="grid grid-cols-[auto,1fr] gap-x-2 gap-y-1 text-xs">
              <dt className="font-medium text-text-secondary">
                {localize('com_ui_source_analysis_citation_identifier')}
              </dt>
              <dd className="min-w-0 break-all text-text-primary">{identifier || '-'}</dd>
              <dt className="font-medium text-text-secondary">
                {localize('com_ui_source_analysis_citation_type')}
              </dt>
              <dd className="text-text-primary">{typeLabel}</dd>
            </dl>
            <div>
              <div className="mb-1 text-xs font-medium text-text-secondary">
                {localize('com_ui_source_analysis_citation_excerpt')}
              </div>
              <p className="line-clamp-5 break-words text-xs leading-relaxed text-text-secondary">
                {excerpt}
              </p>
            </div>
          </div>
        </SourceHovercard>
      </span>
      {canPreviewFile && (
        <FilePreviewDialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          fileId={source.file_id}
          fileName={title}
          filePath={source.metadata?.filepath}
          fileType={source.metadata?.mimeType || source.metadata?.fileType}
          fileSize={
            typeof source.metadata?.fileBytes === 'number' ? source.metadata.fileBytes : undefined
          }
        />
      )}
    </>
  );
});
