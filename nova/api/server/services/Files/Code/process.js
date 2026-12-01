const path = require('path');
const { v4 } = require('uuid');
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const { getCodeBaseURL } = require('@librechat/agents');
const {
  withTimeout,
  getBasePath,
  logAxiosError,
  hasOfficeHtmlPath,
  sanitizeArtifactPath,
  flattenArtifactPath,
  createAxiosInstance,
  getCodeApiAuthHeaders,
  classifyCodeArtifact,
  codeServerHttpAgent,
  codeServerHttpsAgent,
  extractCodeArtifactText,
  getExtractedTextFormat,
  getStorageMetadata,
  unpackSavedFile,
  guardrailsDeploymentEnabled,
  generatedFileWithheldError,
  getGuardrailError,
  screenGeneratedFile,
  isGeneratedFileWithheld,
  withheldOutputCategory,
  buildGeneratedFileRelease,
  describeUnscreenedGeneratedFile,
  buildGeneratedFileUnscreenedRelease,
  isExternalFileURL,
  generatedFileContentPath,
  buildCodeEnvDownloadQuery,
  resolveGeneratedFileClassification,
  buildGeneratedFileClassificationMetadata,
  isStampableOOXMLFilename,
  stampOOXMLDocumentClassification,
  buildCodeArtifactLifecycleMetadata,
  resolveCanonicalWorkspacePath,
  toSandboxWorkspacePath,
} = require('@librechat/api');
const {
  Tools,
  megabyte,
  fileConfig,
  FileContext,
  FileSources,
  imageExtRegex,
  inferMimeType,
  EToolResources,
  EModelEndpoint,
  mergeFileConfig,
  getEndpointFileConfig,
} = require('librechat-data-provider');
const { filterFilesByAgentAccess } = require('~/server/services/Files/permissions');
const {
  getFiles,
  getConvo,
  createFile,
  updateFile,
  claimCodeFile,
  publishCodeFile,
} = require('~/models');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { convertImage } = require('~/server/services/Files/images/convert');
const {
  createPresentationPreview,
  deletePresentationPreview,
} = require('~/server/services/Files/presentation');
const { getRetentionExpiry } = require('~/server/services/Files/retention');
const { determineFileType } = require('~/server/utils');
const {
  createCodeInterpreterMeteringRequest,
  recordCodeInterpreterServiceUsage,
} = require('~/server/services/ServiceUsageService');

const axios = createAxiosInstance();

const withoutRenderedPreview = (file) => {
  if (!file) {
    return file;
  }
  const { renderedPreview: _renderedPreview, ...publicFile } = file;
  return publicFile;
};

/**
 * Screens an output's complete content, as the sandbox produced it, before anything about it
 * is stamped, stored, attached or shown. Resolves `screen: null` when the work is not screened;
 * when that is because the Admin Center turned screening off for the request's classification,
 * `unscreened` describes the output for its unscreened record (never an approval). Rejects with
 * the `GuardrailError` of a refusal or of a check that could not answer; content that cannot
 * be read completely resolves `{ withheld: true }` with its fixed category (never its name).
 *
 * @param {Buffer} buffer
 * @param {string} safeName
 * @returns {Promise<{ screen: import('@librechat/api').GeneratedFileScreen | null, unscreened?: import('@librechat/api').GeneratedFileUnscreened | null, withheld?: boolean, withheldCategory?: import('@librechat/api').WithheldOutputCategory }>}
 */
const screenOutput = async (buffer, safeName) => {
  const detectedType = await determineFileType(buffer, true);
  const mimeType = detectedType?.mime || inferMimeType(safeName, '') || 'application/octet-stream';
  try {
    const screen = await screenGeneratedFile({ buffer, name: safeName, mimeType });
    return {
      screen,
      unscreened: screen ? null : await describeUnscreenedGeneratedFile({ buffer, name: safeName }),
    };
  } catch (error) {
    if (isGeneratedFileWithheld(error)) {
      return {
        screen: null,
        withheld: true,
        withheldCategory: withheldOutputCategory(error, mimeType, safeName),
      };
    }
    throw error;
  }
};

/**
 * With guardrails on, an output that was not screened is never released: no fallback URL to
 * the sandbox copy, no record. A refusal propagates so the tool call fails with it. Only an
 * output that could not be retrieved for screening names a category (`unavailable`); any other
 * failure has none, so its tool call fails closed (see `generatedFilesWithheldError`).
 *
 * @param {unknown} error
 * @param {import('@librechat/api').WithheldOutputCategory} [withheldCategory]
 */
const withheldOutput = (error, withheldCategory) => {
  const failure = getGuardrailError(error);
  if (failure) {
    throw failure;
  }
  return withheldCategory
    ? { file: null, withheld: true, withheldCategory }
    : { file: null, withheld: true };
};

/**
 * The path recorded for an approved output. A signed storage URL (S3, CloudFront) is replaced
 * by Nova's verifying content route: a signed URL points at a mutable object (a later output
 * with the same name overwrites the same key) and cannot be checked once handed out. Reads use
 * the storage key, so the object stays reachable through Nova only.
 */
const releasedOutputPath = ({ saved, storageMetadata, file_id, guardrailRelease }) =>
  guardrailRelease && storageMetadata.storageKey && isExternalFileURL(saved.filepath)
    ? generatedFileContentPath(file_id)
    : saved.filepath;

/**
 * Resolve classification metadata for a code-interpreter output from the
 * conversation's data classification, and optionally stamp MSIP labels into
 * OOXML bytes so the file can be re-uploaded through the normal gate.
 *
 * @param {Object} params
 * @param {ServerRequest} params.req
 * @param {string} [params.conversationId]
 * @param {string} params.filename
 * @param {Buffer} params.buffer
 * @returns {Promise<{ buffer: Buffer, classificationMetadata: Record<string, unknown> }>}
 */
const applyGeneratedFileClassification = async ({ req, conversationId, filename, buffer }) => {
  let conversationClassification =
    req?.body?.dataClassification ?? req?.body?.classification ?? null;

  if (
    (conversationClassification == null || conversationClassification === 'auto') &&
    conversationId &&
    conversationId !== 'new' &&
    typeof getConvo === 'function'
  ) {
    try {
      const conversation = await getConvo(req.user.id, conversationId);
      conversationClassification =
        conversation?.dataClassification ?? conversation?.classification ?? null;
    } catch (error) {
      logger.warn(
        `[applyGeneratedFileClassification] Failed to load conversation ${conversationId} for classification inheritance`,
        error,
      );
    }
  }

  const generatedClassification = resolveGeneratedFileClassification(conversationClassification, {
    config: req?.config?.documentClassification,
  });
  const classificationMetadata = buildGeneratedFileClassificationMetadata(generatedClassification);

  if (!isStampableOOXMLFilename(filename)) {
    return { buffer, classificationMetadata };
  }

  try {
    const stampedBuffer = await stampOOXMLDocumentClassification(buffer, generatedClassification);
    return { buffer: stampedBuffer, classificationMetadata };
  } catch (error) {
    logger.warn(
      `[applyGeneratedFileClassification] Failed to stamp MSIP classification on "${filename}"`,
      error,
    );
    return { buffer, classificationMetadata };
  }
};

/**
 * Creates a fallback download URL response when file cannot be processed locally.
 * Used when: file exceeds size limit, storage strategy unavailable, or download error occurs.
 * @param {Object} params - The parameters.
 * @param {string} params.name - The filename.
 * @param {string} params.session_id - The code execution session ID.
 * @param {string} params.id - The file ID from the code environment.
 * @param {string} params.conversationId - The current conversation ID.
 * @param {string} params.toolCallId - The tool call ID that generated the file.
 * @param {string} params.messageId - The current message ID.
 * @param {number} params.expiresAt - Expiration timestamp (24 hours from creation).
 * @returns {Object} Fallback response with download URL.
 */
const createDownloadFallback = ({
  id,
  name,
  messageId,
  expiresAt,
  session_id,
  toolCallId,
  conversationId,
}) => {
  const basePath = getBasePath();
  return {
    filename: name,
    filepath: `${basePath}/api/files/code/download/${session_id}/${id}`,
    expiresAt,
    conversationId,
    toolCallId,
    messageId,
  };
};

/**
 * Hard ceiling on the deferred preview rendering (HTML extraction + DB
 * update). The inner office-render path already has its own 12s timeout
 * and a concurrency-limited queue; this is the outer guard that catches
 * pathological cases where queue wait + render + DB write would
 * otherwise hang the file in `status: 'pending'` indefinitely.
 *
 * If the timeout fires the record is updated to `status: 'failed'`
 * with `previewError: 'timeout'` and the UI shows download-only.
 */
const PREVIEW_FINALIZE_TIMEOUT_MS = 60_000;

/**
 * Render the inline HTML preview for a code-execution file (or plain
 * text for non-office buckets that still benefit from caching), then
 * atomically transition the DB record to `status: 'ready'` (with
 * `text`/`textFormat`) or `status: 'failed'` (with `previewError`).
 *
 * Decoupled from `processCodeOutput` so the agent's final response is
 * not blocked on potentially slow office rendering. The caller fires
 * this without awaiting; promises continue running after the HTTP
 * response closes (Node doesn't kill them) and the frontend learns of
 * completion via the `attachment` update SSE event (if the stream is
 * still open) or via React Query polling otherwise. Process restart
 * is the only thing that can lose progress — covered by the boot-time
 * orphan sweep.
 *
 * @param {object} params
 * @param {Buffer} params.buffer - The full downloaded file contents,
 *   bounded by the server's `fileSizeLimit` config (defaults far above
 *   the 1MB extractor cap). The buffer is captured by the closure
 *   returned in `{ finalize }`, so when many office files queue behind
 *   the inner concurrency limiter (cap 2), all queued buffers stay
 *   resident until each one's slot frees. For a tool result emitting
 *   N office files, peak heap usage from this path is up to
 *   `N * fileSizeLimit`. Acceptable for typical agent runs (a handful
 *   of files at a few hundred KB each); pathological cases are bounded
 *   by the inner per-file 12s timeout and the outer 60s render cap.
 * @param {string} params.leafName - Basename for classification.
 * @param {string} params.mimeType - Detected/inferred MIME.
 * @param {string} params.category - Classifier output.
 * @param {string} params.file_id - The DB record key for the update.
 * @param {string} [params.previewRevision] - Generation marker stamped
 *   by the immediate persist step. The DB commit is conditional on
 *   this — if a newer emit (cross-turn filename reuse) has rotated
 *   the revision before this render finishes, `updateFile` returns
 *   null and the stale render is silently discarded rather than
 *   overwriting the newer record.
 * @returns {Promise<MongoFile | null>} The post-update record on
 *   success; `null` if the DB update itself failed (extraction failure
 *   is reflected as `status: 'failed'`, not a thrown error) or if the
 *   `previewRevision` guard rejected the write.
 */
const finalizePreview = async ({
  buffer,
  leafName,
  mimeType,
  category,
  file_id,
  previewRevision,
  source,
  userId,
  tenantId,
  req,
  previousRenderedPreview,
}) => {
  let text = null;
  let previewError;
  let renderedPreview = null;
  let renderedPreviewPromise = Promise.resolve(null);
  try {
    const createPdf =
      category === 'pptx'
        ? await createPresentationPreview({
            source,
            userId,
            tenantId,
            fileId: file_id,
            previewRevision,
          })
        : null;
    renderedPreviewPromise = createPdf
      ? createPdf(buffer).catch((error) => {
          logger.warn('[finalizePreview] Presentation PDF generation failed', {
            file_id,
            reason: error instanceof Error ? error.name : 'unknown',
          });
          return null;
        })
      : Promise.resolve(null);
    [text, renderedPreview] = await withTimeout(
      Promise.all([
        extractCodeArtifactText(buffer, leafName, mimeType, category),
        renderedPreviewPromise,
      ]),
      PREVIEW_FINALIZE_TIMEOUT_MS,
      `Preview extraction exceeded ${PREVIEW_FINALIZE_TIMEOUT_MS}ms`,
    );
  } catch (_error) {
    /* `extractCodeArtifactText` swallows its own errors and returns null,
     * so the only way to reach here is a `withTimeout` rejection — i.e.
     * the queue + render combined exceeded the outer 60s ceiling. */
    previewError = 'timeout';
    logger.warn(
      `[finalizePreview] ${file_id}: extraction timed out after ${PREVIEW_FINALIZE_TIMEOUT_MS}ms`,
    );
    void renderedPreviewPromise.then((lateRenderedPreview) => {
      if (!lateRenderedPreview) {
        return;
      }
      return deletePresentationPreview({
        req,
        renderedPreview: lateRenderedPreview,
        ownerId: userId,
        tenantId,
      }).catch(() => {
        logger.warn('[presentation-preview] late derivative cleanup failed');
      });
    });
  }
  /* HTML-or-null contract (PR #12934): null result on an office file
   * must NOT fall back to plain text — surface as failed. Caller gates
   * on `hasOfficeHtmlPath`, so reaching here always means office. */
  const textFormat = getExtractedTextFormat(leafName, mimeType, text);
  const failed = text == null && renderedPreview == null;
  const status = failed ? 'failed' : 'ready';
  let previewKind = null;
  if (renderedPreview) {
    previewKind = 'presentation-pdf';
  } else if (text) {
    previewKind = 'html';
  }
  if (failed && !previewError) {
    previewError = 'parser-error';
  }
  try {
    /* Conditional update: commit only if `previewRevision` still
     * matches what the immediate persist step stamped. If a newer
     * emit has rotated the revision (cross-turn filename reuse),
     * `updateFile` returns null and the stale render is silently
     * discarded. (Codex P1 review on PR #12957.) */
    const updated = await updateFile(
      {
        file_id,
        text,
        textFormat,
        status,
        previewError: failed ? previewError : null,
        previewKind,
        previewVersion: renderedPreview?.version ?? null,
        renderedPreview,
      },
      previewRevision ? { previewRevision } : undefined,
    );
    if (!updated && previewRevision) {
      logger.debug(
        `[finalizePreview] ${file_id}: stale render skipped — newer emit has superseded revision ${previewRevision}`,
      );
      await deletePresentationPreview({ req, renderedPreview, ownerId: userId, tenantId }).catch(
        () => undefined,
      );
    }
    if (updated && previousRenderedPreview) {
      await deletePresentationPreview({
        req,
        renderedPreview: previousRenderedPreview,
        ownerId: userId,
        tenantId,
      }).catch(() => undefined);
    }
    return withoutRenderedPreview(updated);
  } catch (error) {
    logger.error(
      `[finalizePreview] ${file_id}: failed to persist preview result: ${error?.message ?? error}`,
    );
    if (renderedPreview) {
      await deletePresentationPreview({
        req,
        renderedPreview,
        ownerId: userId,
        tenantId,
      }).catch(() => {
        logger.warn('[presentation-preview] uncommitted derivative cleanup failed');
      });
    }
    return null;
  }
};

const clearObsoletePresentationPreview = async ({ req, file, previousRenderedPreview }) => {
  if (!previousRenderedPreview) {
    return;
  }
  try {
    await deletePresentationPreview({
      req,
      renderedPreview: previousRenderedPreview,
      ownerId: file.user,
      tenantId: file.tenantId,
    });
    await updateFile({ file_id: file.file_id, renderedPreview: null }, { filepath: file.filepath });
  } catch (_error) {
    logger.warn('[presentation-preview] obsolete derivative cleanup deferred');
  }
};

/**
 * Run the background `finalize` thunk returned by `processCodeOutput`
 * and route the resolved record to the caller's emit logic. Shared
 * between `callbacks.js` (chat-completions + Open Responses) and
 * `tools.js` (direct tool endpoint) so the fire-and-forget pattern
 * doesn't drift across callsites.
 *
 * `onResolved` receives the post-update DB record and is the only piece
 * that varies — chat-completions writes the legacy `attachment` SSE
 * event, Open Responses writes the spec-shaped `librechat:attachment`
 * event with a sequence number, and the direct tool endpoint has no
 * stream to write to (caller passes a no-op).
 *
 * The catch path is the safety net for unexpected programming errors
 * inside `finalizePreview` ONLY. The function is designed to never
 * throw (extraction and DB failures are translated to `status: 'failed'`
 * inside it), but a ref error or future regression would otherwise
 * leave the DB record stuck at `'pending'` until the boot-time orphan
 * sweep — potentially hours away on a stable server. We attempt a
 * best-effort `updateFile` to mark the record `'failed'` with
 * `previewError: 'unexpected'` so the UI stops polling and the
 * next-turn LLM context surfaces the failure.
 *
 * `onResolved` errors are deliberately isolated in their own try/catch.
 * Without that isolation, a transient transport-side failure (SSE write
 * race after the stream closed, an emitter listener throwing) would
 * propagate into the finalize catch and downgrade an *already-resolved*
 * record to `failed` with `previewError: 'unexpected'` — surfacing
 * "preview unavailable" in the UI even though extraction succeeded
 * and the file is on disk. The emit failure is logged but the DB
 * record stays at whatever `finalizePreview` wrote (typically
 * `'ready'`), so the polling layer / next page load still sees the
 * resolved preview.
 *
 * @param {object} params
 * @param {(() => Promise<object | null>) | undefined} params.finalize - The
 *   thunk returned by `processCodeOutput`. No-op when undefined.
 * @param {string | undefined} params.fileId - DB key for the failure
 *   marker; if absent the catch only logs.
 * @param {string | undefined} [params.previewRevision] - Generation
 *   marker stamped by the immediate persist step. The defensive
 *   `updateFile` in the catch is conditional on this — if a newer
 *   emit has rotated the revision, the stale failure marker is
 *   silently discarded so a programming error from an older render
 *   doesn't override a newer turn's record.
 * @param {(updated: object) => void} [params.onResolved] - Called once
 *   on success with the post-update record.
 */
const runPreviewFinalize = ({ finalize, fileId, previewRevision, onResolved }) => {
  if (typeof finalize !== 'function') {
    return;
  }
  finalize()
    .then((updated) => {
      if (!updated || !onResolved) {
        return;
      }
      /* Isolated try/catch — a throw inside `onResolved` (transport-side
       * SSE write race, emitter listener error) MUST NOT propagate to
       * the outer `.catch`, which would downgrade an already-resolved
       * record to `failed` with `previewError: 'unexpected'`.
       * Extraction succeeded at this point and `finalizePreview` has
       * already persisted the terminal status; the polling layer / next
       * page load will surface the resolved preview even if this turn's
       * SSE emit didn't land. */
      try {
        onResolved(withoutRenderedPreview(updated));
      } catch (emitError) {
        logger.error(
          `[runPreviewFinalize] onResolved threw for ${fileId}; record stays at the finalized status:`,
          emitError,
        );
      }
    })
    .catch((error) => {
      logger.error('Error rendering deferred preview:', error);
      if (!fileId) {
        return;
      }
      updateFile(
        {
          file_id: fileId,
          status: 'failed',
          previewError: 'unexpected',
        },
        previewRevision ? { previewRevision } : undefined,
      ).catch((updateErr) => {
        logger.error(
          `[runPreviewFinalize] also failed to mark ${fileId} as failed after error:`,
          updateErr,
        );
      });
    });
};

/**
 * Describes one screened output before anything about it is written: its sanitized name, type
 * and the bytes to store. `buildMetadata` receives the previous record's metadata, if any.
 *
 * @param {Object} params
 * @returns {Promise<Object>} The output, as `stageOutput` and `deferOutput` take it.
 */
const describeOutput = async (params) => {
  const { req, name, buffer, picture } = params;
  const fileExt = path.extname(name).toLowerCase();
  const isImage = Boolean(fileExt) && imageExtRegex.test(name);
  let mimeType = `image/${req.config.imageOutputType}`;
  if (picture) {
    // A screened picture is stored as it is (see `stageOutput`), in the format screening read.
    mimeType = `image/${picture.format}`;
  } else if (!isImage) {
    const detectedType = await determineFileType(buffer, true);
    mimeType = detectedType?.mime || inferMimeType(name, '') || 'application/octet-stream';
  }
  return { ...params, fileExt, isImage, mimeType };
};

/**
 * The stored object a record points at. An approved output in external storage records Nova's
 * content route, the same for every version, so its storage key identifies the object.
 */
const storedObjectOf = (file) =>
  file.storageKey ? { storageKey: file.storageKey } : { filepath: file.filepath };

/** Removes a stored object no record points at. Best effort: such an object is never served. */
const deleteStoredObject = async (req, stored) => {
  try {
    const { deleteFile } = getStrategyFunctions(stored.source);
    if (deleteFile) {
      await deleteFile(req, stored);
    }
  } catch (_error) {
    // Storage errors can name the object; it has no record, so nothing serves it.
    logger.warn('[code-output] Cleanup of an unreferenced stored object failed');
  }
};

/**
 * Claims an output's record and stores its bytes, without approving or listing anything: the
 * claim is a placeholder without an approval (claiming a name an existing record holds leaves
 * that record untouched), and no record points at the stored bytes until `record` is written.
 * Resolves the handle `commitCodeOutputs` drives; `persistOutput` publishes it at once, as code
 * outputs always were.
 *
 * With `fresh` (a guarded batch), a reused name is stored under a new key, so the approved
 * object it replaces is neither overwritten nor removed before the whole batch commits
 * (`retire`); a batch that does not commit removes only what it stored itself (`discard`).
 *
 * @param {Object} output - From `describeOutput`.
 * @param {{ fresh?: boolean }} [options]
 * @returns {Promise<{ result: object, record?: object, publish?: () => Promise<unknown>, retire: (replaced?: object | null) => Promise<void>, discard: () => Promise<void> }>}
 */
const stageOutput = async (output, { fresh = false } = {}) => {
  const {
    req,
    name,
    safeName,
    fileExt,
    isImage,
    buffer,
    mimeType,
    logPrefix,
    messageId,
    toolCallId,
    picture,
    unavailable,
    buildMetadata,
    formattedDate,
    conversationId,
    guardrailRelease,
    endpointFileConfig,
  } = output;
  const appConfig = req.config;

  /**
   * Atomically claim a file_id for this (filename, conversationId, context) tuple.
   * Uses $setOnInsert so concurrent calls for the same filename converge on
   * a single record instead of creating duplicates (TOCTOU race fix).
   *
   * Claim by `safeName` (not raw `name`) so the claim and the eventual
   * `createFile` agree on the filename column — otherwise weird inputs
   * (e.g. `"proj name/file@v1.txt"`) would claim under the raw name and
   * then write under the sanitized one, leaving the claim row orphaned.
   */
  const newFileId = v4();
  const claimed = await claimCodeFile({
    filename: safeName,
    conversationId,
    file_id: newFileId,
    user: req.user.id,
    tenantId: req.user.tenantId,
  });
  const file_id = claimed.file_id;
  const isUpdate = file_id !== newFileId;

  if (isUpdate) {
    logger.debug(
      `${logPrefix} Updating existing file "${safeName}" (${file_id}) instead of creating duplicate`,
    );
  }

  /** @type {Object | undefined} What this call stored, for `discard`. */
  let stored;
  const owner = { file_id, user: req.user.id, tenantId: req.user.tenantId };
  const discard = async () => {
    if (!fresh) {
      return;
    }
    if (stored) {
      await deleteStoredObject(req, stored);
    }
    if (!isUpdate) {
      // Only an unwritten claim has no path; a concurrent batch may since have published it.
      await mongoose.models.File.deleteOne({ file_id, filepath: { $exists: false } }).catch(() => {
        logger.warn('[code-output] Cleanup of an unused claim failed');
      });
    }
  };

  try {
    /**
     * Preserve the original `messageId` on update. Each `processCodeOutput`
     * call would otherwise overwrite it with the current run's run id, which
     * decouples the file from the assistant message that originally created
     * it. `getCodeGeneratedFiles` filters by `messageId IN <thread>`, so a
     * stale id (e.g. from a later regeneration / failed re-read attempt)
     * silently excludes the file from priming on subsequent turns.
     */
    const persistedMessageId = isUpdate ? (claimed.messageId ?? messageId) : messageId;
    const storageId = fresh && isUpdate ? `${file_id}__${v4()}` : file_id;
    const metadata = buildMetadata(claimed.metadata);
    let file;
    let result;
    /** Removes the presentation derivative of the version this write replaced, if any. */
    let clearPreview = async () => undefined;

    if (isImage && guardrailRelease && !picture) {
      // An approved image is only ever a picture screening validated; anything else is withheld.
      return { result: unavailable(), retire: clearPreview, discard };
    }

    if (isImage && picture) {
      /* A screened picture is stored exactly as it was screened: never resized or converted, so
       * the approval, which binds these bytes, describes what is served. */
      const { saveBuffer } = getStrategyFunctions(appConfig.fileStrategy);
      if (!saveBuffer) {
        return { result: unavailable(), retire: clearPreview, discard };
      }
      const usage = isUpdate ? (claimed.usage ?? 0) + 1 : 1;
      const saved = unpackSavedFile(
        await saveBuffer({
          userId: req.user.id,
          buffer,
          fileName: `${storageId}${fileExt}`,
          tenantId: req.user.tenantId,
        }),
      );
      stored = { ...owner, ...saved, source: appConfig.fileStrategy };
      const storageMetadata = getStorageMetadata({
        filepath: saved.filepath,
        source: appConfig.fileStrategy,
        storageKey: saved.storageKey,
        storageRegion: saved.storageRegion,
      });
      const released = releasedOutputPath({ saved, storageMetadata, file_id, guardrailRelease });
      file = {
        filepath:
          usage > 1 && released === saved.filepath ? `${released}?v=${Date.now()}` : released,
        ...storageMetadata,
        file_id,
        messageId: persistedMessageId,
        usage,
        filename: safeName,
        conversationId,
        user: req.user.id,
        tenantId: req.user.tenantId,
        type: mimeType,
        bytes: buffer.length,
        width: picture.width,
        height: picture.height,
        createdAt: isUpdate ? claimed.createdAt : formattedDate,
        updatedAt: formattedDate,
        source: appConfig.fileStrategy,
        context: FileContext.execute_code,
        metadata,
        ...(await getRetentionExpiry(req)),
      };
      result = { file: { ...file, messageId, toolCallId } };
    } else if (isImage) {
      const usage = isUpdate ? (claimed.usage ?? 0) + 1 : 1;
      const _file = await convertImage(req, buffer, 'high', `${storageId}${fileExt}`);
      stored = { ...owner, ..._file, source: appConfig.fileStrategy };
      const filepath = usage > 1 ? `${_file.filepath}?v=${Date.now()}` : _file.filepath;
      const storageMetadata = getStorageMetadata({
        filepath: _file.filepath,
        source: appConfig.fileStrategy,
        storageKey: _file.storageKey,
        storageRegion: _file.storageRegion,
      });
      file = {
        ..._file,
        filepath,
        ...storageMetadata,
        file_id,
        messageId: persistedMessageId,
        usage,
        filename: safeName,
        conversationId,
        user: req.user.id,
        tenantId: req.user.tenantId,
        type: mimeType,
        createdAt: isUpdate ? claimed.createdAt : formattedDate,
        updatedAt: formattedDate,
        source: appConfig.fileStrategy,
        context: FileContext.execute_code,
        metadata,
        ...(await getRetentionExpiry(req)),
      };
      result = { file: { ...file, messageId, toolCallId } };
    } else {
      const { saveBuffer } = getStrategyFunctions(appConfig.fileStrategy);
      if (!saveBuffer) {
        logger.warn(
          `${logPrefix} saveBuffer not available for strategy ${appConfig.fileStrategy}; no stored copy`,
        );
        return { result: unavailable(), retire: clearPreview, discard };
      }

      /** Check MIME type support - for code-generated files, we're lenient but log unsupported types */
      const isSupportedMimeType = fileConfig.checkType(
        mimeType,
        endpointFileConfig.supportedMimeTypes,
      );
      if (!isSupportedMimeType) {
        logger.warn(
          `${logPrefix} File "${name}" has unsupported MIME type "${mimeType}", proceeding with storage but may not be usable as tool resource`,
        );
      }

      /* Compose the storage key here, after `file_id` is known, so the
       * `flattenArtifactPath` cap budget can be calculated against the
       * actual prefix length. The full key has to fit in one filesystem
       * path component (NAME_MAX = 255 on most filesystems); without this
       * cap, deeply-nested artifact paths whose individual segments were
       * within bounds can still produce a flat form that overflows once
       * `${file_id}__` is prepended, causing `ENAMETOOLONG` inside
       * saveBuffer and falling back to a download URL. The 255 figure is
       * the conservative cross-platform NAME_MAX (Linux ext4, NTFS, APFS).
       * A fresh key keeps the `${file_id}__` prefix storage recovery matches on.
       */
      const NAME_MAX = 255;
      const flatName = flattenArtifactPath(safeName, NAME_MAX - storageId.length - 2);
      const fileName = `${storageId}__${flatName}`;
      const saved = unpackSavedFile(
        await saveBuffer({
          userId: req.user.id,
          buffer,
          fileName,
          fileId: file_id,
          basePath: 'uploads',
          tenantId: req.user.tenantId,
        }),
      );
      stored = { ...owner, ...saved, source: appConfig.fileStrategy };
      const storageMetadata = getStorageMetadata({
        filepath: saved.filepath,
        source: appConfig.fileStrategy,
        storageKey: saved.storageKey,
        storageRegion: saved.storageRegion,
      });
      const filepath = releasedOutputPath({ saved, storageMetadata, file_id, guardrailRelease });

      /* `classifyCodeArtifact` and `extractCodeArtifactText` make
       * extension/bare-name decisions on the input string. With the
       * path-preserving sanitizer they can now receive a nested path like
       * `reports.v1/Makefile`, which the classifier's `extensionOf` reads
       * as `v1/Makefile` (the slice after the dot in the directory name)
       * and the bare-name branch rejects because it sees a `.` anywhere in
       * the string. Result: extensionless artifacts under dotted folders
       * (Makefile, Dockerfile, etc.) get misclassified as `other` and
       * skip text extraction. Pass the basename so classification matches
       * what it would have gotten with the old flat-name flow. */
      const leafName = path.basename(safeName);
      const category = classifyCodeArtifact(leafName, mimeType);

      /* Office-bucket files (DOCX/XLSX/XLS/ODS/CSV/PPTX) route through
       * `bufferToOfficeHtml` which is CPU-heavy. Persist the record now
       * with `status: 'pending'` and `text: null` so the agent's response
       * isn't blocked, then return a `finalize` thunk the caller can run
       * in the background. Non-office files have cheap or no extraction
       * — run it inline so the caller gets a fully-resolved record
       * without juggling a finalize step. */
      const expectsPreview = hasOfficeHtmlPath(leafName, mimeType);

      const baseFile = {
        file_id,
        filepath,
        ...storageMetadata,
        messageId: persistedMessageId,
        object: 'file',
        filename: safeName,
        type: mimeType,
        conversationId,
        user: req.user.id,
        tenantId: req.user.tenantId,
        bytes: buffer.length,
        updatedAt: formattedDate,
        metadata,
        source: appConfig.fileStrategy,
        context: FileContext.execute_code,
        usage: isUpdate ? (claimed.usage ?? 0) + 1 : 1,
        createdAt: isUpdate ? claimed.createdAt : formattedDate,
        ...(await getRetentionExpiry(req)),
      };

      if (expectsPreview) {
        /* Persist with `status: 'pending'` and explicit
         * `text: null` / `textFormat: null` so an update that previously
         * had cached text gets cleared. The deferred finalize transitions
         * to 'ready' (with text/textFormat) or 'failed' (with
         * previewError).
         *
         * `previewRevision` is a fresh UUID stamped on every emit. The
         * deferred finalize's `updateFile` is conditional on this — if
         * a newer turn (cross-turn filename reuse) has rotated the
         * revision before this render finishes, the stale render is
         * silently discarded rather than overwriting the newer record.
         * (Codex P1 review on PR #12957.) */
        const previewRevision = v4();
        file = {
          ...baseFile,
          text: null,
          textFormat: null,
          status: 'pending',
          previewError: null,
          previewRevision,
          previewKind: null,
          previewVersion: null,
          renderedPreview: claimed.renderedPreview ?? null,
        };
        result = {
          file: withoutRenderedPreview({ ...file, messageId, toolCallId }),
          finalize: () =>
            finalizePreview({
              buffer,
              leafName,
              mimeType,
              category,
              file_id,
              previewRevision,
              source: appConfig.fileStrategy,
              userId: req.user.id,
              tenantId: req.user.tenantId,
              req,
              previousRenderedPreview: claimed.renderedPreview,
            }),
          previewRevision,
        };
      } else {
        /* Non-office path: extraction is cheap (utf8 decode, parseDocument
         * for PDF/ODT, or null for binaries). Run inline and return a
         * fully-resolved record — no `finalize` needed. */
        const text = await extractCodeArtifactText(buffer, leafName, mimeType, category);
        /* `textFormat` accompanies `text` so the client can gate
         * office-HTML-bucket routing on a trusted signal — clients MUST
         * NOT inject `text` into the iframe as HTML unless `textFormat ===
         * 'html'`. RAG-uploaded `.docx` etc. arrive with plain text from
         * mammoth.extractRawText and would otherwise be hijacked by the
         * extension-based office routing into the HTML-injection path
         * (Codex P1 review on PR #12934). null on extract failure — the
         * client treats absence as 'text' for safety. */
        const textFormat = getExtractedTextFormat(leafName, mimeType, text);
        file = {
          ...baseFile,
          // Always set explicitly so an update which produces a binary or
          // oversized artifact clears any previously cached text — createFile
          // uses findOneAndUpdate with $set semantics.
          text: text ?? null,
          textFormat: textFormat ?? null,
          // Clear deferred-preview lifecycle fields in case the prior emit
          // at this (filename, conversationId) was an office file —
          // otherwise stale `pending`/`failed` would persist and the client
          // would render the wrong state for the now non-office artifact.
          status: null,
          previewError: null,
          previewRevision: null,
          previewKind: null,
          previewVersion: null,
          renderedPreview: claimed.renderedPreview ?? null,
        };
        result = { file: withoutRenderedPreview({ ...file, messageId, toolCallId }) };
        clearPreview = (previousRenderedPreview) =>
          clearObsoletePresentationPreview({ req, file, previousRenderedPreview });
      }
    }

    const written = file;
    return {
      result,
      record: written,
      publish: () => createFile(written, true),
      /**
       * Once this write is committed: clears what belonged only to the version it replaced
       * (`claimed` unless the commit names the record it actually replaced). A replaced object is
       * removed only if no record points at it any more.
       */
      retire: async (replaced = claimed) => {
        await clearPreview(replaced?.renderedPreview);
        if (!fresh || !replaced?.filepath) {
          return;
        }
        const object = storedObjectOf(replaced);
        try {
          if (await mongoose.models.File.exists(object)) {
            return;
          }
        } catch (_error) {
          logger.warn('[code-output] A replaced object was kept: its references could not be read');
          return;
        }
        await deleteStoredObject(req, {
          ...owner,
          filepath: replaced.filepath,
          storageKey: replaced.storageKey,
          storageRegion: replaced.storageRegion,
          source: replaced.source ?? appConfig.fileStrategy,
        });
      },
      discard,
    };
  } catch (error) {
    await discard();
    throw error;
  }
};

/** Stores and records one output at once: the unguarded path and Nova's direct tool calls. */
const persistOutput = async (output) => {
  const staged = await stageOutput(output);
  if (!staged.publish) {
    return staged.result;
  }
  await staged.publish();
  await staged.retire();
  return staged.result;
};

/**
 * A screened output whose storage waits for its whole batch (`commitCodeOutputs`). `inspection`
 * is the attachment the release would carry, without the ids and paths storage assigns, so the
 * tool's guarded event buffer can inspect its metadata before anything is written.
 */
const deferOutput = (output) => ({
  pending: {
    inspection: {
      filename: output.safeName,
      type: output.mimeType,
      bytes: output.buffer.length,
      conversationId: output.conversationId,
      messageId: output.messageId,
      toolCallId: output.toolCallId,
      context: FileContext.execute_code,
      metadata: output.buildMetadata(undefined),
    },
    stage: () => stageOutput(output, { fresh: true }),
  },
});

/** MongoDB refuses a transaction on a deployment without one (a standalone server). */
const isTransactionUnavailable = (error) =>
  error?.code === 20 ||
  /transaction numbers are only allowed|does not support transactions/i.test(error?.message ?? '');

/**
 * Writes a batch's records so that all of them take effect or none does, and resolves the
 * records they replaced. One record is a single atomic write. Several are written in one
 * MongoDB transaction: no record of the batch can be read, listed or served before all are
 * committed, and an aborted or interrupted commit leaves every previous version as it was.
 *
 * Runtime requirement: a deployment that supports transactions (a replica set, or a managed
 * service with multi-document transactions). Without one, a batch of several outputs is refused
 * (fails closed); it is never written record by record.
 */
const publishRecords = async (records) => {
  if (records.length === 1) {
    return [await publishCodeFile(records[0])];
  }
  const session = await mongoose.startSession();
  try {
    let replaced = [];
    await session.withTransaction(async () => {
      // A retried transaction starts over.
      replaced = [];
      for (const record of records) {
        replaced.push(await publishCodeFile(record, { session }));
      }
    });
    return replaced;
  } finally {
    await session.endSession();
  }
};

/**
 * Whether a failed record write may have been applied anyway.
 *
 * A failed transaction is aborted unless the driver labels its commit outcome unknown
 * (`UnknownTransactionCommitResult`). A single write has no abort to rely on: after a lost
 * acknowledgement or a write-concern timeout the modification stays applied (MongoDB does not
 * undo it), and a retried write may report the retry's error rather than the first attempt's.
 * So a single write counts as possibly applied unless the driver reports that no attempt wrote
 * (`NoWritesPerformed`). Misjudging this the other way would delete the object of an approved
 * record; this way, at worst an unwritten output's object is kept, unreferenced.
 */
const outcomeMayBeCommitted = (error, records) =>
  records.length === 1
    ? error?.hasErrorLabel?.('NoWritesPerformed') !== true
    : error?.hasErrorLabel?.('UnknownTransactionCommitResult') === true;

/**
 * What a commit that reported a failure left behind, read from every record of the batch, each
 * naming the batch's own new object: `intact` when all are there (applied after all, its outcome
 * lost in transit), `partial` when some are (applied, then partly replaced by a newer version),
 * `absent` when none is, `unknown` when they cannot be read. The batch is atomic, so any one
 * record found means all were committed; a missing one was replaced, not left out.
 */
const committedState = async (records) => {
  try {
    const found = await Promise.all(
      records.map((record) =>
        mongoose.models.File.exists({ file_id: record.file_id, ...storedObjectOf(record) }),
      ),
    );
    const present = found.filter(Boolean).length;
    if (present === records.length) {
      return 'intact';
    }
    return present > 0 ? 'partial' : 'absent';
  } catch (_error) {
    return 'unknown';
  }
};

/**
 * Commits one guarded batch of outputs (`deferStorage`), each screened in full and the batch's
 * events approved, so either every output is recorded and released or none is.
 *
 * Every output is stored first under its own new key, with no record pointing at it; the
 * records are then written together (`publishRecords`). A storage failure, or a record failure
 * known not to have applied, removes what this batch stored and fails with `file_withheld`; no
 * record of the batch was written, so a previously approved output of the same name keeps its
 * record and object, whether or not that cleanup succeeds. Replaced objects are removed only after the batch commits.
 *
 * A failed commit is read back record by record (`committedState`) before anything is removed:
 * only a definite failure (`outcomeMayBeCommitted`) with no record of the batch present discards
 * its objects. A commit that may have applied (lost acknowledgement, write-concern failure, any
 * single write not reported unwritten, unreadable or partly replaced records) keeps every object
 * and is withheld; one found applied in full is released.
 *
 * @param {Array<{ stage: () => Promise<object> }>} pending - From `deferOutput`.
 * @returns {Promise<object[]>} Each output's result, in order, as `processCodeOutput` returns it.
 */
const commitCodeOutputs = async (pending) => {
  /** The batch fails closed as a whole; the log line carries the user's error reference. */
  const withheld = (cause) =>
    generatedFileWithheldError({ cause, outputs: pending.length, withheld: pending.length });
  const staging = await Promise.allSettled(pending.map(({ stage }) => stage()));
  const handles = [];
  for (const outcome of staging) {
    if (outcome.status === 'fulfilled') {
      handles.push(outcome.value);
    }
  }
  if (handles.length !== pending.length || handles.some(({ publish }) => !publish)) {
    await Promise.allSettled(handles.map(({ discard }) => discard()));
    logger.warn('[code-output] A guarded output could not be stored; none of the batch released');
    throw withheld('storage');
  }
  const records = handles.map(({ record }) => record);
  /** @type {Array<object | null>} */
  let replaced;
  try {
    replaced = await publishRecords(records);
  } catch (error) {
    const state = await committedState(records);
    if (state === 'absent' && !outcomeMayBeCommitted(error, records)) {
      await Promise.allSettled(handles.map(({ discard }) => discard()));
      const transactionUnavailable = isTransactionUnavailable(error);
      logger.warn(
        transactionUnavailable
          ? '[code-output] A guarded batch needs database transactions; none of the batch released'
          : '[code-output] A guarded output could not be recorded; none of the batch released',
      );
      throw withheld(transactionUnavailable ? 'transaction_unavailable' : 'record');
    }
    if (state !== 'intact') {
      // Content-free. Every object stays: a committed record may point at it. (The object of a
      // record replaced since is retired by the request that replaced it, or left unreferenced.)
      logger.error(
        `[code-output] A guarded batch commit has an uncertain outcome (${state}); withheld`,
      );
      throw withheld('commit_uncertain');
    }
    // Committed after all; the versions it replaced are unknown, so their objects are kept.
    replaced = records.map(() => null);
  }
  await Promise.allSettled(handles.map(({ retire }, i) => retire(replaced[i])));
  return handles.map(({ result }) => result);
};

/**
 * Process code execution output files — downloads and saves both images
 * and non-image files. All files are saved to local storage with
 * `codeEnvRef` metadata for code env re-upload.
 *
 * Returns a two-part shape so callers can ship the attachment to the
 * client immediately and run preview extraction in the background:
 *   - `file`: persisted metadata (file is on disk, downloadable, and
 *     has `status: 'pending'` if a preview is still being rendered).
 *   - `finalize` (optional): a thunk returning the deferred preview
 *     result promise. Present only when an inline HTML preview is
 *     expected (office buckets — DOCX/XLSX/XLS/ODS/CSV/PPTX). Caller
 *     decides whether to await or fire-and-forget.
 *
 * Existing fallback paths (size limit, missing storage strategy, error
 * catch) return `{ file }` with no `finalize` — there's nothing to
 * extract.
 *
 * @param {ServerRequest} params.req - The Express request object.
 * @param {string} params.id - The file ID from the code environment.
 * @param {string} params.name - The filename.
 * @param {string} params.toolCallId - The tool call ID that generated the file.
 * @param {string} params.session_id - The code execution session ID.
 * @param {string} params.conversationId - The current conversation ID.
 * @param {string} params.messageId - The current message ID.
 * @param {'complete' | 'incomplete'} [params.generationStatus] - Execution completion state.
 * @param {boolean} [params.deferStorage] - Guarded batches: screen and describe the output but
 *   write nothing; resolves `{ pending }` for `commitCodeOutputs` (see `deferOutput`).
 * @returns {Promise<{ file: MongoFile & { messageId: string, toolCallId: string }, finalize?: () => Promise<MongoFile | null> }>}
 */
const processCodeOutput = async ({
  req,
  id,
  name,
  toolCallId,
  conversationId,
  messageId,
  session_id,
  generationStatus,
  deferStorage = false,
}) => {
  const appConfig = req.config;
  const currentDate = new Date();
  const baseURL = getCodeBaseURL();

  const mergedFileConfig = mergeFileConfig(appConfig.fileConfig);
  const endpointFileConfig = getEndpointFileConfig({
    fileConfig: mergedFileConfig,
    endpoint: EModelEndpoint.agents,
  });
  const fileSizeLimit = endpointFileConfig.fileSizeLimit ?? mergedFileConfig.serverFileSizeLimit;
  /* Deployment-wide: an output that cannot be stored with a release record is withheld, never
   * replaced by the sandbox fallback link, which a guarded deployment does not serve. */
  const guarded = guardrailsDeploymentEnabled();
  /** Whether the sandbox handed over the output's bytes; a failure before that is a retrieval. */
  let retrieved = false;

  try {
    const formattedDate = currentDate.toISOString();
    const authHeaders = await getCodeApiAuthHeaders(req);
    /* Code-output files are always user-private — no skill execution
     * produces a skill-scoped output bucket. The download URL must
     * carry `?kind=user&id=<userId>` so codeapi's `sessionAuth`
     * resolves the matching `<tenant>:user:<userId>` sessionKey. See
     * codeapi #1455 / Phase C. */
    const downloadQuery = buildCodeEnvDownloadQuery({ kind: 'user', id: req.user.id });
    const response = await axios({
      method: 'get',
      url: `${baseURL}/download/${session_id}/${id}${downloadQuery}`,
      responseType: 'arraybuffer',
      headers: {
        'User-Agent': 'LibreChat/1.0',
        ...authHeaders,
      },
      httpAgent: codeServerHttpAgent,
      httpsAgent: codeServerHttpsAgent,
      timeout: 15000,
    });

    const buffer = Buffer.from(response.data, 'binary');
    retrieved = true;

    // Enforce file size limit
    if (buffer.length > fileSizeLimit) {
      if (guarded) {
        logger.warn('[processCodeOutput] Output exceeds the size limit; withheld unscreened');
        return { file: null, withheld: true, withheldCategory: 'too_large' };
      }
      logger.warn(
        `[processCodeOutput] File "${name}" (${(buffer.length / megabyte).toFixed(2)} MB) exceeds size limit of ${(fileSizeLimit / megabyte).toFixed(2)} MB, falling back to download URL`,
      );
      return {
        file: createDownloadFallback({
          id,
          name,
          messageId,
          toolCallId,
          session_id,
          conversationId,
          expiresAt: currentDate.getTime() + 86400000,
        }),
      };
    }

    /* Code-output files belong to the user who ran the execution.
     * SessionKey on codeapi will be `<tenant>:user:<userId>` for these,
     * so cache and access stay user-private. */
    const codeEnvRef = {
      kind: 'user',
      id: req.user.id,
      storage_session_id: session_id,
      file_id: id,
    };

    /* `safeName` keeps the directory structure (`a/b/file.txt` -> `a/b/file.txt`)
     * so the next prime() can place the file at the same nested path in the
     * sandbox; flattening would re-create the bug where every nested artifact
     * collapsed into the root and read_file calls 404'd. The flat-form
     * storage key is composed below once `file_id` is known so we can cap
     * the total length at filesystem NAME_MAX. */
    const safeName = sanitizeArtifactPath(name);
    if (safeName !== name) {
      logger.warn(
        `[processCodeOutput] Filename sanitized: "${name}" -> "${safeName}" | conv=${conversationId}`,
      );
    }

    /* Screen the produced bytes before the inherited classification stamp, which could
     * otherwise replace a marking the content carries in its own properties. */
    const { screen, unscreened, withheld, withheldCategory } = await screenOutput(buffer, safeName);
    if (withheld) {
      return { file: null, withheld: true, withheldCategory };
    }

    const { buffer: classifiedBuffer, classificationMetadata } =
      await applyGeneratedFileClassification({
        req,
        conversationId,
        filename: safeName,
        buffer,
      });
    const guardrailRelease = screen
      ? buildGeneratedFileRelease(screen, classifiedBuffer)
      : undefined;
    const guardrailUnscreened = unscreened
      ? buildGeneratedFileUnscreenedRelease(unscreened, classifiedBuffer)
      : undefined;
    const output = await describeOutput({
      req,
      name,
      safeName,
      buffer: classifiedBuffer,
      messageId,
      toolCallId,
      formattedDate,
      conversationId,
      // Either record makes the output stored byte for byte behind Nova's verifying route.
      guardrailRelease: guardrailRelease ?? guardrailUnscreened,
      picture: screen?.picture ?? unscreened?.picture,
      endpointFileConfig,
      logPrefix: '[processCodeOutput]',
      buildMetadata: (previousMetadata) => ({
        ...classificationMetadata,
        ...buildCodeArtifactLifecycleMetadata({
          artifactPath: name,
          buffer: classifiedBuffer,
          previousMetadata,
          generationStatus,
        }),
        codeEnvRef,
        guardrailRelease,
        guardrailUnscreened,
      }),
      unavailable: () =>
        // The fallback URL serves the sandbox copy, which has no record to carry an approval.
        guarded
          ? { file: null, withheld: true }
          : {
              file: createDownloadFallback({
                id,
                name,
                messageId,
                toolCallId,
                session_id,
                conversationId,
                expiresAt: currentDate.getTime() + 86400000,
              }),
            },
    });
    return deferStorage ? deferOutput(output) : await persistOutput(output);
  } catch (error) {
    if (error?.message === 'Path traversal detected in filename') {
      logger.warn(
        `[processCodeOutput] Path traversal blocked for file "${name}" | conv=${conversationId}`,
      );
    }
    if (guarded) {
      if (!getGuardrailError(error)) {
        logger.warn(
          retrieved
            ? '[processCodeOutput] Output could not be screened; withheld'
            : '[processCodeOutput] Output could not be retrieved for screening; withheld',
        );
      }
      return withheldOutput(error, retrieved ? undefined : 'unavailable');
    }
    logAxiosError({
      message: 'Error downloading/processing code environment file',
      error,
    });
    logger.warn(
      `[processCodeOutput] Falling back to Code API download URL for strategy ${appConfig.fileStrategy}`,
    );

    // Fallback for download errors - return download URL so user can still manually download
    return {
      file: createDownloadFallback({
        id,
        name,
        messageId,
        toolCallId,
        session_id,
        conversationId,
        expiresAt: currentDate.getTime() + 86400000,
      }),
    };
  }
};

/**
 * Persist code-interpreter output that has already been downloaded by the caller.
 * This is used by native provider code interpreters where generated files live
 * in provider-managed containers rather than the local codeapi file server.
 *
 * @param {Object} params
 * @param {ServerRequest} params.req
 * @param {string} params.id - Provider file ID, stored only in metadata.
 * @param {string} params.name - Generated filename.
 * @param {Buffer | ArrayBuffer | Uint8Array} params.buffer - Generated file bytes.
 * @param {string} params.toolCallId - Tool call ID that generated the file.
 * @param {string} params.conversationId - Current conversation ID.
 * @param {string} params.messageId - Current assistant message ID.
 * @param {Object} [params.metadata] - Extra provider reference metadata to persist.
 * @param {boolean} [params.deferStorage] - As for `processCodeOutput`.
 * @returns {Promise<{ file: (MongoFile & { messageId: string, toolCallId: string }) | null, finalize?: () => Promise<MongoFile | null>, previewRevision?: string }>}
 */
const processCodeBufferOutput = async ({
  req,
  id,
  name,
  buffer,
  toolCallId,
  conversationId,
  messageId,
  metadata,
  deferStorage = false,
}) => {
  const appConfig = req.config;
  const currentDate = new Date();
  const formattedDate = currentDate.toISOString();
  const sourceBuffer = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

  const mergedFileConfig = mergeFileConfig(appConfig.fileConfig);
  const endpointFileConfig = getEndpointFileConfig({
    fileConfig: mergedFileConfig,
    endpoint: EModelEndpoint.agents,
  });
  const fileSizeLimit = endpointFileConfig.fileSizeLimit ?? mergedFileConfig.serverFileSizeLimit;
  /* Deployment-wide: an output that cannot be stored with a release record is withheld, never
   * replaced by the sandbox fallback link, which a guarded deployment does not serve. */
  const guarded = guardrailsDeploymentEnabled();

  try {
    if (sourceBuffer.length > fileSizeLimit) {
      logger.warn(
        `[processCodeBufferOutput] File "${name}" (${(sourceBuffer.length / megabyte).toFixed(2)} MB) exceeds size limit of ${(fileSizeLimit / megabyte).toFixed(2)} MB; provider fallback URL is unavailable`,
      );
      return { file: null };
    }

    const safeName = sanitizeArtifactPath(name);
    if (safeName !== name) {
      logger.warn(
        `[processCodeBufferOutput] Filename sanitized: "${name}" -> "${safeName}" | conv=${conversationId}`,
      );
    }

    const { screen, unscreened, withheld, withheldCategory } = await screenOutput(
      sourceBuffer,
      safeName,
    );
    if (withheld) {
      return { file: null, withheld: true, withheldCategory };
    }

    const { buffer: classifiedBuffer, classificationMetadata } =
      await applyGeneratedFileClassification({
        req,
        conversationId,
        filename: safeName,
        buffer: sourceBuffer,
      });

    const guardrailRelease = screen
      ? buildGeneratedFileRelease(screen, classifiedBuffer)
      : undefined;
    const guardrailUnscreened = unscreened
      ? buildGeneratedFileUnscreenedRelease(unscreened, classifiedBuffer)
      : undefined;
    const output = await describeOutput({
      req,
      name,
      safeName,
      buffer: classifiedBuffer,
      messageId,
      toolCallId,
      formattedDate,
      conversationId,
      // Either record makes the output stored byte for byte behind Nova's verifying route.
      guardrailRelease: guardrailRelease ?? guardrailUnscreened,
      picture: screen?.picture ?? unscreened?.picture,
      endpointFileConfig,
      logPrefix: '[processCodeBufferOutput]',
      buildMetadata: (previousMetadata) => ({
        providerFileId: id,
        ...classificationMetadata,
        ...(metadata != null && typeof metadata === 'object' && !Array.isArray(metadata)
          ? metadata
          : {}),
        ...buildCodeArtifactLifecycleMetadata({
          artifactPath: name,
          buffer: classifiedBuffer,
          previousMetadata,
        }),
        guardrailRelease,
        guardrailUnscreened,
      }),
      // A provider container file has no fallback URL.
      unavailable: () => ({ file: null }),
    });
    return deferStorage ? deferOutput(output) : await persistOutput(output);
  } catch (error) {
    if (error?.message === 'Path traversal detected in filename') {
      logger.warn(
        `[processCodeBufferOutput] Path traversal blocked for file "${name}" | conv=${conversationId}`,
      );
    }
    if (guarded) {
      return withheldOutput(error);
    }
    logger.error('Error processing provider code-interpreter output:', error);
    return { file: null };
  }
};

function checkIfActive(dateString) {
  const givenDate = new Date(dateString);
  const currentDate = new Date();
  const timeDifference = currentDate - givenDate;
  const hoursPassed = timeDifference / (1000 * 60 * 60);
  return hoursPassed < 23;
}

/**
 * Retrieves the `lastModified` time string for a specified file from Code Execution Server.
 *
 * @param {import('librechat-data-provider').CodeEnvRef} ref - Typed pointer
 *   into codeapi storage. Carries kind/id/storage_session_id/file_id;
 *   codeapi resolves the sessionKey from the request's auth context.
 * @param {ServerRequest} [req] - Current authenticated request, used to mint Code API auth.
 *
 * @returns {Promise<string|null>}
 *          A promise that resolves to the `lastModified` time string of the file if successful, or null if there is an
 *          error in initialization or fetching the info.
 */
async function getSessionInfo(ref, req) {
  try {
    const baseURL = getCodeBaseURL();
    const authHeaders = await getCodeApiAuthHeaders(req);
    /* `/sessions/.../objects/...` is gated by codeapi's `sessionAuth`
     * middleware (post-Phase C). The middleware reconstructs the
     * sessionKey from the URL query (`kind`/`id`/`version?`) plus the
     * requester's auth context, then matches it against the cached
     * sessionKey on the storage bucket. We have the full `codeEnvRef`
     * here, so pass kind+id (+version when skill) directly. */
    const query = buildCodeEnvDownloadQuery({
      kind: ref.kind,
      id: ref.id,
      ...(ref.kind === 'skill' ? { version: ref.version } : {}),
    });
    const response = await axios({
      method: 'get',
      url: `${baseURL}/sessions/${ref.storage_session_id}/objects/${ref.file_id}${query}`,
      headers: {
        'User-Agent': 'LibreChat/1.0',
        ...authHeaders,
      },
      httpAgent: codeServerHttpAgent,
      httpsAgent: codeServerHttpsAgent,
      timeout: 5000,
    });

    return response.data?.lastModified;
  } catch (error) {
    logger.debug(
      `[getSessionInfo] session lookup failed (treating as cache miss): ${error?.message ?? String(error)}`,
    );
    return null;
  }
}

const getPreviewContextSuffix = (file) => {
  if (file.status === 'pending') {
    return ' (preview not yet generated)';
  }

  if (file.status !== 'failed') {
    return '';
  }

  return file.previewError
    ? ` (preview unavailable: ${file.previewError})`
    : ' (preview unavailable)';
};

const getVisibleCodeFileContextLine = (file, agentResourceIds) => {
  const canonicalPath = resolveCanonicalWorkspacePath(file);
  const sandboxPath = toSandboxWorkspacePath(canonicalPath);
  const role = file.metadata?.fileRole;
  const roleSuffix = file.context === FileContext.execute_code && role ? ` (${role})` : '';
  const isCodeFile =
    agentResourceIds.has(file.file_id) || file.context === FileContext.execute_code;
  const fileSuffix = isCodeFile ? roleSuffix : ' (attached by user)';
  return `\n\t- ${sandboxPath}${fileSuffix}${getPreviewContextSuffix(file)}`;
};

const appendVisibleCodeFileContext = (toolContext, contextLine) => {
  if (!contextLine) {
    return toolContext;
  }

  if (toolContext) {
    return `${toolContext}${contextLine}`;
  }

  return `- Note: The following files are available in the "${Tools.execute_code}" tool environment:${contextLine}`;
};

/**
 *
 * @param {Object} options
 * @param {ServerRequest} options.req
 * @param {Agent['tool_resources']} options.tool_resources
 * @param {string} [options.agentId] - The agent ID for file access control
 * @returns {Promise<{
 * files: Array<{ id: string; session_id: string; name: string }>,
 * toolContext: string,
 * }>}
 */
const primeFiles = async (options) => {
  const { tool_resources, req, agentId } = options;
  const file_ids = tool_resources?.[EToolResources.execute_code]?.file_ids ?? [];
  const agentResourceIds = new Set(file_ids);
  const resourceFiles = tool_resources?.[EToolResources.execute_code]?.files ?? [];

  /* Step 1 of the priming trace: input volume. Pair with the
   * per-file `[primeCodeFiles] file=...` lines and the final
   * `[primeCodeFiles] returned=...` line below to locate which
   * layer drops a file the sandbox doesn't end up seeing. */
  logger.debug(
    `[primeCodeFiles] in: file_ids=${file_ids.length} resourceFiles=${resourceFiles.length}`,
    { agentId, file_ids, resourceFileIds: resourceFiles.map((f) => f?.file_id) },
  );

  // Get all files first
  const allFiles = (await getFiles({ file_id: { $in: file_ids } }, null, { text: 0 })) ?? [];

  // Filter by access if user and agent are provided
  let dbFiles;
  if (req?.user?.id && agentId) {
    dbFiles = await filterFilesByAgentAccess({
      files: allFiles,
      userId: req.user.id,
      role: req.user.role,
      agentId,
    });
  } else {
    dbFiles = allFiles;
  }

  dbFiles = dbFiles.concat(resourceFiles);

  const files = [];
  const sessions = new Map();
  let toolContext = '';

  /* Per-file path counters — emitted at the bottom so a single
   * grep on `[primeCodeFiles]` shows the input volume, the per-file
   * paths taken, and the final dispatch summary in one trace. */
  let skippedNoRef = 0;
  let reuploadFailures = 0;

  for (let i = 0; i < dbFiles.length; i++) {
    const file = dbFiles[i];
    if (!file) {
      continue;
    }

    const ref = file.metadata?.codeEnvRef;
    if (!ref) {
      skippedNoRef += 1;
      logger.debug(
        `[primeCodeFiles] file=${file.file_id} path=skip reason=no-codeenvref filename=${file.filename}`,
      );
      continue;
    }
    const session_id = ref.storage_session_id;
    const id = ref.file_id;

    /**
     * `pushFile` accepts optional overrides so the reupload path can
     * push the FRESH `(storage_session_id, file_id)` from the new
     * `codeEnvRef`. Without these overrides, the closure would
     * capture the stale pre-reupload refs from the outer loop and
     * the in-memory `files` array (now consumed by
     * `buildInitialToolSessions` to seed `Graph.sessions`) would
     * point at a sandbox object that no longer exists. The DB record
     * gets the new ref via `updateFile`, but the seed would still
     * inject the old one — bash_tool / read_file would 404 trying to
     * mount the file until the next turn re-reads metadata.
     *
     * `kind`, `id`, `version` are preserved on the in-memory ref so
     * codeapi can resolve sessionKey per-file (kind switch +
     * tenant prefix from auth context).
     */
    const pushFile = (overrideSessionId, overrideId) => {
      toolContext = appendVisibleCodeFileContext(
        toolContext,
        getVisibleCodeFileContextLine(file, agentResourceIds),
      );
      /* `id` is the storage file_id (drives codeapi's upload-key
       * existence check), `resource_id` is the entity that owns
       * the storage session (drives sessionKey re-derivation). For
       * code-output files this is `kind: 'user'` and `resource_id`
       * is informational (codeapi ignores it for user kind), but
       * we still send it for shape uniformity with shared kinds. */
      const canonicalName = resolveCanonicalWorkspacePath(file);
      files.push({
        id: overrideId ?? id,
        resource_id: ref.id,
        storage_session_id: overrideSessionId ?? session_id,
        name: canonicalName,
        kind: ref.kind,
        ...(ref.kind === 'skill' ? { version: ref.version } : {}),
      });
    };

    if (sessions.has(session_id)) {
      logger.debug(
        `[primeCodeFiles] file=${file.file_id} path=cache-hit-by-session storage_session_id=${session_id}`,
      );
      pushFile();
      continue;
    }

    const reuploadFile = async () => {
      try {
        const { getDownloadStream } = getStrategyFunctions(file.source);
        const { handleFileUpload: uploadCodeEnvFile } = getStrategyFunctions(
          FileSources.execute_code,
        );
        const stream = await getDownloadStream(options.req, file.storageKey || file.filepath);
        /* Reupload preserves the resource identity from the existing
         * ref so codeapi re-buckets under the same sessionKey shape
         * (skill stays skill, user stays user). Without this, a
         * skill-cache-miss reupload would land in the user bucket
         * and never re-shareable cross-user. */
        const uploaded = await uploadCodeEnvFile({
          req: options.req,
          stream,
          filename: resolveCanonicalWorkspacePath(file),
          kind: ref.kind,
          id: ref.id,
          ...(ref.kind === 'skill' ? { version: ref.version } : {}),
        });

        /**
         * Use the FRESH `(storage_session_id, file_id)` from the
         * reupload response and route it through the dedupe Map, the
         * persisted record, and the in-memory `files` list. The
         * original ref captured at the top of this iteration refers
         * to the old, expired/missing sandbox object — using it here
         * would silently re-introduce the bug `Graph.sessions`
         * seeding is supposed to fix.
         *
         * `kind`, `id`, `version` survive the round-trip: the
         * upload preserves the resource identity, only the storage
         * pointer changes.
         */
        const newRef = {
          kind: ref.kind,
          id: ref.id,
          storage_session_id: uploaded.storage_session_id,
          file_id: uploaded.file_id,
          ...(ref.kind === 'skill' ? { version: ref.version } : {}),
        };

        const updatedMetadata = {
          ...file.metadata,
          codeEnvRef: newRef,
        };

        await updateFile({
          file_id: file.file_id,
          metadata: updatedMetadata,
        });
        sessions.set(newRef.storage_session_id, true);
        pushFile(newRef.storage_session_id, newRef.file_id);
        logger.debug(
          `[primeCodeFiles] file=${file.file_id} path=reupload-success ` +
            `oldSession=${session_id} newSession=${newRef.storage_session_id} newFileId=${newRef.file_id}`,
        );
      } catch (error) {
        reuploadFailures += 1;
        logger.error(
          `[primeCodeFiles] file=${file.file_id} path=reupload-failed session=${session_id}: ${error.message}`,
          error,
        );
        const sandboxPath = toSandboxWorkspacePath(resolveCanonicalWorkspacePath(file));
        toolContext = appendVisibleCodeFileContext(
          toolContext,
          `\n\t- ${sandboxPath} (restore failed: the previous sandbox copy could not be restored. Do not retry FileNotFound loops; tell the user this file is unavailable.)`,
        );
      }
    };
    const uploadTime = await getSessionInfo(ref, req);
    if (!uploadTime) {
      logger.debug(
        `[primeCodeFiles] file=${file.file_id} path=reupload reason=no-uploadtime ` +
          `storage_session_id=${session_id}`,
      );
      await reuploadFile();
      continue;
    }
    if (!checkIfActive(uploadTime)) {
      logger.debug(
        `[primeCodeFiles] file=${file.file_id} path=reupload reason=stale ` +
          `uploadTime=${uploadTime} storage_session_id=${session_id}`,
      );
      await reuploadFile();
      continue;
    }
    sessions.set(session_id, true);
    logger.debug(
      `[primeCodeFiles] file=${file.file_id} path=fresh-active storage_session_id=${session_id}`,
    );
    pushFile();
  }

  /* Dispatch summary — emitted unconditionally so a single grep on
   * `[primeCodeFiles] out` always shows the final state, not only
   * the per-path trail leading up to it. */
  logger.debug(
    `[primeCodeFiles] out: returned=${files.length} ` +
      `skippedNoRef=${skippedNoRef} reuploadFailures=${reuploadFailures}`,
  );

  return { files, toolContext };
};

/**
 * Reads a single file from the code-execution sandbox by shelling `cat`
 * through the sandbox `/exec` endpoint. Used by the `read_file` host
 * handler when the requested path is a code-env path (`/mnt/data/...`)
 * or otherwise not resolvable as a skill file. Resolves to
 * `{ content }` from stdout on success, or `null` when the codeapi base
 * URL isn't configured / the read returns no content (caller turns that
 * into a model-visible error). Throws axios-style errors on transport
 * failure so the caller can surface a meaningful error message.
 *
 * `session_id` and `files` come from the seeded `tc.codeSessionContext`
 * (emitted by the agents-side `ToolNode` for `read_file` calls in
 * v3.1.72+) so the read lands in the same sandbox session that holds
 * the agent's prior-turn artifacts.
 *
 * @param {Object} params
 * @param {string} params.file_path - Absolute path inside the sandbox (e.g. `/mnt/data/foo.txt`).
 * @param {string} [params.session_id] - Sandbox session id from the seeded context.
 * @param {Array<{id: string, name: string, session_id?: string}>} [params.files] - File refs to mount.
 * @param {ServerRequest} [params.req] - Current authenticated request, used to mint Code API auth.
 * @returns {Promise<{content: string} | null>}
 */
async function readSandboxFile({ file_path, session_id, files, req }) {
  const baseURL = getCodeBaseURL();
  if (!baseURL) {
    return null;
  }

  /** Single-quote `file_path` with embedded-quote escaping so a malicious
   *  filename can't break out of the `cat` command. The handler upstream
   *  has already established this is a code-env path the model
   *  legitimately asked to read; this just keeps the shell quoting safe. */
  const safePath = `'${file_path.replace(/'/g, `'\\''`)}'`;
  /** @type {Record<string, unknown>} */
  const postData = { lang: 'bash', code: `cat ${safePath}` };
  if (session_id) {
    postData.session_id = session_id;
  }
  if (files && files.length > 0) {
    postData.files = files;
  }

  const meteringRequest = req ? createCodeInterpreterMeteringRequest(req, 'read_file') : null;
  let usageRecorded = false;

  try {
    const authHeaders = await getCodeApiAuthHeaders(req);
    const response = await axios({
      method: 'post',
      url: `${baseURL}/exec`,
      data: postData,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'LibreChat/1.0',
        ...meteringRequest?.headers,
        ...authHeaders,
      },
      httpAgent: codeServerHttpAgent,
      httpsAgent: codeServerHttpsAgent,
      timeout: 15000,
    });
    const result = response?.data ?? {};
    if (meteringRequest) {
      await recordCodeInterpreterServiceUsage({ req, response, result, meteringRequest });
      usageRecorded = true;
    }
    if (result.stderr && (result.stdout == null || result.stdout === '')) {
      throw new Error(String(result.stderr).trim());
    }
    if (result.stdout == null) {
      return null;
    }
    return { content: String(result.stdout) };
  } catch (error) {
    if (meteringRequest && !usageRecorded) {
      await recordCodeInterpreterServiceUsage({
        req,
        response: error?.response ?? { status: 500, headers: {} },
        result: error?.response?.data,
        meteringRequest,
      });
    }
    logAxiosError({
      message: `Error reading sandbox file "${file_path}"`,
      error,
    });
    throw error;
  }
}

/**
 * Writes a UTF-8 text file into the code-execution sandbox by running a
 * small Python writer through the sandbox `/exec` endpoint. The payload is
 * base64-encoded JSON so neither the file path nor the content is
 * interpolated into shell syntax.
 *
 * @param {Object} params
 * @param {string} params.file_path - Path inside the sandbox (prefer `/mnt/data/...`).
 * @param {string} params.content - Complete UTF-8 text content to write.
 * @param {string} [params.session_id] - Sandbox session id from the seeded context.
 * @param {Array<{id: string, name: string, session_id?: string}>} [params.files] - File refs to mount.
 * @param {ServerRequest} [params.req] - Current authenticated request, used to mint Code API auth.
 * @returns {Promise<{stdout?: string, stderr?: string, session_id?: string, files?: Array<Object>} | null>}
 */
async function writeSandboxFile({ file_path, content, session_id, files, req }) {
  const baseURL = getCodeBaseURL();
  if (!baseURL) {
    return null;
  }

  const payload = Buffer.from(
    JSON.stringify({
      file_path,
      content_b64: Buffer.from(content, 'utf8').toString('base64'),
    }),
    'utf8',
  ).toString('base64');
  const code = [
    "python3 - <<'PY'",
    'import base64, json, os',
    `payload = ${JSON.stringify(payload)}`,
    "data = json.loads(base64.b64decode(payload).decode('utf-8'))",
    "path = data['file_path']",
    "content = base64.b64decode(data['content_b64'])",
    'parent = os.path.dirname(path)',
    'if parent:',
    '    os.makedirs(parent, exist_ok=True)',
    "with open(path, 'wb') as f:",
    '    f.write(content)',
    'print(f"WROTE {len(content)} bytes to {path}")',
    'PY',
  ].join('\n');

  /** @type {Record<string, unknown>} */
  const postData = { lang: 'bash', code };
  if (session_id) {
    postData.session_id = session_id;
  }
  if (files && files.length > 0) {
    postData.files = files;
  }

  const meteringRequest = req ? createCodeInterpreterMeteringRequest(req, 'write_file') : null;
  let usageRecorded = false;

  try {
    const authHeaders = await getCodeApiAuthHeaders(req);
    const response = await axios({
      method: 'post',
      url: `${baseURL}/exec`,
      data: postData,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'LibreChat/1.0',
        ...meteringRequest?.headers,
        ...authHeaders,
      },
      httpAgent: codeServerHttpAgent,
      httpsAgent: codeServerHttpsAgent,
      timeout: 15000,
    });
    const result = response?.data ?? {};
    if (meteringRequest) {
      await recordCodeInterpreterServiceUsage({ req, response, result, meteringRequest });
      usageRecorded = true;
    }
    if (result.stderr && (result.stdout == null || result.stdout === '')) {
      throw new Error(String(result.stderr).trim());
    }
    if (result.stdout == null && result.session_id == null) {
      return null;
    }
    return {
      stdout: result.stdout == null ? undefined : String(result.stdout),
      stderr: result.stderr == null ? undefined : String(result.stderr),
      session_id: result.session_id,
      files: result.files,
    };
  } catch (error) {
    if (meteringRequest && !usageRecorded) {
      await recordCodeInterpreterServiceUsage({
        req,
        response: error?.response ?? { status: 500, headers: {} },
        result: error?.response?.data,
        meteringRequest,
      });
    }
    logAxiosError({
      message: `Error writing sandbox file "${file_path}"`,
      error,
    });
    throw error;
  }
}

module.exports = {
  primeFiles,
  checkIfActive,
  getSessionInfo,
  processCodeBufferOutput,
  processCodeOutput,
  commitCodeOutputs,
  readSandboxFile,
  writeSandboxFile,
  runPreviewFinalize,
};
