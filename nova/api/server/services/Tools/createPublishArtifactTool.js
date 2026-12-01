const { tool } = require('@librechat/agents/langchain/tools');
const { logger } = require('@librechat/data-schemas');
const {
  CodeArtifactGenerationStatuses,
  CodeFileRoles,
  GenerationJobManager,
  canReleaseGeneratedFile,
  deferGuardrailToolEvent,
  evaluateGuardrailValue,
  generatedFileAnnouncementView,
  guardrailScope,
  guardrailDiagnosticReference,
  withGuardrailOperation,
  PUBLISH_ARTIFACT_TOOL_NAME,
  isTemporaryArtifactPath,
  matchFilesToPublishPaths,
  mergePublishCandidateFiles,
  sortFilesForPublish,
  toSandboxWorkspacePath,
  resolveCanonicalWorkspacePath,
} = require('@librechat/api');
const {
  FileContext,
  PublishArtifactToolResultStatus,
  serializePublishArtifactToolResult,
} = require('librechat-data-provider');
const { getFiles, updateFile } = require('~/models');

function getPublishResultStatus({ requested, published, missing, incomplete, temporary }) {
  const issueCount = missing + incomplete + temporary;
  if (published === 0) {
    return PublishArtifactToolResultStatus.failure;
  }
  if (issueCount > 0 || published < requested) {
    return PublishArtifactToolResultStatus.partial;
  }
  return PublishArtifactToolResultStatus.success;
}

function publishResult({
  requested,
  published,
  missing,
  incomplete,
  temporary,
  message,
  withheld = 0,
}) {
  const status = getPublishResultStatus({ requested, published, missing, incomplete, temporary });
  try {
    logger.info(
      `artifacts.publication.result status=${status} requested=${requested} published=${published} missing=${missing - withheld} withheld=${withheld} incomplete=${incomplete} temporary=${temporary} correlation_id=${guardrailDiagnosticReference(guardrailScope.getStore()?.correlation_id)}`,
    );
  } catch {
    // Operational diagnostics cannot change a publication result or its safety checks.
  }
  return serializePublishArtifactToolResult({
    status,
    requested,
    published,
    missing,
    incomplete,
    temporary,
    message,
  });
}

function asPathList(paths) {
  if (Array.isArray(paths)) {
    return paths.filter((value) => typeof value === 'string' && value.trim().length > 0);
  }
  if (typeof paths === 'string' && paths.trim().length > 0) {
    return [paths.trim()];
  }
  return [];
}

function writeAttachment(res, streamId, attachment) {
  if (!attachment) {
    return;
  }
  /* Snapshot the wire form now: the event is released after the call's checks. Its approved
   * `text` was screened with the file's bytes, so only the rest of the record is inspected. */
  const released = JSON.parse(JSON.stringify(attachment));
  if (
    deferGuardrailToolEvent(generatedFileAnnouncementView(released), () =>
      emitAttachment(res, streamId, released),
    )
  ) {
    return;
  }
  emitAttachment(res, streamId, attachment);
}

function emitAttachment(res, streamId, attachment) {
  if (streamId) {
    return GenerationJobManager.emitChunk(streamId, { event: 'attachment', data: attachment });
  }
  if (res && res.headersSent && !res.writableEnded) {
    res.write(`event: attachment\ndata: ${JSON.stringify(attachment)}\n\n`);
  }
}

async function awaitPendingArtifactPromises(artifactPromises) {
  if (!Array.isArray(artifactPromises)) {
    return [];
  }

  const resolved = [];
  let seen = 0;
  while (seen < artifactPromises.length) {
    const batch = artifactPromises.slice(seen);
    seen = artifactPromises.length;
    const settled = await Promise.allSettled(batch);
    for (const result of settled) {
      if (result.status === 'fulfilled' && result.value) {
        resolved.push(result.value);
      }
    }
  }
  return resolved;
}

function pendingExecuteCodeFiles(pending) {
  return pending.filter(
    (file) => file && file.file_id && file.context === FileContext.execute_code,
  );
}

function createPublishArtifactTool({ req, res, streamId, artifactPromises } = {}) {
  return tool(
    async (rawInput, config) => {
      const paths = asPathList(rawInput?.paths);
      if (paths.length === 0) {
        return publishResult({
          requested: 0,
          published: 0,
          missing: 0,
          incomplete: 0,
          temporary: 0,
          message:
            'No paths provided. Pass the exact sandbox paths of completed deliverables, for example ["/mnt/data/report.pptx"].',
        });
      }

      const conversationId = config?.metadata?.thread_id ?? req?.body?.conversationId;
      const runId = config?.metadata?.run_id;
      const toolCallId = config?.toolCall?.id;
      const userId = req?.user?.id;
      if (!conversationId || !userId) {
        return publishResult({
          requested: paths.length,
          published: 0,
          missing: 0,
          incomplete: 0,
          temporary: 0,
          message: 'Unable to publish artifacts because the current conversation is unavailable.',
        });
      }

      const pending = await awaitPendingArtifactPromises(artifactPromises);
      const persisted =
        (await getFiles(
          {
            conversationId,
            user: userId,
            context: FileContext.execute_code,
          },
          null,
          { text: 0 },
        )) ?? [];
      const files = sortFilesForPublish(
        mergePublishCandidateFiles(persisted, pendingExecuteCodeFiles(pending)),
        runId,
      );

      const { matched: candidates, missing } = matchFilesToPublishPaths(files, paths);
      const matched = [];
      const incomplete = [];
      const temporary = [];
      const withheld = [];
      for (const file of candidates) {
        /* Only an output whose exact stored content passed screening may become a
         * deliverable; a record without a current approval is never released. */
        if (!canReleaseGeneratedFile(file)) {
          withheld.push(file);
          continue;
        }
        if (
          file.metadata?.fileRole === CodeFileRoles.temporary ||
          isTemporaryArtifactPath(resolveCanonicalWorkspacePath(file))
        ) {
          temporary.push(file);
          continue;
        }
        if (file.metadata?.generationStatus === CodeArtifactGenerationStatuses.incomplete) {
          incomplete.push(file);
          continue;
        }
        matched.push(file);
      }
      const published = [];

      for (const file of matched) {
        const previousRole = file.metadata?.fileRole;
        const nextMetadata = {
          ...file.metadata,
          fileRole: CodeFileRoles.deliverable,
          ...(runId && { publishedMessageId: runId }),
          ...(toolCallId && { publishedToolCallId: toolCallId }),
        };
        const publicationUnchanged =
          previousRole === CodeFileRoles.deliverable &&
          file.metadata?.publishedMessageId === nextMetadata.publishedMessageId &&
          file.metadata?.publishedToolCallId === nextMetadata.publishedToolCallId;
        await withGuardrailOperation(
          { toolName: PUBLISH_ARTIFACT_TOOL_NAME, boundary: 'artifact_publication' },
          () =>
            evaluateGuardrailValue(
              { ...generatedFileAnnouncementView(file), metadata: nextMetadata },
              'tool_output',
            ),
        );
        const updated = publicationUnchanged
          ? file
          : await updateFile({
              file_id: file.file_id,
              metadata: nextMetadata,
            });
        const record = updated ?? { ...file, metadata: nextMetadata };
        published.push(record);
        const attachment = {
          ...record,
          messageId: runId ?? record.messageId,
          conversationId,
          ...(toolCallId && { toolCallId }),
        };
        if (Array.isArray(artifactPromises)) {
          artifactPromises.push(Promise.resolve(attachment));
        }
        writeAttachment(res, streamId, attachment);
      }

      const lines = [];
      if (published.length > 0) {
        lines.push('Published deliverables:');
        for (const file of published) {
          const sandboxPath = toSandboxWorkspacePath(resolveCanonicalWorkspacePath(file));
          const version = file.metadata?.artifactVersion;
          const versionSuffix = version != null ? ` (version ${version})` : '';
          lines.push(`- ${sandboxPath}${versionSuffix}`);
        }
      }
      if (missing.length > 0) {
        lines.push('These paths were not found among generated conversation files:');
        for (const missingPath of missing) {
          lines.push(`- ${missingPath}`);
        }
        lines.push(
          'Use the exact sandbox path from the previous tool output. Unpublished files remain supporting and collapsed; do not infer a deliverable from the file extension.',
        );
      }
      if (incomplete.length > 0) {
        lines.push('These files are incomplete and cannot be published:');
        for (const file of incomplete) {
          lines.push(`- ${toSandboxWorkspacePath(resolveCanonicalWorkspacePath(file))}`);
        }
        lines.push('Run the generating or validation step successfully, then publish again.');
      }
      if (withheld.length > 0) {
        lines.push('These files are withheld and cannot be published:');
        for (const file of withheld) {
          lines.push(`- ${toSandboxWorkspacePath(resolveCanonicalWorkspacePath(file))}`);
        }
        lines.push(
          'Their content has not passed the required safety checks. Tell the user they are unavailable; do not retry.',
        );
      }
      if (temporary.length > 0) {
        lines.push('These temporary scratch files cannot be published:');
        for (const file of temporary) {
          lines.push(`- ${toSandboxWorkspacePath(resolveCanonicalWorkspacePath(file))}`);
        }
        lines.push('Move the completed deliverable outside /tmp and /mnt/data/.nova-tmp first.');
      }
      if (
        published.length === 0 &&
        missing.length === 0 &&
        incomplete.length === 0 &&
        temporary.length === 0 &&
        withheld.length === 0
      ) {
        return publishResult({
          requested: paths.length,
          published: 0,
          missing: 0,
          incomplete: 0,
          temporary: 0,
          message: 'No matching generated files were found to publish.',
        });
      }

      logger.debug('[publish_artifact] completed', {
        conversationId,
        published: published.length,
        missing: missing.length,
        incomplete: incomplete.length,
        temporary: temporary.length,
        withheld: withheld.length,
      });
      return publishResult({
        requested: paths.length,
        published: published.length,
        // The result contract has no withheld count; a withheld path is not publishable.
        missing: missing.length + withheld.length,
        withheld: withheld.length,
        incomplete: incomplete.length,
        temporary: temporary.length,
        message: lines.join('\n'),
      });
    },
    {
      name: PUBLISH_ARTIFACT_TOOL_NAME,
      description:
        'Promote completed sandbox files to user-visible deliverables. Does not start a sandbox job. A failure result means no deliverable was published; correct the path or generation problem and retry. A partial result lists the paths that still need correction.',
      schema: {
        type: 'object',
        properties: {
          paths: {
            type: 'array',
            minItems: 1,
            items: { type: 'string' },
            description: 'Exact sandbox paths of completed deliverables.',
          },
        },
        required: ['paths'],
      },
    },
  );
}

module.exports = {
  createPublishArtifactTool,
};
