const { FileSources } = require('librechat-data-provider');
const { getStrategyFunctions } = require('./strategies');

const isMissingStorageError = (err) => {
  const status = err?.status ?? err?.statusCode ?? err?.response?.status;
  if (status != null) {
    return status === 404 || status === '404';
  }
  const code = err?.code;
  if (code != null) {
    return [404, '404', 'ENOENT', 'NoSuchKey', 'NotFound', 'ResourceNotFound'].includes(code);
  }

  return /(?:file|object|blob|key|resource) (?:not found|does not exist)|no such (?:file|key)/i.test(
    String(err?.message ?? ''),
  );
};

const getDeleteMethod = ({ source, deletionMethods }) => {
  if (deletionMethods[source]) {
    return deletionMethods[source];
  }

  const { deleteFile } = getStrategyFunctions(source);
  if (!deleteFile) {
    throw new Error(`Delete function not implemented for ${source}`);
  }

  deletionMethods[source] = deleteFile;
  return deleteFile;
};

const createDeleteFileWithSecondaryStorage = ({ source, deleteFile, deletionMethods }) => {
  return async (req, file, openai) => {
    const operations = [];
    const hasSecondaryVectors = file.embedded === true && source !== FileSources.vectordb;
    // Storage adapters historically attempted RAG deletion themselves and swallowed failures.
    // Keep vector deletion here so each independent asset is attempted and failures survive.
    const primaryFile = hasSecondaryVectors ? { ...file, embedded: false } : file;
    operations.push(() => deleteFile(req, primaryFile, openai));
    if (hasSecondaryVectors) {
      operations.push(() =>
        getDeleteMethod({ source: FileSources.vectordb, deletionMethods })(req, file),
      );
    }
    if (file.metadata?.codeEnvRef && source !== FileSources.execute_code) {
      operations.push(() =>
        getDeleteMethod({ source: FileSources.execute_code, deletionMethods })(req, file),
      );
    }
    if (file.renderedPreview?.filepath) {
      operations.push(() =>
        getDeleteMethod({ source: file.renderedPreview.source, deletionMethods })(
          { ...req, user: { ...req.user, id: String(file.user) } },
          {
            ...file.renderedPreview,
            user: file.user,
            tenantId: file.tenantId,
            filename: 'presentation-preview.pdf',
            file_id: 'presentation-preview',
          },
        ),
      );
    }

    const results = await Promise.allSettled(
      operations.map(async (operation) => {
        try {
          await operation();
        } catch (error) {
          if (!isMissingStorageError(error)) {
            throw error;
          }
        }
      }),
    );
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) {
      throw failure.reason;
    }
  };
};

module.exports = { isMissingStorageError, getDeleteMethod, createDeleteFileWithSecondaryStorage };
