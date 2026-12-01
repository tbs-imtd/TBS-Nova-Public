const fs = require('fs').promises;
const express = require('express');
const { logger } = require('@librechat/data-schemas');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { resizeAvatar } = require('~/server/services/Files/images/avatar');
const { getFileStrategy } = require('~/server/utils/getFileStrategy');
const { resolveTempUploadPath } = require('~/server/utils/files');
const { filterFile } = require('~/server/services/Files/process');

const router = express.Router();

router.post('/', async (req, res) => {
  let tempFilePath;
  try {
    const appConfig = req.config;
    const userId = req.user.id;

    if (!userId) {
      throw new Error('User ID is undefined');
    }

    tempFilePath = resolveTempUploadPath({
      uploadsPath: appConfig.paths.uploads,
      userId,
      filePath: req.file.path,
    });
    req.file.path = tempFilePath;
    filterFile({ req, file: req.file, image: true, isAvatar: true });
    const { manual } = req.body ?? {};
    const input = await fs.readFile(tempFilePath);

    const fileStrategy = getFileStrategy(appConfig, { isAvatar: true });
    const desiredFormat = appConfig.imageOutputType;
    const resizedBuffer = await resizeAvatar({
      userId,
      input,
      desiredFormat,
    });

    const { processAvatar } = getStrategyFunctions(fileStrategy);
    const url = await processAvatar({
      buffer: resizedBuffer,
      userId,
      manual,
      tenantId: req.user.tenantId,
    });

    res.json({ url });
  } catch (error) {
    const message = 'An error occurred while uploading the profile picture';
    logger.error(message, error);
    res.status(500).json({ message });
  } finally {
    if (tempFilePath) {
      try {
        await fs.unlink(tempFilePath);
        logger.debug('[/files/images/avatar] Temp. image upload file deleted');
      } catch {
        logger.debug('[/files/images/avatar] Temp. image upload file already deleted');
      }
    }
  }
});

module.exports = router;
