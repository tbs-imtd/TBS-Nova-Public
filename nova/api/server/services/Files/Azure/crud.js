const fs = require('fs');
const path = require('path');
const mime = require('mime');
const fetch = require('node-fetch');
const { logger } = require('@librechat/data-schemas');
const {
  getAzureContainerClient,
  deleteRagFile,
  buildAzureBlobPath,
  buildAzurePublicPath,
  isAzureContentApiPath,
  resolveAzureBlobLocator,
} = require('@librechat/api');

const defaultBasePath = 'images';
const { AZURE_CONTAINER_NAME = 'files' } = process.env;
const RETENTION_RECOVERY_PREFIXES = ['images', 'uploads'];

const ensurePrivateContainer = async (containerClient) => {
  await containerClient.createIfNotExists();
};

const toAzureSaveResult = ({ userId, fileName, fileId, basePath = defaultBasePath }) => {
  const storageKey = buildAzureBlobPath({ userId, fileName, basePath });
  return {
    storageKey,
    filepath: buildAzurePublicPath({ fileId, userId, fileName, basePath }),
  };
};

const isBlobForFile = ({ blobPath, fileId, userId }) => {
  const pathSegments = blobPath.split('/');
  const basename = pathSegments.at(-1) ?? '';
  return (
    pathSegments.includes(userId) &&
    (basename === fileId || basename.startsWith(`${fileId}__`) || basename.startsWith(`${fileId}-`))
  );
};

const findRetentionRecoveryBlobPaths = async ({ containerClient, file, userId }) => {
  if (!file.file_id || !isAzureContentApiPath(file.filepath ?? '')) {
    return [];
  }

  const matches = [];
  for (const basePath of RETENTION_RECOVERY_PREFIXES) {
    const prefix = `${basePath}/${userId}/`;
    for await (const blob of containerClient.listBlobsFlat({ prefix })) {
      if (isBlobForFile({ blobPath: blob.name, fileId: file.file_id, userId })) {
        matches.push(blob.name);
      }
    }
  }
  return matches;
};

/**
 * Uploads a buffer to Azure Blob Storage.
 *
 * Files will be stored at the path: {basePath}/{userId}/{fileName} within the container.
 *
 * @returns {Promise<{ filepath: string, storageKey: string }>}
 */
async function saveBufferToAzure({
  userId,
  buffer,
  fileName,
  fileId,
  basePath = defaultBasePath,
  containerName,
}) {
  try {
    const containerClient = await getAzureContainerClient(containerName);
    await ensurePrivateContainer(containerClient);
    const saved = toAzureSaveResult({ userId, fileName, fileId, basePath });
    const blockBlobClient = containerClient.getBlockBlobClient(saved.storageKey);
    await blockBlobClient.uploadData(buffer);
    return saved;
  } catch (error) {
    logger.error('[saveBufferToAzure] Error uploading buffer:', error);
    throw error;
  }
}

/**
 * Saves a file from a URL to Azure Blob Storage.
 *
 * @returns {Promise<{ filepath: string, storageKey: string }>}
 */
async function saveURLToAzure({
  userId,
  URL,
  fileName,
  fileId,
  basePath = defaultBasePath,
  containerName,
}) {
  try {
    const response = await fetch(URL);
    const buffer = await response.buffer();
    return await saveBufferToAzure({ userId, buffer, fileName, fileId, basePath, containerName });
  } catch (error) {
    logger.error('[saveURLToAzure] Error uploading file from URL:', error);
    throw error;
  }
}

/**
 * Retrieves a Nova-relative file path for an Azure blob.
 *
 * @returns {Promise<string>} The public Nova path for the blob.
 */
async function getAzureURL({ fileName, fileId, basePath = defaultBasePath, userId }) {
  return buildAzurePublicPath({ fileId, userId, fileName, basePath });
}

/**
 * Deletes a blob from Azure Blob Storage.
 *
 * @param {Object} params
 * @param {ServerRequest} params.req - The Express request object.
 * @param {MongoFile} params.file - The file object.
 */
async function deleteFileFromAzure(req, file) {
  await deleteRagFile({ userId: req.user.id, file });

  try {
    const locator = file.storageKey || file.filepath;
    let containerName = AZURE_CONTAINER_NAME;
    let blobPaths;
    if (file.storageKey || !isAzureContentApiPath(locator)) {
      const resolved = resolveAzureBlobLocator(locator, AZURE_CONTAINER_NAME);
      containerName = resolved.containerName;
      blobPaths = [resolved.blobPath];
    }
    const containerClient = await getAzureContainerClient(containerName);
    blobPaths ??= await findRetentionRecoveryBlobPaths({
      containerClient,
      file,
      userId: req.user.id,
    });
    if (blobPaths.length === 0) {
      throw new Error('Azure blob locator could not be recovered');
    }
    if (blobPaths.some((blobPath) => !blobPath.split('/').includes(req.user.id))) {
      throw new Error('User ID not found in blob path');
    }
    await Promise.all(
      blobPaths.map((blobPath) => containerClient.getBlockBlobClient(blobPath).delete()),
    );
    logger.debug('[deleteFileFromAzure] Blob deleted successfully from Azure Blob Storage');
  } catch (error) {
    logger.error('[deleteFileFromAzure] Error deleting blob:', error);
    if (error.statusCode === 404) {
      return;
    }
    throw error;
  }
}

/**
 * Streams a file from disk directly to Azure Blob Storage without loading
 * the entire file into memory.
 *
 * @returns {Promise<{ filepath: string, storageKey: string }>}
 */
async function streamFileToAzure({
  userId,
  filePath,
  fileName,
  fileId,
  basePath = defaultBasePath,
  containerName,
}) {
  try {
    const containerClient = await getAzureContainerClient(containerName);
    await ensurePrivateContainer(containerClient);

    const saved = toAzureSaveResult({ userId, fileName, fileId, basePath });
    const blockBlobClient = containerClient.getBlockBlobClient(saved.storageKey);

    const stats = await fs.promises.stat(filePath);
    const fileStream = fs.createReadStream(filePath);
    const blobContentType = mime.getType(fileName);
    await blockBlobClient.uploadStream(fileStream, undefined, undefined, {
      blobHTTPHeaders: {
        blobContentType,
      },
      onProgress: (progress) => {
        logger.debug(
          `[streamFileToAzure] Upload progress: ${progress.loadedBytes} bytes of ${stats.size}`,
        );
      },
    });

    return saved;
  } catch (error) {
    logger.error('[streamFileToAzure] Error streaming file:', error);
    throw error;
  }
}

/**
 * Uploads a file from the local file system to Azure Blob Storage.
 *
 * @returns {Promise<{ filepath: string, storageKey: string, bytes: number }>}
 */
async function uploadFileToAzure({
  req,
  file,
  file_id,
  basePath = defaultBasePath,
  containerName,
}) {
  try {
    const inputFilePath = file.path;
    const stats = await fs.promises.stat(inputFilePath);
    const bytes = stats.size;
    const userId = req.user.id;
    const fileName = `${file_id}__${path.basename(inputFilePath)}`;

    const saved = await streamFileToAzure({
      userId,
      filePath: inputFilePath,
      fileName,
      fileId: file_id,
      basePath,
      containerName,
    });

    return { ...saved, bytes };
  } catch (error) {
    logger.error('[uploadFileToAzure] Error uploading file:', error);
    throw error;
  }
}

/**
 * Retrieves a readable stream for a blob from Azure Blob Storage.
 *
 * @param {object} _req - The Express request object.
 * @param {string} locator - storageKey, Nova-relative path, or legacy Azure URL.
 * @returns {Promise<ReadableStream>} A readable stream of the blob.
 */
async function getAzureFileStream(_req, locator) {
  try {
    const { containerName, blobPath } = resolveAzureBlobLocator(locator, AZURE_CONTAINER_NAME);
    const containerClient = await getAzureContainerClient(containerName);
    const blockBlobClient = containerClient.getBlockBlobClient(blobPath);
    const response = await blockBlobClient.download();
    if (!response.readableStreamBody) {
      throw new Error('Azure blob response did not include a stream');
    }
    return response.readableStreamBody;
  } catch (error) {
    logger.error('[getAzureFileStream] Error getting blob stream:', error);
    throw error;
  }
}

module.exports = {
  saveBufferToAzure,
  saveURLToAzure,
  getAzureURL,
  deleteFileFromAzure,
  uploadFileToAzure,
  getAzureFileStream,
  streamFileToAzure,
};
