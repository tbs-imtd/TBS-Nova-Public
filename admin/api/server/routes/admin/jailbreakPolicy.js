const express = require('express');
const ProtectedBAdminController = require('~/server/controllers/ProtectedBAdminController');

const router = express.Router();

router.get('/', ProtectedBAdminController.getJailbreakPolicy);
router.put('/', ProtectedBAdminController.updateJailbreakPolicy);

module.exports = router;
