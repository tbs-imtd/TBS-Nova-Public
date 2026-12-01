const fs = require('fs');
const { randomUUID } = require('node:crypto');
const axios = require('axios');
const FormData = require('form-data');
const { logger } = require('@librechat/data-schemas');
const { FileSources, uploadGuardrailDetailsSchema } = require('librechat-data-provider');
const { logAxiosError, generateShortLivedToken } = require('@librechat/api');
const {
  createRagMeteringRequest,
  recordRagServiceUsage,
} = require('~/server/services/ServiceUsageService');

/** Fixed refusal details from TBS-Nova-RAG legacy `/embed` (document_routes.py). */
const LEGACY_SAFETY_BLOCKED_PATTERN =
  /^Upload blocked by Content Safety \((jailbreak|protected_material)\)\.$/;
const LEGACY_SAFETY_UNAVAILABLE_PREFIX = 'Content Safety check failed: ';

function getAxiosErrorDetail(error) {
  if (!axios.isAxiosError(error)) {
    return null;
  }

  const responseData = error.response?.data;
  if (typeof responseData === 'string' && responseData.trim() !== '') {
    return responseData;
  }

  if (responseData != null && typeof responseData === 'object') {
    const { detail } = responseData;
    if (typeof detail === 'string' && detail.trim() !== '') {
      return detail;
    }
    if (Array.isArray(detail)) {
      const parts = detail
        .map((item) => {
          if (item && typeof item === 'object' && typeof item.msg === 'string') {
            return item.msg;
          }
          return null;
        })
        .filter(Boolean);
      if (parts.length > 0) {
        return parts.join('; ');
      }
    }
    if (typeof responseData.message === 'string' && responseData.message.trim() !== '') {
      return responseData.message;
    }
    if (typeof responseData.error === 'string' && responseData.error.trim() !== '') {
      return responseData.error;
    }

    try {
      return JSON.stringify(responseData);
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * @param {string} message
 * @param {number} [responseStatus]
 * @param {import('librechat-data-provider').UploadGuardrailDetails} [guardrail]
 */
function createUpstreamUploadError(message, responseStatus, guardrail) {
  const err = new Error(message);
  err.librechatUpstreamUpload = true;
  if (guardrail) {
    err.guardrail = guardrail;
  }
  if (
    typeof responseStatus === 'number' &&
    Number.isFinite(responseStatus) &&
    responseStatus >= 400 &&
    responseStatus < 500
  ) {
    err.upstreamHttpStatus = responseStatus;
  }
  return err;
}

/**
 * Deletes a file from the vector database. This function takes a file object, constructs the full path, and
 * verifies the path's validity before deleting the file. If the path is invalid, an error is thrown.
 *
 * @param {ServerRequest} req - The request object from Express.
 * @param {MongoFile} file - The file object to be deleted. It should have a `filepath` property that is
 *                           a string representing the path of the file relative to the publicPath.
 *
 * @returns {Promise<void>}
 *          A promise that resolves when the file has been successfully deleted, or throws an error if the
 *          file path is invalid or if there is an error in deletion.
 */
const deleteVectors = async (req, file) => {
  if (!file.embedded) {
    return;
  }
  if (!process.env.RAG_API_URL) {
    throw new Error('RAG API is not configured for vector deletion');
  }
  try {
    const jwtToken = generateShortLivedToken(req.user.id);

    return await axios.delete(`${process.env.RAG_API_URL}/documents`, {
      headers: {
        Authorization: `Bearer ${jwtToken}`,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      data: [file.file_id],
    });
  } catch (error) {
    logAxiosError({
      error,
      message: 'Error deleting vectors',
    });
    if (error.response?.status !== 404) {
      throw Object.assign(new Error('Vector deletion failed'), {
        status: error.response?.status,
        code: error.code,
      });
    }
  }
};

/**
 * Uploads a file to the configured Vector database
 *
 * @param {Object} params - The params object.
 * @param {Object} params.req - The request object from Express. It should have a `user` property with an `id` representing the user
 * @param {Express.Multer.File} params.file - The file object, which is part of the request. The file object should
 *                                     have a `path` property that points to the location of the uploaded file.
 * @param {string} params.file_id - The file ID.
 * @param {string} [params.entity_id] - The entity ID for shared resources.
 * @param {Object} [params.storageMetadata] - Storage metadata for dual storage pattern.
 *
 * @returns {Promise<{ filepath: string, bytes: number }>}
 *          A promise that resolves to an object containing:
 *            - filepath: The path where the file is saved.
 *            - bytes: The size of the file in bytes.
 */
async function uploadVectors({ req, file, file_id, entity_id, storageMetadata }) {
  if (!process.env.RAG_API_URL) {
    throw new Error('RAG_API_URL not defined');
  }

  let meteringRequest;
  try {
    const jwtToken = generateShortLivedToken(req.user.id);
    const formData = new FormData();
    formData.append('file_id', file_id);
    formData.append('file', fs.createReadStream(file.path));
    if (entity_id != null && entity_id) {
      formData.append('entity_id', entity_id);
    }

    // Include storage metadata for RAG API to store with embeddings
    if (storageMetadata) {
      formData.append('storage_metadata', JSON.stringify(storageMetadata));
    }

    const formHeaders = formData.getHeaders();
    meteringRequest = createRagMeteringRequest(req, 'upload_embed');

    const response = await axios.post(`${process.env.RAG_API_URL}/embed`, formData, {
      headers: {
        Authorization: `Bearer ${jwtToken}`,
        accept: 'application/json',
        ...formHeaders,
        ...meteringRequest.headers,
      },
    });
    await recordRagServiceUsage({ req, response, meteringRequest });

    const responseData = response.data;
    logger.debug('Response from embedding file', responseData);

    if (responseData.known_type === false) {
      throw new Error(`File embedding failed. The filetype ${file.mimetype} is not supported`);
    }

    if (!responseData.status) {
      throw new Error('File embedding failed.');
    }

    return {
      bytes: file.size,
      filename: file.originalname,
      filepath: FileSources.vectordb,
      embedded: Boolean(responseData.known_type),
    };
  } catch (error) {
    if (meteringRequest) {
      await recordRagServiceUsage({
        req,
        response: error?.response ?? { status: 500, headers: {} },
        meteringRequest,
      });
    }
    const responseStatus = error?.response?.status;
    const serviceCode = error?.response?.data?.code;
    // RAGFlow keeps its 400/503 error contract; only its safety codes enter this path.
    const currentSafetyRefusal =
      (responseStatus === 400 && serviceCode === 'content_safety_rejected') ||
      (responseStatus === 503 && serviceCode === 'content_safety_unavailable');
    const headers = error?.response?.headers;
    const duration = headers?.['x-nova-guardrail-evaluation-ms'];
    const rule = headers?.['x-nova-guardrail-rule-id'];
    let evaluationMs = null;
    if (duration !== undefined) {
      evaluationMs =
        typeof duration === 'string' && /^\d{1,8}$/.test(duration) ? Number(duration) : NaN;
    }
    const diagnostic = uploadGuardrailDetailsSchema.safeParse({
      errorId: headers?.['x-nova-guardrail-error-id'],
      ruleIds: rule === undefined ? [] : [rule],
      evaluationMs,
    });
    if (
      axios.isAxiosError(error) &&
      (currentSafetyRefusal ||
        ([422, 502].includes(responseStatus) &&
          headers?.['x-nova-guardrail-error-id'] !== undefined))
    ) {
      if (
        !diagnostic.success ||
        (currentSafetyRefusal && responseStatus === 503 && diagnostic.data.ruleIds.length > 0)
      ) {
        const unavailable = { errorId: randomUUID(), ruleIds: [], evaluationMs: null };
        logger.warn(
          `guardrails.upload.diagnostics_invalid error_reference=${unavailable.errorId} rule_ids=none evaluation_ms=unavailable`,
        );
        throw createUpstreamUploadError('Upload safety checks unavailable.', 502, unavailable);
      }
      logger.warn(
        `guardrails.upload.rejected error_reference=${diagnostic.data.errorId} rule_ids=${diagnostic.data.ruleIds.join(',') || 'none'} evaluation_ms=${diagnostic.data.evaluationMs ?? 'unavailable'}`,
      );
      throw createUpstreamUploadError(
        diagnostic.data.ruleIds.length
          ? 'Upload blocked by Content Safety.'
          : 'Upload safety checks unavailable.',
        error.response.status,
        diagnostic.data,
      );
    }
    // The legacy RAG service reports safety outcomes only as fixed FastAPI detail strings.
    // Match them exactly so other 422/502 responses keep their existing handling, and never
    // forward the 502 detail because it embeds the provider's response body.
    const legacyDetail = error?.response?.data?.detail;
    const legacyRule =
      responseStatus === 422 && typeof legacyDetail === 'string'
        ? LEGACY_SAFETY_BLOCKED_PATTERN.exec(legacyDetail)?.[1]
        : undefined;
    const legacyUnavailable =
      responseStatus === 502 &&
      typeof legacyDetail === 'string' &&
      legacyDetail.startsWith(LEGACY_SAFETY_UNAVAILABLE_PREFIX);
    if (axios.isAxiosError(error) && (legacyRule || legacyUnavailable)) {
      // Legacy RAG has no error reference; this one is minted here and only resolves in Nova logs.
      const legacy = {
        errorId: randomUUID(),
        ruleIds: legacyRule ? [legacyRule] : [],
        evaluationMs: null,
      };
      logger.warn(
        `guardrails.upload.rejected source=legacy_rag error_reference=${legacy.errorId} rule_ids=${legacyRule ?? 'none'} evaluation_ms=unavailable`,
      );
      throw createUpstreamUploadError(
        legacyRule ? 'Upload blocked by Content Safety.' : 'Upload safety checks unavailable.',
        responseStatus,
        legacy,
      );
    }
    logAxiosError({
      error,
      message: 'Error uploading vectors',
    });
    if (axios.isAxiosError(error) && error.response) {
      const status = error.response.status;
      const detail = getAxiosErrorDetail(error);
      const message =
        (detail && detail.trim()) ||
        (typeof error.message === 'string' ? error.message : '') ||
        'An error occurred during file upload.';
      throw createUpstreamUploadError(message, status);
    }
    const detail = getAxiosErrorDetail(error);
    if (detail) {
      throw new Error(`${error.message}: ${detail}`);
    }
    throw new Error(error.message || 'An error occurred during file upload.');
  }
}

module.exports = {
  deleteVectors,
  uploadVectors,
};
