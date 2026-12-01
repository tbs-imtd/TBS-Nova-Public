const mongoose = require('mongoose');
const { createMethods } = require('@librechat/data-schemas');
const { matchModelName, findMatchingPattern } = require('@librechat/api');
const getLogStores = require('~/cache/getLogStores');

const methods = createMethods(mongoose, {
  matchModelName,
  findMatchingPattern,
  getCache: getLogStores,
  resolveBillingPolicy: (params) =>
    require('~/server/services/ModelBillingService').resolveModelBillingPolicy(params),
  resolveMonthlyUsageQuota: async ({ userId }) => {
    const envelope =
      await require('~/server/services/FinOpsEnvelopeService').resolvePublishedFinOpsEnvelope({
        userId,
      });
    return envelope ? { quota: envelope.monthlyBudgetCredits } : null;
  },
});

const CLASSIFICATIONS = new Set(['unclassified', 'protected_b']);

const resolvePersistedClassification = (...values) => {
  for (const value of values) {
    if (CLASSIFICATIONS.has(value)) {
      return value;
    }
  }

  return undefined;
};

const hasMongoPathConflict = (left, right) =>
  left === right || left.startsWith(`${right}.`) || right.startsWith(`${left}.`);

const removeConflictingUnsetFields = (setFields, unsetFields) => {
  if (!unsetFields || Object.keys(unsetFields).length === 0) {
    return unsetFields;
  }

  const setPaths = Object.keys(setFields);
  return Object.keys(unsetFields).reduce((fields, unsetPath) => {
    const conflictsWithSet = setPaths.some((setPath) => hasMongoPathConflict(setPath, unsetPath));
    if (!conflictsWithSet) {
      fields[unsetPath] = unsetFields[unsetPath];
    }
    return fields;
  }, {});
};

const getUserId = (ctxOrReq) => {
  if (typeof ctxOrReq === 'string') {
    return ctxOrReq;
  }

  return ctxOrReq?.userId ?? ctxOrReq?.user?.id ?? ctxOrReq?.id ?? '';
};

const toMethodContext = (ctxOrReq) => ({
  userId: getUserId(ctxOrReq),
  isTemporary: ctxOrReq?.isTemporary ?? ctxOrReq?.body?.isTemporary,
  interfaceConfig: ctxOrReq?.interfaceConfig ?? ctxOrReq?.config?.interfaceConfig,
});

const saveMessage = (ctxOrReq, params, metadata) => {
  const classification = resolvePersistedClassification(
    params?.metadata?.classification,
    ctxOrReq?.body?.classification,
    ctxOrReq?.body?.dataClassification,
  );
  const message =
    classification == null
      ? params
      : {
          ...params,
          metadata: {
            ...(params?.metadata ?? {}),
            classification,
          },
        };

  return methods.saveMessage(toMethodContext(ctxOrReq), message, metadata);
};

const saveConvo = async (ctxOrReq, data, metadata) => {
  const userId = getUserId(ctxOrReq);
  const classification = resolvePersistedClassification(
    data?.classification,
    data?.dataClassification,
    ctxOrReq?.body?.classification,
    ctxOrReq?.body?.dataClassification,
  );
  const convo =
    classification == null
      ? { ...data }
      : {
          ...data,
          classification,
          dataClassification:
            resolvePersistedClassification(
              data?.dataClassification,
              data?.classification,
              ctxOrReq?.body?.dataClassification,
              ctxOrReq?.body?.classification,
            ) ?? classification,
        };

  if (userId && data?.conversationId) {
    const existingConversation = await methods.getConvo(userId, data.conversationId);
    if (
      existingConversation?.classification === 'protected_b' ||
      existingConversation?.dataClassification === 'protected_b'
    ) {
      convo.classification = 'protected_b';
      convo.dataClassification = 'protected_b';
    }
  }

  const nextMetadata =
    metadata?.unsetFields == null
      ? metadata
      : {
          ...metadata,
          unsetFields: removeConflictingUnsetFields(convo, metadata.unsetFields),
        };

  return methods.saveConvo(toMethodContext(ctxOrReq), convo, nextMetadata);
};

const updateMessageText = (ctxOrUserId, params) =>
  methods.updateMessageText(getUserId(ctxOrUserId), params);

const clearMessageProcessingTiming = (ctxOrUserId, params) =>
  methods.clearMessageProcessingTiming(getUserId(ctxOrUserId), params);

const updateMessage = (ctxOrUserId, message, metadata) =>
  methods.updateMessage(getUserId(ctxOrUserId), message, metadata);

const deleteMessagesSince = (ctxOrUserId, params) =>
  methods.deleteMessagesSince(getUserId(ctxOrUserId), params);

const seedDatabase = async () => {
  await methods.initializeRoles();
  await methods.seedDefaultRoles();
  await methods.ensureDefaultCategories();
  await methods.seedSystemGrants();
};

module.exports = {
  ...methods,
  saveMessage,
  saveConvo,
  updateMessageText,
  clearMessageProcessingTiming,
  updateMessage,
  deleteMessagesSince,
  seedDatabase,
};
