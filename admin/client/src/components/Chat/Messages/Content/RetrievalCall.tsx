import { useCallback, useMemo, useState } from 'react';
import type { TAttachment } from 'librechat-data-provider';
import ProgressText from './ProgressText';
import FilePreviewDialog from './FilePreviewDialog';
import { OutputRenderer, ToolIcon, isError } from './ToolOutput';
import { useGetFiles } from '~/data-provider';
import { useLocalize, useProgress } from '~/hooks';

type FileRecord = {
  file_id?: string;
  id?: string;
  filename?: string;
  name?: string;
  bytes?: number;
  type?: string;
};

type FileSearchSource = {
  fileId?: string;
  fileName?: string;
  relevance?: number;
  content?: string;
  pages?: number[];
  pageRelevance?: Record<number, number>;
  metadata?: {
    fileType?: string;
    fileBytes?: number;
  };
};

type FileSearchAttachment = TAttachment & {
  file_search?: {
    sources?: FileSearchSource[];
  };
};

type RetrievalResult = {
  fileName?: string;
  content: string;
  relevance?: number;
  fileId?: string;
  pages?: number[];
  pageRelevance?: Record<number, number>;
  fileType?: string;
  fileSize?: number;
};

const normalizeFileName = (value?: string) =>
  (value ?? '')
    .replace(/[_\s]+/g, '')
    .trim()
    .toLowerCase();

const parseNumber = (value?: string) => {
  if (!value) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const parseRetrievalOutput = (output?: string): RetrievalResult[] => {
  const trimmed = output?.trim();
  if (!trimmed) {
    return [];
  }

  const blocks = trimmed.split(/\n-{3,}\n/g);
  return blocks
    .map((block) => {
      const fileName = block.match(/^File:\s*(.+)$/im)?.[1]?.trim();
      const relevance = parseNumber(block.match(/^Relevance:\s*(.+)$/im)?.[1]?.trim());
      const contentMatch = block.match(/^Content:\s*([\s\S]*)$/im);
      const content = (contentMatch?.[1] ?? block).trim();
      return { fileName, relevance, content };
    })
    .filter((result) => result.content || result.fileName);
};

const getAttachmentSources = (attachments?: TAttachment[]): FileSearchSource[] =>
  (attachments ?? []).flatMap((attachment) => {
    const fileSearch = (attachment as FileSearchAttachment).file_search;
    return Array.isArray(fileSearch?.sources) ? fileSearch.sources : [];
  });

const findFileRecord = (files: FileRecord[], fileName?: string) => {
  const normalized = normalizeFileName(fileName);
  if (!normalized) {
    return undefined;
  }
  return files.find((file) => normalizeFileName(file.filename ?? file.name) === normalized);
};

const findSource = (sources: FileSearchSource[], fileName?: string, index?: number) => {
  const normalized = normalizeFileName(fileName);
  const exact = sources.find((source) => normalizeFileName(source.fileName) === normalized);
  return exact ?? sources[index ?? -1] ?? sources[0];
};

const withResolvedFiles = (
  results: RetrievalResult[],
  sources: FileSearchSource[],
  files: FileRecord[],
): RetrievalResult[] =>
  results.map((result, index) => {
    const source = findSource(sources, result.fileName, index);
    const file = findFileRecord(files, result.fileName ?? source?.fileName);
    const fileName = source?.fileName ?? file?.filename ?? file?.name ?? result.fileName;

    return {
      ...result,
      fileName,
      fileId: source?.fileId ?? file?.file_id ?? file?.id,
      relevance: result.relevance ?? source?.relevance,
      pages: source?.pages,
      pageRelevance: source?.pageRelevance,
      fileType: source?.metadata?.fileType ?? file?.type,
      fileSize: source?.metadata?.fileBytes ?? file?.bytes,
    };
  });

export default function RetrievalCall({
  initialProgress = 0.1,
  isSubmitting,
  output,
  attachments,
}: {
  initialProgress: number;
  isSubmitting: boolean;
  output?: string;
  attachments?: TAttachment[];
}) {
  const localize = useLocalize();
  const progress = useProgress(initialProgress);
  const { data: files = [] } = useGetFiles<FileRecord[]>();
  const [isExpanded, setIsExpanded] = useState(false);
  const [preview, setPreview] = useState<RetrievalResult | null>(null);
  const failed = progress >= 2 || (typeof output === 'string' && isError(output));

  const resolvedResults = useMemo(() => {
    if (!output || failed) {
      return [];
    }
    const parsedResults = parseRetrievalOutput(output);
    const baseResults = parsedResults.length > 0 ? parsedResults : [{ content: output }];
    return withResolvedFiles(baseResults, getAttachmentSources(attachments), files);
  }, [attachments, failed, files, output]);

  const hasInput = resolvedResults.length > 0;
  const inProgressText = localize('com_ui_searching_files');
  const finishedText = localize(failed ? 'com_ui_retrieval_failed' : 'com_ui_retrieved_files');
  const statusText = progress < 1 && !failed ? inProgressText : finishedText;

  const toggleExpanded = useCallback(() => {
    if (hasInput) {
      setIsExpanded((value) => !value);
    }
  }, [hasInput]);

  return (
    <div className="my-1 flex min-h-5 flex-col gap-1">
      <div className="flex min-h-5 items-center gap-2">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
          <ToolIcon type="file_search" isAnimating={progress < 1 && isSubmitting && !failed} />
        </span>
        <ProgressText
          progress={progress}
          onClick={toggleExpanded}
          inProgressText={inProgressText}
          finishedText={finishedText}
          hasInput={hasInput}
          popover={false}
          isExpanded={isExpanded}
          error={failed}
          density="compact"
          showStatusIcon={false}
          textClassName="truncate text-[13px] text-text-secondary"
          iconClassName="text-text-tertiary"
        />
        <span className="sr-only" aria-live="polite">
          {statusText}
        </span>
      </div>
      {isExpanded && hasInput && (
        <div className="ml-6 max-w-3xl space-y-3 rounded-lg border border-border-light bg-surface-secondary p-3">
          {resolvedResults.map((result, index) => (
            <div key={`${result.fileName ?? 'retrieval'}-${index}`} className="space-y-2">
              {result.fileName && (
                <button
                  type="button"
                  className="text-left text-sm font-medium text-text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`${localize('com_ui_preview')}: ${result.fileName}`}
                  onClick={() => setPreview(result)}
                >
                  {result.fileName}
                </button>
              )}
              {result.relevance != null && (
                <div className="text-xs text-text-secondary">
                  {localize('com_ui_relevance')}: {Math.round(result.relevance * 100)}%
                </div>
              )}
              {result.pages && result.pages.length > 0 && (
                <div className="text-xs text-text-secondary">
                  {localize('com_file_pages', { pages: result.pages.join(', ') })}
                </div>
              )}
              <OutputRenderer text={result.content} />
            </div>
          ))}
        </div>
      )}
      {preview && (
        <FilePreviewDialog
          open={true}
          onOpenChange={(open) => {
            if (!open) {
              setPreview(null);
            }
          }}
          fileId={preview.fileId}
          fileName={preview.fileName ?? localize('com_file_source')}
          relevance={preview.relevance}
          pages={preview.pages}
          pageRelevance={preview.pageRelevance}
          fileType={preview.fileType}
          fileSize={preview.fileSize}
        />
      )}
    </div>
  );
}
