const path = require('path');

require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });

const { silentExit } = require('./helpers');
const connect = require('./connect');
const {
  buildChatWorkClassificationPolicies,
  getClassificationPoliciesConfig,
  upsertClassificationPoliciesConfig,
} = require('~/server/services/ProtectedBService');

function parseArgs(argv) {
  return {
    dryRun: argv.slice(2).includes('--dry-run'),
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
  console.purple('   Configure Chat and Work Capabilities');
  console.purple('========================================');

  const current = await getClassificationPoliciesConfig();
  const nextPolicies = buildChatWorkClassificationPolicies(current.policies);

  printPolicySummary('Current', current.policies);
  printPolicySummary('Next', nextPolicies);

  if (dryRun) {
    console.orange('Dry run only. No database changes were made.');
    silentExit(0);
  }

  const updated = await upsertClassificationPoliciesConfig({ policies: nextPolicies });
  printPolicySummary('Updated', updated.policies);
  console.green('Chat and Work classification capabilities are configured.');
  silentExit(0);
}

main().catch((error) => {
  console.red('Error: ' + error.message);
  console.error(error);
  silentExit(1);
});
