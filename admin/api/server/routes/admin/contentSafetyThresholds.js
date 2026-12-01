const express = require('express');
const ProtectedBAdminController = require('~/server/controllers/ProtectedBAdminController');

const router = express.Router();

router.get('/', ProtectedBAdminController.getContentSafetyThresholds);
router.put('/', ProtectedBAdminController.updateContentSafetyThresholds);

module.exports = router;
