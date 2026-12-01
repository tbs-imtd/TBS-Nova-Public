const fs = require('fs');
const path = require('path');
const express = require('express');
const mime = require('mime');
const {
  isEnabled,
  guardrailsDeploymentEnabled,
  getAzureContainerClient,
  canReleaseGeneratedFile,
  hasGeneratedFileRelease,
  readApprovedGeneratedFile,
  generatedFileReleaseRequired,
} = require('@librechat/api');
const { logger, runAsSystem } = require('@librechat/data-schemas');
const { getGeneratedFileScreeningPolicy } = require('~/server/services/GuardrailThresholdsService');
const { denyGeneratedFile } = require('~/server/middleware/generatedFileRelease');
const { resolveActiveAuthCookieUserId } = require('~/server/middleware/authCookies');
const staticCache = require('../utils/staticCache');
const { File } = require('~/db/models');
const paths = require('~/config/paths');
const { getFiles } = require('~/models');

const skipGzipScan = !isEnabled(process.env.ENABLE_IMAGE_OUTPUT_GZIP_SCAN);

const isSafeImageSegment = (value) =>
  typeof value === 'string' && value.length > 0 && !value.includes('..') && !value.includes('/');

/** Code-execution images are stored as `<file_id>.<ext>`; every File id is a v4 UUID. */
const FILE_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

const collectFileIds = (value, target) => {
  for (const match of value.matchAll(FILE_ID)) {
    target.add(match[0].toLowerCase());
  }
};

/**
 * The on-disk file a static request resolves to, by its real name: on a case-insensitive file
 * system, or through an alias such as a Windows short name, the request text can differ from
 * the stored name. `file` is the real path and `storedPath` its `/`-separated path under the
 * image root; `null` when the request does not name a file under the image root.
 */
const resolveLocalImage = async (requestPath) => {
  const root = path.resolve(paths.imageOutput);
  const candidate = path.resolve(root, `.${path.sep}${requestPath}`);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    return null;
  }
  try {
    const real = await fs.promises.realpath(candidate);
    const realRoot = await fs.promises.realpath(root);
    const stat = await fs.promises.stat(real);
    if (!stat.isFile() || !real.startsWith(`${realRoot}${path.sep}`)) {
      return null;
    }
    return { file: real, storedPath: path.relative(realRoot, real).split(path.sep).join('/') };
  } catch {
    return null;
  }
};

/**
 * File-backed images are stored as `<file_id>.<ext>` (code outputs), `<file_id>__<name>`
 * (uploads) or `<file_id>-<name>` (saved generated images), the naming the Azure retention
 * sweep also recognises. Avatars and other assets are named otherwise.
 */
const FILE_IMAGE_NAME =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:$|\.|__|-)/i;

/** Seconds after `expiresAt` at which MongoDB's TTL index removes an unsaved upload. */
const UPLOAD_TTL_SECONDS = File.schema.path('expiresAt').options.expires;

/**
 * The image root-relative storage path (`<user>/<name>`) a File record names: its Azure blob key,
 * or its local or legacy blob URL path. `null` for a record stored elsewhere.
 */
const recordImagePath = (record) => {
  let locator = record.storageKey || record.filepath || '';
  try {
    locator = decodeURIComponent(new URL(locator, 'http://localhost').pathname);
  } catch {
    return null;
  }
  const match = /(?:^|\/)images\/([^/]+\/[^/]+)$/.exec(locator);
  return match ? match[1] : null;
};

/**
 * A record vouches for a file-named image only while it is live (not past its retention
 * deadline nor its upload TTL) and only for the exact object it stores: a guessed or reused
 * id cannot release bytes kept under another name, such as an orphaned code output.
 */
const vouchesForImage = (record, storedPath) => {
  const now = Date.now();
  if (record.expiredAt && new Date(record.expiredAt).getTime() <= now) {
    return false;
  }
  if (record.expiresAt && new Date(record.expiresAt).getTime() + UPLOAD_TTL_SECONDS * 1000 <= now) {
    return false;
  }
  return recordImagePath(record) === storedPath;
};

/**
 * An output released only by its unscreened record (produced while an administrator had
 * screening off for its classification) was never screened, so it is served to its owner alone:
 * verified, active session cookies naming the record's user. This does not depend on
 * `secureImageLinks`, which may leave `/images/` otherwise unauthenticated; anyone else is
 * refused as if the image did not exist. A failed identity check refuses (fail closed).
 */
const isUnscreenedOwner = async (req, record) => {
  try {
    const resolved = await resolveActiveAuthCookieUserId(req);
    return !resolved.error && record.user != null && String(record.user) === resolved.userId;
  } catch {
    return false;
  }
};

/** Reads the stored image the request resolves to (local first, then Azure, as served). */
const openStoredImage = async (local, segments) => {
  if (local) {
    return fs.createReadStream(local.file);
  }
  if (segments.length !== 2 || !segments.every(isSafeImageSegment)) {
    return null;
  }
  const containerClient = await getAzureContainerClient();
  if (!containerClient) {
    return null;
  }
  const response = await containerClient
    .getBlockBlobClient(`images/${segments[0]}/${segments[1]}`)
    .download();
  return response.readableStreamBody ?? null;
};

/**
 * Applies the generated-file release gate to `/images/`, which serves stored bytes directly.
 * While guardrails are on, an image named by a File id (see `FILE_IMAGE_NAME`) is served only
 * when a live record of that id stores exactly that object; a missing, expired or mismatched
 * record refuses it as if absent, so the bytes of an output whose record is gone are never
 * released. A code-execution output additionally needs a current approval and bytes that are
 * exactly the approved ones; one released only by its unscreened record is also served only to
 * its authenticated owner (`isUnscreenedOwner`). Avatars and other assets pass through unchanged, after the
 * existing image-link authentication.
 *
 * The id is read from the raw and decoded request and from the real name of the file it
 * resolves to, so case, encoding, query strings and file-system aliases name the same record.
 * A failed lookup refuses (fail closed) only requests that name a File id.
 */
const withholdGeneratedImages = async (req, res, next) => {
  if (!guardrailsDeploymentEnabled()) {
    return next();
  }
  let decoded;
  try {
    decoded = decodeURIComponent(req.path);
  } catch {
    // The static handlers refuse a malformed path themselves.
    return next();
  }
  const segments = req.path.split('/').filter(Boolean);
  try {
    const fileIds = new Set();
    collectFileIds(req.path, fileIds);
    collectFileIds(decoded, fileIds);
    const local = await resolveLocalImage(decoded);
    const names = [req.path, decoded];
    if (local) {
      collectFileIds(local.storedPath, fileIds);
      names.push(local.storedPath);
    }
    if (fileIds.size === 0) {
      return next();
    }
    /** Ids whose File record must vouch for the object, which is what would be served. */
    const namedIds = new Set();
    for (const name of names) {
      const match = FILE_IMAGE_NAME.exec(path.posix.basename(name));
      if (match) {
        namedIds.add(match[1].toLowerCase());
      }
    }
    const storedPath =
      local?.storedPath ??
      (segments.length === 2 && segments.every(isSafeImageSegment) ? segments.join('/') : null);
    const ids = [...fileIds];
    const records =
      (await runAsSystem(() => getFiles({ file_id: { $in: ids } }, null, { text: 0 }))) ?? [];
    const recordsById = new Map(records.map((record) => [record.file_id, record]));
    const screening = await getGeneratedFileScreeningPolicy(records);
    let approved = null;
    for (const fileId of ids) {
      const record = recordsById.get(fileId);
      if (namedIds.has(fileId) && !(record && vouchesForImage(record, storedPath))) {
        return denyGeneratedFile(req, res, record ?? { file_id: fileId });
      }
      if (!record) {
        continue;
      }
      if (!canReleaseGeneratedFile(record, screening)) {
        return denyGeneratedFile(req, res, record);
      }
      if (!generatedFileReleaseRequired(record)) {
        continue;
      }
      if (!hasGeneratedFileRelease(record) && !(await isUnscreenedOwner(req, record))) {
        return denyGeneratedFile(req, res, record);
      }
      approved = record;
    }
    if (!approved) {
      return next();
    }
    const stream = await openStoredImage(local, segments);
    const content = stream ? await readApprovedGeneratedFile(stream, approved, screening) : null;
    if (!content) {
      return denyGeneratedFile(req, res, approved);
    }
    res.setHeader('Content-Type', mime.getType(decoded) || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.end(content);
  } catch (_error) {
    logger.error('[withholdGeneratedImages] Release check failed');
    return denyGeneratedFile(req, res, null);
  }
};

const streamAzureImageIfMissing = async (req, res, next) => {
  const segments = req.path.split('/').filter(Boolean);
  if (segments.length !== 2) {
    return next();
  }

  const [userId, fileName] = segments;
  if (!isSafeImageSegment(userId) || !isSafeImageSegment(fileName)) {
    return next();
  }

  try {
    const containerClient = await getAzureContainerClient();
    if (!containerClient) {
      return next();
    }

    const blobPath = `images/${userId}/${fileName}`;
    const blockBlobClient = containerClient.getBlockBlobClient(blobPath);
    const response = await blockBlobClient.download();
    if (!response.readableStreamBody) {
      return next();
    }

    res.setHeader('Content-Type', mime.getType(fileName) || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return response.readableStreamBody.pipe(res);
  } catch (error) {
    if (error.statusCode === 404) {
      return next();
    }
    logger.warn('[streamAzureImageIfMissing] Failed to stream Azure image:', error.message);
    return next();
  }
};

const router = express.Router();
router.use(withholdGeneratedImages);
router.use(staticCache(paths.imageOutput, { skipGzipScan }));
router.use(streamAzureImageIfMissing);

module.exports = router;
