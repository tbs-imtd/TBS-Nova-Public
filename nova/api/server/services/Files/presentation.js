const {
  getStorageMetadata,
  unpackSavedFile,
  renderPresentationPdf,
  PRESENTATION_PREVIEW_VERSION,
  PRESENTATION_PREVIEW_MAX_INPUT_BYTES,
} = require('@librechat/api');
const { v4 } = require('uuid');
const { logger } = require('@librechat/data-schemas');
const { FileSources } = require('librechat-data-provider');
const { getStrategyFunctions } = require('./strategies');
const { updateFile, findFileById } = require('~/models');

const PRIVATE_PREVIEW_SOURCES = new Set([
  FileSources.local,
  FileSources.s3,
  FileSources.azure_blob,
]);

const getPrivatePreviewSource = (source) => {
  if (source === FileSources.cloudfront) {
    return FileSources.s3;
  }
  return PRIVATE_PREVIEW_SOURCES.has(source) ? source : null;
};

const createPresentationPreview = async ({ source, userId, tenantId, fileId, previewRevision }) => {
  const previewSource = getPrivatePreviewSource(source);
  if (!previewSource) {
    logger.warn('[presentation-preview] private storage unavailable; using text fallback');
    return null;
  }
  const { saveBuffer } = getStrategyFunctions(previewSource);
  if (!saveBuffer || typeof renderPresentationPdf !== 'function') {
    return null;
  }
  return async (buffer) => {
    const pdf = await renderPresentationPdf(buffer);
    if (!pdf) {
      return null;
    }
    const fileName = `${fileId}__presentation-preview-${previewRevision}.pdf`;
    const saved = unpackSavedFile(
      await saveBuffer({
        userId,
        tenantId,
        fileName,
        fileId,
        buffer: pdf,
        basePath: 'uploads',
      }),
    );
    return {
      type: 'application/pdf',
      source: previewSource,
      filepath: saved.filepath,
      ...getStorageMetadata({
        filepath: saved.filepath,
        source: previewSource,
        storageKey: saved.storageKey,
        storageRegion: saved.storageRegion,
      }),
      bytes: pdf.length,
      version: PRESENTATION_PREVIEW_VERSION,
      createdAt: new Date(),
    };
  };
};

const deletePresentationPreview = async ({ req, renderedPreview, ownerId, tenantId }) => {
  if (!renderedPreview?.filepath) {
    return;
  }
  const { deleteFile } = getStrategyFunctions(renderedPreview.source);
  if (!deleteFile) {
    return;
  }
  await deleteFile(
    { ...req, user: { ...(req?.user ?? {}), id: ownerId } },
    {
      ...renderedPreview,
      user: ownerId,
      tenantId,
      filename: 'presentation-preview.pdf',
      file_id: 'presentation-preview',
    },
  );
};

const isPresentation = (file) =>
  file?.filename?.toLowerCase().endsWith('.pptx') ||
  file?.type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const lazyFailureReason = (error) => {
  if (!(error instanceof Error)) {
    return 'unknown';
  }
  if (error.message === 'preview-input-oversized') {
    return 'input-oversized';
  }
  if (error.message === 'preview-source-unavailable') {
    return 'source-unavailable';
  }
  return 'storage-error';
};

const readStoredFile = async (req, file) => {
  if (file.bytes > PRESENTATION_PREVIEW_MAX_INPUT_BYTES) {
    throw new Error('preview-input-oversized');
  }
  const { getDownloadStream } = getStrategyFunctions(file.source);
  if (!getDownloadStream) {
    throw new Error('preview-source-unavailable');
  }
  const ownerRequest = { ...req, user: { ...(req.user ?? {}), id: String(file.user) } };
  const streamPath = (file.storageKey || file.filepath || '').split('?')[0];
  const stream = await getDownloadStream(ownerRequest, streamPath);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > PRESENTATION_PREVIEW_MAX_INPUT_BYTES) {
      stream.destroy();
      throw new Error('preview-input-oversized');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
};

const finalizeLazyPresentationPreview = async ({ req, file, previewRevision, storageRevision }) => {
  let renderedPreview = null;
  try {
    const buffer = await readStoredFile(req, file);
    const createPdf = await createPresentationPreview({
      source: file.source,
      userId: String(file.user),
      tenantId: file.tenantId,
      fileId: file.file_id,
      previewRevision: storageRevision,
    });
    renderedPreview = createPdf ? await createPdf(buffer) : null;
    let previewKind = null;
    if (renderedPreview) {
      previewKind = 'presentation-pdf';
    } else if (file.text) {
      previewKind = 'html';
    }
    const updated = await updateFile(
      {
        file_id: file.file_id,
        status: 'ready',
        previewError: null,
        previewKind,
        previewVersion: renderedPreview?.version ?? null,
        renderedPreview,
      },
      { previewRevision },
    );
    if (!updated && renderedPreview) {
      await deletePresentationPreview({
        req,
        renderedPreview,
        ownerId: String(file.user),
        tenantId: file.tenantId,
      });
      return;
    }
    if (updated && file.renderedPreview) {
      await deletePresentationPreview({
        req,
        renderedPreview: file.renderedPreview,
        ownerId: String(file.user),
        tenantId: file.tenantId,
      }).catch(() => undefined);
    }
    logger.info(
      `[presentation-preview] lazy upgrade ${renderedPreview ? 'succeeded' : 'used fallback'}`,
    );
  } catch (error) {
    logger.warn(`[presentation-preview] lazy upgrade failed reason=${lazyFailureReason(error)}`);
    const updated = await updateFile(
      {
        file_id: file.file_id,
        status: 'ready',
        previewKind: file.text ? 'html' : null,
        previewVersion: null,
        previewError: null,
      },
      { previewRevision },
    ).catch(() => undefined);
    if (updated && file.renderedPreview) {
      await deletePresentationPreview({
        req,
        renderedPreview: file.renderedPreview,
        ownerId: String(file.user),
        tenantId: file.tenantId,
      }).catch(() => undefined);
    }
  }
};

const startPresentationPreview = async ({ req, file: candidate }) => {
  const file =
    candidate?.renderedPreview !== undefined ? candidate : await findFileById(candidate.file_id);
  if (!file || !isPresentation(file)) {
    return { statusCode: 400, file: null };
  }
  if (
    file.previewKind === 'presentation-pdf' &&
    file.previewVersion === PRESENTATION_PREVIEW_VERSION &&
    file.renderedPreview
  ) {
    return { statusCode: 200, file };
  }
  if (file.status === 'pending') {
    return { statusCode: 202, file };
  }

  const previewRevision = file.previewRevision ?? null;
  const storageRevision = v4();
  const claimed = await updateFile(
    { file_id: file.file_id, status: 'pending', previewError: null },
    {
      status: { $ne: 'pending' },
      $or: [
        { previewVersion: { $ne: PRESENTATION_PREVIEW_VERSION } },
        { previewKind: { $ne: 'presentation-pdf' } },
        { renderedPreview: null },
      ],
      previewRevision,
    },
  );
  if (!claimed) {
    return { statusCode: 202, file: await findFileById(file.file_id) };
  }
  void finalizeLazyPresentationPreview({ req, file, previewRevision, storageRevision });
  return { statusCode: 202, file: claimed };
};

const streamPresentationPreview = async ({ req, res, file: candidate }) => {
  const file =
    candidate?.renderedPreview !== undefined ? candidate : await findFileById(candidate.file_id);
  const preview = file?.renderedPreview;
  if (!preview || file.previewKind !== 'presentation-pdf') {
    return res.status(404).json({ message: 'Presentation preview not available' });
  }
  const { getDownloadStream } = getStrategyFunctions(preview.source);
  if (!getDownloadStream) {
    return res.status(501).send('Not Implemented');
  }
  const ownerRequest = { ...req, user: { ...(req.user ?? {}), id: String(file.user) } };
  const streamPath = (preview.storageKey || preview.filepath).split('?')[0];
  const stream = await getDownloadStream(ownerRequest, streamPath);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="presentation-preview.pdf"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return stream.pipe(res);
};

module.exports = {
  createPresentationPreview,
  deletePresentationPreview,
  startPresentationPreview,
  streamPresentationPreview,
};
