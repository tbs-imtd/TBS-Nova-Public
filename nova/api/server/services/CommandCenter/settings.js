const { getCommandCenterSettings } = require('@librechat/api');
const { CommandCenterConfig } = require('~/db/models');

module.exports = {
  getCommandCenterSettings: () => getCommandCenterSettings(CommandCenterConfig),
};
