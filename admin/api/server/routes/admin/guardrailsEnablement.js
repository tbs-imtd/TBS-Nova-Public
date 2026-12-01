const express = require('express');
const ProtectedBAdminController = require('~/server/controllers/ProtectedBAdminController');

const router = express.Router();

router.get('/', ProtectedBAdminController.getGuardrailsEnablement);
router.put('/', ProtectedBAdminController.updateGuardrailsEnablement);

module.exports = router;
