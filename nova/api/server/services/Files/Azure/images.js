const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { logger } = require('@librechat/data-schemas');
const { unpackSavedFile } = require('@librechat/api');
const { resizeImageBuffer } = require('../images/resize');
const { updateUser, updateFile } = require('~/models');
const { saveBufferToAzure } = require('./crud');

/**
 * Uploads an image file to Azure Blob Storage.
 * It resizes and converts the image similar to your Firebase implementation.
 *
 * @returns {Promise<{ filepath: string, storageKey: string, bytes: number, width: number, height: number }>}
 */
async function uploadImageToAzure({
  req,
  file,
  file_id,
  endpoint,
  resolution = 'high',
  basePath = 'images',
  containerName,
}) {
  try {
    const appConfig = req.config;
    const inputFilePath = file.path;
    const inputBuffer = await fs.promises.readFile(inputFilePath);
    const {
      buffer: resizedBuffer,
      width,
      height,
    } = await resizeImageBuffer(inputBuffer, resolution, endpoint);
    const extension = path.extname(inputFilePath);
    const userId = req.user.id;
    let webPBuffer;
    let fileName = `${file_id}__${path.basename(inputFilePath)}`;
    const targetExtension = `.${appConfig.imageOutputType}`;

    if (extension.toLowerCase() === targetExtension) {
      webPBuffer = resizedBuffer;
    } else {
      webPBuffer = await sharp(resizedBuffer).toFormat(appConfig.imageOutputType).toBuffer();
      const extRegExp = new RegExp(path.extname(fileName) + '$');
      fileName = fileName.replace(extRegExp, targetExtension);
      if (!path.extname(fileName)) {
        fileName += targetExtension;
      }
    }
    const saved = unpackSavedFile(
      await saveBufferToAzure({
        userId,
        buffer: webPBuffer,
        fileName,
        fileId: file_id,
        basePath,
        containerName,
      }),
    );
    await fs.promises.unlink(inputFilePath);
    const bytes = Buffer.byteLength(webPBuffer);
    return { ...saved, bytes, width, height };
  } catch (error) {
    logger.error('[uploadImageToAzure] Error uploading image:', error);
    throw error;
  }
}

/**
 * Prepares the image URL and updates the file record.
 *
 * @param {object} req - The Express request object.
 * @param {MongoFile} file - The file object.
 * @returns {Promise<[MongoFile, string]>}
 */
async function prepareAzureImageURL(req, file) {
  const { filepath } = file;
  const promises = [];
  promises.push(updateFile({ file_id: file.file_id }));
  promises.push(filepath);
  return await Promise.all(promises);
}

/**
 * Uploads and processes a user's avatar to Azure Blob Storage.
 *
 * @returns {Promise<string>} The Nova-relative avatar path.
 */
async function processAzureAvatar({
  buffer,
  userId,
  manual,
  agentId,
  basePath = 'images',
  containerName,
}) {
  try {
    const metadata = await sharp(buffer).metadata();
    const extension = metadata.format === 'gif' ? 'gif' : 'png';
    const timestamp = new Date().getTime();

    const fileName = agentId
      ? `agent-${agentId}-avatar-${timestamp}.${extension}`
      : `avatar-${timestamp}.${extension}`;

    const saved = unpackSavedFile(
      await saveBufferToAzure({
        userId,
        buffer,
        fileName,
        basePath,
        containerName,
      }),
    );
    const isManual = manual === 'true';
    const url = `${saved.filepath}?manual=${isManual}`;

    if (isManual && !agentId) {
      await updateUser(userId, { avatar: url });
    }

    return url;
  } catch (error) {
    logger.error('[processAzureAvatar] Error uploading profile picture to Azure:', error);
    throw error;
  }
}

module.exports = {
  uploadImageToAzure,
  prepareAzureImageURL,
  processAzureAvatar,
};
