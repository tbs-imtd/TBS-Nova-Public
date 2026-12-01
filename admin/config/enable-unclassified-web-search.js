const path = require('path');

require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });

const { Tools } = require('librechat-data-provider');
const { silentExit } = require('./helpers');
const connect = require('./connect');
const {
  getClassificationPoliciesConfig,
  upsertClassificationPoliciesConfig,
} = require('~/server/services/ProtectedBService');

function parseArgs(argv) {
  return {
    dryRun: argv.slice(2).includes('--dry-run'),
  };
}

function uniqueTools(tools) {
  return [...new Set((tools ?? []).filter((tool) => typeof tool === 'string'))];
}

function buildWebSearchPolicies(policies) {
  const protectedBTools = uniqueTools(policies?.protected_b?.allowedTools).filter(
    (tool) => tool !== Tools.web_search,
  );
  const unclassifiedTools = uniqueTools([
    ...(policies?.unclassified?.allowedTools ?? []),
    Tools.web_search,
  ]);

  return {
    protected_b: {
      ...policies.protected_b,
      allowedTools: protectedBTools,
    },
    unclassified: {
      ...policies.unclassified,
      allowedTools: unclassifiedTools,
    },
  };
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
  const { dryRun } = parseArgs(process.argv);
  await connect();

  console.purple('========================================');
  console.purple('   Enable Unclassified Web Search');
  console.purple('========================================');

  const current = await getClassificationPoliciesConfig();
  const nextPolicies = buildWebSearchPolicies(current.policies);

  printPolicySummary('Current', current.policies);
  printPolicySummary('Next', nextPolicies);

  if (dryRun) {
    console.orange('Dry run only. No database changes were made.');
    silentExit(0);
  }

  const updated = await upsertClassificationPoliciesConfig({ policies: nextPolicies });
  printPolicySummary('Updated', updated.policies);
  console.green(
    'Unclassified web search policy is enabled. Protected B web search remains blocked.',
  );
  silentExit(0);
}

main().catch((error) => {
  console.red('Error: ' + error.message);
  console.error(error);
  silentExit(1);
});
