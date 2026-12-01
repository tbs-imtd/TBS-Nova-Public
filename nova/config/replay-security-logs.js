require('dotenv').config();
const mongoose = require('mongoose');
const { createSecurityLogModel, createSecurityLogStore } = require('@librechat/data-schemas');
const { readSecurityLogConfig } = require('@librechat/api');

async function main() {
  const config = readSecurityLogConfig();
  if (!config || !process.argv.includes('--replay-dead-letters')) {
    throw new Error('Enable security logging and pass --replay-dead-letters');
  }
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const result = await createSecurityLogStore(createSecurityLogModel(mongoose)).replay(
      config.destination,
    );
    console.info(
      `Requeued ${result.modifiedCount} security events for the configured destination.`,
    );
  } finally {
    await mongoose.disconnect();
  }
}
main().catch(() => {
  console.error('Security log replay failed. Verify configuration and database access.');
  process.exitCode = 1;
});
