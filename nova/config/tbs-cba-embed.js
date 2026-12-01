#!/usr/bin/env node

const { runCorpusEmbedOrExit } = require('./corpus/embed');

runCorpusEmbedOrExit('cba', process.argv);
