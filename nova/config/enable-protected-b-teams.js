const path = require('path');

require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });

const { Constants } = require('librechat-data-provider');

const DEFAULT_SERVER_NAME = 'protected-b-teams';
const GENERAL_SERVER_NAME = 'm365';
const CLASSIFIED_SERVER_NAME = 'classified-m365';
const SERVER_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

function parseArgs(argv) {
  const args = argv.slice(2);
  const serverNameIndex = args.indexOf('--server-name');
  const serverName = serverNameIndex >= 0 ? args[serverNameIndex + 1] : DEFAULT_SERVER_NAME;

  if (
    !serverName ||
    !SERVER_NAME_PATTERN.test(serverName) ||
    serverName === GENERAL_SERVER_NAME ||
    serverName === 'classified-m365'
  ) {
    throw new Error('The Protected B Teams server name is invalid.');
  }

  return {
    dryRun: args.includes('--dry-run'),
    serverName,
  };
}

function buildServerToolId(serverName) {
  return `${Constants.mcp_all}${Constants.mcp_delimiter}${serverName}`;
}

function uniqueTools(tools) {
  return [...new Set((tools ?? []).filter((tool) => typeof tool === 'string'))];
}

function buildProtectedBTeamsPolicies(policies, serverName) {
  const protectedBServerToolId = buildServerToolId(serverName);
  const generalServerToolId = buildServerToolId(GENERAL_SERVER_NAME);
  const classifiedServerToolId = buildServerToolId(CLASSIFIED_SERVER_NAME);
  const unclassifiedTools = uniqueTools(policies.unclassified.allowedTools).filter(
    (tool) => tool !== protectedBServerToolId && tool !== generalServerToolId,
  );
  const protectedBTools = uniqueTools([
    ...uniqueTools(policies.protected_b.allowedTools).filter(
      (tool) => tool !== generalServerToolId,
    ),
    classifiedServerToolId,
    protectedBServerToolId,
  ]);
  const classifiedUnclassifiedTools = uniqueTools([...unclassifiedTools, classifiedServerToolId]);

  return {
    protected_b: {
      ...policies.protected_b,
      allowedTools: protectedBTools,
    },
    unclassified: {
      ...policies.unclassified,
      allowedTools: classifiedUnclassifiedTools,
    },
  };
}

function buildProtectedBAgentTools(tools, serverName) {
  const protectedBServerToolId = buildServerToolId(serverName);
  const generalServerToolId = buildServerToolId(GENERAL_SERVER_NAME);
  const classifiedServerToolId = buildServerToolId(CLASSIFIED_SERVER_NAME);
  return uniqueTools([
    ...uniqueTools(tools).filter((tool) => tool !== generalServerToolId),
    classifiedServerToolId,
    protectedBServerToolId,
  ]);
}

function printPolicySummary(label, policies) {
  console.cyan(
    `${label} Protected B tools: ${policies.protected_b.allowedTools.join(', ') || '(none)'}`,
  );
  console.cyan(
    `${label} Unclassified tools: ${policies.unclassified.allowedTools.join(', ') || '(none)'}`,
  );
}

async function main() {
  const { silentExit } = require('./helpers');
  const connect = require('./connect');
  const {
    getClassificationPoliciesConfig,
    upsertClassificationPoliciesConfig,
  } = require('~/server/services/ProtectedBService');
  const { getAgent, updateAgent } = require('~/models/Agent');
  const { dryRun, serverName } = parseArgs(process.argv);
  await connect();

  console.purple('========================================');
  console.purple(' Enable Protected B Teams MCP');
  console.purple('========================================');

  const current = await getClassificationPoliciesConfig();
  const nextPolicies = buildProtectedBTeamsPolicies(current.policies, serverName);
  const protectedBAgentId = current.policies.protected_b.defaultAgentId;
  const protectedBAgent = await getAgent({ id: protectedBAgentId });
  if (!protectedBAgent) {
    throw new Error(`Protected B default agent "${protectedBAgentId}" was not found.`);
  }
  const nextAgentTools = buildProtectedBAgentTools(protectedBAgent.tools, serverName);

  printPolicySummary('Current', current.policies);
  printPolicySummary('Next', nextPolicies);

  if (dryRun) {
    console.cyan(`Next Protected B agent tools: ${nextAgentTools.join(', ') || '(none)'}`);
    console.orange('Dry run only. No database changes were made.');
    silentExit(0);
  }

  await updateAgent({ id: protectedBAgentId }, { tools: nextAgentTools });
  const updated = await upsertClassificationPoliciesConfig({ policies: nextPolicies });
  printPolicySummary('Updated', updated.policies);
  console.green(`Teams MCP server "${serverName}" is enabled only for Protected B conversations.`);
  silentExit(0);
}

if (require.main === module) {
  main().catch((error) => {
    const { silentExit } = require('./helpers');
    console.red('Error: ' + error.message);
    console.error(error);
    silentExit(1);
  });
}

module.exports = {
  buildProtectedBAgentTools,
  buildProtectedBTeamsPolicies,
  buildServerToolId,
  parseArgs,
};
