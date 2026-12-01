const express = require('express');
const { resolveUploadErrorResponse, resolveUploadErrorHttpStatus } = require('@librechat/api');
const { megabyte, mergeFileConfig } = require('librechat-data-provider');
const {
  createFileLimiters,
  configMiddleware,
  requireJwtAuth,
  uaParser,
  checkBan,
} = require('~/server/middleware');
const { restoreTenantContextFromReq } = require('@librechat/api');
const { avatar: asstAvatarRouter } = require('~/server/routes/assistants/v1');
const { avatar: agentAvatarRouter } = require('~/server/routes/agents/v1');
const { createMulterInstance } = require('./multer');

const files = require('./files');
const images = require('./images');
const avatar = require('./avatar');
const speech = require('./speech');

const handleUploadMiddleware = (uploadMiddleware) => (req, res, next) => {
  uploadMiddleware(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error.code === 'LIMIT_FILE_SIZE') {
      error.limitMB = mergeFileConfig(req.config?.fileConfig).serverFileSizeLimit / megabyte;
    }

    const uploadErrorResponse = resolveUploadErrorResponse(
      error,
      'An error occurred while uploading the file.',
    );
    const httpStatus = resolveUploadErrorHttpStatus(error) ?? 400;
    return res.status(httpStatus).json(uploadErrorResponse);
  });
};

const initialize = async () => {
  const router = express.Router();
  router.use(requireJwtAuth);
  router.use(configMiddleware);
  router.use(checkBan);
  router.use(uaParser);

  const upload = await createMulterInstance();
  router.post('/speech/stt', upload.single('audio'), restoreTenantContextFromReq);

  /* Important: speech route must be added before the upload limiters */
  router.use('/speech', speech);

  const { fileUploadIpLimiter, fileUploadUserLimiter } = createFileLimiters();

  /** Apply rate limiters to all POST routes (excluding /speech which is handled above) */
  router.use((req, res, next) => {
    if (req.method === 'POST' && !req.path.startsWith('/speech')) {
      return fileUploadIpLimiter(req, res, (err) => {
        if (err) {
          return next(err);
        }
        return fileUploadUserLimiter(req, res, next);
      });
    }
    next();
  });

  router.post('/', handleUploadMiddleware(upload.single('file')), restoreTenantContextFromReq);
  router.post('/images', handleUploadMiddleware(upload.single('file')), restoreTenantContextFromReq);
  router.post(
    '/images/avatar',
    handleUploadMiddleware(upload.single('file')),
    restoreTenantContextFromReq,
  );
  router.post(
    '/images/agents/:agent_id/avatar',
    handleUploadMiddleware(upload.single('file')),
    restoreTenantContextFromReq,
  );
  router.post(
    '/images/assistants/:assistant_id/avatar',
    handleUploadMiddleware(upload.single('file')),
    restoreTenantContextFromReq,
  );

  router.use('/', files);
  router.use('/images', images);
  router.use('/images/avatar', avatar);
  router.use('/images/agents', agentAvatarRouter);
  router.use('/images/assistants', asstAvatarRouter);
  return router;
};

module.exports = { initialize };
