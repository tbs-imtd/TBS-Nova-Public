const path = require('path');

require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });

const { ResourceType } = require('librechat-data-provider');
const { silentExit } = require('./helpers');
const connect = require('./connect');
const {
  Agent,
  AclEntry,
  Action,
  Conversation,
  File,
  Message,
  Preset,
  Project,
  SharedLink,
  ToolCall,
  Transaction,
  User,
} =
  require('~/db/models');

const RETIRED_AGENT_IDS = ['agent_TBS_POLICY_v1_2026', 'agent_TBS_CBA_v1_2026'];
const RETIRED_AGENT_NAMES = ['TBS Policy Assistant', 'TBS Collective Agreements Assistant'];

function parseArgs(argv) {
  return {
    dryRun: argv.slice(2).includes('--dry-run'),
  };
}

function buildAgentQuery() {
  return {
    $or: [{ id: { $in: RETIRED_AGENT_IDS } }, { name: { $in: RETIRED_AGENT_NAMES } }],
  };
}

async function collectCounts(agentIds, agentObjectIds) {
  const [projectRefs, favoriteRefs, actionRefs, presetRefs, conversationRefs, transactionRefs, aclRefs] =
    await Promise.all([
      Project.countDocuments({ agentIds: { $in: agentIds } }),
      User.countDocuments({ 'favorites.agentId': { $in: agentIds } }),
      Action.countDocuments({ agent_id: { $in: agentIds } }),
      Preset.countDocuments({ agent_id: { $in: agentIds } }),
      Conversation.countDocuments({ agent_id: { $in: agentIds } }),
      Transaction.countDocuments({ agent_id: { $in: agentIds } }),
      AclEntry.countDocuments({
        resourceType: ResourceType.AGENT,
        resourceId: { $in: agentObjectIds },
      }),
    ]);

  const retiredConversationIds = (
    await Conversation.find({ agent_id: { $in: agentIds } }, 'conversationId').lean()
  )
    .map((conversation) => conversation.conversationId)
    .filter(Boolean);

  const [messageRefs, fileRefs, toolCallRefs, sharedLinkRefs] = retiredConversationIds.length
    ? await Promise.all([
        Message.countDocuments({ conversationId: { $in: retiredConversationIds } }),
        File.countDocuments({ conversationId: { $in: retiredConversationIds } }),
        ToolCall.countDocuments({ conversationId: { $in: retiredConversationIds } }),
        SharedLink.countDocuments({ conversationId: { $in: retiredConversationIds } }),
      ])
    : [0, 0, 0, 0];

  return {
    projectRefs,
    favoriteRefs,
    actionRefs,
    presetRefs,
    conversationRefs,
    retiredConversationIds,
    messageRefs,
    fileRefs,
    toolCallRefs,
    sharedLinkRefs,
    transactionRefs,
    aclRefs,
  };
}

async function main() {
  const { dryRun } = parseArgs(process.argv);
  await connect();

  console.purple('========================================');
  console.purple('   Retired Agent Cleanup');
  console.purple('========================================');

  const retiredAgents = await Agent.find(buildAgentQuery(), '_id id name').lean();
  const retiredAgentIds = [...new Set([...RETIRED_AGENT_IDS, ...retiredAgents.map((agent) => agent.id)])];
  const retiredAgentObjectIds = retiredAgents.map((agent) => agent._id).filter(Boolean);

  const counts = await collectCounts(retiredAgentIds, retiredAgentObjectIds);

  console.cyan(`Mode: ${dryRun ? 'dry-run' : 'execute'}`);
  console.cyan(`Configured retired agent IDs: ${retiredAgentIds.join(', ')}`);
  console.cyan(`Matching agent documents found: ${retiredAgents.length}`);
  retiredAgents.forEach((agent) => {
    console.gray(` - ${agent.name} (${agent.id})`);
  });
  console.log('');
  console.cyan(`Project references: ${counts.projectRefs}`);
  console.cyan(`User favorites referencing retired agents: ${counts.favoriteRefs}`);
  console.cyan(`Agent actions referencing retired agents: ${counts.actionRefs}`);
  console.cyan(`Presets referencing retired agents: ${counts.presetRefs}`);
  console.cyan(`Conversations referencing retired agents: ${counts.conversationRefs}`);
  console.cyan(`Messages in those conversations: ${counts.messageRefs}`);
  console.cyan(`Files in those conversations: ${counts.fileRefs}`);
  console.cyan(`Tool calls in those conversations: ${counts.toolCallRefs}`);
  console.cyan(`Shared links for those conversations: ${counts.sharedLinkRefs}`);
  console.cyan(`Transactions referencing retired agents: ${counts.transactionRefs}`);
  console.cyan(`ACL entries referencing retired agents: ${counts.aclRefs}`);

  if (dryRun) {
    console.log('');
    console.orange('Dry run only. No database changes were made.');
    silentExit(0);
  }

  const conversationIdFilter = counts.retiredConversationIds.length
    ? { conversationId: { $in: counts.retiredConversationIds } }
    : null;

  const [
    projectResult,
    favoritesResult,
    actionsResult,
    messageResult,
    fileResult,
    toolCallResult,
    sharedLinkResult,
    conversationResult,
    aclResult,
    agentResult,
  ] = await Promise.all([
    Project.updateMany({}, { $pull: { agentIds: { $in: retiredAgentIds } } }),
    User.updateMany({}, { $pull: { favorites: { agentId: { $in: retiredAgentIds } } } }),
    Action.deleteMany({ agent_id: { $in: retiredAgentIds } }),
    conversationIdFilter ? Message.deleteMany(conversationIdFilter) : Promise.resolve({ deletedCount: 0 }),
    conversationIdFilter ? File.deleteMany(conversationIdFilter) : Promise.resolve({ deletedCount: 0 }),
    conversationIdFilter
      ? ToolCall.deleteMany(conversationIdFilter)
      : Promise.resolve({ deletedCount: 0 }),
    conversationIdFilter
      ? SharedLink.deleteMany(conversationIdFilter)
      : Promise.resolve({ deletedCount: 0 }),
    Conversation.deleteMany({ agent_id: { $in: retiredAgentIds } }),
    retiredAgentObjectIds.length > 0
      ? AclEntry.deleteMany({
          resourceType: ResourceType.AGENT,
          resourceId: { $in: retiredAgentObjectIds },
        })
      : Promise.resolve({ deletedCount: 0 }),
    Agent.deleteMany({ id: { $in: retiredAgentIds } }),
  ]);

  console.log('');
  console.green('Cleanup complete.');
  console.cyan(`Projects updated: ${projectResult.modifiedCount ?? 0}`);
  console.cyan(`Users updated: ${favoritesResult.modifiedCount ?? 0}`);
  console.cyan(`Actions deleted: ${actionsResult.deletedCount ?? 0}`);
  console.cyan(`Messages deleted: ${messageResult.deletedCount ?? 0}`);
  console.cyan(`Files deleted: ${fileResult.deletedCount ?? 0}`);
  console.cyan(`Tool calls deleted: ${toolCallResult.deletedCount ?? 0}`);
  console.cyan(`Shared links deleted: ${sharedLinkResult.deletedCount ?? 0}`);
  console.cyan(`Conversations deleted: ${conversationResult.deletedCount ?? 0}`);
  console.cyan(`ACL entries deleted: ${aclResult.deletedCount ?? 0}`);
  console.cyan(`Agents deleted: ${agentResult.deletedCount ?? 0}`);

  if (counts.presetRefs > 0 || counts.transactionRefs > 0) {
    console.log('');
    console.orange(
      'Some historical references still exist in presets or transactions. Review those manually if you want a deeper cleanup.',
    );
  }

  silentExit(0);
}

main().catch((error) => {
  console.red('Error: ' + error.message);
  console.error(error);
  silentExit(1);
});
