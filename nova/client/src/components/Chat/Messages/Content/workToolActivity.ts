import {
  Constants,
  ContentTypes,
  parsePublishArtifactToolResult,
  PublishArtifactToolResultStatus,
  ToolCallTypes,
  Tools,
} from 'librechat-data-provider';
import type { TAttachment, TMessageContentParts } from 'librechat-data-provider';
import { getRenderableAttachmentCounts } from './Parts';
import { getCodeInterpreterOutputText, isTerminalToolOutputError } from './ToolOutput';
import {
  getPublishArtifactOutcome,
  getWorkArtifactKinds,
  getWorkProcessFamily,
  getWorkProcessPhase,
  isWorkCodeToolName,
  resolveWorkArtifactKind,
} from './workProcess';
import type { WorkArtifactKind, WorkProcessFamily, WorkProcessPhase } from './workProcess';

type ToolActivityStatus = 'cancelled' | 'completed' | 'failed' | 'running';

export type ToolCallLike = {
  id?: string;
  name?: string;
  output?: string | null;
  progress?: number;
  type?: string;
  args?: string | object;
  code_interpreter?: {
    outputs?: readonly object[];
  };
  function?: {
    name?: string;
    output?: string | null;
  };
};

export type ToolActivity = {
  count: number;
  activeCount: number;
  activeHasCodeTool: boolean;
  cancelledCount: number;
  failedCount: number;
  failedHasCodeTool: boolean;
  hasUnresolvedPublishFailure: boolean;
  hasUnresolvedPublishWithoutPaths: boolean;
  hasSuccessfulCodeTool: boolean;
  unresolvedPublishPaths: ReadonlySet<string>;
  attachmentCount: number;
  deliverableCount: number;
  attachments: TAttachment[];
  hasCodeTool: boolean;
  activeFamily: WorkProcessFamily | null;
  activePhase: WorkProcessPhase | null;
  artifactKind: WorkArtifactKind | null;
  status: ToolActivityStatus;
};

type PublishArtifactArgs = {
  paths?: string | string[];
};

type DeriveToolActivityInput = {
  attachmentMap: Record<string, TAttachment[] | undefined>;
  content?: Array<TMessageContentParts | undefined>;
  effectiveIsSubmitting: boolean;
  isWorkMode: boolean;
  manualSkills?: readonly string[];
};

function getPublishArtifactPaths(args: ToolCallLike['args']): string[] {
  let publishArgs: PublishArtifactArgs | null = null;
  if (typeof args === 'string') {
    try {
      publishArgs = JSON.parse(args) as PublishArtifactArgs;
    } catch {
      return [];
    }
  } else if (args && !Array.isArray(args)) {
    publishArgs = args as PublishArtifactArgs;
  }

  const paths = publishArgs?.paths;
  if (typeof paths === 'string') {
    return paths.trim() ? [paths.trim()] : [];
  }
  if (!Array.isArray(paths)) {
    return [];
  }
  return paths.filter((path) => typeof path === 'string' && path.trim()).map((path) => path.trim());
}

function getPublishedArtifactPaths(output: string, requestedPaths: readonly string[]): Set<string> {
  const parsed = parsePublishArtifactToolResult(output);
  const message = parsed?.message ?? output;
  const publishedHeading = 'Published deliverables:';
  const publishedStart = message.indexOf(publishedHeading);
  if (publishedStart < 0) {
    return new Set();
  }

  const issueHeadings = [
    'These paths were not found among generated conversation files:',
    'These files are incomplete and cannot be published:',
    'These temporary scratch files cannot be published:',
  ];
  let publishedEnd = message.length;
  for (const heading of issueHeadings) {
    const issueStart = message.indexOf(heading, publishedStart + publishedHeading.length);
    if (issueStart >= 0 && issueStart < publishedEnd) {
      publishedEnd = issueStart;
    }
  }

  const publishedSection = message.slice(publishedStart + publishedHeading.length, publishedEnd);
  return new Set(
    requestedPaths.filter((path) =>
      publishedSection
        .split('\n')
        .some((line) => line.trim() === `- ${path}` || line.trim().startsWith(`- ${path} (`)),
    ),
  );
}

function getUnresolvedPublishArtifactPaths(toolCall: ToolCallLike, output: string): string[] {
  const requestedPaths = getPublishArtifactPaths(toolCall.args);
  const outcome = getPublishArtifactOutcome(output);
  if (outcome === PublishArtifactToolResultStatus.failure) {
    return requestedPaths;
  }
  if (outcome !== PublishArtifactToolResultStatus.partial) {
    return [];
  }

  const publishedPaths = getPublishedArtifactPaths(output, requestedPaths);
  return requestedPaths.filter((path) => !publishedPaths.has(path));
}

function isAgentWorkflowToolName(name: string): boolean {
  return name === Constants.SUBAGENT || name.startsWith(Constants.LC_TRANSFER_TO_);
}

function getToolName(toolCall: ToolCallLike): string {
  if (toolCall.type === ToolCallTypes.CODE_INTERPRETER) {
    return 'code_interpreter';
  }
  if (typeof toolCall.function?.name === 'string') {
    return toolCall.function.name;
  }
  return toolCall.name ?? '';
}

function getToolOutput(toolCall: ToolCallLike): string {
  if (toolCall.type === ToolCallTypes.CODE_INTERPRETER) {
    return getCodeInterpreterOutputText(toolCall.code_interpreter?.outputs);
  }
  if (typeof toolCall.output === 'string') {
    return toolCall.output;
  }
  if (typeof toolCall.function?.output === 'string') {
    return toolCall.function.output;
  }
  return '';
}

function hasCompleted(toolCall: ToolCallLike, output: string): boolean {
  if (toolCall.type === ToolCallTypes.CODE_INTERPRETER) {
    return (toolCall.code_interpreter?.outputs?.length ?? 0) > 0 || toolCall.progress === 1;
  }
  return output.length > 0 || toolCall.progress === 1;
}

export function isDeepResearchToolCall(part: TMessageContentParts | undefined): boolean {
  if (part?.type !== ContentTypes.TOOL_CALL) {
    return false;
  }

  const toolCall = part[ContentTypes.TOOL_CALL] as ToolCallLike | undefined;
  return typeof toolCall?.name === 'string' && toolCall.name.startsWith('deep_research_');
}

export function isAgentWorkflowToolCall(part: TMessageContentParts | undefined): boolean {
  if (part?.type !== ContentTypes.TOOL_CALL) {
    return false;
  }

  const toolCall = part[ContentTypes.TOOL_CALL] as ToolCallLike | undefined;
  return toolCall != null && isAgentWorkflowToolName(getToolName(toolCall));
}

export function deriveToolActivity({
  attachmentMap,
  content,
  effectiveIsSubmitting,
  isWorkMode,
  manualSkills,
}: DeriveToolActivityInput): ToolActivity {
  const toolIds = new Set<string>();
  let count = 0;
  let activeCount = 0;
  let activeHasCodeTool = false;
  let cancelledCount = 0;
  let failedCodeCount = 0;
  let hasUnresolvedPublishWithoutPaths = false;
  let failedOtherCount = 0;
  let hasSuccessfulCodeTool = false;
  const unresolvedPublishPaths = new Set<string>();
  let hasCodeTool = false;
  let activeFamily: WorkProcessFamily | null = null;
  let activePhase: WorkProcessPhase | null = null;
  const publishedArtifactKinds = new Set<Exclude<WorkArtifactKind, 'file' | 'files'>>();
  const skillArtifactKinds = new Set<Exclude<WorkArtifactKind, 'file' | 'files'>>();
  const codeArtifactKinds = new Set<Exclude<WorkArtifactKind, 'file' | 'files'>>();

  for (const skillName of manualSkills ?? []) {
    for (const kind of getWorkArtifactKinds(skillName, true)) {
      skillArtifactKinds.add(kind);
    }
  }

  for (const part of content ?? []) {
    if (part?.type !== ContentTypes.TOOL_CALL || isDeepResearchToolCall(part)) {
      continue;
    }

    const toolCall = part[ContentTypes.TOOL_CALL] as ToolCallLike | undefined;
    if (!toolCall) {
      continue;
    }

    const name = getToolName(toolCall);
    if (isAgentWorkflowToolName(name)) {
      continue;
    }

    count += 1;
    if (toolCall.id) {
      toolIds.add(toolCall.id);
    }

    const isCodeTool = isWorkCodeToolName(name);
    const isPublishTool = name === Tools.publish_artifact;
    hasCodeTool = hasCodeTool || isCodeTool;

    const detectedArtifactKinds = getWorkArtifactKinds(toolCall.args, name === Tools.skill);
    let artifactKinds: Set<Exclude<WorkArtifactKind, 'file' | 'files'>> | null = null;
    if (isPublishTool) {
      artifactKinds = publishedArtifactKinds;
    } else if (name === Tools.skill) {
      artifactKinds = skillArtifactKinds;
    } else if (isCodeTool) {
      artifactKinds = codeArtifactKinds;
    }
    if (artifactKinds) {
      for (const kind of detectedArtifactKinds) {
        artifactKinds.add(kind);
      }
    }

    const output = getToolOutput(toolCall);
    if (isCodeTool) {
      for (const kind of getWorkArtifactKinds(output)) {
        codeArtifactKinds.add(kind);
      }
    }

    const publishOutcome = isPublishTool ? getPublishArtifactOutcome(output) : null;
    const requestedPublishPaths = isPublishTool ? getPublishArtifactPaths(toolCall.args) : [];
    let publishedPublishPaths: string[] = [];
    if (publishOutcome === PublishArtifactToolResultStatus.success) {
      publishedPublishPaths = requestedPublishPaths;
    } else if (publishOutcome === PublishArtifactToolResultStatus.partial) {
      publishedPublishPaths = [...getPublishedArtifactPaths(output, requestedPublishPaths)];
    }
    if (publishedPublishPaths.length > 0) {
      hasUnresolvedPublishWithoutPaths = false;
      for (const path of publishedPublishPaths) {
        unresolvedPublishPaths.delete(path);
      }
    }

    const failed =
      output.length > 0 &&
      (isTerminalToolOutputError(output) ||
        publishOutcome === PublishArtifactToolResultStatus.failure ||
        publishOutcome === PublishArtifactToolResultStatus.partial);
    const completed = hasCompleted(toolCall, output);

    if (failed) {
      if (isCodeTool) {
        failedCodeCount += 1;
      } else if (isPublishTool) {
        const unresolvedPaths = getUnresolvedPublishArtifactPaths(toolCall, output);
        if (unresolvedPaths.length === 0 && publishedPublishPaths.length === 0) {
          hasUnresolvedPublishWithoutPaths = true;
        } else {
          for (const path of unresolvedPaths) {
            unresolvedPublishPaths.add(path);
          }
        }
      } else {
        failedOtherCount += 1;
      }
      continue;
    }

    if (!completed) {
      if (effectiveIsSubmitting) {
        activeCount += 1;
        activeHasCodeTool = activeHasCodeTool || isCodeTool;
        activeFamily = getWorkProcessFamily(name);
        activePhase = getWorkProcessPhase(name);
      } else {
        cancelledCount += 1;
      }
      continue;
    }

    if (isCodeTool) {
      hasSuccessfulCodeTool = true;
    }
  }

  const unresolvedCodeFailed = failedCodeCount > 0 && !hasSuccessfulCodeTool;
  const unresolvedPublishFailed =
    unresolvedPublishPaths.size > 0 || hasUnresolvedPublishWithoutPaths;
  const failedCount =
    (unresolvedCodeFailed ? failedCodeCount : 0) +
    (unresolvedPublishFailed ? 1 : 0) +
    failedOtherCount;

  const toolAttachments: TAttachment[] = [];
  for (const id of toolIds) {
    const partAttachments = attachmentMap[id];
    if (!partAttachments) {
      continue;
    }
    toolAttachments.push(...partAttachments);
    for (const attachment of partAttachments) {
      for (const kind of getWorkArtifactKinds(attachment.filename)) {
        publishedArtifactKinds.add(kind);
      }
    }
  }

  let status: ToolActivityStatus = 'completed';
  if (isWorkMode && activeCount > 0) {
    status = 'running';
  } else if (failedCount > 0) {
    status = 'failed';
  } else if (activeCount > 0) {
    status = 'running';
  } else if (cancelledCount > 0) {
    status = 'cancelled';
  }

  const attachmentCounts = getRenderableAttachmentCounts(toolAttachments);
  let preferredArtifactKinds = codeArtifactKinds;
  if (skillArtifactKinds.size > 0) {
    preferredArtifactKinds = skillArtifactKinds;
  }
  if (publishedArtifactKinds.size > 0) {
    preferredArtifactKinds = publishedArtifactKinds;
  }

  return {
    count,
    activeCount,
    activeHasCodeTool,
    cancelledCount,
    failedCount,
    failedHasCodeTool: unresolvedCodeFailed,
    hasUnresolvedPublishFailure: unresolvedPublishFailed,
    hasUnresolvedPublishWithoutPaths,
    hasSuccessfulCodeTool,
    unresolvedPublishPaths,
    attachmentCount: attachmentCounts.all,
    deliverableCount: attachmentCounts.deliverables,
    attachments: toolAttachments,
    hasCodeTool,
    activeFamily,
    activePhase,
    artifactKind: resolveWorkArtifactKind(preferredArtifactKinds),
    status,
  };
}

export function isRecoveredWorkFailure(
  part: TMessageContentParts | undefined,
  isWorkMode: boolean,
  toolActivity: ToolActivity,
): boolean {
  if (!isWorkMode || part?.type !== ContentTypes.TOOL_CALL) {
    return false;
  }

  const toolCall = part[ContentTypes.TOOL_CALL] as ToolCallLike | undefined;
  if (!toolCall) {
    return false;
  }

  const name = getToolName(toolCall);
  const output = getToolOutput(toolCall);
  const publishOutcome = name === Tools.publish_artifact ? getPublishArtifactOutcome(output) : null;
  const publishIncomplete =
    publishOutcome === PublishArtifactToolResultStatus.failure ||
    publishOutcome === PublishArtifactToolResultStatus.partial;
  if (output.length === 0 || (!isTerminalToolOutputError(output) && !publishIncomplete)) {
    return false;
  }
  if (isWorkCodeToolName(name) && toolActivity.hasSuccessfulCodeTool) {
    return true;
  }
  if (name !== Tools.publish_artifact || !publishIncomplete) {
    return false;
  }

  const unresolvedPaths = getUnresolvedPublishArtifactPaths(toolCall, output);
  if (unresolvedPaths.length === 0) {
    return !toolActivity.hasUnresolvedPublishWithoutPaths;
  }
  return unresolvedPaths.every((path) => !toolActivity.unresolvedPublishPaths.has(path));
}
