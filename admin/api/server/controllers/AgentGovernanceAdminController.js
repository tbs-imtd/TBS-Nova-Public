const mongoose = require('mongoose');
const { z } = require('zod');
const { logger } = require('@librechat/data-schemas');
const { agentAdminGovernanceUpdateSchema, agentAdminUpdateSchema } = require('@librechat/api');
const {
  EModelEndpoint,
  PrincipalType,
  ResourceType,
  AccessRoleIds,
  isAssistantsEndpoint,
} = require('librechat-data-provider');
const {
  getAgent,
  updateAgent,
  restoreSoftDeletedAgent,
  normalizeGovernance,
  AgentGovernanceStatus,
  AgentVisibility,
} = require('~/models/Agent');
const { bulkUpdateResourcePermissions } = require('~/server/services/PermissionService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const {
  getConfiguredNovaModels,
  getNovaEndpointsConfig,
  NovaModelCatalogueError,
} = require('~/server/services/NovaModelCatalogueService');
const NotificationModel = require('~/models/Notification');
const { Agent, User } = require('~/db/models');
const {
  createCategory,
  findCategoryByValue,
  getAllCategories,
  updateCategory,
} = require('~/models');

const isDuplicateKeyError = (error) =>
  Boolean(error && typeof error === 'object' && 'code' in error && error.code === 11000);

const slugifyCategoryValue = (label = '') =>
  label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

const getNextCategoryOrder = (categories) =>
  categories.reduce((maxOrder, category) => Math.max(maxOrder, category.order ?? 0), -1) + 1;

const adminAgentCategoryCreateSchema = z.object({
  label: z.string().trim().min(1),
  description: z.string().optional(),
  iconKey: z.string().nullable().optional(),
  colorLight: z.string().optional(),
  colorDark: z.string().optional(),
  order: z.number().int().optional(),
});

const adminAgentCategoryUpdateSchema = z.object({
  label: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  iconKey: z.string().nullable().optional(),
  colorLight: z.string().optional(),
  colorDark: z.string().optional(),
  order: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

const adminTransferOwnershipSchema = z.object({
  ownerId: z.string().min(1),
});

const adminBulkMigrateAgentModelsSchema = z
  .object({
    sourceProvider: z.string().trim().min(1).optional(),
    sourceModel: z.string().trim().min(1).optional(),
    destinationProvider: z.string().trim().min(1),
    destinationModel: z.string().trim().min(1),
    agentIds: z.array(z.string().trim().min(1)).max(100).optional(),
  })
  .superRefine((payload, ctx) => {
    const hasSource =
      typeof payload.sourceProvider === 'string' &&
      payload.sourceProvider.length > 0 &&
      typeof payload.sourceModel === 'string' &&
      payload.sourceModel.length > 0;
    const hasAgentIds = Array.isArray(payload.agentIds) && payload.agentIds.length > 0;

    if (!hasSource && !hasAgentIds) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide agentIds or both sourceProvider and sourceModel',
      });
    }
  });

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MODEL_MIGRATION_BATCH_SIZE = 25;
const MAX_MODEL_MIGRATION_MATCHES = 1000;
const BILINGUAL_METADATA_FIELDS = ['name_en', 'name_fr', 'description_en', 'description_fr'];
const escapeRegex = (str = '') => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const GOVERNANCE_STATUSES = [
  AgentGovernanceStatus.DRAFT,
  AgentGovernanceStatus.IN_REVIEW,
  AgentGovernanceStatus.PUBLISHED,
  AgentGovernanceStatus.ARCHIVED,
  AgentGovernanceStatus.DISABLED,
  AgentGovernanceStatus.DELETED,
];

const appendGovernanceEvent = (agent, event) => [...(agent?.governanceEvents ?? []), event];

const toObjectId = (value) => {
  if (!value) {
    return null;
  }
  if (value instanceof mongoose.Types.ObjectId) {
    return value;
  }
  if (!mongoose.Types.ObjectId.isValid(value)) {
    return null;
  }
  return new mongoose.Types.ObjectId(value);
};

const applyOfficialFilter = (official) =>
  official ? { 'governance.isOfficial': true } : { 'governance.isOfficial': { $ne: true } };

const getStatusEventType = (status) => {
  if (status === AgentGovernanceStatus.PUBLISHED) {
    return 'published';
  }
  if (status === AgentGovernanceStatus.ARCHIVED) {
    return 'archived';
  }
  if (status === AgentGovernanceStatus.DISABLED) {
    return 'disabled';
  }
  if (status === AgentGovernanceStatus.DELETED) {
    return 'soft_deleted';
  }
  if (status === AgentGovernanceStatus.IN_REVIEW) {
    return 'submitted_for_review';
  }
  return 're_enabled';
};

const mapAgentForAdmin = (agent) => {
  const normalizedAgent = normalizeGovernance(agent);
  const author =
    normalizedAgent.author && typeof normalizedAgent.author === 'object'
      ? normalizedAgent.author
      : null;
  const owner = author
    ? {
        id: author._id.toString(),
        name: author.name,
        email: author.email,
        username: author.username,
      }
    : null;

  return {
    _id: normalizedAgent._id?.toString?.() ?? normalizedAgent._id,
    id: normalizedAgent.id,
    name: normalizedAgent.name,
    name_en: normalizedAgent.name_en,
    name_fr: normalizedAgent.name_fr,
    description: normalizedAgent.description,
    description_en: normalizedAgent.description_en,
    description_fr: normalizedAgent.description_fr,
    category: normalizedAgent.category,
    provider: normalizedAgent.provider ?? '',
    model: normalizedAgent.model ?? null,
    governance: normalizedAgent.governance,
    governanceEvents: normalizedAgent.governanceEvents,
    visibility: normalizedAgent.visibility,
    deletion: normalizedAgent.deletion,
    owner,
    createdAt: normalizedAgent.createdAt,
    updatedAt: normalizedAgent.updatedAt,
  };
};

const mapAgentVersionForAdminSensitiveDetails = (version, index) => ({
  versionNumber: index + 1,
  name: version?.name ?? null,
  name_en: version?.name_en ?? null,
  name_fr: version?.name_fr ?? null,
  description: version?.description ?? null,
  description_en: version?.description_en ?? null,
  description_fr: version?.description_fr ?? null,
  instructions: version?.instructions ?? null,
  provider: version?.provider ?? '',
  model: version?.model ?? null,
  model_parameters: version?.model_parameters ?? {},
  tools: Array.isArray(version?.tools) ? version.tools : [],
  tool_options: version?.tool_options ?? {},
  conversation_starters: Array.isArray(version?.conversation_starters)
    ? version.conversation_starters
    : [],
  edges: Array.isArray(version?.edges) ? version.edges : [],
  support_contact: version?.support_contact ?? undefined,
  visibility: version?.visibility ?? AgentVisibility.PRIVATE,
  category: version?.category ?? 'general',
  createdAt: version?.createdAt,
  updatedAt: version?.updatedAt,
});

const mapAgentSensitiveDetailsForAdmin = (agent) => {
  const normalizedAgent = normalizeGovernance(agent);
  const versions = Array.isArray(normalizedAgent.versions) ? normalizedAgent.versions : [];

  return {
    _id: normalizedAgent._id?.toString?.() ?? normalizedAgent._id,
    id: normalizedAgent.id,
    name: normalizedAgent.name ?? null,
    name_en: normalizedAgent.name_en ?? null,
    name_fr: normalizedAgent.name_fr ?? null,
    description: normalizedAgent.description ?? null,
    description_en: normalizedAgent.description_en ?? null,
    description_fr: normalizedAgent.description_fr ?? null,
    instructions: normalizedAgent.instructions ?? null,
    provider: normalizedAgent.provider ?? '',
    model: normalizedAgent.model ?? null,
    model_parameters: normalizedAgent.model_parameters ?? {},
    tools: Array.isArray(normalizedAgent.tools) ? normalizedAgent.tools : [],
    tool_options: normalizedAgent.tool_options ?? {},
    conversation_starters: Array.isArray(normalizedAgent.conversation_starters)
      ? normalizedAgent.conversation_starters
      : [],
    edges: Array.isArray(normalizedAgent.edges) ? normalizedAgent.edges : [],
    support_contact: normalizedAgent.support_contact ?? undefined,
    visibility: normalizedAgent.visibility ?? AgentVisibility.PRIVATE,
    category: normalizedAgent.category ?? 'general',
    updatedAt: normalizedAgent.updatedAt,
    versions: versions.map(mapAgentVersionForAdminSensitiveDetails).reverse(),
  };
};

const getStatusCounts = async (filter) => {
  const counts = await Promise.all(
    GOVERNANCE_STATUSES.map((status) =>
      Agent.countDocuments({ ...filter, 'governance.status': status }).then((count) => [
        status,
        count,
      ]),
    ),
  );

  return Object.fromEntries(counts);
};

const syncMarketplacePublicAccess = async (agent, grantedBy, publicAccessRoleIdOverride) => {
  if (!agent?._id) {
    return;
  }

  const shouldBePublic =
    agent.visibility === AgentVisibility.MARKETPLACE &&
    agent.governance?.status === AgentGovernanceStatus.PUBLISHED;

  const publicAccessRoleId =
    publicAccessRoleIdOverride ??
    agent.governance?.pendingPublicShareRequest?.accessRoleId ??
    AccessRoleIds.AGENT_VIEWER;

  await bulkUpdateResourcePermissions({
    resourceType: ResourceType.AGENT,
    resourceId: agent._id,
    updatedPrincipals: shouldBePublic
      ? [
          {
            type: PrincipalType.PUBLIC,
            accessRoleId: publicAccessRoleId,
          },
        ]
      : [],
    revokedPrincipals: shouldBePublic
      ? []
      : [
          {
            type: PrincipalType.PUBLIC,
            id: null,
          },
        ],
    grantedBy,
  });
};

const listAgents = async (req, res) => {
  try {
    const {
      search,
      status,
      visibility,
      category,
      official,
      ownerId,
      provider,
      model,
      sortBy = 'updatedAt',
      order = 'desc',
      page,
      limit,
    } = req.query;

    const parsedLimit = Math.min(Math.max(1, parseInt(limit, 10) || DEFAULT_LIMIT), MAX_LIMIT);
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const baseFilter = {};

    if (search && search.trim() !== '') {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      baseFilter.$or = [
        { id: regex },
        { name: regex },
        { name_en: regex },
        { name_fr: regex },
        { description: regex },
        { description_en: regex },
        { description_fr: regex },
      ];
    }

    if (status && Object.values(AgentGovernanceStatus).includes(status)) {
      baseFilter['governance.status'] = status;
    }

    if (visibility && Object.values(AgentVisibility).includes(visibility)) {
      baseFilter.visibility = visibility;
    }

    if (category) {
      baseFilter.category = category;
    }

    if (official === 'true' || official === true) {
      Object.assign(baseFilter, applyOfficialFilter(true));
    } else if (official === 'false' || official === false) {
      Object.assign(baseFilter, applyOfficialFilter(false));
    }

    if (ownerId && mongoose.Types.ObjectId.isValid(ownerId)) {
      baseFilter.author = new mongoose.Types.ObjectId(ownerId);
    }

    if (typeof provider === 'string' && provider.trim() !== '') {
      baseFilter.provider = provider.trim();
    }

    if (typeof model === 'string' && model.trim() !== '') {
      baseFilter.model = model.trim();
    }

    const sortMap = {
      updatedAt: 'updatedAt',
      createdAt: 'createdAt',
      name: 'name',
      owner: 'authorName',
      status: 'governance.status',
    };
    const sortKey = sortMap[sortBy] ?? 'updatedAt';
    const sortDirection = order === 'asc' ? 1 : -1;
    const summaryFilter =
      status && Object.values(AgentGovernanceStatus).includes(status)
        ? Object.fromEntries(
            Object.entries(baseFilter).filter(([key]) => key !== 'governance.status'),
          )
        : { ...baseFilter };
    const skip = (parsedPage - 1) * parsedLimit;

    const [agents, total, statusCounts] = await Promise.all([
      Agent.find(baseFilter)
        .populate('author', 'name email username')
        .sort({ [sortKey]: sortDirection, _id: 1 })
        .skip(skip)
        .limit(parsedLimit)
        .lean(),
      Agent.countDocuments(baseFilter),
      getStatusCounts(summaryFilter),
    ]);

    return res.status(200).json({
      agents: agents.map(mapAgentForAdmin),
      total,
      statusCounts,
    });
  } catch (error) {
    logger.error('[AdminAgents.listAgents] Error listing agents', error);
    return res.status(500).json({ error: error.message });
  }
};

/**
 * Lists the provider/model pairs agents are actually configured with, including
 * combinations that are no longer present in the runtime model config. Retired
 * models must stay selectable so admins can migrate the agents still using them.
 */
const listAgentModelUsage = async (_req, res) => {
  try {
    const usage = await Agent.aggregate([
      {
        $match: {
          provider: { $type: 'string', $nin: ['', null] },
          model: { $type: 'string', $nin: ['', null] },
        },
      },
      {
        $group: {
          _id: { provider: '$provider', model: '$model' },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.provider': 1, '_id.model': 1 } },
    ]);

    return res.status(200).json({
      models: usage.map((entry) => ({
        provider: entry._id.provider,
        model: entry._id.model,
        count: entry.count,
      })),
    });
  } catch (error) {
    logger.error('[AdminAgents.listAgentModelUsage] Error listing agent model usage', error);
    return res.status(500).json({ error: error.message });
  }
};

const getAgentDetail = async (req, res) => {
  try {
    const agent = await Agent.findOne({ id: req.params.agentId })
      .populate('author', 'name email username')
      .lean();

    if (!agent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    return res.status(200).json(mapAgentForAdmin(agent));
  } catch (error) {
    logger.error('[AdminAgents.getAgentDetail] Error getting agent detail', error);
    return res.status(500).json({ error: error.message });
  }
};

const getAgentSensitiveDetails = async (req, res) => {
  try {
    const agent = await Agent.findOne({ id: req.params.agentId }).lean();

    if (!agent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    return res.status(200).json(mapAgentSensitiveDetailsForAdmin(agent));
  } catch (error) {
    logger.error('[AdminAgents.getAgentSensitiveDetails] Error getting agent detail', error);
    return res.status(500).json({ error: error.message });
  }
};

const PUBLIC_SHARE_NOTIFICATION_SOURCE = 'agent_share';

const getAgentDisplayNames = (agent) => ({
  en: (agent?.name_en || agent?.name || agent?.name_fr || 'this agent').trim(),
  fr: (agent?.name_fr || agent?.name || agent?.name_en || 'cet agent').trim(),
});

const buildPublicShareDecisionContent = ({ decision, agentNameEn, agentNameFr, actionPath }) => {
  if (decision === 'approved') {
    return {
      titleEn: 'Marketplace request approved',
      titleFr: 'Demande de partage approuvée',
      bodyEn: `Your request to share **${agentNameEn}** with your organization was approved. It is now available in the marketplace.\n\n[Open agent](${actionPath})`,
      bodyFr: `Votre demande de partage de **${agentNameFr}** avec votre organisation a été approuvée. Il est maintenant disponible dans le marché.\n\n[Ouvrir l'agent](${actionPath})`,
    };
  }

  return {
    titleEn: 'Marketplace request declined',
    titleFr: 'Demande de partage refusée',
    bodyEn: `Your request to share **${agentNameEn}** with your organization was declined.\n\n[Open agent](${actionPath})`,
    bodyFr: `Votre demande de partage de **${agentNameFr}** avec votre organisation a été refusée.\n\n[Ouvrir l'agent](${actionPath})`,
  };
};

/**
 * Notifies the user who requested public/organization sharing of an agent that an
 * admin has approved or declined their request. No-ops when the recipient cannot be
 * resolved or when the admin is resolving their own request.
 * @param {object} params
 * @param {object} params.agent - The updated agent document.
 * @param {string|object} params.requesterId - The user who requested the public share.
 * @param {'approved'|'refused'} params.decision - The admin's decision.
 * @param {string} params.actorUserId - The admin performing the action.
 */
const notifyPublicShareRequester = async ({ agent, requesterId, decision, actorUserId }) => {
  const recipientObjectId = toObjectId(requesterId);
  const actorObjectId = toObjectId(actorUserId);

  if (!recipientObjectId || !agent?._id || !agent?.id) {
    return;
  }

  if (actorObjectId && recipientObjectId.equals(actorObjectId)) {
    return;
  }

  const { en: agentNameEn, fr: agentNameFr } = getAgentDisplayNames(agent);
  const actionPath =
    decision === 'approved'
      ? `/c/new?agent_id=${encodeURIComponent(agent.id)}`
      : `/agents/${encodeURIComponent(agent.id)}/edit`;
  const publishedAt = new Date();
  const content = buildPublicShareDecisionContent({
    decision,
    agentNameEn,
    agentNameFr,
    actionPath,
  });

  await NotificationModel.createNotifications([
    {
      status: 'published',
      type: 'general',
      source: PUBLIC_SHARE_NOTIFICATION_SOURCE,
      delivery: 'recipient',
      ...content,
      recipientUserId: recipientObjectId,
      eventKey: `agent_public_share_${decision}:${agent._id}:${recipientObjectId}:${publishedAt.getTime()}`,
      resourceType: ResourceType.AGENT,
      resourceId: agent._id,
      actorUserId: actorObjectId,
      actionPath,
      publishedAt,
      expiresAt: null,
      createdBy: actorObjectId,
      updatedBy: actorObjectId,
    },
  ]);
};

/**
 * The models config carries LibreChat's default catalogue for every enabled endpoint, including
 * providers this deployment never credentialed. Only endpoints present in the endpoints config are
 * genuinely configured, so a destination must satisfy both.
 */
const isDestinationProviderConfigured = (endpointsConfig, provider) => {
  if (provider === EModelEndpoint.agents || isAssistantsEndpoint(provider)) {
    return false;
  }
  if (endpointsConfig?.[provider] == null) {
    return false;
  }

  const allowedProviders = endpointsConfig?.[EModelEndpoint.agents]?.allowedProviders;
  if (Array.isArray(allowedProviders) && allowedProviders.length > 0) {
    return allowedProviders.includes(provider);
  }

  return true;
};

const isDestinationModelSupported = (modelsConfig, provider, model) => {
  const availableModels = modelsConfig?.[provider];
  return Array.isArray(availableModels) && availableModels.includes(model);
};

const formatModelLabel = (provider, model) => `${provider}/${model}`;

const toModelMigrationNotificationAgent = (agent) => ({
  _id: agent?._id,
  id: agent?.id,
  author: agent?.author,
  name: agent?.name,
  name_en: agent?.name_en,
  name_fr: agent?.name_fr,
});

const buildModelMigrationNotificationContent = ({
  agents,
  destinationProvider,
  destinationModel,
  actionPath,
}) => {
  const destinationLabel = formatModelLabel(destinationProvider, destinationModel);
  const agentLinesEn = agents
    .map((agent) => {
      const { en } = getAgentDisplayNames(agent);
      return `- **${en}** → \`${destinationLabel}\``;
    })
    .join('\n');
  const agentLinesFr = agents
    .map((agent) => {
      const { fr } = getAgentDisplayNames(agent);
      return `- **${fr}** → \`${destinationLabel}\``;
    })
    .join('\n');

  if (agents.length === 1) {
    const { en: agentNameEn, fr: agentNameFr } = getAgentDisplayNames(agents[0]);
    return {
      titleEn: 'Agent model updated by administrator',
      titleFr: 'Modèle d’agent mis à jour par l’administrateur',
      bodyEn: `An administrator updated **${agentNameEn}** to \`${destinationLabel}\` for support and service-continuity reasons.\n\n[Review agent](${actionPath})`,
      bodyFr: `Un administrateur a mis à jour **${agentNameFr}** vers \`${destinationLabel}\` pour des raisons de soutien et de continuité du service.\n\n[Examiner l’agent](${actionPath})`,
    };
  }

  return {
    titleEn: 'Agent models updated by administrator',
    titleFr: 'Modèles d’agents mis à jour par l’administrateur',
    bodyEn: `An administrator updated **${agents.length}** of your agents for support and service-continuity reasons:\n\n${agentLinesEn}\n\n[View your agents](${actionPath})`,
    bodyFr: `Un administrateur a mis à jour **${agents.length}** de vos agents pour des raisons de soutien et de continuité du service :\n\n${agentLinesFr}\n\n[Voir vos agents](${actionPath})`,
  };
};

/**
 * Notifies each affected owner after a successful bulk model migration.
 * Creates one bilingual in-app notification per owner. Failures are isolated
 * from the migration outcome.
 * @param {object} params
 * @param {Array<object>} params.agents - Successfully migrated agents.
 * @param {string} params.destinationProvider
 * @param {string} params.destinationModel
 * @param {string} params.actorUserId
 * @returns {Promise<{ ownersNotified: number, notificationErrors: string[] }>}
 */
const notifyOwnersOfModelMigration = async ({
  agents,
  destinationProvider,
  destinationModel,
  actorUserId,
}) => {
  const agentsByOwner = new Map();

  for (const agent of agents) {
    const ownerId = toObjectId(
      typeof agent?.author === 'object' && agent.author !== null
        ? (agent.author._id ?? agent.author.id ?? agent.author)
        : agent?.author,
    );

    if (!ownerId || !agent?._id || !agent?.id) {
      continue;
    }

    const ownerKey = ownerId.toString();
    const existing = agentsByOwner.get(ownerKey) ?? [];
    existing.push(agent);
    agentsByOwner.set(ownerKey, existing);
  }

  const actorObjectId = toObjectId(actorUserId);
  const publishedAt = new Date();
  const notificationErrors = [];
  let ownersNotified = 0;

  for (const [ownerKey, ownerAgents] of agentsByOwner.entries()) {
    const recipientObjectId = toObjectId(ownerKey);
    if (!recipientObjectId) {
      continue;
    }

    const actionPath =
      ownerAgents.length === 1
        ? `/agents/${encodeURIComponent(ownerAgents[0].id)}/edit?tab=configure`
        : '/agents';
    const content = buildModelMigrationNotificationContent({
      agents: ownerAgents,
      destinationProvider,
      destinationModel,
      actionPath,
    });

    try {
      await NotificationModel.createNotifications([
        {
          status: 'published',
          type: 'general',
          source: PUBLIC_SHARE_NOTIFICATION_SOURCE,
          delivery: 'recipient',
          ...content,
          recipientUserId: recipientObjectId,
          eventKey: `agent_model_migration:${ownerKey}:${destinationProvider}:${destinationModel}:${publishedAt.getTime()}`,
          resourceType: ResourceType.AGENT,
          resourceId: ownerAgents[0]._id,
          actorUserId: actorObjectId,
          actionPath,
          publishedAt,
          expiresAt: null,
          createdBy: actorObjectId,
          updatedBy: actorObjectId,
        },
      ]);
      ownersNotified += 1;
    } catch (notificationError) {
      const message =
        notificationError instanceof Error ? notificationError.message : 'Failed to notify owner';
      notificationErrors.push(`owner:${ownerKey}:${message}`);
      logger.error(
        '[AdminAgents.notifyOwnersOfModelMigration] Failed to notify owner',
        notificationError,
      );
    }
  }

  return { ownersNotified, notificationErrors };
};

const bulkMigrateAgentModels = async (req, res) => {
  try {
    const payload = adminBulkMigrateAgentModelsSchema.parse(req.body);
    const hasSource =
      typeof payload.sourceProvider === 'string' &&
      payload.sourceProvider.length > 0 &&
      typeof payload.sourceModel === 'string' &&
      payload.sourceModel.length > 0;

    if (
      hasSource &&
      payload.sourceProvider === payload.destinationProvider &&
      payload.sourceModel === payload.destinationModel
    ) {
      return res.status(400).json({ error: 'Source and destination models must differ' });
    }

    const [endpointsConfig, modelsConfig] = await Promise.all([
      getNovaEndpointsConfig(req),
      getConfiguredNovaModels(req, { availableOnly: true }),
    ]);
    if (!isDestinationProviderConfigured(endpointsConfig, payload.destinationProvider)) {
      return res.status(400).json({
        error: 'Destination provider is not configured for this deployment',
      });
    }
    if (
      !isDestinationModelSupported(
        modelsConfig,
        payload.destinationProvider,
        payload.destinationModel,
      )
    ) {
      return res.status(400).json({
        error: 'Destination provider/model is not supported by the current model configuration',
      });
    }

    const filter = {};
    if (hasSource) {
      filter.provider = payload.sourceProvider;
      filter.model = payload.sourceModel;
    }
    if (Array.isArray(payload.agentIds) && payload.agentIds.length > 0) {
      filter.id = { $in: payload.agentIds };
    }

    const totalMatches = await Agent.countDocuments(filter);
    if (totalMatches > MAX_MODEL_MIGRATION_MATCHES) {
      return res.status(400).json({
        error: `Migration matches ${totalMatches} agents; narrow the selection to ${MAX_MODEL_MIGRATION_MATCHES} or fewer`,
      });
    }

    let matched = 0;
    const errors = [];
    const succeededAgents = [];
    let lastAgentId = null;

    while (true) {
      const batchFilter = {
        ...filter,
        ...(lastAgentId ? { _id: { $gt: lastAgentId } } : {}),
      };
      const agents = await Agent.find(batchFilter)
        .select('_id id author name name_en name_fr provider model')
        .sort({ _id: 1 })
        .limit(MODEL_MIGRATION_BATCH_SIZE)
        .lean();

      if (agents.length === 0) {
        break;
      }

      matched += agents.length;
      const results = await Promise.allSettled(
        agents.map((agent) => {
          if (
            agent.provider === payload.destinationProvider &&
            agent.model === payload.destinationModel
          ) {
            return Promise.resolve(null);
          }

          return updateAgent(
            { id: agent.id },
            {
              provider: payload.destinationProvider,
              model: payload.destinationModel,
            },
            {
              updatingUserId: req.user.id,
            },
          );
        }),
      );

      for (let index = 0; index < results.length; index++) {
        const result = results[index];
        const agent = agents[index];

        if (result.status === 'rejected') {
          errors.push({
            agentId: agent.id,
            error:
              result.reason instanceof Error ? result.reason.message : 'Failed to update agent',
          });
          continue;
        }

        if (result.value) {
          succeededAgents.push(toModelMigrationNotificationAgent(result.value));
        } else if (
          agent.provider !== payload.destinationProvider ||
          agent.model !== payload.destinationModel
        ) {
          succeededAgents.push(toModelMigrationNotificationAgent(agent));
        }
      }

      if (agents.length < MODEL_MIGRATION_BATCH_SIZE) {
        break;
      }
      lastAgentId = agents[agents.length - 1]._id;
    }

    let ownersNotified = 0;
    let notificationErrors = [];

    if (succeededAgents.length > 0) {
      try {
        const notificationResult = await notifyOwnersOfModelMigration({
          agents: succeededAgents,
          destinationProvider: payload.destinationProvider,
          destinationModel: payload.destinationModel,
          actorUserId: req.user.id,
        });
        ownersNotified = notificationResult.ownersNotified;
        notificationErrors = notificationResult.notificationErrors;
      } catch (notificationError) {
        const message =
          notificationError instanceof Error
            ? notificationError.message
            : 'Failed to notify owners';
        notificationErrors = [message];
        logger.error(
          '[AdminAgents.bulkMigrateAgentModels] Failed to notify owners after migration',
          notificationError,
        );
      }
    }

    try {
      trackAuditEvent(req, {
        eventName: 'audit.admin.changed',
        category: 'admin',
        outcome: 'success',
        markHandled: true,
        metadata: {
          action: 'bulk_agent_model_migration',
          sourceProvider: payload.sourceProvider ?? null,
          sourceModel: payload.sourceModel ?? null,
          destinationProvider: payload.destinationProvider,
          destinationModel: payload.destinationModel,
          matched,
          succeeded: succeededAgents.length,
          failed: errors.length,
          ownersNotified,
          scopedAgentIds: Array.isArray(payload.agentIds) ? payload.agentIds.length : null,
        },
      });
    } catch (auditError) {
      logger.error('[AdminAgents.bulkMigrateAgentModels] Failed to record audit event', auditError);
    }

    return res.status(200).json({
      matched,
      succeeded: succeededAgents.length,
      failed: errors.length,
      errors,
      ownersNotified,
      notificationErrors,
    });
  } catch (error) {
    if (error instanceof NovaModelCatalogueError) {
      return res.status(error.status).json({
        error_code: 'NOVA_MODEL_CATALOGUE_UNAVAILABLE',
        error:
          'Nova deployment configuration is unavailable / La configuration de déploiement de Nova est indisponible',
      });
    }
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }

    logger.error('[AdminAgents.bulkMigrateAgentModels] Error migrating agent models', error);
    return res.status(500).json({ error: error.message });
  }
};

const firstNonEmpty = (...values) =>
  values.find((value) => typeof value === 'string' && value.trim() !== '');

const getMissingBilingualMetadataFields = (agent) =>
  BILINGUAL_METADATA_FIELDS.filter(
    (field) => typeof agent?.[field] !== 'string' || agent[field].trim() === '',
  );

/**
 * Updates the editable content of an agent from the Admin Center edit page.
 * Bilingual fields drive the legacy single-locale `name`/`description` fields so the
 * agent keeps rendering consistently wherever those fallbacks are still read.
 */
const updateAgentDetails = async (req, res) => {
  try {
    const payload = agentAdminUpdateSchema.parse(req.body);
    const existingAgent = await getAgent({ id: req.params.agentId });

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    if (existingAgent.governance?.status === AgentGovernanceStatus.DELETED) {
      return res.status(400).json({ error: 'Restore the agent before editing it' });
    }

    if (payload.provider != null && payload.model != null) {
      const [endpointsConfig, modelsConfig] = await Promise.all([
        getNovaEndpointsConfig(req),
        getConfiguredNovaModels(req, { availableOnly: true }),
      ]);

      if (!isDestinationProviderConfigured(endpointsConfig, payload.provider)) {
        return res.status(400).json({ error: 'Provider is not configured for this deployment' });
      }

      if (!isDestinationModelSupported(modelsConfig, payload.provider, payload.model)) {
        return res
          .status(400)
          .json({ error: 'Model is not supported by the current model configuration' });
      }
    }

    if (payload.category != null && payload.category !== '') {
      const category = await findCategoryByValue(payload.category);
      if (!category) {
        return res.status(400).json({ error: 'Category not found' });
      }
    }

    const updateData = { ...payload };

    if (payload.name_en !== undefined || payload.name_fr !== undefined) {
      const nextNameEn = payload.name_en ?? existingAgent.name_en;
      const nextNameFr = payload.name_fr ?? existingAgent.name_fr;
      updateData.name = firstNonEmpty(nextNameEn, nextNameFr, existingAgent.name) ?? '';
    }

    if (payload.description_en !== undefined || payload.description_fr !== undefined) {
      const nextDescriptionEn = payload.description_en ?? existingAgent.description_en;
      const nextDescriptionFr = payload.description_fr ?? existingAgent.description_fr;
      updateData.description =
        firstNonEmpty(nextDescriptionEn, nextDescriptionFr, existingAgent.description) ?? '';
    }

    await updateAgent({ id: req.params.agentId }, updateData, {
      updatingUserId: req.user.id,
    });

    const reloadedAgent = await Agent.findOne({ id: req.params.agentId })
      .populate('author', 'name email username')
      .lean();

    return res.status(200).json(mapAgentForAdmin(reloadedAgent));
  } catch (error) {
    if (error instanceof NovaModelCatalogueError) {
      return res.status(error.status).json({
        error_code: 'NOVA_MODEL_CATALOGUE_UNAVAILABLE',
        error:
          'Nova deployment configuration is unavailable / La configuration de déploiement de Nova est indisponible',
      });
    }
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }

    logger.error('[AdminAgents.updateAgentDetails] Error updating agent', error);
    return res.status(500).json({ error: error.message });
  }
};

const updateGovernance = async (req, res) => {
  try {
    const payload = agentAdminGovernanceUpdateSchema.parse(req.body);
    const existingAgent = await getAgent({ id: req.params.agentId });

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    if (payload.status === AgentGovernanceStatus.DELETED) {
      return res.status(400).json({ error: 'Use the agent delete endpoint to soft-delete agents' });
    }

    const nextGovernance = {
      ...existingAgent.governance,
      ...(payload.status != null ? { status: payload.status } : {}),
      ...(payload.isOfficial != null ? { isOfficial: payload.isOfficial } : {}),
      ...(payload.disabledReason !== undefined ? { disabledReason: payload.disabledReason } : {}),
      ...(payload.clearPendingPublicShareRequest ? { pendingPublicShareRequest: undefined } : {}),
    };
    const nextVisibility =
      payload.visibility ?? existingAgent.visibility ?? AgentVisibility.PRIVATE;
    const missingBilingualMetadata = getMissingBilingualMetadataFields(existingAgent);

    if (
      nextGovernance.status === AgentGovernanceStatus.PUBLISHED &&
      nextVisibility === AgentVisibility.MARKETPLACE &&
      missingBilingualMetadata.length > 0
    ) {
      return res.status(400).json({
        error: 'Complete English and French agent metadata before marketplace publishing',
        missingFields: missingBilingualMetadata,
      });
    }

    const occurredAt = new Date();
    const governanceEvents = [...(existingAgent.governanceEvents ?? [])];

    if (payload.status && payload.status !== existingAgent.governance?.status) {
      if (
        payload.status === AgentGovernanceStatus.PUBLISHED ||
        payload.status === AgentGovernanceStatus.ARCHIVED ||
        payload.status === AgentGovernanceStatus.DISABLED
      ) {
        nextGovernance.reviewedBy = req.user.id;
        nextGovernance.reviewedAt = occurredAt;
      }

      governanceEvents.push({
        type: getStatusEventType(payload.status),
        actor: req.user.id,
        occurredAt,
        metadata: {
          previousStatus: existingAgent.governance?.status ?? AgentGovernanceStatus.DRAFT,
          nextStatus: payload.status,
        },
      });
    }

    if (payload.isOfficial != null && payload.isOfficial !== existingAgent.governance?.isOfficial) {
      governanceEvents.push({
        type: payload.isOfficial ? 'official_added' : 'official_removed',
        actor: req.user.id,
        occurredAt,
      });
    }

    if (payload.visibility && payload.visibility !== existingAgent.visibility) {
      governanceEvents.push({
        type: 'visibility_changed',
        actor: req.user.id,
        occurredAt,
        metadata: {
          previousVisibility: existingAgent.visibility ?? AgentVisibility.PRIVATE,
          nextVisibility: payload.visibility,
        },
      });
    }

    const pendingPublicShareRequest = existingAgent.governance?.pendingPublicShareRequest;
    const shouldApprovePendingPublicShareRequest =
      Boolean(pendingPublicShareRequest) &&
      nextVisibility === AgentVisibility.MARKETPLACE &&
      nextGovernance.status === AgentGovernanceStatus.PUBLISHED;
    const approvedPublicShareRoleId = shouldApprovePendingPublicShareRequest
      ? pendingPublicShareRequest?.accessRoleId
      : undefined;
    const isRejectedFromReview =
      existingAgent.governance?.status === AgentGovernanceStatus.IN_REVIEW &&
      nextGovernance.status === AgentGovernanceStatus.DRAFT;
    const shouldRefusePendingPublicShareRequest =
      Boolean(pendingPublicShareRequest) &&
      !shouldApprovePendingPublicShareRequest &&
      (payload.clearPendingPublicShareRequest === true ||
        isRejectedFromReview ||
        nextGovernance.status === AgentGovernanceStatus.ARCHIVED ||
        nextGovernance.status === AgentGovernanceStatus.DISABLED);
    const shouldClearPendingPublicShareRequest =
      shouldApprovePendingPublicShareRequest || shouldRefusePendingPublicShareRequest;

    if (shouldClearPendingPublicShareRequest && pendingPublicShareRequest) {
      nextGovernance.pendingPublicShareRequest = undefined;
      governanceEvents.push({
        type: 'public_share_request_cleared',
        actor: req.user.id,
        occurredAt,
        metadata: {
          clearedBy: shouldApprovePendingPublicShareRequest ? 'approval' : 'refusal',
        },
      });
    }

    const updatedAgent = await updateAgent(
      { id: req.params.agentId },
      {
        governance: nextGovernance,
        visibility: nextVisibility,
        is_promoted: nextGovernance.isOfficial ?? false,
        governanceEvents,
      },
      {
        updatingUserId: req.user.id,
      },
    );

    await syncMarketplacePublicAccess(updatedAgent, req.user.id, approvedPublicShareRoleId);

    let publicShareDecision = null;
    if (shouldApprovePendingPublicShareRequest) {
      publicShareDecision = 'approved';
    } else if (shouldRefusePendingPublicShareRequest) {
      publicShareDecision = 'refused';
    }

    if (publicShareDecision && pendingPublicShareRequest?.requestedBy) {
      try {
        await notifyPublicShareRequester({
          agent: updatedAgent,
          requesterId: pendingPublicShareRequest.requestedBy,
          decision: publicShareDecision,
          actorUserId: req.user.id,
        });
      } catch (notificationError) {
        logger.error(
          '[AdminAgents.updateGovernance] Failed to notify public share requester',
          notificationError,
        );
      }
    }

    return res.status(200).json(mapAgentForAdmin(updatedAgent));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }

    logger.error('[AdminAgents.updateGovernance] Error updating governance', error);
    return res.status(500).json({ error: error.message });
  }
};

const restoreAgent = async (req, res) => {
  try {
    const existingAgent = await Agent.findOne({ id: req.params.agentId }).lean();

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    if (existingAgent.governance?.status !== AgentGovernanceStatus.DELETED) {
      return res.status(400).json({ error: 'Only soft-deleted agents can be restored' });
    }

    const restoredAgent = await restoreSoftDeletedAgent(
      { id: req.params.agentId },
      { restoredBy: req.user.id },
    );

    trackAuditEvent(req, {
      eventName: 'audit.agent.restore',
      category: 'agent',
      outcome: 'success',
      markHandled: true,
      metadata: {
        agentId: req.params.agentId,
        previousStatus: existingAgent.deletion?.previousStatus,
        previousVisibility: existingAgent.deletion?.previousVisibility,
      },
    });

    const reloadedAgent = await Agent.findOne({ id: restoredAgent.id })
      .populate('author', 'name email username')
      .lean();

    return res.status(200).json(mapAgentForAdmin(reloadedAgent));
  } catch (error) {
    logger.error('[AdminAgents.restoreAgent] Error restoring agent', error);
    return res.status(500).json({ error: error.message });
  }
};

const transferOwnership = async (req, res) => {
  try {
    const { ownerId } = adminTransferOwnershipSchema.parse(req.body);
    if (!mongoose.Types.ObjectId.isValid(ownerId)) {
      return res.status(400).json({ error: 'Invalid ownerId' });
    }

    const [existingAgent, newOwner] = await Promise.all([
      getAgent({ id: req.params.agentId }),
      User.findById(ownerId).lean(),
    ]);

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    if (!newOwner) {
      return res.status(404).json({ error: 'New owner not found' });
    }

    const previousOwnerId = existingAgent.author?.toString?.() ?? existingAgent.author;
    const occurredAt = new Date();
    const updatedAgent = await updateAgent(
      { id: req.params.agentId },
      {
        author: ownerId,
        authorName: newOwner.name ?? newOwner.username ?? newOwner.email,
        governanceEvents: appendGovernanceEvent(existingAgent, {
          type: 'ownership_transferred',
          actor: req.user.id,
          occurredAt,
          metadata: {
            previousOwnerId,
            nextOwnerId: ownerId,
          },
        }),
      },
      {
        updatingUserId: req.user.id,
      },
    );

    await Promise.all([
      bulkUpdateResourcePermissions({
        resourceType: ResourceType.AGENT,
        resourceId: updatedAgent._id,
        updatedPrincipals: [
          {
            type: PrincipalType.USER,
            id: ownerId,
            accessRoleId: AccessRoleIds.AGENT_OWNER,
          },
          ...(previousOwnerId && previousOwnerId !== ownerId
            ? [
                {
                  type: PrincipalType.USER,
                  id: previousOwnerId,
                  accessRoleId: AccessRoleIds.AGENT_EDITOR,
                },
              ]
            : []),
        ],
        revokedPrincipals: [],
        grantedBy: req.user.id,
      }),
      bulkUpdateResourcePermissions({
        resourceType: ResourceType.REMOTE_AGENT,
        resourceId: updatedAgent._id,
        updatedPrincipals: [
          {
            type: PrincipalType.USER,
            id: ownerId,
            accessRoleId: AccessRoleIds.REMOTE_AGENT_OWNER,
          },
          ...(previousOwnerId && previousOwnerId !== ownerId
            ? [
                {
                  type: PrincipalType.USER,
                  id: previousOwnerId,
                  accessRoleId: AccessRoleIds.REMOTE_AGENT_EDITOR,
                },
              ]
            : []),
        ],
        revokedPrincipals: [],
        grantedBy: req.user.id,
      }),
    ]);

    const reloadedAgent = await Agent.findOne({ id: req.params.agentId })
      .populate('author', 'name email username')
      .lean();
    return res.status(200).json(mapAgentForAdmin(reloadedAgent));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }

    logger.error('[AdminAgents.transferOwnership] Error transferring ownership', error);
    return res.status(500).json({ error: error.message });
  }
};

const listCategories = async (_req, res) => {
  try {
    const categories = await getAllCategories();
    return res.status(200).json(categories);
  } catch (error) {
    logger.error('[AdminAgents.listCategories] Error listing categories', error);
    return res.status(500).json({ error: error.message });
  }
};

const createCategoryHandler = async (req, res) => {
  try {
    const payload = adminAgentCategoryCreateSchema.parse(req.body);
    const value = slugifyCategoryValue(payload.label);

    if (value.length === 0) {
      return res.status(400).json({
        error: 'Invalid category label',
        message: 'Category labels must include at least one letter or number.',
      });
    }

    const existingCategory = await findCategoryByValue(value);
    if (existingCategory) {
      return res.status(409).json({
        error: 'Category already exists',
        message: `A category with the identifier "${value}" already exists.`,
      });
    }

    const categories = await getAllCategories();
    const createdCategory = await createCategory({
      value,
      label: payload.label,
      description: payload.description ?? '',
      iconKey: payload.iconKey ?? '',
      colorLight: payload.colorLight ?? '',
      colorDark: payload.colorDark ?? '',
      order: payload.order ?? getNextCategoryOrder(categories),
      isActive: true,
      custom: true,
    });

    return res.status(201).json(createdCategory);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }

    if (isDuplicateKeyError(error)) {
      return res.status(409).json({
        error: 'Category already exists',
        message: 'A category with this identifier already exists.',
      });
    }

    logger.error('[AdminAgents.createCategory] Error creating category', error);
    return res.status(500).json({ error: error.message });
  }
};

const patchCategory = async (req, res) => {
  try {
    const payload = adminAgentCategoryUpdateSchema.parse(req.body);
    const updatedCategory = await updateCategory(req.params.categoryValue, payload);

    if (!updatedCategory) {
      return res.status(404).json({ error: 'Category not found' });
    }

    return res.status(200).json(updatedCategory);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }

    logger.error('[AdminAgents.patchCategory] Error updating category', error);
    return res.status(500).json({ error: error.message });
  }
};

module.exports = {
  listAgents,
  listAgentModelUsage,
  getAgentDetail,
  getAgentSensitiveDetails,
  updateAgentDetails,
  updateGovernance,
  bulkMigrateAgentModels,
  restoreAgent,
  transferOwnership,
  listCategories,
  createCategory: createCategoryHandler,
  patchCategory,
};
