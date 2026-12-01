const express = require('express');
const { ZodError } = require('zod');
const { getCommandCenterSettings, updateCommandCenterSettings } = require('@librechat/api');
const { CommandCenterConfig } = require('~/db/models');

const router = express.Router();

router.get('/', async (_req, res) => {
  try {
    return res.json(await getCommandCenterSettings(CommandCenterConfig));
  } catch {
    return res.status(503).json({ code: 'COMMAND_CENTER_SETTINGS_UNAVAILABLE' });
  }
});

router.put('/', async (req, res) => {
  try {
    const settings = await updateCommandCenterSettings(CommandCenterConfig, req.body, req.user._id);
    return res.json(settings);
  } catch (error) {
    return res.status(error instanceof ZodError ? 400 : 503).json({
      code:
        error instanceof ZodError
          ? 'INVALID_COMMAND_CENTER_SETTINGS'
          : 'COMMAND_CENTER_SETTINGS_UNAVAILABLE',
    });
  }
});

module.exports = router;
