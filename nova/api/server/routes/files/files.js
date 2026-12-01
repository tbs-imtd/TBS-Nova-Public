const fs = require('fs').promises;
const express = require('express');
const {
  guardrailsDeploymentEnabled,
  emitSecurityEvent,
  releasedCodeFileMetadata,
  withholdUnreleasedCodeFiles,
  generatedFileReleaseRequired,
} = require('@librechat/api');
const { logger, SystemCapabilities, activeExpirationFilter } = require('@librechat/data-schemas');
const {
  logAxiosError,
  refreshS3FileUrls,
  resolveUploadErrorResponse,
  resolveUploadErrorHttpStatus,
  resolveUploadErrorMessage,
  verifyAgentUploadPermission,
  isUploadClassificationError,
} = require('@librechat/api');
const {
  Time,
  isUUID,
  CacheKeys,
  FileSources,
  ResourceType,
  EModelEndpoint,
  PermissionBits,
  checkOpenAIStorage,
  isAssistantsEndpoint,
} = require('librechat-data-provider');
const {
  filterFile,
  processFileUpload,
  processDeleteRequest,
  processAgentFileUpload,
} = require('~/server/services/Files/process');
const {
  generatedFileRelease,
  denyGeneratedFile,
  sendStoredFile,
} = require('~/server/middleware/generatedFileRelease');
const { fileAccess } = require('~/server/middleware/accessResources/fileAccess');
const { getGeneratedFileScreeningPolicy } = require('~/server/services/GuardrailThresholdsService');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { getOpenAIClient } = require('~/server/controllers/assistants/helpers');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { checkPermission } = require('~/server/services/PermissionService');
const { getAgentEditorFileOwners } = require('~/server/services/Files/permissions');
const { hasAccessToFilesViaAgent } = require('~/server/services/Files');
const {
  startPresentationPreview,
  streamPresentationPreview,
} = require('~/server/services/Files/presentation');
const { messageIpLimiter, messageUserLimiter } = require('~/server/middleware');
const {
  cleanFileName,
  getContentDisposition,
  resolveTempUploadPath,
} = require('~/server/utils/files');
const { isFrenchLocale } = require('~/server/utils/locale');
const { getLogStores } = require('~/cache');
const {
  trackFileEvent,
  trackChatRejected,
  trackMSIPUploadBlocked,
} = require('~/server/services/AuditService');
const { Readable } = require('stream');
const db = require('~/models');

const router = express.Router();

const getUploadContextSurface = (metadata = {}) => {
  if (metadata.message_file) {
    return 'message';
  }

  if (metadata.tool_resource === 'avatar') {
    return 'avatar';
  }

  if (metadata.agent_id) {
    return 'agent';
  }

  if (metadata.assistant_id) {
    return 'assistant';
  }

  return 'message';
};

const getOriginalFileName = (file = {}) => {
  try {
    return decodeURIComponent(file.originalname ?? file.filename ?? '');
  } catch {
    return file.originalname ?? file.filename ?? '';
  }
};

const isHighSeverityMSIPRejection = (error) =>
  error.error === 'upload_document_classification_blocked' || error.unrecognizedLabel === true;

const trackSuccessfulUpload = async ({ req, metadata, responseBody }) => {
  if (!responseBody?.file_id) {
    return;
  }

  await trackFileEvent(req, {
    eventName: 'audit.file.uploaded',
    category: 'file',
    outcome: 'success',
    fileId: responseBody.file_id,
    bytes: responseBody.bytes,
    type: responseBody.type,
    source: responseBody.source,
    detectedClassification: responseBody.detectedClassification,
    chatClassification: responseBody.chatClassification,
    classificationSourceKey: responseBody.classificationSourceKey,
    classificationRawValue: responseBody.classificationRawValue,
    classificationPolicyId: responseBody.classificationPolicyId,
    classificationAccess: responseBody.classificationAccess,
    msipLabelGuid: responseBody.msipLabelGuid,
    msipLabelName: responseBody.msipLabelName,
    msipLabelEnabled: responseBody.msipLabelEnabled,
    unrecognizedLabel: responseBody.unrecognizedLabel,
    contextSurface: getUploadContextSurface(metadata),
    agentId: metadata.agent_id,
    assistantId: metadata.assistant_id,
  });
};

const buildClassificationErrorPayload = (error) => ({
  error: error.error,
  message: error.message,
  detailMessage: error.detailMessage,
  detectedClassification: error.detectedClassification,
  classificationSourceKey: error.classificationSourceKey,
  classificationRawValue: error.classificationRawValue,
  classificationPolicyId: error.classificationPolicyId,
  classificationAccess: error.classificationAccess,
  msipLabelGuid: error.msipLabelGuid,
  msipLabelName: error.msipLabelName,
  msipLabelEnabled: error.msipLabelEnabled,
  unrecognizedLabel: error.unrecognizedLabel,
  chatClassification: error.chatClassification,
});

const trackRejectedClassificationUpload = async ({ req, metadata, error }) => {
  if (metadata.message_file) {
    await trackChatRejected(req, {
      reason: 'upload_classification_rejection',
      errorCode: error.error,
      httpStatus: error.status,
    });
  }

  await trackFileEvent(req, {
    eventName: 'audit.file.rejected',
    outcome: 'rejected',
    fileId: req.file_id,
    bytes: req.file?.size,
    type: req.file?.mimetype,
    source: metadata.endpoint,
    detectedClassification: error.detectedClassification,
    chatClassification: error.chatClassification,
    classificationSourceKey: error.classificationSourceKey,
    classificationRawValue: error.classificationRawValue,
    classificationPolicyId: error.classificationPolicyId,
    classificationAccess: error.classificationAccess,
    msipLabelGuid: error.msipLabelGuid,
    msipLabelName: error.msipLabelName,
    msipLabelEnabled: error.msipLabelEnabled,
    unrecognizedLabel: error.unrecognizedLabel,
    contextSurface: getUploadContextSurface(metadata),
    errorCode: error.error,
    agentId: metadata.agent_id,
    assistantId: metadata.assistant_id,
  });

  if (!isHighSeverityMSIPRejection(error)) {
    return;
  }

  await trackMSIPUploadBlocked(req, {
    fileId: req.file_id,
    fileName: getOriginalFileName(req.file),
    bytes: req.file?.size,
    type: req.file?.mimetype,
    source: metadata.endpoint,
    conversationId: metadata.conversationId,
    detectedClassification: error.detectedClassification,
    chatClassification: error.chatClassification,
    classificationSourceKey: error.classificationSourceKey,
    classificationRawValue: error.classificationRawValue,
    classificationPolicyId: error.classificationPolicyId,
    classificationAccess: error.classificationAccess,
    msipLabelGuid: error.msipLabelGuid,
    msipLabelName: error.msipLabelName,
    msipLabelEnabled: error.msipLabelEnabled,
    unrecognizedLabel: error.unrecognizedLabel,
    contextSurface: getUploadContextSurface(metadata),
    errorCode: error.error,
    rejectionReason: error.detailMessage,
    agentId: metadata.agent_id,
    assistantId: metadata.assistant_id,
  });
};

const trackFailedUpload = async ({ req, metadata, error }) => {
  await trackFileEvent(req, {
    eventName: 'audit.file.rejected',
    outcome: 'failure',
    fileId: req.file_id,
    bytes: req.file?.size,
    type: req.file?.mimetype,
    source: metadata.endpoint,
    contextSurface: getUploadContextSurface(metadata),
    errorCode: error?.message,
    agentId: metadata.agent_id,
    assistantId: metadata.assistant_id,
  });
};

router.get('/', async (req, res) => {
  try {
    const appConfig = req.config;
    const files = await db.getFiles({ user: req.user.id, ...activeExpirationFilter() });
    if (appConfig.fileStrategy === FileSources.s3) {
      try {
        const cache = getLogStores(CacheKeys.S3_EXPIRY_INTERVAL);
        const alreadyChecked = await cache.get(req.user.id);
        if (!alreadyChecked) {
          /* Guarded code outputs are served only through the verifying route; never mint or
           * store a signed URL for them. */
          await refreshS3FileUrls(
            (files ?? []).filter((file) => !generatedFileReleaseRequired(file)),
            db.batchUpdateFiles,
          );
          await cache.set(req.user.id, true, Time.THIRTY_MINUTES);
        }
      } catch (error) {
        logger.warn('[/files] Error refreshing S3 file URLs:', error);
      }
    }
    res
      .status(200)
      .send(withholdUnreleasedCodeFiles(files ?? [], await getGeneratedFileScreeningPolicy(files)));
  } catch (error) {
    logger.error('[/files] Error getting files:', error);
    res.status(400).json({ message: 'Error in request', error: error.message });
  }
});

/**
 * Get files specific to an agent
 * @route GET /files/agent/:agent_id
 * @param {string} agent_id - The agent ID to get files for
 * @returns {Promise<TFile[]>} Array of files attached to the agent
 */
router.get('/agent/:agent_id', async (req, res) => {
  try {
    const { agent_id } = req.params;

    if (!agent_id) {
      return res.status(400).json({ error: 'Agent ID is required' });
    }

    const agent = await db.getAgent({ id: agent_id });
    if (!agent) {
      return res.status(200).json([]);
    }

    const owners = await getAgentEditorFileOwners(agent, req.user);
    if (!owners.length) {
      return res.status(200).json([]);
    }

    const agentFileIds = [];
    if (agent.tool_resources) {
      for (const [, resource] of Object.entries(agent.tool_resources)) {
        if (resource?.file_ids && Array.isArray(resource.file_ids)) {
          agentFileIds.push(...resource.file_ids);
        }
      }
    }

    if (agentFileIds.length === 0) {
      return res.status(200).json([]);
    }

    const files = await db.getFiles(
      { file_id: { $in: agentFileIds }, user: { $in: owners } },
      null,
      {
        text: 0,
      },
    );

    // The Admin Center screening switch releases unscreened outputs to their owner only; an
    // editor's files listed to another viewer of the agent are held to approved content.
    const all = files ?? [];
    const userId = String(req.user.id);
    const own = all.filter((file) => String(file.user) === userId);
    const others = all.filter((file) => String(file.user) !== userId);
    const releasedById = new Map(
      [
        ...withholdUnreleasedCodeFiles(own, await getGeneratedFileScreeningPolicy(own)),
        ...withholdUnreleasedCodeFiles(others),
      ].map((file) => [file.file_id, file]),
    );
    res.status(200).json(all.flatMap((file) => releasedById.get(file.file_id) ?? []));
  } catch (error) {
    logger.error('[/files/agent/:agent_id] Error fetching agent files:', error);
    res.status(500).json({ error: 'Failed to fetch agent files' });
  }
});

router.get('/config', async (req, res) => {
  try {
    const appConfig = req.config;
    res.status(200).json(appConfig.fileConfig);
  } catch (error) {
    logger.error('[/files] Error getting fileConfig', error);
    res.status(400).json({ message: 'Error in request', error: error.message });
  }
});

router.delete('/', async (req, res) => {
  try {
    const { files: _files } = req.body;

    /** @type {MongoFile[]} */
    const files = _files.filter((file) => {
      if (!file.file_id) {
        return false;
      }
      if (!file.filepath) {
        return false;
      }

      if (/^(file|assistant)-/.test(file.file_id)) {
        return true;
      }

      return isUUID.safeParse(file.file_id).success;
    });

    if (files.length === 0) {
      res.status(204).json({ message: 'Nothing provided to delete' });
      return;
    }

    const fileIds = files.map((file) => file.file_id);
    const dbFiles = await db.getFiles({ file_id: { $in: fileIds } });

    const ownedFiles = [];
    const nonOwnedFiles = [];

    for (const file of dbFiles) {
      if (file.user.toString() === req.user.id.toString()) {
        ownedFiles.push(file);
      } else {
        nonOwnedFiles.push(file);
      }
    }

    if (dbFiles.length > 0 && nonOwnedFiles.length === 0) {
      await processDeleteRequest({ req, files: ownedFiles });
      logger.debug(
        `[/files] Files deleted successfully: ${ownedFiles
          .filter((f) => f.file_id)
          .map((f) => f.file_id)
          .join(', ')}`,
      );
      res.status(200).json({ message: 'Files deleted successfully' });
      return;
    }

    let authorizedFiles = [...ownedFiles];
    let unauthorizedFiles = [];

    if (req.body.agent_id && nonOwnedFiles.length > 0) {
      const nonOwnedFileIds = nonOwnedFiles.map((f) => f.file_id);
      const accessMap = await hasAccessToFilesViaAgent({
        userId: req.user.id,
        role: req.user.role,
        fileIds: nonOwnedFileIds,
        agentId: req.body.agent_id,
        isDelete: true,
        files: nonOwnedFiles,
      });

      for (const file of nonOwnedFiles) {
        if (accessMap.get(file.file_id)) {
          authorizedFiles.push(file);
        } else {
          unauthorizedFiles.push(file);
        }
      }
    } else {
      unauthorizedFiles = nonOwnedFiles;
    }

    if (unauthorizedFiles.length > 0) {
      return res.status(403).json({
        message: 'You can only delete files you have access to',
        unauthorizedFiles: unauthorizedFiles.map((f) => f.file_id),
      });
    }

    /* Handle agent unlinking even if no valid files to delete */
    if (req.body.agent_id && req.body.tool_resource && dbFiles.length === 0) {
      const agent = await db.getAgent({
        id: req.body.agent_id,
      });

      const toolResourceFiles = agent.tool_resources?.[req.body.tool_resource]?.file_ids ?? [];
      const agentFiles = files
        .filter((f) => toolResourceFiles.includes(f.file_id))
        .map((file) => ({ tool_resource: req.body.tool_resource, file_id: file.file_id }));
      const hasAgentEditAccess =
        agent.author?.toString() === req.user.id.toString() ||
        (await checkPermission({
          userId: req.user.id,
          role: req.user.role,
          resourceType: ResourceType.AGENT,
          resourceId: agent._id,
          requiredPermission: PermissionBits.EDIT,
        }));
      const unauthorizedFiles = hasAgentEditAccess ? [] : agentFiles;
      if (unauthorizedFiles.length > 0) {
        return res.status(403).json({
          message: 'You can only delete files you have access to',
          unauthorizedFiles: unauthorizedFiles.map((file) => file.file_id),
        });
      }

      await db.removeAgentResourceFiles({
        agent_id: req.body.agent_id,
        files: agentFiles,
      });
      res.status(200).json({ message: 'File associations removed successfully from agent' });
      return;
    }

    /* Handle assistant unlinking even if no valid files to delete */
    if (req.body.assistant_id && req.body.tool_resource && dbFiles.length === 0) {
      const assistant = await db.getAssistant({
        id: req.body.assistant_id,
      });

      const toolResourceFiles = assistant.tool_resources?.[req.body.tool_resource]?.file_ids ?? [];
      const assistantFiles = files.filter((f) => toolResourceFiles.includes(f.file_id));

      await processDeleteRequest({ req, files: assistantFiles });
      res.status(200).json({ message: 'File associations removed successfully from assistant' });
      return;
    } else if (
      req.body.assistant_id &&
      req.body.files?.[0]?.filepath === EModelEndpoint.azureAssistants
    ) {
      await processDeleteRequest({ req, files: req.body.files });
      return res
        .status(200)
        .json({ message: 'File associations removed successfully from Azure Assistant' });
    }

    await processDeleteRequest({ req, files: authorizedFiles });

    logger.debug(
      `[/files] Files deleted successfully: ${authorizedFiles
        .filter((f) => f.file_id)
        .map((f) => f.file_id)
        .join(', ')}`,
    );
    res.status(200).json({ message: 'Files deleted successfully' });
  } catch (error) {
    logger.error('[/files] Error deleting files:', error);
    res.status(400).json({ message: 'Error in request', error: error.message });
  }
});

function isValidID(str) {
  return /^[A-Za-z0-9_-]{21}$/.test(str);
}

router.get(
  '/code/download/:session_id/:fileId',
  messageIpLimiter,
  messageUserLimiter,
  async (req, res) => {
    try {
      const { session_id, fileId } = req.params;
      const logPrefix = `Session ID: ${session_id} | File ID: ${fileId} | Code output download requested by user `;
      logger.debug(logPrefix);

      if (!session_id || !fileId) {
        return res.status(400).send('Bad request');
      }

      if (!isValidID(session_id) || !isValidID(fileId)) {
        logger.debug(`${logPrefix} invalid session_id or fileId`);
        return res.status(400).send('Bad request');
      }

      /* This serves the sandbox copy, which no record or approval describes: with guardrails
       * on, outputs are released only from screened storage (`processCodeOutput`). */
      if (guardrailsDeploymentEnabled()) {
        return denyGeneratedFile(req, res, null);
      }

      const { getDownloadStream } = getStrategyFunctions(FileSources.execute_code);
      if (!getDownloadStream) {
        logger.warn(
          `${logPrefix} has no stream method implemented for ${FileSources.execute_code} source`,
        );
        return res.status(501).send('Not Implemented');
      }

      /* Code-output downloads are always user-private — `processCodeOutput`
       * persists every code-execution artifact under
       * `metadata.codeEnvRef.kind === 'user'` regardless of which skill
       * the run invoked. Pass `kind: 'user'` + `id: <userId>` so codeapi's
       * `sessionAuth` resolves the matching `<tenant>:user:<userId>`
       * sessionKey; without these query params it 400s with
       * "kind must be one of: skill, agent, user". */
      /** @type {AxiosResponse<ReadableStream> | undefined} */
      const response = await getDownloadStream(
        `${session_id}/${fileId}`,
        {
          kind: 'user',
          id: req.user.id,
        },
        req,
      );
      res.set(response.headers);
      response.data.pipe(res);
    } catch (error) {
      /* `logAxiosError` redacts buffer/stream response bodies — without
       * it, a stream-typed axios failure dumps the entire `Readable`'s
       * internal state (megabytes of socket + readableState) into the
       * log line. Plain `logger.error(error)` would do that here. */
      logAxiosError({ message: 'Error downloading code-output file', error });
      res.status(500).send('Error downloading file');
    }
  },
);

/* Lazy-sweep cutoff: pending records older than this are marked failed
 * on the next poll. 2min is well past the 60s render ceiling, so any
 * `pending` past it is definitively orphaned. Tighter than the boot
 * sweep (5min) since this runs per-request, not per-instance. */
const PREVIEW_LAZY_SWEEP_CUTOFF_MS = 2 * 60 * 1000;

/**
 * Poll the lifecycle status of a code-execution file's inline preview.
 *
 * Deferred-preview flow: the immediate persist step writes the file
 * record at `status: 'pending'`; the background render transitions
 * it to `'ready'` (with `text` + `textFormat`) or `'failed'` (with
 * `previewError`). The frontend's `useFilePreview` React Query hook
 * polls this endpoint at ~2.5s intervals while `status === 'pending'`,
 * then auto-stops on terminal status.
 *
 * Returns the smallest viable shape:
 *   - `status` always present (defaults to `'ready'` for legacy records
 *     that never had the field — clients treat absent as ready).
 *   - `text` and `textFormat` only when status is 'ready' AND text
 *     is non-null (preserves the security contract from PR #12934 —
 *     office bucket files MUST NOT receive plain-text fallbacks).
 *   - `previewError` only when status is 'failed'.
 *
 * Lazy-sweeps stale `pending` records on the spot — see
 * `PREVIEW_LAZY_SWEEP_CUTOFF_MS` for the rationale.
 *
 * Reuses the `fileAccess` middleware so ACL is identical to download.
 *
 * @route GET /files/:file_id/preview
 */
router.get('/:file_id/preview', fileAccess, generatedFileRelease, async (req, res) => {
  try {
    const { file_id } = req.params;
    /* `fileAccess` already fetched the record (sans `text`, the default
     * projection drops it). Reuse for the lifecycle check; only re-fetch
     * with `text` on a terminal ready response — the typical lifecycle
     * is N pending polls + 1 ready, so this avoids ~N redundant text
     * reads per file. */
    let file = req.fileAccess.file;
    /* Lazy sweep: if stuck `pending` past the cutoff, mark `failed`
     * conditional on the observed `updatedAt` (concurrent legitimate
     * updates win). */
    if (file.status === 'pending' && file.updatedAt instanceof Date) {
      const ageMs = Date.now() - file.updatedAt.getTime();
      if (ageMs > PREVIEW_LAZY_SWEEP_CUTOFF_MS) {
        const swept = await db.updateFile(
          { file_id, status: 'failed', previewError: 'orphaned' },
          { status: 'pending', updatedAt: file.updatedAt },
        );
        if (swept) {
          file = swept;
          logger.info(
            `[/files/:file_id/preview] Lazy-swept orphaned pending record ${file_id} (age ${Math.round(ageMs / 1000)}s)`,
          );
        }
      }
    }
    /* Default to 'ready' for back-compat: legacy records pre-date the
     * field, and non-office files never get a status set on persist. */
    const status = file.status ?? 'ready';
    const payload = { file_id, status };
    if (status === 'ready') {
      const withText = await db.findFileById(file_id);
      if (withText?.text != null) {
        payload.text = withText.text;
        payload.textFormat = withText.textFormat ?? null;
      }
      if (withText?.previewKind) {
        payload.previewKind = withText.previewKind;
        if (typeof withText.previewVersion === 'number') {
          payload.previewVersion = withText.previewVersion;
        }
        if (withText.previewKind === 'presentation-pdf') {
          payload.previewUrl = `/api/files/${encodeURIComponent(file_id)}/presentation-preview/content`;
        }
      }
    } else if (status === 'failed' && file.previewError) {
      payload.previewError = file.previewError;
    }
    return res.status(200).json(payload);
  } catch (error) {
    logger.error('[/files/:file_id/preview] Error fetching preview status:', error);
    return res
      .status(500)
      .json({ error: 'Internal Server Error', message: 'Failed to fetch preview status' });
  }
});

router.post(
  '/:file_id/presentation-preview',
  fileAccess,
  generatedFileRelease,
  async (req, res) => {
    try {
      const result = await startPresentationPreview({ req, file: req.fileAccess.file });
      return res.status(result.statusCode).json({
        file_id: req.params.file_id,
        status: result.file?.status ?? 'ready',
        previewKind: result.file?.previewKind,
        previewVersion: result.file?.previewVersion,
      });
    } catch (_error) {
      logger.error('[presentation-preview] failed to start lazy render');
      return res.status(500).json({ message: 'Failed to prepare presentation preview' });
    }
  },
);

router.get(
  '/:file_id/presentation-preview/content',
  fileAccess,
  generatedFileRelease,
  async (req, res) => {
    try {
      return await streamPresentationPreview({ req, res, file: req.fileAccess.file });
    } catch (_error) {
      logger.error('[presentation-preview] failed to stream rendered preview');
      if (!res.headersSent) {
        return res.status(500).send('Failed to stream presentation preview');
      }
    }
  },
);

const SAFE_INLINE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/avif',
  'image/x-icon',
  'application/pdf',
]);

router.get('/:file_id/content', fileAccess, generatedFileRelease, async (req, res) => {
  try {
    const file = req.fileAccess.file;
    res.once('finish', async () => {
      if (res.statusCode < 400)
        await emitSecurityEvent(
          { eventName: 'audit.file.downloaded', outcome: 'success', resourceId: file.file_id },
          req,
        );
    });
    const { getDownloadStream } = getStrategyFunctions(file.source);
    if (!getDownloadStream) {
      return res.status(501).send('Not Implemented');
    }

    const fileStream = await getDownloadStream(req, file.storageKey || file.filepath);
    fileStream.on('error', (streamError) => {
      logger.error('[FILE CONTENT ROUTE] Stream error:', streamError);
    });

    const isSafeInline = SAFE_INLINE_TYPES.has(file.type);
    const disposition = isSafeInline ? 'inline' : 'attachment';
    return await sendStoredFile({
      req,
      res,
      file,
      stream: fileStream,
      setHeaders: () => {
        res.setHeader('Content-Disposition', getContentDisposition(file.filename, disposition));
        res.setHeader(
          'Content-Type',
          isSafeInline ? file.type || 'application/octet-stream' : 'application/octet-stream',
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
      },
    });
  } catch (error) {
    logger.error('[FILE CONTENT ROUTE] Error streaming file:', error);
    if (!res.headersSent) {
      return res.status(500).send('Error streaming file');
    }
  }
});

/**
 * Returns a strategy-managed signed URL for an already-authorized file record.
 */
const getDirectDownloadURL = async ({
  req,
  file,
  customFilename = cleanFileName(file.filename),
}) => {
  const { getDownloadURL } = getStrategyFunctions(file.source);
  if (!getDownloadURL) {
    return null;
  }

  return getDownloadURL({
    req,
    file,
    customFilename,
    contentType: file.type || 'application/octet-stream',
  });
};

// Security allowlist: excludes internal ids, owner/tenant identifiers, and extracted text.
// `filepath` stays included because cached TFile records need it for previews/deletes.
const DOWNLOAD_METADATA_FIELDS = [
  'conversationId',
  'message',
  'file_id',
  'temp_file_id',
  'bytes',
  'model',
  'embedded',
  'filename',
  'filepath',
  'storageKey',
  'storageRegion',
  'object',
  'type',
  'usage',
  'context',
  'source',
  'filterSource',
  'width',
  'height',
  'expiresAt',
  'preview',
  'textFormat',
  'status',
  'previewError',
  'createdAt',
  'updatedAt',
];

const getDownloadFileMetadata = (file) => {
  const rawFile = releasedCodeFileMetadata(
    typeof file.toObject === 'function' ? file.toObject() : file,
  );
  return DOWNLOAD_METADATA_FIELDS.reduce((metadata, field) => {
    if (rawFile[field] !== undefined) {
      metadata[field] = rawFile[field];
    }
    return metadata;
  }, {});
};

router.get('/download-url/:userId/:file_id', fileAccess, generatedFileRelease, async (req, res) => {
  try {
    const { userId, file_id } = req.params;
    logger.debug(`File download URL requested by user ${userId}: ${file_id}`);

    const file = req.fileAccess.file;
    if (checkOpenAIStorage(file.source) && !file.model) {
      logger.warn(
        `File download URL requested by user ${userId} has no associated model: ${file_id}`,
      );
      return res.status(400).send('The model used when creating this file is not available');
    }

    const filename = cleanFileName(file.filename);
    /* A guarded code output is never handed a signed storage URL: the URL would point at a
     * mutable object that no check covers once issued. The client falls back to the verifying
     * download route. */
    const downloadURL =
      checkOpenAIStorage(file.source) || generatedFileReleaseRequired(file)
        ? null
        : await getDirectDownloadURL({ req, file, customFilename: filename });

    if (!downloadURL) {
      logger.debug(
        `File download URL requested by user ${userId} is not supported for source: ${file.source}`,
      );
      return res.status(501).send('Not Implemented');
    }

    await emitSecurityEvent(
      { eventName: 'audit.file.download_authorized', outcome: 'success', resourceId: file.file_id },
      req,
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      url: downloadURL,
      filename,
      type: file.type || 'application/octet-stream',
      metadata: getDownloadFileMetadata(file),
    });
  } catch (error) {
    logger.error('[DOWNLOAD URL ROUTE] Error generating file download URL:', error);
    res.status(500).send('Error generating file download URL');
  }
});

router.get('/download/:userId/:file_id', fileAccess, generatedFileRelease, async (req, res) => {
  try {
    const { userId, file_id } = req.params;
    logger.debug(`File download requested by user ${userId}: ${file_id}`);

    // Access already validated by fileAccess middleware
    const file = req.fileAccess.file;

    if (checkOpenAIStorage(file.source) && !file.model) {
      logger.warn(`File download requested by user ${userId} has no associated model: ${file_id}`);
      return res.status(400).send('The model used when creating this file is not available');
    }

    const { getDownloadStream, getDownloadURL } = getStrategyFunctions(file.source);
    if (!getDownloadStream && !getDownloadURL) {
      logger.warn(
        `File download requested by user ${userId} has no download method implemented: ${file.source}`,
      );
      return res.status(501).send('Not Implemented');
    }

    const setHeaders = () => {
      res.setHeader('Content-Disposition', getContentDisposition(file.filename));
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader(
        'X-File-Metadata',
        encodeURIComponent(JSON.stringify(getDownloadFileMetadata(file))),
      );
    };

    if (checkOpenAIStorage(file.source)) {
      req.body = { model: file.model };
      const endpointMap = {
        [FileSources.openai]: EModelEndpoint.assistants,
        [FileSources.azure]: EModelEndpoint.azureAssistants,
      };
      const { openai } = await getOpenAIClient({
        req,
        res,
        overrideEndpoint: endpointMap[file.source],
      });
      logger.debug(`Downloading file ${file_id} from OpenAI`);
      const passThrough = await getDownloadStream(file_id, openai);
      setHeaders();
      logger.debug(`File ${file_id} downloaded from OpenAI`);

      // Handle both Node.js and Web streams
      const stream =
        passThrough.body && typeof passThrough.body.getReader === 'function'
          ? Readable.fromWeb(passThrough.body)
          : passThrough.body;

      res.once('finish', async () => {
        if (res.statusCode < 400)
          await emitSecurityEvent(
            { eventName: 'audit.file.downloaded', outcome: 'success', resourceId: file.file_id },
            req,
          );
      });
      stream.pipe(res);
    } else {
      if (
        getDownloadURL &&
        req.query.direct === 'true' &&
        /* Guarded code outputs stream only their verified approved bytes; no redirect. */
        !generatedFileReleaseRequired(file)
      ) {
        try {
          const downloadURL = await getDirectDownloadURL({ req, file });
          if (downloadURL) {
            res.setHeader('Cache-Control', 'no-store');
            await emitSecurityEvent(
              {
                eventName: 'audit.file.download_authorized',
                outcome: 'success',
                resourceId: file.file_id,
              },
              req,
            );
            return res.redirect(302, downloadURL);
          }
        } catch (error) {
          logger.warn(
            '[DOWNLOAD ROUTE] Falling back to stream after URL generation failed:',
            error,
          );
        }
      }

      if (!getDownloadStream) {
        logger.warn(
          `File download requested by user ${userId} has no stream method implemented: ${file.source}`,
        );
        return res.status(501).send('Not Implemented');
      }

      const fileStream = await getDownloadStream(req, file.storageKey || file.filepath);

      fileStream.on('error', (streamError) => {
        logger.error('[DOWNLOAD ROUTE] Stream error:', streamError);
      });

      res.once('finish', async () => {
        if (res.statusCode < 400)
          await emitSecurityEvent(
            { eventName: 'audit.file.downloaded', outcome: 'success', resourceId: file.file_id },
            req,
          );
      });
      await sendStoredFile({ req, res, file, stream: fileStream, setHeaders });
    }
  } catch (error) {
    logger.error('[DOWNLOAD ROUTE] Error downloading file:', error);
    res.status(500).send('Error downloading file');
  }
});

router.post('/', async (req, res) => {
  const metadata = req.body;
  let tempFilePath;
  let responseBody;

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    responseBody = body;
    return originalJson(body);
  };

  try {
    tempFilePath = resolveTempUploadPath({
      uploadsPath: req.config.paths.uploads,
      userId: req.user.id,
      filePath: req.file.path,
    });
    req.file.path = tempFilePath;
    filterFile({ req });

    metadata.temp_file_id = metadata.file_id;
    metadata.file_id = req.file_id;

    if (isAssistantsEndpoint(metadata.endpoint)) {
      await processFileUpload({ req, res, metadata });
      await trackSuccessfulUpload({ req, metadata, responseBody });
      return;
    }

    let skipUploadAuth = false;
    try {
      skipUploadAuth = await hasCapability(req.user, SystemCapabilities.MANAGE_AGENTS);
    } catch (err) {
      logger.warn(`[/files] capability check failed, denying bypass: ${err.message}`);
    }

    if (!skipUploadAuth) {
      const denied = await verifyAgentUploadPermission({
        req,
        res,
        metadata,
        getAgent: db.getAgent,
        checkPermission,
      });
      if (denied) {
        return;
      }
    }

    await processAgentFileUpload({ req, res, metadata });
    await trackSuccessfulUpload({ req, metadata, responseBody });
    return;
  } catch (error) {
    logger.error('[/files] Error processing file:', error);

    if (isUploadClassificationError(error)) {
      await trackRejectedClassificationUpload({ req, metadata, error });

      return res.status(error.status).json(buildClassificationErrorPayload(error));
    }

    const uploadErrorResponse = resolveUploadErrorResponse(error, undefined, isFrenchLocale(req));
    const message = uploadErrorResponse?.message ?? resolveUploadErrorMessage(error);
    const httpStatus = resolveUploadErrorHttpStatus(error) ?? 500;
    await trackFailedUpload({ req, metadata, error });

    res.status(httpStatus).json({ ...uploadErrorResponse, message });
  } finally {
    if (tempFilePath) {
      try {
        await fs.unlink(tempFilePath);
      } catch (error) {
        logger.error('[/files] Error deleting file after file processing:', error);
      }
    }
  }
});

module.exports = router;
