const { nanoid } = require('nanoid');
const { checkAccess } = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const {
  Tools,
  Permissions,
  PermissionBits,
  FileSources,
  EModelEndpoint,
  PermissionTypes,
  ResourceType,
} = require('librechat-data-provider');
const { checkPermission } = require('~/server/services/PermissionService');
const { getRoleByName } = require('~/models/Role');
const { getAgents, getFiles } = require('~/models');

/**
 * Process file search results from tool calls
 * @param {Object} options
 * @param {IUser} options.user - The user object
 * @param {AppConfig} options.appConfig - The app configuration object
 * @param {GraphRunnableConfig['configurable']} options.metadata - The metadata
 * @param {{ [Tools.file_search]: { sources: Object[]; fileCitations: boolean } }} options.toolArtifact - The tool artifact containing structured data
 * @param {string} options.toolCallId - The tool call ID
 * @returns {Promise<Object|null>} The file search attachment or null
 */
async function processFileCitations({ user, appConfig, toolArtifact, toolCallId, metadata }) {
  try {
    if (!toolArtifact?.[Tools.file_search]?.sources) {
      return null;
    }

    if (user) {
      try {
        const hasFileCitationsAccess =
          toolArtifact?.[Tools.file_search]?.fileCitations ??
          (await checkAccess({
            user,
            permissionType: PermissionTypes.FILE_CITATIONS,
            permissions: [Permissions.USE],
            getRoleByName,
          }));

        if (!hasFileCitationsAccess) {
          logger.debug(
            `[processFileCitations] User ${user.id} does not have FILE_CITATIONS permission`,
          );
          return null;
        }
      } catch (error) {
        logger.error(
          `[processFileCitations] Permission check failed for FILE_CITATIONS: ${error.message}`,
        );
        logger.debug(`[processFileCitations] Proceeding with citations due to permission error`);
      }
    }

    const maxCitations = appConfig.endpoints?.[EModelEndpoint.agents]?.maxCitations ?? 30;
    const maxCitationsPerFile =
      appConfig.endpoints?.[EModelEndpoint.agents]?.maxCitationsPerFile ?? 5;
    const minRelevanceScore =
      appConfig.endpoints?.[EModelEndpoint.agents]?.minRelevanceScore ?? 0.45;

    const sources = toolArtifact[Tools.file_search].sources || [];
    const filteredSources = sources.filter((source) => source.relevance >= minRelevanceScore);
    if (filteredSources.length === 0) {
      logger.debug(
        `[processFileCitations] No sources above relevance threshold of ${minRelevanceScore}`,
      );
      return null;
    }

    const selectedSources = applyCitationLimits(filteredSources, maxCitations, maxCitationsPerFile);
    const enhancedSources = await enhanceSourcesWithMetadata(selectedSources, appConfig, user);

    if (enhancedSources.length > 0) {
      const fileSearchAttachment = {
        type: Tools.file_search,
        [Tools.file_search]: { sources: enhancedSources },
        toolCallId: toolCallId,
        messageId: metadata.run_id,
        conversationId: metadata.thread_id,
        name: `${Tools.file_search}_file_search_results_${nanoid()}`,
      };

      return fileSearchAttachment;
    }

    return null;
  } catch (error) {
    logger.error('[processFileCitations] Error processing file citations:', error);
    return null;
  }
}

/**
 * Apply citation limits to sources
 * @param {Array} sources - All sources
 * @param {number} maxCitations - Maximum total citations
 * @param {number} maxCitationsPerFile - Maximum citations per file
 * @returns {Array} Selected sources
 */
function applyCitationLimits(sources, maxCitations, maxCitationsPerFile) {
  const byFile = {};
  sources.forEach((source) => {
    if (!byFile[source.fileId]) {
      byFile[source.fileId] = [];
    }
    byFile[source.fileId].push(source);
  });

  const representatives = [];
  for (const fileId in byFile) {
    const fileSources = byFile[fileId].sort((a, b) => b.relevance - a.relevance);
    const selectedFromFile = fileSources.slice(0, maxCitationsPerFile);
    representatives.push(...selectedFromFile);
  }

  return representatives.sort((a, b) => b.relevance - a.relevance).slice(0, maxCitations);
}

/**
 * Enhance sources with file metadata from database
 * @param {Array} sources - Selected sources
 * @param {AppConfig} appConfig - Custom configuration
 * @param {IUser} user - Authenticated user
 * @returns {Promise<Array>} Enhanced sources
 */
async function enhanceSourcesWithMetadata(sources, appConfig, user) {
  const fileIds = [...new Set(sources.map((source) => source.fileId))];

  let fileMetadataMap = {};
  try {
    const userId = user?.id ?? user?._id?.toString();
    const tenantFilter = user?.tenantId ? { tenantId: user.tenantId } : {};
    const files = userId
      ? ((await getFiles({ file_id: { $in: fileIds }, ...tenantFilter })) ?? [])
      : [];

    const sharedFiles = files.filter((file) => file.user?.toString() !== userId);
    const accessibleSharedFileIds = await getAccessibleSharedFileIds(sharedFiles, user);
    fileMetadataMap = files.reduce((map, file) => {
      if (file.user?.toString() === userId || accessibleSharedFileIds.has(file.file_id)) {
        map[file.file_id] = file;
      }
      return map;
    }, {});
  } catch (error) {
    logger.error('[enhanceSourcesWithMetadata] Error looking up file metadata:', error);
  }

  return sources.map((source) => {
    const fileRecord = fileMetadataMap[source.fileId] || {};
    const configuredStorageType = fileRecord.source || appConfig?.fileStrategy || FileSources.local;
    const canonicalUrl =
      source.citationUrl || source.metadata?.canonicalUrl || fileRecord.metadata?.canonicalUrl;
    const citationTitle =
      source.citationTitle || source.metadata?.citationTitle || fileRecord.metadata?.citationTitle;
    const sourceLanguage =
      source.language || source.metadata?.language || fileRecord.metadata?.language;
    const metadata = {
      ...source.metadata,
      storageType: configuredStorageType,
    };

    if (canonicalUrl) {
      metadata.canonicalUrl = canonicalUrl;
    }
    if (citationTitle) {
      metadata.citationTitle = citationTitle;
    }
    if (sourceLanguage) {
      metadata.language = sourceLanguage;
    }

    const displayFileName =
      citationTitle ||
      fileRecord.metadata?.citationTitle ||
      fileRecord.filename ||
      source.fileName ||
      'Unknown File';

    const enhanced = {
      ...source,
      fileName: displayFileName,
      metadata,
    };

    if (canonicalUrl) {
      enhanced.citationUrl = canonicalUrl;
    }
    if (citationTitle) {
      enhanced.citationTitle = citationTitle;
    }
    if (sourceLanguage) {
      enhanced.language = sourceLanguage;
    }

    return enhanced;
  });
}

/**
 * Return shared file IDs that the user can view through an owning agent.
 * @param {MongoFile[]} files - Non-owned files in the authenticated user's tenant
 * @param {IUser} user - Authenticated user
 * @returns {Promise<Set<string>>} Authorized shared file IDs
 */
async function getAccessibleSharedFileIds(files, user) {
  if (files.length === 0) {
    return new Set();
  }

  const fileIds = files.map((file) => file.file_id);
  const ownerIds = [...new Set(files.map((file) => file.user?.toString()).filter(Boolean))];
  const agents = await getAgents({
    author: { $in: ownerIds },
    $or: [
      { 'tool_resources.execute_code.file_ids': { $in: fileIds } },
      { 'tool_resources.file_search.file_ids': { $in: fileIds } },
      { 'tool_resources.image_edit.file_ids': { $in: fileIds } },
      { 'tool_resources.context.file_ids': { $in: fileIds } },
      { 'tool_resources.ocr.file_ids': { $in: fileIds } },
    ],
  });
  const permissionResults = await Promise.all(
    agents.map(async (agent) => ({
      agent,
      canView: await checkPermission({
        userId: user.id ?? user._id,
        role: user.role,
        resourceType: ResourceType.AGENT,
        resourceId: agent._id,
        requiredPermission: PermissionBits.VIEW,
      }),
    })),
  );
  const fileOwnerById = new Map(files.map((file) => [file.file_id, file.user?.toString()]));
  const accessibleFileIds = new Set();

  for (const { agent, canView } of permissionResults) {
    if (!canView) {
      continue;
    }

    const agentAuthorId = agent.author?.toString();
    for (const resource of Object.values(agent.tool_resources ?? {})) {
      for (const fileId of resource?.file_ids ?? []) {
        if (fileOwnerById.get(fileId) === agentAuthorId) {
          accessibleFileIds.add(fileId);
        }
      }
    }
  }

  return accessibleFileIds;
}

module.exports = {
  applyCitationLimits,
  processFileCitations,
  enhanceSourcesWithMetadata,
};
