import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleDotDashed,
  CircleX,
  Download,
} from 'lucide-react';
import { ContentTypes, dataService } from 'librechat-data-provider';
import type { Agents, TMessageContentParts } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type JsonObject = { [key: string]: JsonValue };

type DeepResearchStatus =
  | 'queued'
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'expired';

type DeepResearchStageId =
  | 'prepare'
  | 'source_gathering'
  | 'evidence_synthesis'
  | 'final_report'
  | 'brief'
  | 'plan'
  | 'search'
  | 'file_kb_assessment';

type DeepResearchStep = {
  id: string;
  label?: string;
  status?: string;
  detail?: string;
  output?: JsonValue;
};

export type DeepResearchMetadata = {
  researchKind?: string;
  sourceAnalysis?: boolean;
  steps?: DeepResearchStep[];
  sources?: JsonValue;
};

export type DeepResearchToolCallPart = TMessageContentParts & {
  type: typeof ContentTypes.TOOL_CALL;
  tool_call: Agents.ToolCall;
};

type DeepResearchStage = {
  id: string;
  label: string;
  status: DeepResearchStatus;
  detail?: string;
  output?: JsonObject;
};

const stageOrder: DeepResearchStageId[] = [
  'prepare',
  'source_gathering',
  'evidence_synthesis',
  'final_report',
];

const exportFormats = [
  { format: 'md', extension: 'md', labelKey: 'com_ui_deep_research_export_markdown' },
  { format: 'docx', extension: 'docx', labelKey: 'com_ui_deep_research_export_word' },
  { format: 'pdf', extension: 'pdf', labelKey: 'com_ui_deep_research_export_pdf' },
] as const;

const labelKeyByStage = {
  prepare: 'com_ui_deep_research_stage_prepare',
  source_gathering: 'com_ui_deep_research_stage_source_gathering',
  evidence_synthesis: 'com_ui_deep_research_stage_evidence_synthesis',
  final_report: 'com_ui_deep_research_stage_final_report',
  brief: 'com_ui_deep_research_stage_brief',
  plan: 'com_ui_deep_research_stage_plan',
  search: 'com_ui_deep_research_stage_search',
  file_kb_assessment: 'com_ui_deep_research_stage_file_kb_assessment',
} as const satisfies Record<DeepResearchStageId, string>;

const sourceAnalysisLabelKeyByStage = {
  prepare: 'com_ui_source_analysis_stage_prepare',
  source_gathering: 'com_ui_source_analysis_stage_source_gathering',
  evidence_synthesis: 'com_ui_source_analysis_stage_evidence_synthesis',
  final_report: 'com_ui_source_analysis_stage_final_report',
} as const satisfies Partial<Record<DeepResearchStageId, string>>;

const SOURCE_ANALYSIS_KIND = 'protected_b_sources';
const SOURCE_ANALYSIS_TEXT_PATTERN =
  /\b(source analysis|protected b source analysis|selected protected b|web search disabled|public web search and external urls were not used)\b/i;

type ResearchExportFormat = (typeof exportFormats)[number]['format'];

const getTourResearchKind = (
  tourResultKind: 'deep-research' | 'source-analysis' | undefined,
): string | undefined => {
  if (tourResultKind === 'source-analysis') {
    return SOURCE_ANALYSIS_KIND;
  }
  if (tourResultKind === 'deep-research') {
    return 'unclassified_web';
  }
  return undefined;
};

const isJsonObject = (value: JsonValue | undefined): value is JsonObject =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const parseJsonObject = (value: string | object | undefined): JsonObject | undefined => {
  if (!value) {
    return undefined;
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as JsonObject;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  try {
    const parsed = JSON.parse(value) as JsonValue;
    return isJsonObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
};

const normalizeStatus = (
  status: string | undefined,
  progress: number | undefined,
  isSubmitting: boolean,
): DeepResearchStatus => {
  if (status === 'completed') {
    return 'completed';
  }
  if (status === 'failed' || status === 'error') {
    return 'failed';
  }
  if (status === 'cancelled' || status === 'canceled') {
    return 'cancelled';
  }
  if (status === 'expired') {
    return 'expired';
  }
  if (status === 'queued') {
    return 'queued';
  }
  if (status === 'in_progress' || status === 'running') {
    return 'running';
  }
  if (progress != null && progress >= 1) {
    return 'completed';
  }
  return isSubmitting ? 'running' : 'pending';
};

const getStageLabel = (
  id: string,
  fallbackLabel: string | undefined,
  localize: ReturnType<typeof useLocalize>,
  isSourceAnalysis = false,
) => {
  const stageId = id as DeepResearchStageId;
  const labelKey = isSourceAnalysis
    ? sourceAnalysisLabelKeyByStage[stageId] || labelKeyByStage[stageId]
    : labelKeyByStage[stageId];
  if (labelKey) {
    return localize(labelKey);
  }
  return fallbackLabel || id.replaceAll('_', ' ');
};

const getString = (value: JsonValue | undefined) =>
  typeof value === 'string' && value.trim().length > 0 ? value : undefined;

const isSourceAnalysisOutput = (output: JsonObject | undefined) =>
  output?.sourceAnalysis === true ||
  getString(output?.researchKind) === SOURCE_ANALYSIS_KIND ||
  getString(output?.research_kind) === SOURCE_ANALYSIS_KIND;

const hasSourceAnalysisText = (...values: Array<string | undefined>) =>
  values.some((value) => typeof value === 'string' && SOURCE_ANALYSIS_TEXT_PATTERN.test(value));

const isSourceAnalysisStage = (stage: Pick<DeepResearchStage, 'output' | 'label' | 'detail'>) =>
  isSourceAnalysisOutput(stage.output) || hasSourceAnalysisText(stage.label, stage.detail);

const hasProtectedBSelectedSources = (sources: JsonValue | undefined) =>
  Array.isArray(sources) &&
  sources.some((source) => {
    if (!isJsonObject(source)) {
      return false;
    }
    const metadata = isJsonObject(source.metadata) ? source.metadata : undefined;
    return (
      (source.type === 'file' || source.type === 'knowledge_base') &&
      metadata?.protectedBSource === true
    );
  });

const isSourceAnalysisMetadata = (metadata: DeepResearchMetadata | undefined) =>
  metadata?.sourceAnalysis === true ||
  metadata?.researchKind === SOURCE_ANALYSIS_KIND ||
  hasProtectedBSelectedSources(metadata?.sources);

const getNumber = (value: JsonValue | undefined) => (typeof value === 'number' ? value : undefined);

const getArrayLength = (value: JsonValue | undefined) => (Array.isArray(value) ? value.length : 0);

const getCount = (value: JsonValue | undefined) => {
  const number = getNumber(value);
  if (number != null) {
    return number;
  }
  return getArrayLength(value);
};

const formatElapsedTime = (milliseconds: number, localize: ReturnType<typeof useLocalize>) => {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes > 0) {
    return localize('com_ui_deep_research_plan_elapsed_minutes_seconds_var', {
      0: minutes,
      1: seconds,
    });
  }

  return localize('com_ui_deep_research_plan_elapsed_seconds_var', { 0: seconds });
};

const getElapsedMs = (stage: DeepResearchStage) => {
  const elapsedMs = getNumber(stage.output?.elapsedMs) ?? getNumber(stage.output?.elapsed_ms);
  if (elapsedMs != null) {
    return elapsedMs;
  }

  const match = stage.detail?.match(/(\d+)ms/);
  if (!match) {
    return undefined;
  }

  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const getProviderLabel = (
  provider: string | undefined,
  localize: ReturnType<typeof useLocalize>,
) => {
  if (provider === 'nova_searxng') {
    return localize('com_ui_deep_research_provider_nova_searxng');
  }
  if (provider === 'azure_deep_research') {
    return localize('com_ui_deep_research_provider_azure_deep_research');
  }
  if (provider === 'azure_web_search') {
    return localize('com_ui_deep_research_provider_azure_web_search');
  }
  return provider;
};

const getReportDepthLabel = (
  reportDepth: string | undefined,
  localize: ReturnType<typeof useLocalize>,
) => {
  if (reportDepth === 'brief') {
    return localize('com_ui_deep_research_plan_depth_brief');
  }
  if (reportDepth === 'standard') {
    return localize('com_ui_deep_research_plan_depth_standard');
  }
  return localize('com_ui_deep_research_plan_depth_deep');
};

const normalizeMillisecondsInDetail = (detail: string, localize: ReturnType<typeof useLocalize>) =>
  detail.replace(/(\d+)ms/g, (_match, value: string) => {
    const elapsed = Number(value);
    return Number.isFinite(elapsed) ? formatElapsedTime(elapsed, localize) : _match;
  });

const getHeaderValue = (
  headers: Record<string, string | string[] | number | boolean | null | undefined>,
  name: string,
) => {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value == null ? undefined : String(value);
};

const getExportFilename = (
  disposition: string | undefined,
  fallbackExtension: string,
  fallbackName = 'deep-research-report',
) => {
  const encodedMatch = disposition?.match(/filename\*=UTF-8''([^;]+)/i);
  if (encodedMatch?.[1]) {
    try {
      return decodeURIComponent(encodedMatch[1].replace(/^"|"$/g, ''));
    } catch {
      return encodedMatch[1].replace(/^"|"$/g, '');
    }
  }

  const quotedMatch = disposition?.match(/filename="?([^";]+)"?/i);
  if (quotedMatch?.[1]) {
    return quotedMatch[1];
  }

  return `${fallbackName}.${fallbackExtension}`;
};

const triggerDownload = (blob: Blob, filename: string) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

const getCompletedDetailRows = (
  stage: DeepResearchStage,
  output: JsonObject,
  localize: ReturnType<typeof useLocalize>,
  isSourceAnalysis = false,
) => {
  if (isSourceAnalysis || isSourceAnalysisOutput(output)) {
    if (stage.id === 'prepare') {
      const query = getString(output.originalQuery) || getString(output.query);
      const selected = getCount(
        output.selectedFileKbSources ??
          output.selectedFileOrKbSources ??
          output.selectedSources ??
          output.sources,
      );
      const contentResolved = getCount(
        output.selectedFileKbContentSources ?? output.contentResolvedSources,
      );
      const rows: string[] = [];

      if (query) {
        rows.push(localize('com_ui_deep_research_plan_question_var', { 0: query }));
      }
      if (selected > 0) {
        rows.push(
          localize('com_ui_source_analysis_plan_prepare_summary_var', {
            0: selected,
            1: contentResolved,
          }),
        );
      } else if (stage.detail) {
        rows.push(normalizeMillisecondsInDetail(stage.detail, localize));
      }

      return rows;
    }

    if (stage.id === 'source_gathering') {
      return [localize('com_ui_source_analysis_plan_source_gathering')];
    }

    if (stage.id === 'evidence_synthesis') {
      const evidenceCount = getNumber(output.evidenceCount) ?? getNumber(output.evidenceItems);
      const sourceCount = getNumber(output.sourceCount) ?? getNumber(output.sources);

      if (evidenceCount != null && sourceCount != null) {
        return [
          localize('com_ui_source_analysis_plan_evidence_summary_var', {
            0: evidenceCount,
            1: sourceCount,
          }),
        ];
      }
    }

    if (stage.id === 'final_report') {
      const elapsedMs = getElapsedMs(stage);
      return elapsedMs != null
        ? [
            localize('com_ui_deep_research_plan_elapsed_var', {
              0: formatElapsedTime(elapsedMs, localize),
            }),
          ]
        : [];
    }

    return stage.detail ? [normalizeMillisecondsInDetail(stage.detail, localize)] : [];
  }

  if (stage.id === 'prepare') {
    const query = getString(output.originalQuery) || getString(output.query);
    const clarification = isJsonObject(output.clarification) ? output.clarification : undefined;
    const clarificationCount = getArrayLength(clarification?.answers);
    const provider = getProviderLabel(
      getString(output.provider) || getString(output.searchProvider),
      localize,
    );
    const reportDepth = getString(output.reportDepth);
    const includeWeb = typeof output.includeWeb === 'boolean' ? output.includeWeb : undefined;
    const selected = getCount(output.selectedFileKbSources ?? output.selectedFileOrKbSources);
    const contentResolved = getCount(
      output.selectedFileKbContentSources ?? output.contentResolvedSources,
    );
    const rows: string[] = [];

    if (query) {
      rows.push(localize('com_ui_deep_research_plan_question_var', { 0: query }));
    }
    if (clarificationCount > 0) {
      rows.push(
        localize('com_ui_deep_research_plan_clarification_var', {
          0: clarificationCount,
        }),
      );
    }
    if (provider && reportDepth && includeWeb != null) {
      rows.push(
        localize('com_ui_deep_research_plan_summary_var', {
          0: getReportDepthLabel(reportDepth, localize),
          1: includeWeb
            ? localize('com_ui_deep_research_plan_web_enabled')
            : localize('com_ui_deep_research_plan_web_disabled'),
          2: provider,
        }),
      );
    }
    if (selected === 0) {
      rows.push(localize('com_ui_deep_research_plan_no_selected_file_kb'));
    } else if (selected > 0) {
      rows.push(
        localize('com_ui_deep_research_plan_file_kb_summary_var', {
          0: selected,
          1: contentResolved,
        }),
      );
    }

    if (rows.length > 0) {
      return rows;
    }
    return stage.detail ? [stage.detail] : [];
  }

  if (stage.id === 'brief') {
    const query = getString(output.query);
    if (query) {
      return [localize('com_ui_deep_research_plan_question_var', { 0: query })];
    }
    return stage.detail ? [stage.detail] : [];
  }

  if (stage.id === 'plan') {
    const provider = getProviderLabel(
      getString(output.provider) || getString(output.searchProvider),
      localize,
    );
    const reportDepth = getString(output.reportDepth);
    const includeWeb = typeof output.includeWeb === 'boolean' ? output.includeWeb : undefined;

    if (provider && reportDepth && includeWeb != null) {
      return [
        localize('com_ui_deep_research_plan_summary_var', {
          0: getReportDepthLabel(reportDepth, localize),
          1: includeWeb
            ? localize('com_ui_deep_research_plan_web_enabled')
            : localize('com_ui_deep_research_plan_web_disabled'),
          2: provider,
        }),
      ];
    }
  }

  if (stage.id === 'search' || stage.id === 'source_gathering') {
    const provider = getProviderLabel(
      getString(output.provider) || getString(output.searchProvider),
      localize,
    );
    const kept = getNumber(output.resultCount) ?? getNumber(output.results);
    const candidates = getNumber(output.candidateResultCount) ?? getNumber(output.candidateResults);
    const excerpts = getNumber(output.excerptCount) ?? getNumber(output.excerpts);

    if (provider && kept != null && candidates != null && excerpts != null) {
      return [
        localize('com_ui_deep_research_plan_search_summary_var', {
          0: provider,
          1: kept,
          2: candidates,
          3: excerpts,
        }),
      ];
    }
  }

  if (stage.id === 'file_kb_assessment') {
    const selected = getCount(output.selectedFileKbSources ?? output.selectedFileOrKbSources);
    const contentResolved = getCount(
      output.selectedFileKbContentSources ?? output.contentResolvedSources,
    );

    if (selected === 0) {
      return [localize('com_ui_deep_research_plan_no_selected_file_kb')];
    }
    if (selected > 0) {
      return [
        localize('com_ui_deep_research_plan_file_kb_summary_var', {
          0: selected,
          1: contentResolved,
        }),
      ];
    }
  }

  if (stage.id === 'evidence_synthesis') {
    const evidenceCount = getNumber(output.evidenceCount) ?? getNumber(output.evidenceItems);
    const sourceCount = getNumber(output.sourceCount) ?? getNumber(output.sources);

    if (evidenceCount != null && sourceCount != null) {
      return [
        localize('com_ui_deep_research_plan_evidence_summary_var', {
          0: evidenceCount,
          1: sourceCount,
        }),
      ];
    }
  }

  if (stage.id === 'final_report') {
    const elapsedMs = getElapsedMs(stage);
    return elapsedMs != null
      ? [
          localize('com_ui_deep_research_plan_elapsed_var', {
            0: formatElapsedTime(elapsedMs, localize),
          }),
        ]
      : [];
  }

  return stage.detail ? [normalizeMillisecondsInDetail(stage.detail, localize)] : [];
};

const getDetailRows = (
  stage: DeepResearchStage,
  localize: ReturnType<typeof useLocalize>,
  isSourceAnalysis = false,
) => {
  const output = stage.output;
  if (!output) {
    return stage.detail ? [normalizeMillisecondsInDetail(stage.detail, localize)] : [];
  }

  if (stage.status === 'completed') {
    const completedRows = getCompletedDetailRows(stage, output, localize, isSourceAnalysis);
    if (completedRows.length > 0) {
      return completedRows;
    }
  }

  const rows: string[] = [];
  const provider = getProviderLabel(
    getString(output.provider) || getString(output.searchProvider),
    localize,
  );
  const researchMode = getString(output.researchMode);
  const reportDepth = getString(output.reportDepth);
  const sourceProfile = getString(output.sourceProfile);
  const evidenceItems = getNumber(output.evidenceItems);
  const sourceCount = getNumber(output.sourceCount) ?? getNumber(output.sources);
  const results = getNumber(output.results);
  const excerpts = getNumber(output.excerpts);
  const selectedSources = getNumber(output.selectedSources);
  const plannedQueries = getArrayLength(output.plannedSearchQueries || output.plannedQueries);
  const executedQueries = getArrayLength(output.executedQueries);
  const selectedFileOrKbSources = getCount(output.selectedFileOrKbSources);
  const contentResolvedSources = getCount(output.contentResolvedSources);
  const elapsedMs = getElapsedMs(stage);

  if (stage.id !== 'final_report' && stage.detail) {
    rows.push(stage.detail);
  }
  if (provider) {
    rows.push(localize('com_ui_deep_research_plan_provider_var', { 0: provider }));
  }
  if (researchMode) {
    rows.push(localize('com_ui_deep_research_plan_mode_var', { 0: researchMode }));
  }
  if (reportDepth) {
    rows.push(localize('com_ui_deep_research_plan_depth_var', { 0: reportDepth }));
  }
  if (sourceProfile) {
    rows.push(localize('com_ui_deep_research_plan_source_profile_var', { 0: sourceProfile }));
  }
  if (plannedQueries > 0) {
    rows.push(localize('com_ui_deep_research_plan_planned_queries_var', { 0: plannedQueries }));
  }
  if (executedQueries > 0) {
    rows.push(localize('com_ui_deep_research_plan_executed_queries_var', { 0: executedQueries }));
  }
  if (results != null) {
    rows.push(localize('com_ui_deep_research_plan_results_var', { 0: results }));
  }
  if (excerpts != null) {
    rows.push(localize('com_ui_deep_research_plan_excerpts_var', { 0: excerpts }));
  }
  if (selectedSources != null) {
    rows.push(localize('com_ui_deep_research_plan_selected_sources_var', { 0: selectedSources }));
  }
  if (selectedFileOrKbSources > 0) {
    rows.push(
      localize('com_ui_deep_research_plan_selected_file_kb_var', {
        0: selectedFileOrKbSources,
      }),
    );
  }
  if (contentResolvedSources > 0) {
    rows.push(
      localize('com_ui_deep_research_plan_content_sources_var', {
        0: contentResolvedSources,
      }),
    );
  }
  if (evidenceItems != null) {
    rows.push(localize('com_ui_deep_research_plan_evidence_var', { 0: evidenceItems }));
  }
  if (sourceCount != null) {
    rows.push(localize('com_ui_deep_research_plan_sources_var', { 0: sourceCount }));
  }
  if (elapsedMs != null) {
    rows.push(
      localize('com_ui_deep_research_plan_elapsed_var', {
        0: formatElapsedTime(elapsedMs, localize),
      }),
    );
  } else if (stage.detail) {
    rows.push(normalizeMillisecondsInDetail(stage.detail, localize));
  }

  return rows;
};

const getStatusClasses = (status: DeepResearchStatus) => {
  if (status === 'completed') {
    return 'border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300';
  }
  if (status === 'running') {
    return 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300';
  }
  if (status === 'failed') {
    return 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300';
  }
  if (status === 'cancelled') {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  if (status === 'expired') {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  return 'border-border-light bg-surface-primary text-text-tertiary';
};

const runningHelperKeyByStage = {
  source_gathering: 'com_ui_deep_research_plan_source_gathering_working',
  evidence_synthesis: 'com_ui_deep_research_plan_evidence_working',
  final_report: 'com_ui_deep_research_plan_report_working',
} as const;

const sourceAnalysisRunningHelperKeyByStage = {
  source_gathering: 'com_ui_source_analysis_plan_source_gathering_working',
  evidence_synthesis: 'com_ui_source_analysis_plan_evidence_working',
  final_report: 'com_ui_source_analysis_plan_report_working',
} as const;

const getRunningHelperKey = (id: string, isSourceAnalysis = false) => {
  if (isSourceAnalysis && id in sourceAnalysisRunningHelperKeyByStage) {
    return sourceAnalysisRunningHelperKeyByStage[
      id as keyof typeof sourceAnalysisRunningHelperKeyByStage
    ];
  }
  if (id === 'source_gathering') {
    return runningHelperKeyByStage.source_gathering;
  }
  if (id === 'evidence_synthesis') {
    return runningHelperKeyByStage.evidence_synthesis;
  }
  if (id === 'final_report') {
    return runningHelperKeyByStage.final_report;
  }
  return 'com_ui_deep_research_plan_stage_working';
};

const StatusIcon = ({
  status,
  prefersReducedMotion,
}: {
  status: DeepResearchStatus;
  prefersReducedMotion: boolean;
}) => {
  const className = 'size-4 shrink-0';
  if (status === 'completed') {
    return <CheckCircle2 className={cn(className, 'text-green-600 dark:text-green-300')} />;
  }
  if (status === 'running') {
    return (
      <motion.span
        animate={prefersReducedMotion ? undefined : { rotate: 360 }}
        transition={
          prefersReducedMotion ? undefined : { duration: 1.4, ease: 'linear', repeat: Infinity }
        }
      >
        <CircleDotDashed className={cn(className, 'text-blue-600 dark:text-blue-300')} />
      </motion.span>
    );
  }
  if (status === 'failed') {
    return <CircleX className={cn(className, 'text-red-600 dark:text-red-300')} />;
  }
  if (status === 'cancelled') {
    return <CircleAlert className={cn(className, 'text-amber-600 dark:text-amber-300')} />;
  }
  if (status === 'expired') {
    return <CircleAlert className={cn(className, 'text-amber-600 dark:text-amber-300')} />;
  }
  return <Circle className={cn(className, 'text-text-tertiary')} />;
};

const getStatusLabelKey = (status: DeepResearchStatus) => {
  if (status === 'completed') {
    return 'com_ui_deep_research_plan_status_completed';
  }
  if (status === 'running') {
    return 'com_ui_deep_research_plan_status_running';
  }
  if (status === 'failed') {
    return 'com_ui_deep_research_plan_status_failed';
  }
  if (status === 'cancelled') {
    return 'com_ui_deep_research_plan_status_cancelled';
  }
  if (status === 'expired') {
    return 'com_ui_deep_research_plan_status_expired';
  }
  if (status === 'queued') {
    return 'com_ui_deep_research_plan_status_queued';
  }
  return 'com_ui_deep_research_plan_status_pending';
};

const getProgressText = ({
  activeStage,
  completedCount,
  completedElapsedMs,
  localize,
  stagesLength,
}: {
  activeStage?: DeepResearchStage;
  completedCount: number;
  completedElapsedMs?: number;
  localize: ReturnType<typeof useLocalize>;
  stagesLength: number;
}) => {
  if (activeStage) {
    return localize('com_ui_deep_research_plan_progress_active_var', {
      0: completedCount,
      1: stagesLength,
      2: activeStage.label,
    });
  }
  if (completedElapsedMs != null) {
    return localize('com_ui_deep_research_plan_completed_elapsed_var', {
      0: formatElapsedTime(completedElapsedMs, localize),
    });
  }
  return localize('com_ui_deep_research_plan_progress_var', {
    0: completedCount,
    1: stagesLength,
  });
};

const normalizeMetadataStages = (
  metadata: DeepResearchMetadata | undefined,
  localize: ReturnType<typeof useLocalize>,
) => {
  if (!Array.isArray(metadata?.steps) || metadata.steps.length === 0) {
    return [];
  }

  return metadata.steps.map((step) => ({
    id: step.id,
    label: getStageLabel(step.id, step.label, localize),
    status: normalizeStatus(step.status, undefined, false),
    detail: step.detail,
    output: isJsonObject(step.output) ? step.output : undefined,
  }));
};

const normalizeToolCallStages = (
  parts: DeepResearchToolCallPart[],
  isSubmitting: boolean,
  localize: ReturnType<typeof useLocalize>,
) => {
  const stageById = new Map<string, DeepResearchStage>();

  for (const part of parts) {
    const toolCall = part.tool_call;
    const id = toolCall.name.replace(/^deep_research_/, '');
    const args = parseJsonObject(typeof toolCall.args === 'string' ? toolCall.args : undefined);
    const output = parseJsonObject(toolCall.output ?? undefined);
    const outputStatus = getString(output?.status);

    stageById.set(id, {
      id,
      label: getStageLabel(id, getString(args?.label), localize),
      status: normalizeStatus(outputStatus, toolCall.progress, isSubmitting),
      detail: getString(output?.detail),
      output,
    });
  }

  const ordered = stageOrder.map((id) => {
    const stage = stageById.get(id);
    if (stage) {
      return stage;
    }

    return {
      id,
      label: getStageLabel(id, undefined, localize),
      status: 'pending' as const,
    };
  });
  const customStages = [...stageById.values()].filter(
    (stage) => !stageOrder.includes(stage.id as DeepResearchStageId),
  );

  return [...ordered, ...customStages];
};

export default function DeepResearchPlan({
  parts,
  metadata,
  conversationId,
  runId,
  isSubmitting,
  defaultExpanded,
  tourResultKind,
}: {
  parts: DeepResearchToolCallPart[];
  metadata?: DeepResearchMetadata;
  conversationId?: string | null;
  runId?: string | null;
  isSubmitting: boolean;
  defaultExpanded: boolean;
  tourResultKind?: 'deep-research' | 'source-analysis';
}) {
  const localize = useLocalize();
  const prefersReducedMotion = useReducedMotion();
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [showLongRunningHint, setShowLongRunningHint] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ResearchExportFormat | null>(null);
  const [exportError, setExportError] = useState(false);
  const rawStages = useMemo(() => {
    const metadataStages = normalizeMetadataStages(metadata, localize);
    return metadataStages.length > 0
      ? metadataStages
      : normalizeToolCallStages(parts, isSubmitting, localize);
  }, [isSubmitting, localize, metadata, parts]);
  const isSourceAnalysisPlan = useMemo(
    () => isSourceAnalysisMetadata(metadata) || rawStages.some(isSourceAnalysisStage),
    [metadata, rawStages],
  );
  const stages = useMemo(
    () =>
      rawStages.map((stage) => ({
        ...stage,
        label: getStageLabel(stage.id, stage.label, localize, isSourceAnalysisPlan),
      })),
    [isSourceAnalysisPlan, localize, rawStages],
  );
  const completedCount = stages.filter((stage) => stage.status === 'completed').length;
  const activeStage = stages.find((stage) => stage.status === 'running');
  const exportRunId = runId || conversationId;
  const canExport = Boolean(exportRunId) && stages.length > 0 && completedCount === stages.length;
  const activeStageId = activeStage?.id;
  const completedElapsedMs =
    stages.length > 0 && !activeStage && completedCount === stages.length
      ? getElapsedMs(
          stages.find((stage) => stage.id === 'final_report') ?? stages[stages.length - 1],
        )
      : undefined;
  const progressText = getProgressText({
    activeStage,
    completedCount,
    completedElapsedMs,
    localize,
    stagesLength: stages.length,
  });
  const handleExport = useCallback(
    async (format: ResearchExportFormat, extension: string) => {
      if (!exportRunId || exportingFormat != null) {
        return;
      }

      setExportError(false);
      setExportingFormat(format);
      try {
        const response = await dataService.getResearchRunExport(exportRunId, format);
        const headers = response.headers as Record<
          string,
          string | string[] | number | boolean | null | undefined
        >;
        const contentType = getHeaderValue(headers, 'content-type') ?? 'application/octet-stream';
        const disposition = getHeaderValue(headers, 'content-disposition');
        const blob =
          response.data instanceof Blob
            ? response.data
            : new Blob([response.data], { type: contentType });

        triggerDownload(blob, getExportFilename(disposition, extension));
      } catch {
        setExportError(true);
      } finally {
        setExportingFormat(null);
      }
    },
    [exportRunId, exportingFormat],
  );

  useEffect(() => {
    setShowLongRunningHint(false);
    if (!activeStageId) {
      return undefined;
    }

    const timeout = window.setTimeout(() => {
      setShowLongRunningHint(true);
    }, 10000);

    return () => window.clearTimeout(timeout);
  }, [activeStageId]);

  if (stages.length === 0) {
    return null;
  }

  return (
    <section
      data-tour-anchor={tourResultKind ? `${tourResultKind}-result` : undefined}
      data-research-kind={getTourResearchKind(tourResultKind)}
      className="my-2 rounded-lg border border-border-light bg-surface-secondary shadow-sm"
    >
      <button
        type="button"
        data-tour-anchor="research-plan-toggle"
        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((expanded) => !expanded)}
      >
        <span className="flex min-w-0 items-center gap-2">
          {isExpanded ? (
            <ChevronDown className="size-4 shrink-0 text-text-tertiary" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-4 shrink-0 text-text-tertiary" aria-hidden="true" />
          )}
          <span className="truncate text-sm font-medium text-text-primary">
            {localize(
              isSourceAnalysisPlan
                ? 'com_ui_source_analysis_plan_title'
                : 'com_ui_deep_research_plan_title',
            )}
          </span>
        </span>
        <span className="shrink-0 rounded-full border border-border-light bg-surface-primary px-2 py-0.5 text-xs text-text-secondary">
          {progressText}
        </span>
      </button>
      {canExport && (
        <div
          data-tour-anchor="research-exports"
          className="flex flex-wrap items-center gap-1 border-t border-border-light px-3 py-2 text-xs text-text-secondary"
        >
          <span className="mr-1 font-medium">{localize('com_ui_deep_research_export_label')}</span>
          {exportFormats.map((format) => {
            const label = localize(format.labelKey);
            const isExporting = exportingFormat === format.format;
            return (
              <button
                key={format.format}
                type="button"
                disabled={exportingFormat != null}
                aria-busy={isExporting}
                onClick={() => void handleExport(format.format, format.extension)}
                className="inline-flex items-center gap-1 rounded border border-border-light bg-surface-primary px-2 py-1 text-xs text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary disabled:cursor-not-allowed disabled:opacity-60"
                aria-label={localize(
                  isSourceAnalysisPlan
                    ? 'com_ui_source_analysis_export_aria_var'
                    : 'com_ui_deep_research_export_aria_var',
                  { 0: label },
                )}
              >
                <Download className="size-3" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
          {exportError && (
            <span className="ml-2 text-red-600 dark:text-red-300" role="status">
              {localize('com_ui_deep_research_export_failed')}
            </span>
          )}
        </div>
      )}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
            className="overflow-hidden"
          >
            <ol
              data-tour-anchor="research-stages"
              className="border-t border-border-light px-3 py-2"
            >
              {stages.map((stage, index) => {
                const detailRows = getDetailRows(stage, localize, isSourceAnalysisPlan);
                const isLast = index === stages.length - 1;
                const isRunning = stage.status === 'running';

                return (
                  <li
                    key={stage.id}
                    className={cn(
                      'relative flex gap-2 rounded-md pb-2 last:pb-0',
                      isRunning && 'border border-blue-500/20 bg-blue-500/5 px-2 py-1.5',
                      isRunning && !prefersReducedMotion && 'overflow-hidden',
                    )}
                  >
                    {isRunning && !prefersReducedMotion && (
                      <motion.span
                        className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-blue-500/10 to-transparent"
                        animate={{ x: ['0%', '300%'] }}
                        transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                        aria-hidden="true"
                      />
                    )}
                    {isRunning && !prefersReducedMotion && (
                      <motion.span
                        className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-blue-500/70"
                        animate={{ opacity: [0.35, 1, 0.35] }}
                        transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                        aria-hidden="true"
                      />
                    )}
                    {!isLast && (
                      <span
                        className={cn(
                          'absolute top-5 h-[calc(100%-1rem)] border-l border-dashed border-border-light',
                          isRunning ? 'left-[15px]' : 'left-[7px]',
                        )}
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 mt-0.5 flex size-4 items-center justify-center bg-surface-secondary">
                      <StatusIcon
                        status={stage.status}
                        prefersReducedMotion={prefersReducedMotion ?? false}
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="min-w-0 truncate text-sm text-text-primary">
                          {stage.label}
                        </span>
                        <span
                          className={cn(
                            'rounded-full border px-1.5 py-0.5 text-[11px] font-medium leading-none',
                            getStatusClasses(stage.status),
                          )}
                        >
                          {localize(getStatusLabelKey(stage.status))}
                        </span>
                      </div>
                      {detailRows.length > 0 && (
                        <ul className="mt-1 space-y-0.5 text-xs text-text-secondary">
                          {detailRows.slice(0, 4).map((row) => (
                            <li key={row} className="break-words">
                              {row}
                            </li>
                          ))}
                        </ul>
                      )}
                      {isRunning && (
                        <div className="mt-1.5 space-y-1 text-xs text-blue-700 dark:text-blue-300">
                          <div className="flex items-center gap-1.5">
                            {!prefersReducedMotion && (
                              <span className="flex gap-0.5" aria-hidden="true">
                                {[0, 1, 2].map((dot) => (
                                  <motion.span
                                    key={dot}
                                    className="size-1 rounded-full bg-blue-500"
                                    animate={{ opacity: [0.35, 1, 0.35], y: [0, -1, 0] }}
                                    transition={{
                                      duration: 1,
                                      repeat: Infinity,
                                      delay: dot * 0.18,
                                      ease: 'easeInOut',
                                    }}
                                  />
                                ))}
                              </span>
                            )}
                            <span>
                              {localize(getRunningHelperKey(stage.id, isSourceAnalysisPlan))}
                            </span>
                          </div>
                          {showLongRunningHint && (
                            <div className="text-text-secondary">
                              {localize('com_ui_deep_research_plan_long_running_hint')}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
