const mongoose = require('mongoose');
const {
  createSecurityLogModel,
  createSecurityLogStore,
  configureSecurityMutationAudit,
} = require('@librechat/data-schemas');
const {
  readSecurityLogConfig,
  createSecurityLogService,
  configureSecurityEmitter,
  emitSecurityEvent,
  drainSecurityEvents,
  registerShutdownTask,
} = require('@librechat/api');

async function initializeSecurityLogs() {
  const config = readSecurityLogConfig();
  if (!config) return;
  const model = createSecurityLogModel(mongoose);
  await model.init();
  await model.createIndexes();
  const service = createSecurityLogService(config, createSecurityLogStore(model));
  configureSecurityEmitter(service.enqueue);
  configureSecurityMutationAudit(async (mutation) => {
    let eventName = 'audit.record.changed';
    if (mutation.resourceType === 'Session') {
      if (mutation.action !== 'REMOVE') return;
      eventName = 'audit.auth.token_revoked';
    } else if (mutation.resourceType === 'User') {
      eventName = 'audit.account.changed';
      if (mutation.action !== 'ADD') {
        if (mutation.changedFields.includes('password'))
          eventName = 'audit.account.password_changed';
        else if (mutation.changedFields.includes('role')) eventName = 'audit.privilege.changed';
        else if (mutation.changedFields.includes('groups')) eventName = 'audit.group.changed';
      }
    } else if (mutation.resourceType === 'Group') {
      eventName = 'audit.group.changed';
    } else if (['Role', 'AccessRole', 'AclEntry', 'SystemGrant'].includes(mutation.resourceType)) {
      eventName = 'audit.privilege.changed';
    } else if (
      [
        'Config',
        'ModelPolicy',
        'ModelBillingConfig',
        'FinOpsPolicy',
        'CommandCenterConfig',
      ].includes(mutation.resourceType)
    ) {
      eventName = 'audit.configuration.changed';
    } else if (mutation.resourceType === 'AgentApiKey') {
      eventName =
        mutation.action === 'REMOVE' ? 'audit.user.api_key_deleted' : 'audit.user.api_key_created';
    }
    await emitSecurityEvent({
      ...mutation,
      eventName,
      outcome: 'success',
      targetUserId: mutation.resourceType === 'User' ? mutation.resourceId : undefined,
    });
  });
  service.start();
  const stop = async () => {
    await drainSecurityEvents();
    await service.stop();
  };
  registerShutdownTask('security logging', stop);
  return stop;
}

module.exports = { initializeSecurityLogs };
