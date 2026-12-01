const { getCommandCenterSettings } = require('~/server/services/CommandCenter/settings');

module.exports = async function requireCommandCenterEnabled(_req, res, next) {
  try {
    const { enabled } = await getCommandCenterSettings();
    if (!enabled) {
      return res.status(404).json({ code: 'COMMAND_CENTER_DISABLED' });
    }
    return next();
  } catch {
    return res.status(503).json({ code: 'COMMAND_CENTER_UNAVAILABLE' });
  }
};
