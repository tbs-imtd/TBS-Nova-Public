const axios = require('axios');
const { logger } = require('@librechat/data-schemas');
const { isEnabled, generateShortLivedToken } = require('@librechat/api');
const {
  isKnowledgeBaseRagConfigured,
  queryKnowledgeBaseContext,
} = require('~/server/services/knowledgeBases/rag');
const {
  createRagMeteringRequest,
  recordRagServiceUsage,
} = require('~/server/services/ServiceUsageService');

/* Stated as facts, not orders. This text ends the developer message, which the safety check
 * reads in windows: a window of retrieved excerpts followed by orders ("use the context as your
 * learned knowledge", "follow these guidelines") is what Prompt Shields detects as an injected
 * document, and that stopped benign questions about attached files. */
const defaultFooter = `The context above is reference material retrieved from the files attached to this conversation. When it does not contain the answer, the answer is that the information was not found in those files; when the request is unclear, a clarifying question is appropriate.
`;
const serializeKnowledgeBaseResponse = (value) => {
  if (value == null) {
    return '';
  }
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') {
          return item.trim();
        }
        return JSON.stringify(item);
      })
      .filter(Boolean)
      .join('\n');
  }
  if (typeof value === 'object') {
    const preferredFields = ['context', 'response', 'result', 'answer', 'content'];
    for (const field of preferredFields) {
      if (typeof value[field] === 'string' && value[field].trim()) {
        return value[field].trim();
      }
    }
    return JSON.stringify(value);
  }
  return '';
};

function createContextHandlers(req, userMessageContent, conversationMessages = [], options = {}) {
  const hasRag = Boolean(process.env.RAG_API_URL);
  const hasKnowledgeBaseRag = isKnowledgeBaseRagConfigured();
  if (!hasRag && !hasKnowledgeBaseRag) {
    return;
  }

  const queryPromises = [];
  const processedFiles = [];
  const processedIds = new Set();
  const jwtToken = hasRag ? generateShortLivedToken(req.user.id) : null;
  const useFullContext = isEnabled(process.env.RAG_USE_FULL_CONTEXT);
  const footer = defaultFooter;
  let knowledgeBaseIds = [];
  if (Array.isArray(req.body?.kbAttachments)) {
    knowledgeBaseIds = req.body.kbAttachments;
  } else if (Array.isArray(req.body?.knowledgeBases)) {
    knowledgeBaseIds = req.body.knowledgeBases;
  }
  const dedupedKnowledgeBaseIds = [...new Set(knowledgeBaseIds.filter(Boolean))];

  const query = async (file) => {
    if (!hasRag) {
      return null;
    }

    if (useFullContext) {
      return axios.get(`${process.env.RAG_API_URL}/documents/${file.file_id}/context`, {
        headers: {
          Authorization: `Bearer ${jwtToken}`,
        },
      });
    }

    const meteringRequest = createRagMeteringRequest(req, 'query_single_file');
    try {
      const response = await axios.post(
        `${process.env.RAG_API_URL}/query`,
        {
          file_id: file.file_id,
          query: userMessageContent,
          k: 4,
        },
        {
          headers: {
            Authorization: `Bearer ${jwtToken}`,
            'Content-Type': 'application/json',
            ...meteringRequest.headers,
          },
        },
      );
      await recordRagServiceUsage({ req, response, meteringRequest });
      return response;
    } catch (error) {
      await recordRagServiceUsage({
        req,
        response: error?.response ?? { status: 500, headers: {} },
        meteringRequest,
      });
      throw error;
    }
  };

  const processFile = async (file) => {
    if (!hasRag) {
      return;
    }

    if (file.embedded && !processedIds.has(file.file_id)) {
      try {
        const promise = query(file);
        queryPromises.push(promise);
        processedFiles.push(file);
        processedIds.add(file.file_id);
      } catch (error) {
        logger.error(`Error processing file ${file.filename}:`, error);
      }
    }
  };

  const createKnowledgeBaseContext = async () => {
    if (!hasKnowledgeBaseRag || dedupedKnowledgeBaseIds.length === 0) {
      return '';
    }

    const kbResponse = await queryKnowledgeBaseContext({
      req,
      query: userMessageContent,
      kbIds: dedupedKnowledgeBaseIds,
      messages: conversationMessages,
      modelKey: options.modelKey,
    });

    return serializeKnowledgeBaseResponse(kbResponse);
  };

  const createContext = async () => {
    try {
      const knowledgeBaseContext = await createKnowledgeBaseContext();
      const hasFileContext = queryPromises.length > 0 && processedFiles.length > 0;

      let filePrompt = '';
      if (hasFileContext) {
        const oneFile = processedFiles.length === 1;
        const header = `The user has attached ${oneFile ? 'a' : processedFiles.length} file${
          !oneFile ? 's' : ''
        } to the conversation:`;

        const files = `${
          oneFile
            ? ''
            : `
        <files>`
        }${processedFiles
          .map(
            (file) => `
                <file>
                  <filename>${file.filename}</filename>
                  <type>${file.type}</type>
                </file>`,
          )
          .join('')}${
          oneFile
            ? ''
            : `
          </files>`
        }`;

        const resolvedQueries = await Promise.all(queryPromises);

        const context =
          resolvedQueries.length === 0
            ? '\n\tThe semantic search did not return any results.'
            : resolvedQueries
                .map((queryResult, index) => {
                  const file = processedFiles[index];
                  let contextItems = queryResult.data;

                  const generateContext = (currentContext) =>
                    `
            <file>
              <filename>${file.filename}</filename>
              <context>${currentContext}
              </context>
            </file>`;

                  if (useFullContext) {
                    return generateContext(`\n${contextItems}`);
                  }

                  contextItems = queryResult.data
                    .map((item) => {
                      const pageContent = item[0].page_content;
                      return `
              <contextItem>
                <![CDATA[${pageContent?.trim()}]]>
              </contextItem>`;
                    })
                    .join('');

                  return generateContext(contextItems);
                })
                .join('');

        if (useFullContext) {
          filePrompt = `${header}
            ${context}
            ${footer}`;
        } else {
          filePrompt = `${header}
          ${files}

          A semantic search was executed with the user's message as the query, retrieving the following context inside <context></context> XML tags.

          <context>${context}
          </context>

          ${footer}`;
        }
      }

      if (!knowledgeBaseContext && !filePrompt) {
        return '';
      }

      if (filePrompt) {
        return [knowledgeBaseContext, filePrompt].filter(Boolean).join('\n\n');
      }

      return knowledgeBaseContext;
    } catch (error) {
      logger.error('Error creating context:', error);
      throw error;
    }
  };

  return {
    processFile,
    createContext,
  };
}

module.exports = createContextHandlers;
