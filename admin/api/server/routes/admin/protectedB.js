const express = require('express');
const ProtectedBAdminController = require('~/server/controllers/ProtectedBAdminController');

const router = express.Router();

router.get('/', ProtectedBAdminController.getProtectedBSettings);
router.put('/', ProtectedBAdminController.updateProtectedBSettings);

module.exports = router;
