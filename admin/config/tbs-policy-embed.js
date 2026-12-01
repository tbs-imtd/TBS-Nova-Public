#!/usr/bin/env node

const { runCorpusEmbedOrExit } = require('./corpus/embed');

runCorpusEmbedOrExit('policy', process.argv);
