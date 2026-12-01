const express = require('express');
const { logger } = require('@librechat/data-schemas');
const { requireJwtAuth, checkAdmin, configMiddleware } = require('~/server/middleware');
const { getConnectionStatus } = require('~/server/services/ConnectionStatusService');

const router = express.Router();

router.use(requireJwtAuth, checkAdmin, configMiddleware);

router.get('/status', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });

  try {
    return res.status(200).json(await getConnectionStatus(process.env, req.config));
  } catch (error) {
    logger.error('[connections/status] Failed to build the connection status response', {
      errorType: error?.name ?? 'Error',
    });
    return res.status(500).json({ message: 'Unable to check environment connections' });
  }
});

module.exports = router;
