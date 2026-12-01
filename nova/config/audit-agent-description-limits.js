const path = require('path');
const mongoose = require('mongoose');
const { logger, runAsSystem } = require('@librechat/data-schemas');
const { AGENT_DESCRIPTION_MAX_LENGTH } = require('librechat-data-provider');

require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });
const connect = require('./connect');

const { Agent } = require('~/db/models');

const DESCRIPTION_FIELDS = Object.freeze(['description', 'description_en', 'description_fr']);
const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_SAMPLE_LIMIT = 50;
const MAX_BATCH_SIZE = 1_000;
const MAX_SAMPLE_LIMIT = 500;

const normalizePositiveInteger = (value, fallback, maximum) =>
  Number.isInteger(value) && value > 0 ? Math.min(value, maximum) : fallback;

const parsePositiveIntegerArg = (argv, name, fallback, maximum) => {
  const rawValue = argv.find((arg) => arg.startsWith(`${name}=`))?.split('=')[1];
  const parsedValue = Number.parseInt(rawValue ?? '', 10);
  return normalizePositiveInteger(parsedValue, fallback, maximum);
};

const parseArgs = (argv) => ({
  batchSize: parsePositiveIntegerArg(argv, '--batch-size', DEFAULT_BATCH_SIZE, MAX_BATCH_SIZE),
  sampleLimit: parsePositiveIntegerArg(
    argv,
    '--sample-limit',
    DEFAULT_SAMPLE_LIMIT,
    MAX_SAMPLE_LIMIT,
  ),
  failOnFindings: argv.includes('--fail-on-findings'),
});

const getAuditExitCode = ({ failOnFindings, affectedAgents }) =>
  failOnFindings && affectedAgents > 0 ? 2 : 0;

const getOversizedDescriptionFields = (agent, limit = AGENT_DESCRIPTION_MAX_LENGTH) => {
  const fields = {};
  for (const field of DESCRIPTION_FIELDS) {
    const value = agent[field];
    if (typeof value === 'string' && value.length > limit) {
      fields[field] = value.length;
    }
  }
  return fields;
};

const getDisplayName = (agent) => {
  const name = agent.name_en ?? agent.name ?? agent.name_fr;
  if (typeof name !== 'string' || name.trim() === '') {
    return '(unnamed)';
  }
  return name.replace(/\s+/g, ' ').trim().slice(0, 120);
};

async function auditAgentDescriptionLimits({
  batchSize = DEFAULT_BATCH_SIZE,
  sampleLimit = DEFAULT_SAMPLE_LIMIT,
} = {}) {
  await connect();
  const resolvedBatchSize = normalizePositiveInteger(batchSize, DEFAULT_BATCH_SIZE, MAX_BATCH_SIZE);
  const resolvedSampleLimit = normalizePositiveInteger(
    sampleLimit,
    DEFAULT_SAMPLE_LIMIT,
    MAX_SAMPLE_LIMIT,
  );

  logger.info('Starting read-only agent description limit audit', {
    batchSize: resolvedBatchSize,
    limit: AGENT_DESCRIPTION_MAX_LENGTH,
    sampleLimit: resolvedSampleLimit,
  });

  return runAsSystem(async () => {
    const results = {
      limit: AGENT_DESCRIPTION_MAX_LENGTH,
      scannedAgents: 0,
      affectedAgents: 0,
      affectedFields: Object.fromEntries(DESCRIPTION_FIELDS.map((field) => [field, 0])),
      maximumLengths: Object.fromEntries(DESCRIPTION_FIELDS.map((field) => [field, 0])),
      samples: [],
      sampleLimit: resolvedSampleLimit,
    };

    const cursor = Agent.find(
      {},
      {
        _id: 1,
        id: 1,
        name: 1,
        name_en: 1,
        name_fr: 1,
        description: 1,
        description_en: 1,
        description_fr: 1,
      },
    )
      .lean()
      .cursor({ batchSize: resolvedBatchSize });

    for await (const agent of cursor) {
      results.scannedAgents += 1;
      const oversizedFields = getOversizedDescriptionFields(agent);
      const entries = Object.entries(oversizedFields);
      if (entries.length === 0) {
        continue;
      }

      results.affectedAgents += 1;
      for (const [field, length] of entries) {
        results.affectedFields[field] += 1;
        results.maximumLengths[field] = Math.max(results.maximumLengths[field], length);
      }

      if (results.samples.length < resolvedSampleLimit) {
        results.samples.push({
          agentId: agent.id ?? String(agent._id),
          name: getDisplayName(agent),
          fields: oversizedFields,
        });
      }
    }

    logger.info('Completed read-only agent description limit audit', {
      scannedAgents: results.scannedAgents,
      affectedAgents: results.affectedAgents,
      affectedFields: results.affectedFields,
      limit: results.limit,
    });

    return {
      ...results,
      samplesTruncated: results.affectedAgents > results.samples.length,
    };
  });
}

const printResults = (result) => {
  console.log('\n=== AGENT DESCRIPTION LIMIT AUDIT ===');
  console.log('Mode: read-only');
  console.log(`Maximum allowed length: ${result.limit}`);
  console.log(`Agents scanned: ${result.scannedAgents}`);
  console.log(`Agents requiring remediation: ${result.affectedAgents}`);
  console.log(`Affected fields: ${JSON.stringify(result.affectedFields)}`);
  console.log(`Maximum observed lengths: ${JSON.stringify(result.maximumLengths)}`);

  if (result.samples.length > 0) {
    console.log('\nAffected agent sample (description text is never printed):');
    result.samples.forEach((sample, index) => {
      console.log(
        `  ${index + 1}. "${sample.name}" (${sample.agentId}) — ${JSON.stringify(sample.fields)}`,
      );
    });
  }

  if (result.samplesTruncated) {
    console.log(`  Sample capped at ${result.sampleLimit} agents.`);
  }
  console.log('\nNo records were modified.');
};

if (require.main === module) {
  const options = parseArgs(process.argv.slice(2));
  auditAgentDescriptionLimits(options)
    .then(async (result) => {
      printResults(result);
      await mongoose.disconnect();
      process.exitCode = getAuditExitCode({
        failOnFindings: options.failOnFindings,
        affectedAgents: result.affectedAgents,
      });
    })
    .catch(async (error) => {
      console.error('Agent description limit audit failed:', error);
      await mongoose.disconnect();
      process.exitCode = 1;
    });
}

module.exports = {
  DESCRIPTION_FIELDS,
  auditAgentDescriptionLimits,
  getAuditExitCode,
  getOversizedDescriptionFields,
  parseArgs,
  printResults,
};
