const path = require('path');
const fs = require('fs').promises;
const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  verifyAgentUploadPermission,
  resolveUploadErrorResponse,
  resolveUploadErrorHttpStatus,
  isUploadClassificationError,
} = require('@librechat/api');
const { isAssistantsEndpoint } = require('librechat-data-provider');
const {
  processAgentFileUpload,
  processImageFile,
  filterFile,
} = require('~/server/services/Files/process');
const { checkPermission } = require('~/server/services/PermissionService');
const { isFrenchLocale } = require('~/server/utils/locale');
const { resolveTempUploadPath } = require('~/server/utils/files');
const db = require('~/models');

const router = express.Router();

router.post('/', async (req, res) => {
  const metadata = req.body;
  const appConfig = req.config;
  let tempFilePath;

  try {
    tempFilePath = resolveTempUploadPath({
      uploadsPath: appConfig.paths.uploads,
      userId: req.user.id,
      filePath: req.file.path,
    });
    req.file.path = tempFilePath;
    filterFile({ req, image: true });

    metadata.temp_file_id = metadata.file_id;
    metadata.file_id = req.file_id;

    if (!isAssistantsEndpoint(metadata.endpoint) && metadata.tool_resource != null) {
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
      return await processAgentFileUpload({ req, res, metadata });
    }

    await processImageFile({ req, res, metadata });
  } catch (error) {
    // TODO: delete remote file if it exists
    logger.error('[/files/images] Error processing file:', error);

    if (isUploadClassificationError(error)) {
      return res.status(error.status).json({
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
    }

    const payload = resolveUploadErrorResponse(error, undefined, isFrenchLocale(req));
    const httpStatus = resolveUploadErrorHttpStatus(error) ?? 500;

    try {
      const filepath = path.join(
        appConfig.paths.imageOutput,
        req.user.id,
        path.basename(req.file.filename),
      );
      await fs.unlink(filepath);
    } catch (error) {
      logger.error('[/files/images] Error deleting file:', error);
    }
    res.status(httpStatus).json(payload);
  } finally {
    if (tempFilePath) {
      try {
        await fs.unlink(tempFilePath);
        logger.debug('[/files/images] Temp. image upload file deleted');
      } catch {
        logger.debug('[/files/images] Temp. image upload file already deleted');
      }
    }
  }
});

module.exports = router;
