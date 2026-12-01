const { FileSources, EToolResources } = require('librechat-data-provider');
const {
  countTokens,
  assertAgentContextBudget,
  resolveAgentContextTokenLimit,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const { getAgentEditorFileOwners } = require('./permissions');
const db = require('~/models');

/**
 * Each retry re-reads the agent and re-measures its files, so a request whose resource lists
 * keep changing underneath it must end rather than loop without bound.
 */
const MAX_ATTACH_ATTEMPTS = 5;

async function loadAgentContextFiles(req, agent, fileIds) {
  if (!fileIds.length) {
    return [];
  }
  const owners = await getAgentEditorFileOwners(agent, req.user);
  // An administrator can upload without an editor grant. Their own attached files
  // are still accessible through personal ownership.
  const scope = { source: FileSources.text, user: { $in: owners.length ? owners : [req.user.id] } };
  const files = await db.getFiles({ ...scope, file_id: { $in: fileIds } }, null, {
    file_id: 1,
    source: 1,
    textTokens: 1,
  });
  const measured = [];
  const unmeasuredIds = [];
  for (const file of files) {
    if (typeof file.textTokens === 'number') {
      measured.push(file);
    } else {
      unmeasuredIds.push(file.file_id);
    }
  }
  // Only files stored before counts were recorded need their text loaded. Their count is
  // saved once measured so later uploads and the builder meter can rely on the stored value.
  if (!unmeasuredIds.length) {
    return measured;
  }
  const legacy = await db.getFiles({ ...scope, file_id: { $in: unmeasuredIds } }, null, {
    file_id: 1,
    source: 1,
    text: 1,
  });
  const counted = await Promise.all(
    legacy.map(async (file) => {
      const textTokens = await countTokens(file.text ?? '');
      try {
        await db.updateFile({ file_id: file.file_id, textTokens }, scope);
      } catch (error) {
        logger.warn(`[contextBudget] Could not store the token count for ${file.file_id}`, error);
      }
      return { file_id: file.file_id, source: file.source, textTokens };
    }),
  );
  return measured.concat(counted);
}

// Pin the resource lists used to measure capacity. If another upload changes either list
// during storage, recheck the whole upload before attempting the atomic append again.
async function prepareContextUpload(req, agentId, files) {
  const counts = await Promise.all(files.map((file) => countTokens(file.text)));
  const fileIds = files.map((file) => file.file_id);
  const textTokens = counts.reduce((total, count) => total + count, 0);
  const tokenLimit = resolveAgentContextTokenLimit({ req });
  const contextPath = `tool_resources.${EToolResources.context}.file_ids`;
  const ocrPath = `tool_resources.${EToolResources.ocr}.file_ids`;

  async function checkCapacity() {
    const agent = await db.getAgent({ id: agentId });
    if (!agent) {
      throw new Error('Agent not found for adding resource file');
    }
    const context = agent.tool_resources?.[EToolResources.context]?.file_ids;
    const ocr = agent.tool_resources?.[EToolResources.ocr]?.file_ids;
    if (tokenLimit != null) {
      const existingIds = [...new Set([...(context ?? []), ...(ocr ?? [])])];
      await assertAgentContextBudget({
        textTokens,
        existingFiles: await loadAgentContextFiles(req, agent, existingIds),
        tokenLimit,
        tokenCountFn: countTokens,
      });
    }
    return {
      id: agentId,
      [contextPath]: context === undefined ? { $exists: false } : context,
      [ocrPath]: ocr === undefined ? { $exists: false } : ocr,
    };
  }

  const snapshot = await checkCapacity();
  async function attach() {
    let expected = snapshot;
    const update = {
      $addToSet: { tools: EToolResources.context, [contextPath]: { $each: fileIds } },
    };
    for (let attempt = 1; attempt <= MAX_ATTACH_ATTEMPTS; attempt++) {
      const attached = await db.updateAgent(
        expected,
        { ...update },
        { updatingUserId: req.user.id, forceVersion: true },
      );
      if (attached) {
        return;
      }
      expected = await checkCapacity();
    }
    throw new Error(
      `Agent ${agentId} File Context changed ${MAX_ATTACH_ATTEMPTS} times during upload; try again.`,
    );
  }
  return { counts, attach };
}

module.exports = { prepareContextUpload };
