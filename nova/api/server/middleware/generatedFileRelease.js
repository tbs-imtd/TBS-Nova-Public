const { logger } = require('@librechat/data-schemas');
const {
  emitSecurityEvent,
  canReleaseGeneratedFile,
  readApprovedGeneratedFile,
  generatedFileReleaseRequired,
} = require('@librechat/api');
const { getGeneratedFileScreeningPolicy } = require('~/server/services/GuardrailThresholdsService');
const { fileNotFoundBody } = require('~/server/utils/locale');

/**
 * Refuses a code-execution output that has no current guardrail approval, as if it did not
 * exist: no bytes, preview, text or signed URL. Metadata-only audit; never the name or content.
 */
const denyGeneratedFile = async (req, res, file) => {
  logger.warn('[generatedFileRelease] Withheld code-execution output requested');
  await emitSecurityEvent(
    {
      eventName: 'audit.access.denied',
      outcome: 'denied',
      resourceId: file?.file_id,
      resourceType: 'file',
      reasonCode: 'GENERATED_FILE_WITHHELD',
    },
    req,
  ).catch(() => undefined);
  if (!res.headersSent) {
    res.status(404).json(fileNotFoundBody(req));
  }
};

/** Whether `file` belongs to the requesting user (never a viewer of an agent it is attached to). */
const isGeneratedFileOwner = (req, file) =>
  file?.user != null && req.user?.id != null && String(file.user) === String(req.user.id);

/**
 * Mount after `fileAccess`. While guardrails are on, a code-execution output is released only
 * with an approval of its stored content (see `screenGeneratedFile`), or with its unscreened
 * record while the Admin Center still has screening off for its classification. The switch is
 * read once here and reused by `sendStoredFile` for the same request. Only the file's owner
 * may rely on the switch: `fileAccess` also admits viewers of an agent the output is attached
 * to, and they get approved content only.
 */
const generatedFileRelease = async (req, res, next) => {
  try {
    const file = req.fileAccess?.file;
    req.generatedFileScreening = isGeneratedFileOwner(req, file)
      ? await getGeneratedFileScreeningPolicy([file])
      : undefined;
    if (canReleaseGeneratedFile(file, req.generatedFileScreening)) {
      return next();
    }
    return denyGeneratedFile(req, res, file);
  } catch (_error) {
    logger.error('[generatedFileRelease] Release check failed');
    return denyGeneratedFile(req, res, req.fileAccess?.file);
  }
};

/**
 * Sends a stored File's bytes. A code-execution output under guardrails is read in full and
 * sent only when it is exactly the approved content; otherwise the stream is piped as before.
 *
 * @returns {Promise<boolean>} `false` when the File was refused (the response is already sent).
 */
const sendStoredFile = async ({ req, res, file, stream, setHeaders }) => {
  if (!generatedFileReleaseRequired(file)) {
    setHeaders();
    stream.pipe(res);
    return true;
  }
  // Only the owner routes behind `generatedFileRelease` read the switch; any other caller (a
  // shared link) gets the all-on default, so it serves approved content only.
  const content = await readApprovedGeneratedFile(stream, file, req.generatedFileScreening);
  if (!content) {
    await denyGeneratedFile(req, res, file);
    return false;
  }
  setHeaders();
  res.end(content);
  return true;
};

module.exports = { generatedFileRelease, denyGeneratedFile, sendStoredFile, isGeneratedFileOwner };
