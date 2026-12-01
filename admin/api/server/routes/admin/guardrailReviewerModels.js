const express = require('express');
const ProtectedBAdminController = require('~/server/controllers/ProtectedBAdminController');

const router = express.Router();

router.get('/', ProtectedBAdminController.getGuardrailReviewerModels);
router.put('/', ProtectedBAdminController.updateGuardrailReviewerModels);

module.exports = router;
