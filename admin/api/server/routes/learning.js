const express = require('express');
const LearningController = require('~/server/controllers/LearningController');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

router.use(requireJwtAuth);
router.post('/events', LearningController.recordLearningEvent);

module.exports = router;
