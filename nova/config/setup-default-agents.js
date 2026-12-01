/**
 * Setup Default Agents Script (Nova)
 *
 * Creates the deterministic legacy Unclassified and governed Protected B agents.
 * The Unclassified agent remains available for existing conversations and direct
 * links, while new Unclassified chats use the configured Terra, Sol, and Luna specs.
 *
 * USAGE:
 *   npm run setup-default-agents           # Create agent if it doesn't exist
 *   npm run setup-default-agents -- --update  # Update existing agent data
 *   npm run setup-default-agents -- --author-email=admin@example.com  # Specify author
 *
 * IMPORTANT NOTES:
 *
 * 1. AVATAR FORMAT: The avatar MUST be an object with `filepath` and `source`:
 *    avatar: { filepath: '/assets/tbs-nova_star.svg', source: 'local' }
 *    A plain string will NOT work - ConvoIcon expects this object structure.
 *
 * 2. PUBLIC PERMISSIONS: The script grants PUBLIC VIEW permissions via ACL.
 *    Existing conversations and Protected B routing require users to resolve the agents.
 *
 * 3. GLOBAL PROJECT: The agent is added to the Global Project for visibility.
 *    If the Global Project doesn't exist yet (fresh DB), run the server first.
 *
 * 4. DETERMINISTIC IDS: Both IDs must match client/src/constants/agents.ts.
 *    The legacy Unclassified ID is hidden from new selection surfaces; the Protected B
 *    ID remains the fixed agent selected by the classification flow.
 *
 * 5. UNCLASSIFIED MODELSPECS: Terra, Sol, and Luna are configured separately in
 *    librechat.yaml. Do not add the legacy Unclassified agent as a model spec.
 */
const path = require('path');
const mongoose = require('mongoose');
// Register module aliases so we can import from ~/api paths reliably.
require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });
const {
  Constants,
  AccessRoleIds,
  PrincipalType,
  ResourceType,
  Tools,
} = require('librechat-data-provider');
const { TBS_NOVA_SHARED_PROMPT } = require('@librechat/api');
const { silentExit } = require('./helpers');
const connect = require('./connect');
const {
  buildDefaultAgentUpdate,
  buildProtectedBAgentDefaults,
  resolveProtectedBAgentModel,
  resolveDefaultAgentModel,
} = require('./default-agent-config');

// Import models and helpers from the Nova API layer.
const { createAgent, getAgent, updateAgent } = require('~/models/Agent');
const { getProjectByName, addAgentIdsToProject } = require('~/models/Project');
const { grantPermission } = require('~/server/services/PermissionService');
const { User } = require('@librechat/data-schemas').createModels(mongoose);

// Deterministic agent IDs shared with client/src/constants/agents.ts.
const AGENT_IDS = {
  NOVA_DEFAULT: 'agent_NOVA_v1_2026',
  PROTECTED_B_DEFAULT: 'agent_NOVA_PROTECTED_B_v1_2026',
};

const DEFAULT_NOVA_MODEL = resolveDefaultAgentModel();
const DEFAULT_PROTECTED_B_MODEL = resolveProtectedBAgentModel();

// Legacy Unclassified compatibility and governed Protected B agent records.
const DEFAULT_AGENTS = {
  NOVA: {
    id: AGENT_IDS.NOVA_DEFAULT,
    name: 'TBS Nova',
    description:
      'Your AI-powered productivity assistant for the Government of Canada. TBS Nova helps with document summarization, question-answering, translation, data extraction, and general productivity tasks.',
    instructions: TBS_NOVA_SHARED_PROMPT,
    provider: 'azureOpenAI',
    model: DEFAULT_NOVA_MODEL,
    // Model parameters for the agent.
    // IMPORTANT: Do NOT set max_tokens here! GPT-5 supports up to 128K output tokens.
    // Setting a low max_tokens (e.g., 4096) causes artifacts/code to be truncated.
    // Let the model use its default output limit for complete responses.
    model_parameters: {
      // max_tokens: intentionally omitted - see note above
    },
    // Enable artifacts support for code/document generation.
    // Values: 'default' (standard), 'shadcnui' (ShadCN components), 'custom' (no auto-prompt)
    artifacts: 'default',
    // Use the TBS Nova star icon from public assets as the default avatar.
    // Avatar must be an object with filepath and source for ConvoIcon to display it.
    avatar: {
      filepath: '/assets/tbs-nova_star.svg',
      source: 'local',
    },
    conversation_starters: [],
    conversation_starters_fr: [],
    tools: [Tools.file_search],
    category: 'general',
  },
  PROTECTED_B: {
    id: AGENT_IDS.PROTECTED_B_DEFAULT,
    name: 'TBS Nova Protected B',
    description:
      'Protected B default Nova agent. This agent is reserved for Protected B conversations and follows admin-configured model and tool restrictions.',
    instructions: TBS_NOVA_SHARED_PROMPT,
    provider: 'azureOpenAI',
    ...buildProtectedBAgentDefaults({
      model: DEFAULT_PROTECTED_B_MODEL,
      fileSearchTool: Tools.file_search,
      executeCodeTool: Tools.execute_code,
    }),
    model_parameters: {},
    artifacts: 'default',
    avatar: {
      filepath: '/assets/tbs-nova_star.svg',
      source: 'local',
    },
    conversation_starters: [],
    conversation_starters_fr: [],
    category: 'general',
    dataClassification: 'protected_b',
  },
};

/**
 * Parse CLI arguments.
 * Supported flags:
 *   --update         Update existing agent data if found.
 *   --author-email   Use a specific user as the agent author.
 */
function parseArgs(argv) {
  const args = argv.slice(2);
  const result = {
    shouldUpdate: false,
    authorEmail: undefined,
  };
  args.forEach((arg) => {
    if (arg === '--update') {
      result.shouldUpdate = true;
    } else if (arg.startsWith('--author-email=')) {
      result.authorEmail = arg.split('=')[1];
    }
  });
  return result;
}

/**
 * Find a suitable author for the default agent.
 * Prefers a provided email, otherwise the first admin, then first user as fallback.
 */
async function findAuthorUser(authorEmail) {
  // Use the explicit author if provided.
  if (authorEmail) {
    const user = await User.findOne({ email: authorEmail });
    if (user) {
      console.green(`Using specified author: ${user.email}`);
      return user;
    }
    console.red(`No user found with email ${authorEmail}`);
  }

  // Prefer an admin user if available.
  const adminUser = await User.findOne({ role: 'ADMIN' });
  if (adminUser) {
    console.green(
      `Using admin author: ${adminUser.email} (${adminUser.name || adminUser.username})`,
    );
    return adminUser;
  }

  // Fall back to any existing user to avoid blocking new deployments.
  const anyUser = await User.findOne({});
  if (anyUser) {
    console.orange(
      `No admin user found; using first user as author: ${anyUser.email} (${anyUser.name || anyUser.username})`,
    );
    return anyUser;
  }

  // Hard stop if there are no users at all.
  console.red('Error: No users found in the database.');
  console.orange('Please create a user first: npm run create-user');
  silentExit(1);
}

/**
 * Create or update an agent based on the provided configuration.
 */
async function ensureAgentExists(agentConfig, authorUser, shouldUpdate) {
  const existingAgent = await getAgent({ id: agentConfig.id });
  if (existingAgent) {
    console.orange(`Agent "${agentConfig.name}" (${agentConfig.id}) already exists.`);
    if (shouldUpdate) {
      const updatedAgent = await updateAgent(
        { id: agentConfig.id },
        buildDefaultAgentUpdate(agentConfig),
      );
      console.green(`Agent "${agentConfig.name}" updated successfully!`);
      return updatedAgent;
    }
    return existingAgent;
  }

  // Create new agent with deterministic ID.
  console.cyan(`Creating agent "${agentConfig.name}" (${agentConfig.id})...`);
  const agentData = {
    ...agentConfig,
    author: authorUser._id,
    authorName: authorUser.name || authorUser.username || authorUser.email,
    access_level: 1, // Public access for the default agent.
  };
  const newAgent = await createAgent(agentData);
  console.green(`Agent "${agentConfig.name}" created successfully!`);
  return newAgent;
}

/**
 * Add the agent to the Global Project so all users can access it.
 */
async function addAgentToGlobalProject(agentId) {
  const globalProject = await getProjectByName(Constants.GLOBAL_PROJECT_NAME);
  if (!globalProject) {
    console.orange('Global project not found; it will be created on first server start.');
    console.orange('The agent may need to be added manually later.');
    return false;
  }
  const updatedProject = await addAgentIdsToProject(globalProject._id, [agentId]);
  return !!updatedProject;
}

/**
 * Grant public VIEW access so all users can see the default agent.
 */
async function grantPublicAgentAccess(agent, authorUser) {
  if (!agent?._id || !authorUser?._id) {
    console.orange('Skipping public permission grant: missing agent or author ID.');
    return;
  }
  try {
    await grantPermission({
      principalType: PrincipalType.PUBLIC,
      principalId: null,
      resourceType: ResourceType.AGENT,
      resourceId: agent._id,
      accessRoleId: AccessRoleIds.AGENT_VIEWER,
      grantedBy: authorUser._id,
    });
    console.green(`Granted public view permission for agent ${agent.id}.`);
  } catch (error) {
    console.orange(`Could not grant public access for agent ${agent.id}: ${error.message}`);
  }
}

/**
 * Main runner for the script.
 */
async function main() {
  const { shouldUpdate, authorEmail } = parseArgs(process.argv);
  await connect();

  console.purple('========================================');
  console.purple('   Setup Default Nova Agent');
  console.purple('========================================');

  const authorUser = await findAuthorUser(authorEmail);

  console.purple('--- Ensuring Default Nova Agent ---');
  const novaAgent = await ensureAgentExists(DEFAULT_AGENTS.NOVA, authorUser, shouldUpdate);
  console.purple('--- Ensuring Default Protected B Agent ---');
  const protectedBAgent = await ensureAgentExists(
    DEFAULT_AGENTS.PROTECTED_B,
    authorUser,
    shouldUpdate,
  );

  console.purple('--- Adding Agent to Global Project ---');
  await addAgentToGlobalProject(novaAgent.id);
  await addAgentToGlobalProject(protectedBAgent.id);
  console.purple('--- Granting Public View Permission ---');
  await grantPublicAgentAccess(novaAgent, authorUser);
  await grantPublicAgentAccess(protectedBAgent, authorUser);

  console.purple('========================================');
  console.green('Setup Complete!');
  console.purple('========================================');
  console.log('');
  console.cyan(`Legacy Unclassified Agent ID: ${AGENT_IDS.NOVA_DEFAULT}`);
  console.cyan(`Nova Agent ID: ${novaAgent.id}`);
  console.cyan(`Protected B Agent ID: ${protectedBAgent.id}`);
  console.log('');
  console.orange('If you change agent IDs, update the client constants and rebuild the frontend.');
  silentExit(0);
}

// Execute the script.
main().catch((error) => {
  console.red('Error: ' + error.message);
  console.error(error);
  silentExit(1);
});

process.on('uncaughtException', (err) => {
  if (!err.message.includes('fetch failed')) {
    console.error('There was an uncaught error:');
    console.error(err);
  }
  process.exit(1);
});
