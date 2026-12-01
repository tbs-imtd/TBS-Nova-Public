const path = require('path');
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const { PrincipalType, ResourceType } = require('librechat-data-provider');
const { GLOBAL_PROJECT_NAME } = require('librechat-data-provider').Constants;

require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });
const connect = require('./connect');

const { getProjectByName } = require('~/models/Project');
const { Agent, AclEntry } = require('~/db/models');

const AgentGovernanceStatus = Object.freeze({
  DRAFT: 'draft',
  IN_REVIEW: 'in_review',
  PUBLISHED: 'published',
  ARCHIVED: 'archived',
  DISABLED: 'disabled',
});

const AgentVisibility = Object.freeze({
  PRIVATE: 'private',
  SHARED_ONLY: 'shared_only',
  MARKETPLACE: 'marketplace',
});

const VALID_STATUSES = new Set(Object.values(AgentGovernanceStatus));
const VALID_VISIBILITIES = new Set(Object.values(AgentVisibility));

const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_CATEGORY = 'general';

const migrationFilter = {
  $or: [
    { governance: { $exists: false } },
    { 'governance.status': { $exists: false } },
    { 'governance.status': null },
    { 'governance.isOfficial': { $exists: false } },
    { 'governance.isOfficial': null },
    { visibility: { $exists: false } },
    { visibility: null },
    { governanceEvents: { $exists: false } },
    { governanceEvents: null },
    { category: { $exists: false } },
    { category: null },
  ],
};

const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

const hasValidVisibility = (visibility) =>
  typeof visibility === 'string' && VALID_VISIBILITIES.has(visibility);

const hasValidStatus = (status) => typeof status === 'string' && VALID_STATUSES.has(status);

const hasBooleanValue = (value) => typeof value === 'boolean';

const hasArrayValue = (value) => Array.isArray(value);

const isMissingCategory = (category) => !isNonEmptyString(category);

const stringifyId = (value) => value?.toString?.() ?? String(value ?? '');

const chunk = (items, size) => {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }

  const groups = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
};

const buildAclMap = (aclEntries) => {
  const aclMap = new Map();

  for (const entry of aclEntries) {
    const resourceId = stringifyId(entry.resourceId);
    const existingEntries = aclMap.get(resourceId);
    if (existingEntries) {
      existingEntries.push(entry);
      continue;
    }

    aclMap.set(resourceId, [entry]);
  }

  return aclMap;
};

const hasPublicAclEntry = (aclEntries) =>
  aclEntries.some((entry) => entry.principalType === PrincipalType.PUBLIC);

const hasExplicitShareAclEntry = (aclEntries, authorId) =>
  aclEntries.some((entry) => {
    if (entry.principalType === PrincipalType.PUBLIC) {
      return false;
    }

    if (entry.principalType === PrincipalType.USER) {
      return stringifyId(entry.principalId) !== stringifyId(authorId);
    }

    return true;
  });

const deriveVisibility = ({ agent, aclEntries, globalAgentIds }) => {
  if (hasValidVisibility(agent.visibility)) {
    return {
      value: agent.visibility,
      source: 'existing',
    };
  }

  const isLegacyGlobal = globalAgentIds.has(agent.id);
  if (hasPublicAclEntry(aclEntries) || isLegacyGlobal) {
    return {
      value: AgentVisibility.MARKETPLACE,
      source: isLegacyGlobal ? 'legacy_global' : 'public_acl',
    };
  }

  if (hasExplicitShareAclEntry(aclEntries, agent.author)) {
    return {
      value: AgentVisibility.SHARED_ONLY,
      source: 'explicit_share_acl',
    };
  }

  return {
    value: AgentVisibility.PRIVATE,
    source: agent.isCollaborative ? 'ambiguous_collaborative_private' : 'private_default',
  };
};

const deriveGovernanceStatus = ({ agent, visibility }) => {
  if (hasValidStatus(agent?.governance?.status)) {
    return agent.governance.status;
  }

  return visibility === AgentVisibility.MARKETPLACE
    ? AgentGovernanceStatus.PUBLISHED
    : AgentGovernanceStatus.DRAFT;
};

const deriveIsOfficial = (agent) => {
  if (hasBooleanValue(agent?.governance?.isOfficial)) {
    return agent.governance.isOfficial;
  }

  return Boolean(agent.is_promoted);
};

const buildUpdate = ({ agent, derivedVisibility, derivedStatus, derivedIsOfficial }) => {
  const $set = {};

  if (!hasValidVisibility(agent.visibility)) {
    $set.visibility = derivedVisibility;
  }

  if (!hasValidStatus(agent?.governance?.status)) {
    $set['governance.status'] = derivedStatus;
  }

  if (!hasBooleanValue(agent?.governance?.isOfficial)) {
    $set['governance.isOfficial'] = derivedIsOfficial;
  }

  if (!hasArrayValue(agent.governanceEvents)) {
    $set.governanceEvents = [];
  }

  if (isMissingCategory(agent.category)) {
    $set.category = DEFAULT_CATEGORY;
  }

  return Object.keys($set).length > 0 ? { $set } : null;
};

const collectDryRunSummary = ({ agents, aclMap, globalAgentIds }) => {
  const summary = {
    totalCandidates: agents.length,
    toUpdate: 0,
    resultingVisibility: {
      private: 0,
      shared_only: 0,
      marketplace: 0,
    },
    missingFields: {
      visibility: 0,
      governanceStatus: 0,
      governanceIsOfficial: 0,
      governanceEvents: 0,
      category: 0,
    },
    visibilitySources: {
      existing: 0,
      public_acl: 0,
      legacy_global: 0,
      explicit_share_acl: 0,
      private_default: 0,
      ambiguous_collaborative_private: 0,
    },
    ambiguousCollaborativeAgents: [],
    samples: [],
  };

  for (const agent of agents) {
    const aclEntries = aclMap.get(stringifyId(agent._id)) ?? [];
    const visibility = deriveVisibility({ agent, aclEntries, globalAgentIds });
    const status = deriveGovernanceStatus({ agent, visibility: visibility.value });
    const isOfficial = deriveIsOfficial(agent);
    const update = buildUpdate({
      agent,
      derivedVisibility: visibility.value,
      derivedStatus: status,
      derivedIsOfficial: isOfficial,
    });

    summary.resultingVisibility[visibility.value] += 1;
    summary.visibilitySources[visibility.source] += 1;

    if (!hasValidVisibility(agent.visibility)) {
      summary.missingFields.visibility += 1;
    }
    if (!hasValidStatus(agent?.governance?.status)) {
      summary.missingFields.governanceStatus += 1;
    }
    if (!hasBooleanValue(agent?.governance?.isOfficial)) {
      summary.missingFields.governanceIsOfficial += 1;
    }
    if (!hasArrayValue(agent.governanceEvents)) {
      summary.missingFields.governanceEvents += 1;
    }
    if (isMissingCategory(agent.category)) {
      summary.missingFields.category += 1;
    }

    if (update) {
      summary.toUpdate += 1;
      if (summary.samples.length < 25) {
        summary.samples.push({
          id: agent.id,
          name: agent.name,
          update: update.$set,
          visibilitySource: visibility.source,
        });
      }
    }

    if (visibility.source === 'ambiguous_collaborative_private') {
      summary.ambiguousCollaborativeAgents.push({
        id: agent.id,
        name: agent.name,
      });
    }
  }

  return summary;
};

async function backfillAgentGovernance({ dryRun = true, batchSize = DEFAULT_BATCH_SIZE } = {}) {
  await connect();

  logger.info('Starting agent governance backfill', { dryRun, batchSize });

  const globalProject = await getProjectByName(GLOBAL_PROJECT_NAME, ['agentIds']);
  const globalAgentIds = new Set(globalProject?.agentIds ?? []);

  const agents = await Agent.find(migrationFilter)
    .select(
      '_id id name author isCollaborative is_promoted governance visibility governanceEvents category',
    )
    .lean();

  if (agents.length === 0) {
    return {
      dryRun,
      matched: 0,
      updated: 0,
      summary: {
        totalCandidates: 0,
      },
    };
  }

  const agentObjectIds = agents
    .map((agent) => agent._id)
    .filter((value) => mongoose.Types.ObjectId.isValid(value));

  const aclEntries = await AclEntry.find({
    resourceType: ResourceType.AGENT,
    resourceId: { $in: agentObjectIds },
  })
    .select('resourceId principalType principalId')
    .lean();

  const aclMap = buildAclMap(aclEntries);
  const summary = collectDryRunSummary({ agents, aclMap, globalAgentIds });

  if (dryRun) {
    return {
      dryRun: true,
      matched: agents.length,
      updated: summary.toUpdate,
      summary,
    };
  }

  const operations = [];
  for (const agent of agents) {
    const aclEntriesForAgent = aclMap.get(stringifyId(agent._id)) ?? [];
    const visibility = deriveVisibility({
      agent,
      aclEntries: aclEntriesForAgent,
      globalAgentIds,
    });
    const status = deriveGovernanceStatus({ agent, visibility: visibility.value });
    const isOfficial = deriveIsOfficial(agent);
    const update = buildUpdate({
      agent,
      derivedVisibility: visibility.value,
      derivedStatus: status,
      derivedIsOfficial: isOfficial,
    });

    if (!update) {
      continue;
    }

    operations.push({
      updateOne: {
        filter: { _id: agent._id },
        update,
      },
    });
  }

  let updated = 0;
  for (const batch of chunk(operations, batchSize)) {
    const result = await Agent.bulkWrite(batch, { ordered: false });
    updated += result.modifiedCount ?? 0;
  }

  logger.info('Completed agent governance backfill', {
    matched: agents.length,
    updated,
  });

  return {
    dryRun: false,
    matched: agents.length,
    updated,
    summary,
  };
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  const batchSizeArg = process.argv.find((arg) => arg.startsWith('--batch-size='));
  const batchSize = Number.parseInt(batchSizeArg?.split('=')[1] ?? '', 10) || DEFAULT_BATCH_SIZE;

  backfillAgentGovernance({ dryRun, batchSize })
    .then((result) => {
      console.log('\n=== AGENT GOVERNANCE BACKFILL ===');
      console.log(`Dry run: ${result.dryRun ? 'yes' : 'no'}`);
      console.log(`Matched agents: ${result.matched}`);
      console.log(`Agents needing update: ${result.updated}`);

      if (result.summary) {
        console.log('\nResulting visibility:');
        console.log(JSON.stringify(result.summary.resultingVisibility ?? {}, null, 2));

        console.log('\nMissing fields:');
        console.log(JSON.stringify(result.summary.missingFields ?? {}, null, 2));

        console.log('\nVisibility sources:');
        console.log(JSON.stringify(result.summary.visibilitySources ?? {}, null, 2));

        if (result.summary.ambiguousCollaborativeAgents?.length > 0) {
          console.log('\nAmbiguous legacy collaborative agents left private:');
          result.summary.ambiguousCollaborativeAgents.slice(0, 25).forEach((agent, index) => {
            console.log(`  ${index + 1}. "${agent.name ?? '(unnamed)'}" (${agent.id})`);
          });
          if (result.summary.ambiguousCollaborativeAgents.length > 25) {
            console.log(`  ...and ${result.summary.ambiguousCollaborativeAgents.length - 25} more`);
          }
        }

        if (result.summary.samples?.length > 0) {
          console.log('\nSample updates:');
          result.summary.samples.forEach((sample, index) => {
            console.log(
              `  ${index + 1}. "${sample.name ?? '(unnamed)'}" (${sample.id}) [${sample.visibilitySource}]`,
            );
            console.log(`     ${JSON.stringify(sample.update)}`);
          });
        }
      }

      process.exit(0);
    })
    .catch((error) => {
      logger.error('Agent governance backfill failed', error);
      process.exit(1);
    });
}

module.exports = {
  backfillAgentGovernance,
};
