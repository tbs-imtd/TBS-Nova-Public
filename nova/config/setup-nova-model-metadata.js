const path = require('path');
const mongoose = require('mongoose');
require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });
const { silentExit } = require('./helpers');
const connect = require('./connect');
const { NOVA_MODEL_METADATA, getMissingDisplayNames } = require('./nova-model-metadata-config');
const ModelMetadata = require('~/models/ModelMetadata');

async function provisionModelMetadata({
  dryRun = false,
  overwriteDisplayNames = false,
  overwriteDescriptions = false,
} = {}) {
  const results = [];

  for (const desired of NOVA_MODEL_METADATA) {
    const existing = await ModelMetadata.findOne({ modelKey: desired.modelKey }).lean();
    const update = overwriteDisplayNames
      ? { displayNameEn: desired.displayNameEn, displayNameFr: desired.displayNameFr }
      : getMissingDisplayNames(existing, desired);
    if (overwriteDescriptions) {
      update.descriptionEn = desired.descriptionEn;
      update.descriptionFr = desired.descriptionFr;
    }
    const fields = Object.keys(update);

    if (fields.length === 0) {
      results.push({ modelKey: desired.modelKey, action: 'unchanged' });
      continue;
    }

    const action = existing ? 'updated' : 'created';
    if (!dryRun) {
      await ModelMetadata.updateOne(
        { modelKey: desired.modelKey },
        { $set: update, $setOnInsert: { modelKey: desired.modelKey } },
        { upsert: true },
      );
    }
    results.push({ modelKey: desired.modelKey, action: dryRun ? `would-${action}` : action });
  }

  return results;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  await connect();
  const overwriteDisplayNames = process.argv.includes('--overwrite-display-names');
  const overwriteDescriptions = process.argv.includes('--overwrite-descriptions');
  const results = await provisionModelMetadata({
    dryRun,
    overwriteDisplayNames,
    overwriteDescriptions,
  });

  for (const result of results) {
    console.log(`${result.modelKey}: ${result.action}`);
  }

  await mongoose.disconnect();
  silentExit(0);
}

if (require.main === module) {
  main().catch(async (error) => {
    console.error(error);
    await mongoose.disconnect();
    silentExit(1);
  });
}

module.exports = { provisionModelMetadata };
