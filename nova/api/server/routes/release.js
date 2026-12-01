const express = require('express');
const { getReleaseInfo } = require('~/server/utils/release');

const router = express.Router();

router.get('/', function (_req, res) {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });
  return res.status(200).send(getReleaseInfo());
});

module.exports = router;
