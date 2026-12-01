#!/usr/bin/env node

const { runCorpusSync } = require('./corpus/sync');

runCorpusSync('policy', process.argv).catch((error) => {
  console.error('[tbs-policy-sync] Failed:', error);
  process.exit(1);
});
