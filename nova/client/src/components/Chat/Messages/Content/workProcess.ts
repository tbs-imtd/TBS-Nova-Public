import {
  Constants,
  PublishArtifactToolResultStatus,
  Tools,
  parsePublishArtifactToolResult,
} from 'librechat-data-provider';
import type { TPublishArtifactToolResultStatus } from 'librechat-data-provider';

export const WORK_PROCESS_DETAIL_CAP = 8;

export type WorkProcessStatus = 'cancelled' | 'completed' | 'failed' | 'running';

export type WorkProcessFamily = 'skill' | 'code' | 'publish' | 'other';

export type WorkProcessPhase =
  | 'guidance'
  | 'sources'
  | 'gathering'
  | 'creating'
  | 'publishing'
  | 'other';

export type WorkArtifactKind =
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'pdf'
  | 'webpage'
  | 'data'
  | 'text'
  | 'image'
  | 'archive'
  | 'file'
  | 'files';

type SpecificWorkArtifactKind = Exclude<WorkArtifactKind, 'file' | 'files'>;

type ToolCallArgs = string | object | undefined;

const LEGACY_PUBLISH_SUCCESS_PREFIX = 'Published deliverables:';

const ARTIFACT_EXTENSION_PATTERN = /\.([a-z0-9]{1,8})(?=[\s"'`),;:\]}]|$)/gi;

const ARTIFACT_EXTENSION_KIND: Record<string, SpecificWorkArtifactKind> = {
  doc: 'document',
  docx: 'document',
  odt: 'document',
  rtf: 'document',
  xls: 'spreadsheet',
  xlsx: 'spreadsheet',
  ods: 'spreadsheet',
  ppt: 'presentation',
  pptx: 'presentation',
  odp: 'presentation',
  pdf: 'pdf',
  htm: 'webpage',
  html: 'webpage',
  csv: 'data',
  json: 'data',
  jsonl: 'data',
  parquet: 'data',
  xml: 'data',
  md: 'text',
  txt: 'text',
  gif: 'image',
  jpeg: 'image',
  jpg: 'image',
  png: 'image',
  svg: 'image',
  webp: 'image',
  '7z': 'archive',
  gz: 'archive',
  tar: 'archive',
  zip: 'archive',
};

const ARTIFACT_SKILL_KIND: ReadonlyArray<{
  pattern: RegExp;
  kind: SpecificWorkArtifactKind;
}> = [
  { pattern: /(?:^|[^a-z0-9])docx?(?:[^a-z0-9]|$)|\bword\b/i, kind: 'document' },
  {
    pattern: /(?:^|[^a-z0-9])xlsx?(?:[^a-z0-9]|$)|\bexcel\b|\bspreadsheet\b/i,
    kind: 'spreadsheet',
  },
  {
    pattern: /(?:^|[^a-z0-9])pptx?(?:[^a-z0-9]|$)|\bpowerpoint\b|\bslides?\b/i,
    kind: 'presentation',
  },
  { pattern: /(?:^|[^a-z0-9])pdf(?:[^a-z0-9]|$)/i, kind: 'pdf' },
  { pattern: /(?:^|[^a-z0-9])html?(?:[^a-z0-9]|$)|\bwebpage\b|\bweb-page\b/i, kind: 'webpage' },
];

const ARTIFACT_LABEL_KEY: Record<WorkArtifactKind, string> = {
  document: 'com_ui_work_process_artifact_document',
  spreadsheet: 'com_ui_work_process_artifact_spreadsheet',
  presentation: 'com_ui_work_process_artifact_presentation',
  pdf: 'com_ui_work_process_artifact_pdf',
  webpage: 'com_ui_work_process_artifact_webpage',
  data: 'com_ui_work_process_artifact_data',
  text: 'com_ui_work_process_artifact_text',
  image: 'com_ui_work_process_artifact_image',
  archive: 'com_ui_work_process_artifact_archive',
  file: 'com_ui_work_process_artifact_file',
  files: 'com_ui_work_process_artifact_files',
};

export function getPublishArtifactOutcome(output: string): TPublishArtifactToolResultStatus | null {
  if (output.length === 0) {
    return null;
  }

  const result = parsePublishArtifactToolResult(output);
  if (result) {
    return result.status;
  }

  if (!output.startsWith(LEGACY_PUBLISH_SUCCESS_PREFIX)) {
    return PublishArtifactToolResultStatus.failure;
  }

  const hasUnpublishedPaths =
    output.includes('not found among generated conversation files:') ||
    output.includes('incomplete and cannot be published:') ||
    output.includes('temporary scratch files cannot be published:');
  return hasUnpublishedPaths
    ? PublishArtifactToolResultStatus.partial
    : PublishArtifactToolResultStatus.success;
}

type Localize = (key: string, options?: Record<string | number, string | number>) => string;

export function isWorkCodeToolName(name: string): boolean {
  return (
    name === Tools.execute_code ||
    name === Tools.bash_tool ||
    name === Tools.code_interpreter ||
    name === Constants.PROGRAMMATIC_TOOL_CALLING ||
    name === Constants.BASH_PROGRAMMATIC_TOOL_CALLING ||
    name === 'code_interpreter'
  );
}

export function getWorkProcessFamily(name: string): WorkProcessFamily {
  if (name === Tools.skill) {
    return 'skill';
  }
  if (isWorkCodeToolName(name)) {
    return 'code';
  }
  if (name === Tools.publish_artifact) {
    return 'publish';
  }
  return 'other';
}

export function getWorkProcessPhase(name: string): WorkProcessPhase {
  if (name === Tools.skill) {
    return 'guidance';
  }
  if (name === Tools.read_file) {
    return 'sources';
  }
  if (
    name === Tools.web_search ||
    name === Tools.file_search ||
    name === Tools.retrieval ||
    name === Tools.memory
  ) {
    return 'gathering';
  }
  if (isWorkCodeToolName(name) || name === 'create_file' || name === 'edit_file') {
    return 'creating';
  }
  if (name === Tools.publish_artifact) {
    return 'publishing';
  }
  return 'other';
}

function stringifyToolCallArgs(args: ToolCallArgs): string {
  if (typeof args === 'string') {
    return args;
  }
  if (!args) {
    return '';
  }
  try {
    return JSON.stringify(args);
  } catch {
    return '';
  }
}

export function getWorkArtifactKinds(
  value: ToolCallArgs,
  includeSkillNames = false,
): SpecificWorkArtifactKind[] {
  const text = stringifyToolCallArgs(value);
  if (!text) {
    return [];
  }

  const kinds = new Set<SpecificWorkArtifactKind>();
  for (const match of text.matchAll(ARTIFACT_EXTENSION_PATTERN)) {
    const extension = match[1]?.toLowerCase();
    const kind = extension ? ARTIFACT_EXTENSION_KIND[extension] : undefined;
    if (kind) {
      kinds.add(kind);
    }
  }

  if (includeSkillNames) {
    for (const descriptor of ARTIFACT_SKILL_KIND) {
      if (descriptor.pattern.test(text)) {
        kinds.add(descriptor.kind);
      }
    }
  }

  return [...kinds];
}

export function resolveWorkArtifactKind(
  kinds: Iterable<SpecificWorkArtifactKind>,
): WorkArtifactKind | null {
  let resolved: SpecificWorkArtifactKind | null = null;
  for (const kind of kinds) {
    if (resolved && resolved !== kind) {
      return 'files';
    }
    resolved = kind;
  }
  return resolved;
}

export function capWorkProcessDetails<T>(
  items: readonly T[],
  showEarlier: boolean,
): { visible: T[]; hiddenCount: number } {
  const hiddenCount = Math.max(0, items.length - WORK_PROCESS_DETAIL_CAP);
  if (showEarlier || hiddenCount === 0) {
    return { visible: [...items], hiddenCount: 0 };
  }
  return {
    visible: items.slice(-WORK_PROCESS_DETAIL_CAP),
    hiddenCount,
  };
}

export function resolveWorkProcessStatus({
  isSubmitting,
  hasDeliverable,
  failedCount,
  cancelledCount,
}: {
  isSubmitting: boolean;
  hasDeliverable: boolean;
  failedCount: number;
  cancelledCount: number;
}): WorkProcessStatus {
  if (isSubmitting) {
    return 'running';
  }
  if (hasDeliverable) {
    return 'completed';
  }
  if (failedCount > 0) {
    return 'failed';
  }
  if (cancelledCount > 0) {
    return 'cancelled';
  }
  return 'completed';
}

export function hasPreservedWorkResult({
  interactionMode,
  isCreatedByUser,
  attachmentCount,
  content,
}: {
  interactionMode?: 'chat' | 'work';
  isCreatedByUser?: boolean;
  attachmentCount?: number;
  content?: Array<{ type?: string } | undefined> | null;
}): boolean {
  if (interactionMode !== 'work' || isCreatedByUser === true) {
    return false;
  }
  if ((attachmentCount ?? 0) > 0) {
    return true;
  }
  return (content ?? []).some((part) => part != null && part.type !== 'error');
}

export type WorkProcessCopyInput = {
  status: WorkProcessStatus;
  hasCodeTool: boolean;
  activeHasCodeTool: boolean;
  activeFamily: WorkProcessFamily | null;
  activePhase: WorkProcessPhase | null;
  artifactKind: WorkArtifactKind | null;
  hasPendingSkills: boolean;
  attachmentCount: number;
};

export type WorkProcessCopy = {
  title: string;
  titleVariants?: string[];
  badge: string;
};

export function getWorkProcessCopy(
  input: WorkProcessCopyInput,
  localize: Localize,
): WorkProcessCopy {
  if (input.status === 'running') {
    const titleVariants = getRunningTitles(input, localize);
    return {
      title: titleVariants[0] ?? localize('com_ui_work_process_title_running'),
      titleVariants,
      badge: localize('com_ui_work_process_in_progress'),
    };
  }
  if (input.status === 'failed') {
    return {
      title: localize('com_ui_work_process_title_failed'),
      badge: localize('com_ui_work_process_failed_hint'),
    };
  }
  if (input.status === 'cancelled') {
    return {
      title: localize('com_ui_work_process_title_cancelled'),
      badge: localize('com_ui_cancelled'),
    };
  }
  return {
    title: localize('com_ui_work_process_title_complete'),
    badge: getCompletedBadge(input, localize),
  };
}

function getRunningTitles(input: WorkProcessCopyInput, localize: Localize): string[] {
  if (input.activePhase === 'guidance' || (input.hasPendingSkills && !input.activePhase)) {
    return [localize('com_ui_work_process_reviewing_guidance')];
  }
  if (input.activePhase === 'sources') {
    return [localize('com_ui_work_process_reviewing_sources')];
  }
  if (input.activePhase === 'gathering') {
    return [localize('com_ui_work_process_gathering_information')];
  }
  if (input.activePhase === 'publishing') {
    return [getArtifactTitle('com_ui_work_process_preparing_artifact_var', input, localize)];
  }
  if (
    input.activePhase === 'creating' ||
    input.activeHasCodeTool ||
    input.activeFamily === 'code' ||
    input.hasCodeTool
  ) {
    return getCreatingTitles(input, localize);
  }
  return [
    localize('com_ui_work_process_planning'),
    localize('com_ui_work_process_working_details'),
    localize('com_ui_work_process_putting_together'),
    localize('com_ui_work_process_making_progress'),
  ];
}

function getArtifactTitle(key: string, input: WorkProcessCopyInput, localize: Localize): string {
  const kind = input.artifactKind ?? (input.attachmentCount > 1 ? 'files' : 'file');
  return localize(key, { 0: localize(ARTIFACT_LABEL_KEY[kind]) });
}

function getCreatingTitles(input: WorkProcessCopyInput, localize: Localize): string[] {
  if (!input.artifactKind) {
    return [
      localize('com_ui_work_process_working_details'),
      localize('com_ui_work_process_putting_together'),
      localize('com_ui_work_process_making_progress'),
    ];
  }
  return [
    getArtifactTitle('com_ui_work_process_creating_artifact_var', input, localize),
    getArtifactTitle('com_ui_work_process_assembling_artifact_var', input, localize),
    getArtifactTitle('com_ui_work_process_shaping_artifact_var', input, localize),
  ];
}

function getCompletedBadge(input: WorkProcessCopyInput, localize: Localize): string {
  if (input.attachmentCount > 0) {
    const createdFileKey =
      input.attachmentCount === 1
        ? 'com_ui_tool_activity_created_file_var'
        : 'com_ui_tool_activity_created_files_var';
    return localize(createdFileKey, { 0: input.attachmentCount });
  }
  return localize('com_ui_work_process_done');
}
