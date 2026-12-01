const fs = require('fs').promises;
const fsConstants = require('fs').constants;
const path = require('path');
const mime = require('mime');
const { v4 } = require('uuid');
const { logger } = require('@librechat/data-schemas');
const { FileContext, FileSources, removeNullishValues } = require('librechat-data-provider');
const { parseText, sanitizeFilename } = require('@librechat/api');
const { createFile, deleteFiles, removeAgentResourceFiles } = require('~/models');
const { prepareContextUpload } = require('../contextBudget');
const { addAgentResourceFile } = require('~/models/Agent');
const { getFileStrategy } = require('~/server/utils/getFileStrategy');
const { extractMsgLeaves } = require('./extract');

const getStrategyFunctions = () => require('../strategies').getStrategyFunctions;

/**
 * Register split .msg leaves only for explicit agent-resource uploads.
 * Per-message chat attachments must remain scoped to the conversation.
 *
 * @param {object} params
 * @param {boolean} params.messageAttachment
 * @param {string|null|undefined} params.agent_id
 * @param {string|null|undefined} params.tool_resource
 * @returns {boolean}
 */
function shouldRegisterMsgLeafWithAgent({ messageAttachment, agent_id, tool_resource }) {
  if (messageAttachment) {
    return false;
  }

  return Boolean(agent_id && tool_resource);
}

const megabyte = 1024 * 1024;
const MAX_TEXT_BYTES = 15 * megabyte;

const OUTLOOK_MSG_MIME_TYPES = new Set([
  'application/vnd.ms-outlook',
  'application/x-msmsgsemail',
  'application/octet-stream-outlook',
]);

/**
 * Detects whether a file is an Outlook .msg upload that should be split.
 *
 * @param {{ originalname?: string, mimetype?: string }} file
 * @returns {boolean}
 */
function isOutlookMsgFile(file) {
  if (!file) return false;
  const mimetype = (file.mimetype || '').toLowerCase();
  if (OUTLOOK_MSG_MIME_TYPES.has(mimetype)) return true;
  const name = (file.originalname || '').toLowerCase();
  return name.endsWith('.msg');
}

/**
 * Persists a single .msg leaf as a `Files` document with extracted text.
 * Agent uploads collect the leaf records until the combined budget has been checked.
 *
 * @param {object} params
 * @param {ServerRequest} params.req
 * @param {string} params.file_id
 * @param {string|null} [params.temp_file_id]
 * @param {boolean} params.messageAttachment
 * @param {string} params.filename
 * @param {string} params.mimetype
 * @param {string} params.filepath
 * @param {string} params.text
 * @param {object} [params.classificationMetadata]
 * @param {object[]} [params.pending] - Agent File Context records awaiting admission.
 * @param {string[]} [params.breadcrumbs]
 * @param {string} [params.parentFileId]
 * @param {'message'|'attachment'|'msg_root'} params.kind
 * @returns {Promise<object>} created File document
 */
async function persistMsgLeafAsFile({
  req,
  file_id,
  temp_file_id = null,
  messageAttachment,
  filename,
  mimetype,
  filepath,
  text,
  classificationMetadata = {},
  breadcrumbs = [],
  parentFileId,
  pending,
  kind,
}) {
  const safeText = typeof text === 'string' ? text : '';
  const bytes = Buffer.byteLength(safeText, 'utf8');
  if (bytes > MAX_TEXT_BYTES) {
    throw new Error(
      `Extracted text from "${filename}" exceeds the 15MB storage limit (${Math.round(
        bytes / megabyte,
      )}MB).`,
    );
  }

  const metadata = removeNullishValues({
    ...classificationMetadata,
    msgKind: kind,
    msgBreadcrumbs: breadcrumbs.length ? breadcrumbs.join(' > ') : undefined,
    parentMsgFileId: parentFileId,
  });

  const fileInfo = removeNullishValues({
    text: safeText,
    bytes,
    file_id,
    temp_file_id,
    user: req.user.id,
    type: mimetype,
    filepath,
    source: FileSources.text,
    filename,
    model: messageAttachment ? undefined : req.body?.model,
    context: messageAttachment ? FileContext.message_attachment : FileContext.agents,
    metadata,
  });

  if (pending) {
    pending.push(fileInfo);
    return fileInfo;
  }

  return await createFile(fileInfo, true);
}

const sanitizeAttachmentFilename = (name) => {
  const sanitized = sanitizeFilename(name || '');
  return sanitized || `attachment-${v4().slice(0, 8)}`;
};

const writeTempBuffer = async (destDir, displayName, buffer) => {
  const ext = path.extname(displayName) || '';
  const stem = path.basename(displayName, ext) || 'attachment';
  const safeStem = stem.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'attachment';
  const filename = `${v4()}-${safeStem}${ext}`;
  const tempPath = path.join(destDir, filename);
  await fs.writeFile(tempPath, buffer);
  return tempPath;
};

const writeTempText = async (destDir, displayName, text) => {
  const buffer = Buffer.from(text || '', 'utf8');
  return writeTempBuffer(destDir, displayName, buffer);
};

const createSanitizedUploadWrapper = (uploadFunction) => {
  return async (params) => {
    const { req, file, file_id, ...restParams } = params;
    const sanitizedFile = {
      ...file,
      originalname: sanitizeFilename(file.originalname),
    };
    return uploadFunction({ req, file: sanitizedFile, file_id, ...restParams });
  };
};

const buildMsgLeafMetadata = (classificationMetadata, breadcrumbs, parentFileId, kind) =>
  removeNullishValues({
    ...classificationMetadata,
    msgKind: kind,
    msgBreadcrumbs: breadcrumbs.length ? breadcrumbs.join(' > ') : undefined,
    parentMsgFileId: parentFileId,
  });

/**
 * Dual-storage + vector embed for one .msg leaf on the file_search path.
 *
 * @param {object} params
 * @returns {Promise<object>} created File document
 */
async function persistMsgLeafForFileSearch({
  req,
  file_id,
  temp_file_id = null,
  agent_id,
  tool_resource,
  messageAttachment,
  multerFile,
  filename,
  mimetype,
  classificationMetadata,
  breadcrumbs,
  parentFileId,
  kind,
  entity_id,
  basePath,
}) {
  const appConfig = req.config;
  const source = getFileStrategy(appConfig, { isImage: false });
  const { handleFileUpload } = getStrategyFunctions()(source);
  const sanitizedUploadFn = createSanitizedUploadWrapper(handleFileUpload);
  const { uploadVectors } = require('../VectorDB/crud');

  const storageResult = await sanitizedUploadFn({
    req,
    file: multerFile,
    file_id,
    basePath,
    entity_id,
  });

  const embeddingResult = await uploadVectors({
    req,
    file: multerFile,
    file_id,
    entity_id,
  });

  let { bytes, filepath, height, width } = storageResult;
  let embedded = embeddingResult?.embedded ?? false;
  const resolvedFilename = embeddingResult?.filename || filename;

  const fileInfo = removeNullishValues({
    user: req.user.id,
    file_id,
    temp_file_id,
    bytes,
    filepath,
    filename: resolvedFilename,
    context: messageAttachment ? FileContext.message_attachment : FileContext.agents,
    model: messageAttachment ? undefined : req.body?.model,
    metadata: buildMsgLeafMetadata(classificationMetadata, breadcrumbs, parentFileId, kind),
    type: mimetype,
    embedded,
    source,
    height,
    width,
  });

  if (shouldRegisterMsgLeafWithAgent({ messageAttachment, agent_id, tool_resource })) {
    try {
      await addAgentResourceFile({ req, file_id, agent_id, tool_resource });
    } catch (err) {
      logger.error(
        `[outlook] Failed to register file_search resource for ${file_id} (${filename}):`,
        err,
      );
    }
  }

  return await createFile(fileInfo, true);
}

const safeUnlink = async (filepath) => {
  if (!filepath) return;
  try {
    await fs.access(filepath, fsConstants.F_OK);
    await fs.unlink(filepath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    logger.debug(`[outlook] Failed to clean up temp file ${filepath}: ${err.message}`);
  }
};

/**
 * Splits a .msg agent upload into one parent File + N child Files.
 *
 * Each leaf (parent message, embedded messages, binary attachments) becomes its own
 * `Files` document so it shows up independently in "My Files" and is independently
 * retrievable by the agent. Attachment text is extracted via the RAG /text endpoint
 * (with a graceful fallback when the type is unsupported).
 *
 * @param {object} params
 * @param {ServerRequest} params.req
 * @param {object} params.metadata - same metadata shape as processAgentFileUpload
 * @param {object} [params.classificationMetadata]
 * @returns {Promise<{ parent: object, children: object[], attemptedChildren: number }>}
 */
async function processOutlookMsgAgentUpload({ req, metadata, classificationMetadata = {} }) {
  const { file } = req;
  const { file_id, temp_file_id = null, agent_id, tool_resource, message_file } = metadata;
  const messageAttachment = message_file === true || message_file === 'true';

  let leaves;
  try {
    leaves = await extractMsgLeaves(file.path);
  } catch (err) {
    logger.error(`[outlook] Failed to parse .msg file "${file.originalname}":`, err);
    throw err;
  }

  const sanitizedParentName = sanitizeFilename(file.originalname || 'message.msg');
  const parentMimetype = file.mimetype || 'application/vnd.ms-outlook';

  const pending = shouldRegisterMsgLeafWithAgent({ messageAttachment, agent_id, tool_resource })
    ? []
    : undefined;
  const parent = await persistMsgLeafAsFile({
    pending,
    req,
    file_id,
    temp_file_id,
    messageAttachment,
    filename: sanitizedParentName,
    mimetype: parentMimetype,
    filepath: file.path,
    text: leaves.parent.text,
    classificationMetadata,
    breadcrumbs: leaves.parent.breadcrumbs,
    kind: 'msg_root',
  });

  const children = [];
  let attempted = 0;
  const destDir = path.dirname(file.path);

  for (const leaf of leaves.children) {
    attempted += 1;
    const childFileId = v4();

    if (leaf.kind === 'message') {
      try {
        const display = `${sanitizeAttachmentFilename(leaf.subject || 'embedded-message')}.msg.txt`;
        const child = await persistMsgLeafAsFile({
          pending,
          req,
          file_id: childFileId,
          messageAttachment,
          filename: display,
          mimetype: 'text/plain',
          filepath: file.path,
          text: leaf.text || '',
          classificationMetadata,
          breadcrumbs: leaf.breadcrumbs,
          parentFileId: file_id,
          kind: 'message',
        });
        children.push(child);
      } catch (err) {
        logger.error(
          `[outlook] Failed to persist embedded-message leaf "${leaf.subject}" (parent ${file_id}):`,
          err,
        );
      }
      continue;
    }

    if (leaf.kind !== 'attachment') continue;

    const attachmentName = sanitizeAttachmentFilename(leaf.filename);
    const attachmentMimetype =
      leaf.mimetype || mime.getType(attachmentName) || 'application/octet-stream';
    let tempPath;
    try {
      tempPath = await writeTempBuffer(destDir, attachmentName, leaf.buffer);

      const syntheticFile = {
        fieldname: 'file',
        originalname: attachmentName,
        mimetype: attachmentMimetype,
        size: leaf.buffer.length,
        path: tempPath,
        encoding: 'binary',
      };

      let text = '';
      try {
        const result = await parseText({
          req,
          file: syntheticFile,
          file_id: childFileId,
        });
        text = (result && result.text) || '';
      } catch (err) {
        logger.warn(
          `[outlook] parseText failed for attachment "${attachmentName}" of ${file_id}: ${err.message}`,
        );
      }

      if (!text || !text.trim()) {
        text =
          `[Attachment "${attachmentName}" (${attachmentMimetype}, ` +
          `${leaf.buffer.length} bytes) extracted from "${sanitizedParentName}".\n` +
          `Automatic text extraction is not available for this file type. ` +
          `Open the attachment from "My Files" to view its contents.]`;
      }

      const child = await persistMsgLeafAsFile({
        pending,
        req,
        file_id: childFileId,
        messageAttachment,
        filename: attachmentName,
        mimetype: attachmentMimetype,
        filepath: tempPath,
        text,
        classificationMetadata,
        breadcrumbs: leaf.breadcrumbs,
        parentFileId: file_id,
        kind: 'attachment',
      });
      children.push(child);
    } catch (err) {
      logger.error(
        `[outlook] Failed to persist attachment "${attachmentName}" of ${file_id}:`,
        err,
      );
    } finally {
      // The original binary is no longer needed: we stored the extracted text on the
      // File document. Drop the temp copy to keep the upload directory tidy.
      await safeUnlink(tempPath);
    }
  }

  if (pending) {
    const { counts, attach } = await prepareContextUpload(req, agent_id, pending);
    const stored = [];
    try {
      for (const [index, info] of pending.entries()) {
        stored.push(await createFile({ ...info, textTokens: counts[index] }, true));
      }
      await attach();
    } catch (error) {
      // A failed create can already have persisted. Every pending ID belongs to this upload.
      const ids = pending.map(({ file_id }) => file_id);
      const cleanups = await Promise.allSettled([
        removeAgentResourceFiles({
          agent_id,
          files: ids.map((file_id) => ({ file_id, tool_resource })),
        }),
        deleteFiles(ids),
      ]);
      for (const cleanup of cleanups) {
        if (cleanup.status === 'rejected') {
          logger.error('[outlook] Failed to clean up rejected File Context upload', cleanup.reason);
        }
      }
      throw error;
    }
    return { parent: stored[0], children: stored.slice(1), attemptedChildren: attempted };
  }
  return { parent, children, attemptedChildren: attempted };
}

/**
 * Splits a .msg file_search upload: stores the original .msg, embeds searchable text
 * for the parent body, and embeds each attachment / embedded message as its own file.
 *
 * @param {object} params
 * @param {ServerRequest} params.req
 * @param {object} params.metadata
 * @param {object} [params.classificationMetadata]
 * @returns {Promise<{ parent: object, children: object[], attemptedChildren: number }>}
 */
async function processOutlookMsgFileSearchUpload({ req, metadata, classificationMetadata = {} }) {
  const { file } = req;
  const appConfig = req.config;
  const { file_id, temp_file_id = null, agent_id, tool_resource, message_file } = metadata;
  const messageAttachment = message_file === true || message_file === 'true';
  const entity_id = messageAttachment ? undefined : agent_id;
  const basePath = 'uploads';

  let leaves;
  try {
    leaves = await extractMsgLeaves(file.path);
  } catch (err) {
    logger.error(
      `[outlook] Failed to parse .msg file "${file.originalname}" for file_search:`,
      err,
    );
    throw err;
  }

  const sanitizedParentName = sanitizeFilename(file.originalname || 'message.msg');
  const parentMimetype = file.mimetype || 'application/vnd.ms-outlook';
  const destDir = path.dirname(file.path);

  // Store the original .msg for download; embed parent headers/body from a .txt copy so
  // vectors are searchable without re-parsing the OLE container in RAG.
  const source = getFileStrategy(appConfig, { isImage: false });
  const { handleFileUpload } = getStrategyFunctions()(source);
  const sanitizedUploadFn = createSanitizedUploadWrapper(handleFileUpload);
  const { uploadVectors } = require('../VectorDB/crud');

  const parentStorage = await sanitizedUploadFn({
    req,
    file,
    file_id,
    basePath,
    entity_id,
  });

  const parentBodyPath = await writeTempText(
    destDir,
    `${path.basename(sanitizedParentName, path.extname(sanitizedParentName))}.body.txt`,
    leaves.parent.text,
  );
  const parentBodyFile = {
    fieldname: 'file',
    originalname: `${sanitizedParentName}.body.txt`,
    mimetype: 'text/plain',
    size: Buffer.byteLength(leaves.parent.text || '', 'utf8'),
    path: parentBodyPath,
    encoding: 'binary',
  };

  let parentEmbedding;
  try {
    parentEmbedding = await uploadVectors({
      req,
      file: parentBodyFile,
      file_id,
      entity_id,
    });
  } finally {
    await safeUnlink(parentBodyPath);
  }

  const parentMetadata = buildMsgLeafMetadata(
    classificationMetadata,
    leaves.parent.breadcrumbs,
    undefined,
    'msg_root',
  );

  const parent = await createFile(
    removeNullishValues({
      user: req.user.id,
      file_id,
      temp_file_id,
      bytes: parentStorage.bytes,
      filepath: parentStorage.filepath,
      filename: sanitizedParentName,
      context: messageAttachment ? FileContext.message_attachment : FileContext.agents,
      model: messageAttachment ? undefined : req.body?.model,
      metadata: parentMetadata,
      type: parentMimetype,
      embedded: parentEmbedding?.embedded ?? false,
      source,
      height: parentStorage.height,
      width: parentStorage.width,
    }),
    true,
  );

  if (shouldRegisterMsgLeafWithAgent({ messageAttachment, agent_id, tool_resource })) {
    try {
      await addAgentResourceFile({ req, file_id, agent_id, tool_resource });
    } catch (err) {
      logger.error(`[outlook] Failed to register parent file_search resource ${file_id}:`, err);
    }
  }

  const children = [];
  let attempted = 0;

  for (const leaf of leaves.children) {
    attempted += 1;
    const childFileId = v4();

    if (leaf.kind === 'message') {
      const display = `${sanitizeAttachmentFilename(leaf.subject || 'embedded-message')}.msg.txt`;
      let tempPath;
      try {
        tempPath = await writeTempText(destDir, display, leaf.text || '');
        const multerFile = {
          fieldname: 'file',
          originalname: display,
          mimetype: 'text/plain',
          size: Buffer.byteLength(leaf.text || '', 'utf8'),
          path: tempPath,
          encoding: 'binary',
        };
        const child = await persistMsgLeafForFileSearch({
          req,
          file_id: childFileId,
          agent_id,
          tool_resource,
          messageAttachment,
          multerFile,
          filename: display,
          mimetype: 'text/plain',
          classificationMetadata,
          breadcrumbs: leaf.breadcrumbs,
          parentFileId: file_id,
          kind: 'message',
          entity_id,
          basePath,
        });
        children.push(child);
      } catch (err) {
        logger.error(
          `[outlook] file_search: failed embedded message "${leaf.subject}" (parent ${file_id}):`,
          err,
        );
      } finally {
        await safeUnlink(tempPath);
      }
      continue;
    }

    if (leaf.kind !== 'attachment') continue;

    const attachmentName = sanitizeAttachmentFilename(leaf.filename);
    const attachmentMimetype =
      leaf.mimetype || mime.getType(attachmentName) || 'application/octet-stream';
    let tempPath;
    try {
      tempPath = await writeTempBuffer(destDir, attachmentName, leaf.buffer);
      const multerFile = {
        fieldname: 'file',
        originalname: attachmentName,
        mimetype: attachmentMimetype,
        size: leaf.buffer.length,
        path: tempPath,
        encoding: 'binary',
      };
      const child = await persistMsgLeafForFileSearch({
        req,
        file_id: childFileId,
        agent_id,
        tool_resource,
        messageAttachment,
        multerFile,
        filename: attachmentName,
        mimetype: attachmentMimetype,
        classificationMetadata,
        breadcrumbs: leaf.breadcrumbs,
        parentFileId: file_id,
        kind: 'attachment',
        entity_id,
        basePath,
      });
      children.push(child);
    } catch (err) {
      logger.error(
        `[outlook] file_search: failed attachment "${attachmentName}" (parent ${file_id}):`,
        err,
      );
    } finally {
      await safeUnlink(tempPath);
    }
  }

  return { parent, children, attemptedChildren: attempted };
}

module.exports = {
  isOutlookMsgFile,
  shouldRegisterMsgLeafWithAgent,
  processOutlookMsgAgentUpload,
  processOutlookMsgFileSearchUpload,
  OUTLOOK_MSG_MIME_TYPES,
};
