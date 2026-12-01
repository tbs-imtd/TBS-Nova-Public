const express = require('express');
const RetentionPolicyAdminController = require('~/server/controllers/RetentionPolicyAdminController');

const router = express.Router();

router.get('/', RetentionPolicyAdminController.getRetentionPolicy);
router.put('/', RetentionPolicyAdminController.updateRetentionPolicy);

module.exports = router;
