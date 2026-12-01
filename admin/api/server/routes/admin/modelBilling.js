const express = require('express');
const ModelBillingAdminController = require('~/server/controllers/ModelBillingAdminController');

const router = express.Router();

router.get('/', ModelBillingAdminController.getModelBilling);
router.put('/', ModelBillingAdminController.updateModelBilling);

module.exports = router;
