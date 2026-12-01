const express = require('express');
const router = express.Router();
const controller = require('../controllers/Balance');
const { messageIpLimiter, messageUserLimiter, requireJwtAuth } = require('../middleware/');

router.get('/', requireJwtAuth, messageIpLimiter, messageUserLimiter, controller);

module.exports = router;
