#!/usr/bin/env node

const { runCorpusSync } = require('./corpus/sync');

runCorpusSync('cba', process.argv).catch((error) => {
  console.error('[tbs-cba-sync] Failed:', error);
  process.exit(1);
});
