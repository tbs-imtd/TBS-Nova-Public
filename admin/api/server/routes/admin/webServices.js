const express = require('express');
const {
  getWebServicesSettings,
  updateWebServicesSettings,
} = require('~/server/controllers/WebServicesAdminController');

const router = express.Router();

router.get('/', getWebServicesSettings);
router.put('/', updateWebServicesSettings);

module.exports = router;
