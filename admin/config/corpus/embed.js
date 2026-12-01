const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const moduleAlias = require('module-alias');

require('module-alias/register');
moduleAlias.addAlias('~', path.resolve(__dirname, '..', '..', 'api'));

const connect = require('../connect');
const { silentExit } = require('../helpers');
const { createModels } = require('@librechat/data-schemas');
const { FileContext, FileSources, Tools } = require('librechat-data-provider');
const { getAgent, updateAgent } = require('~/models/Agent');
const { createFile, deleteFile, findFileById, getFiles } = require('~/models/File');
const { uploadVectors, deleteVectors } = require('~/server/services/Files/VectorDB/crud');

const { getCorpusProfile } = require('./profiles');

const { User } = createModels(mongoose);

function parseArgs(argv, profile) {
  const args = argv.slice(2);
  const profileConcurrencyEnv =
    profile.key === 'policy'
      ? process.env.TBS_POLICY_EMBED_CONCURRENCY
      : profile.key === 'cba'
        ? process.env.TBS_CBA_EMBED_CONCURRENCY
        : undefined;
  const parsedDefaultConcurrency = Number(
    profileConcurrencyEnv || process.env.CORPUS_EMBED_CONCURRENCY || 1,
  );

  const options = {
    manifestPath: path.join(profile.outputDir, 'manifest.json'),
    agentId: profile.defaultAgentId,
    prune: true,
    authorEmail: undefined,
    concurrency:
      Number.isFinite(parsedDefaultConcurrency) && parsedDefaultConcurrency > 0
        ? Math.floor(parsedDefaultConcurrency)
        : 1,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--manifest' && args[i + 1]) {
      options.manifestPath = path.resolve(args[++i]);
      continue;
    }
    if (arg.startsWith('--manifest=')) {
      options.manifestPath = path.resolve(arg.split('=')[1]);
      continue;
    }

    if (arg === '--agent-id' && args[i + 1]) {
      options.agentId = args[++i];
      continue;
    }
    if (arg.startsWith('--agent-id=')) {
      options.agentId = arg.split('=')[1];
      continue;
    }

    if (arg === '--author-email' && args[i + 1]) {
      options.authorEmail = args[++i];
      continue;
    }
    if (arg.startsWith('--author-email=')) {
      options.authorEmail = arg.split('=')[1];
      continue;
    }

    if (arg === '--no-prune') {
      options.prune = false;
      continue;
    }

    if (arg === '--concurrency' && args[i + 1]) {
      options.concurrency = Number(args[++i]);
      continue;
    }
    if (arg.startsWith('--concurrency=')) {
      options.concurrency = Number(arg.split('=')[1]);
      continue;
    }
  }

  if (!Number.isInteger(options.concurrency) || options.concurrency <= 0) {
    throw new Error('--concurrency must be a positive integer');
  }

  return options;
}

function sha1(input) {
  return crypto.createHash('sha1').update(input).digest('hex');
}

function escapeRegex(input) {
  return String(input).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ensureReadableFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  if (!fs.statSync(filePath).isFile()) {
    throw new Error(`Not a file: ${filePath}`);
  }
}

function loadManifest(manifestPath) {
  ensureReadableFile(manifestPath);
  const raw = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(raw);

  if (!Array.isArray(manifest?.chunks) || manifest.chunks.length === 0) {
    throw new Error(`Manifest has no chunks: ${manifestPath}`);
  }

  return manifest;
}

function buildFileId(chunk, profile) {
  return `${profile.fileIdPrefix}${chunk.chunkId}`;
}

function createUploadRequestUser(user) {
  return {
    id: user._id.toString(),
  };
}

async function findAuthorUser(authorEmail) {
  if (authorEmail) {
    const byEmail = await User.findOne({ email: authorEmail });
    if (byEmail) {
      return byEmail;
    }
  }

  const admin = await User.findOne({ role: 'ADMIN' });
  if (admin) {
    return admin;
  }

  const anyUser = await User.findOne({});
  if (anyUser) {
    return anyUser;
  }

  throw new Error('No users found. Create at least one user before embedding corpus files.');
}

async function ensureTargetAgent(agentId, profile) {
  const agent = await getAgent({ id: agentId });
  if (!agent) {
    throw new Error(
      `${profile.displayName} agent not found: ${agentId}. ${profile.missingAgentHint || ''}`.trim(),
    );
  }
  return agent;
}

function collectCorpusMetadata(chunk, profile) {
  return {
    [profile.metadataTagField]: profile.corpusTag,
    pageId: chunk.pageId,
    chunkId: chunk.chunkId,
    chunkIndex: chunk.chunkIndex,
    chunkCount: chunk.totalChunks,
    canonicalUrl: chunk.url,
    citationTitle: chunk.title,
    language: chunk.language,
    contentHash: chunk.checksum,
  };
}

function buildStorageMetadata(metadata, profile) {
  return {
    [profile.storageMetadataTagField]: profile.corpusTag,
    canonical_url: metadata.canonicalUrl,
    citation_title: metadata.citationTitle,
    language: metadata.language,
    page_id: metadata.pageId,
    chunk_id: metadata.chunkId,
    chunk_index: metadata.chunkIndex,
    chunk_count: metadata.chunkCount,
    content_hash: metadata.contentHash,
  };
}

function shouldSkipEmbed(existingFile, metadata) {
  if (!existingFile) {
    return false;
  }

  if (existingFile.embedded !== true) {
    return false;
  }

  const existingHash = existingFile.metadata?.contentHash;
  return existingHash && existingHash === metadata.contentHash;
}

async function removeVectorIfNeeded(reqLike, fileRecord, profile) {
  if (!fileRecord) {
    return;
  }

  try {
    await deleteVectors(reqLike, fileRecord);
  } catch (error) {
    console.warn(
      `[${profile.logPrefix}-embed] Failed to delete vectors for ${fileRecord.file_id}: ${error.message}`,
    );
  }
}

function resolveChunkPath(manifestDir, chunk) {
  const relativePath = chunk.relativePath || path.join('corpus', `${chunk.chunkId}.txt`);
  let absolutePath = path.resolve(manifestDir, relativePath);

  if (!fs.existsSync(absolutePath) && relativePath.endsWith('.md')) {
    absolutePath = absolutePath.slice(0, -3) + '.txt';
  } else if (!fs.existsSync(absolutePath) && relativePath.endsWith('.txt')) {
    absolutePath = absolutePath.slice(0, -4) + '.md';
  }

  return absolutePath;
}

async function embedChunk({ chunk, manifestDir, agentId, reqLike, ownerId, profile }) {
  const absolutePath = resolveChunkPath(manifestDir, chunk);
  ensureReadableFile(absolutePath);

  const file_id = buildFileId(chunk, profile);
  const metadata = collectCorpusMetadata(chunk, profile);

  const existingFile = await findFileById(file_id);
  if (shouldSkipEmbed(existingFile, metadata)) {
    return { file_id, action: 'skipped' };
  }

  if (existingFile) {
    await removeVectorIfNeeded(reqLike, existingFile, profile);
  }

  const stat = fs.statSync(absolutePath);
  const fileExt = path.extname(absolutePath).toLowerCase();
  const mimeType = fileExt === '.txt' ? 'text/plain' : 'text/markdown';
  const uploadFile = {
    path: absolutePath,
    originalname: path.basename(absolutePath),
    mimetype: mimeType,
    size: stat.size,
  };

  const embedUploadPromise = uploadVectors({
    req: reqLike,
    file: uploadFile,
    file_id,
    entity_id: agentId,
    storageMetadata: buildStorageMetadata(metadata, profile),
  });

  if (profile.embedTimeoutMs > 0) {
    await Promise.race([
      embedUploadPromise,
      new Promise((_, reject) => {
        setTimeout(() => {
          reject(
            new Error(
              `Timed out embedding ${chunk.chunkId} after ${Math.round(profile.embedTimeoutMs / 1000)}s`,
            ),
          );
        }, profile.embedTimeoutMs);
      }),
    ]);
  } else {
    await embedUploadPromise;
  }

  await createFile(
    {
      user: ownerId,
      file_id,
      bytes: stat.size,
      filename: uploadFile.originalname,
      filepath: FileSources.vectordb,
      context: FileContext.agents,
      source: FileSources.vectordb,
      type: mimeType,
      embedded: true,
      metadata,
    },
    true,
  );

  return {
    file_id,
    action: existingFile ? 'updated' : 'created',
  };
}

async function pruneRemovedFiles({ reqLike, desiredFileIds, profile }) {
  const fileIdPrefixPattern = `^${escapeRegex(profile.fileIdPrefix)}`;
  const existingCorpusFiles = await getFiles(
    {
      file_id: { $regex: fileIdPrefixPattern },
    },
    null,
    {},
  );

  const desiredSet = new Set(desiredFileIds);
  const filesToDelete = existingCorpusFiles.filter((file) => !desiredSet.has(file.file_id));

  for (const file of filesToDelete) {
    await removeVectorIfNeeded(reqLike, file, profile);
    await deleteFile(file.file_id);
  }

  return filesToDelete.length;
}

async function attachFilesToAgent(agent, fileIds) {
  const uniqueFileIds = [...new Set(fileIds)].sort();
  const existingTools = Array.isArray(agent.tools) ? [...agent.tools] : [];
  if (!existingTools.includes(Tools.file_search)) {
    existingTools.push(Tools.file_search);
  }

  const tool_resources = {
    ...(agent.tool_resources || {}),
    file_search: {
      ...(agent.tool_resources?.file_search || {}),
      file_ids: uniqueFileIds,
    },
  };

  await updateAgent(
    { id: agent.id },
    {
      tools: existingTools,
      tool_resources,
    },
  );

  return uniqueFileIds.length;
}

function buildSummary(profile, options, agentId, results, pruned, attachedCount, desiredFileIds) {
  const summary = {
    generatedAt: new Date().toISOString(),
    profile: profile.key,
    manifestPath: options.manifestPath,
    agentId,
    results,
    pruned,
    attachedCount,
    corpusHash: sha1(desiredFileIds.join('|')),
  };

  if (profile.key === 'policy') {
    summary.policyAgentId = agentId;
  }
  if (profile.key === 'cba') {
    summary.cbaAgentId = agentId;
  }

  return summary;
}

async function embedManifestChunks({
  manifest,
  manifestDir,
  targetAgent,
  reqLike,
  ownerId,
  profile,
  concurrency,
}) {
  const results = {
    created: 0,
    updated: 0,
    skipped: 0,
  };
  const desiredFileIds = new Array(manifest.chunks.length);
  let nextIndex = 0;
  let fatalError = null;

  const worker = async () => {
    while (true) {
      if (fatalError) {
        return;
      }

      const index = nextIndex;
      nextIndex += 1;

      if (index >= manifest.chunks.length) {
        return;
      }

      const chunk = manifest.chunks[index];
      console.log(
        `[${profile.logPrefix}-embed] Embedding chunk ${index + 1}/${manifest.chunks.length}: ${chunk.chunkId}`,
      );

      try {
        const result = await embedChunk({
          chunk,
          manifestDir,
          agentId: targetAgent.id,
          reqLike,
          ownerId,
          profile,
        });

        desiredFileIds[index] = result.file_id;
        results[result.action] = (results[result.action] || 0) + 1;
      } catch (error) {
        fatalError = error;
        throw error;
      }
    }
  };

  const workerCount = Math.min(concurrency, manifest.chunks.length);
  const workers = Array.from({ length: workerCount }, () => worker());

  try {
    await Promise.all(workers);
  } catch (error) {
    throw fatalError || error;
  }

  return {
    desiredFileIds,
    results,
  };
}

async function runCorpusEmbed(profileKey, argv = process.argv) {
  if (!process.env.RAG_API_URL) {
    throw new Error('RAG_API_URL is required to embed corpus files');
  }

  const profile = getCorpusProfile(profileKey);
  const options = parseArgs(argv, profile);
  const manifest = loadManifest(options.manifestPath);
  const manifestDir = path.dirname(options.manifestPath);

  console.log(`[${profile.logPrefix}-embed] Manifest: ${options.manifestPath}`);
  console.log(`[${profile.logPrefix}-embed] Agent: ${options.agentId}`);
  console.log(`[${profile.logPrefix}-embed] Chunks to process: ${manifest.chunks.length}`);
  console.log(`[${profile.logPrefix}-embed] Concurrency: ${options.concurrency}`);

  await connect();

  const authorUser = await findAuthorUser(options.authorEmail);
  const reqLike = {
    user: createUploadRequestUser(authorUser),
  };

  const targetAgent = await ensureTargetAgent(options.agentId, profile);
  const { desiredFileIds, results } = await embedManifestChunks({
    manifest,
    manifestDir,
    targetAgent,
    reqLike,
    ownerId: authorUser._id,
    profile,
    concurrency: options.concurrency,
  });

  let pruned = 0;
  if (options.prune) {
    pruned = await pruneRemovedFiles({
      reqLike,
      desiredFileIds,
      profile,
    });
  }

  const attachedCount = await attachFilesToAgent(targetAgent, desiredFileIds);

  const summaryPath = path.join(manifestDir, 'embed-summary.json');
  const summary = buildSummary(
    profile,
    options,
    targetAgent.id,
    results,
    pruned,
    attachedCount,
    desiredFileIds,
  );
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');

  console.log(`[${profile.logPrefix}-embed] Complete`);
  console.log(
    `[${profile.logPrefix}-embed] created=${results.created} updated=${results.updated} skipped=${results.skipped} pruned=${pruned}`,
  );
  console.log(`[${profile.logPrefix}-embed] Attached file count: ${attachedCount}`);
  console.log(`[${profile.logPrefix}-embed] Summary: ${summaryPath}`);

  return {
    profile,
    summaryPath,
    summary,
  };
}

async function runCorpusEmbedOrExit(profileKey, argv = process.argv) {
  try {
    await runCorpusEmbed(profileKey, argv);
    silentExit(0);
  } catch (error) {
    const profile = getCorpusProfile(profileKey);
    console.error(`[${profile.logPrefix}-embed] Failed:`, error);
    silentExit(1);
  }
}

module.exports = {
  runCorpusEmbed,
  runCorpusEmbedOrExit,
};
