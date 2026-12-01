import {
  MAX_MODEL_POLICY_HISTORY_ENTRIES,
  MODEL_POLICY_SCHEMA_VERSION,
  modelPolicySchema,
} from 'librechat-data-provider';
import type {
  ModelPolicy,
  ModelPolicyAuthor,
  ModelPolicyDraft,
  ModelPolicyDiscardDraftRequest,
  ModelPolicyDiscardDraftResponse,
  ModelPolicyDraftSaveRequest,
  ModelPolicyDraftResponse,
  ModelPolicyHistoryEntry,
  ModelPolicyHistoryResponse,
  ModelPolicyPublished,
  ModelPolicyPublishRequest,
  ModelPolicyPublishResponse,
  ModelPolicyRollbackRequest,
  ModelPolicyRollbackResponse,
  ModelPolicyStateResponse,
  ModelPolicyValidationResult,
} from 'librechat-data-provider';
import type { AppConfig, IModelPolicy } from '@librechat/data-schemas';
import type { Model, Mongoose } from 'mongoose';
import { validateModelPolicyDraft } from './resolve';
import { buildDeploymentModelCatalogue } from './catalogue';

const GLOBAL_SCOPE = Object.freeze({ kind: 'global' as const, key: 'global' as const });

interface ModelPolicyLifecycleErrorDetails {
  validation?: ModelPolicyValidationResult;
}

export class ModelPolicyLifecycleError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: ModelPolicyLifecycleErrorDetails,
  ) {
    super(code);
    this.name = 'ModelPolicyLifecycleError';
  }
}

interface ModelPolicyLifecycleDependencies {
  mongoose: Mongoose;
  ModelPolicy: Model<IModelPolicy>;
  now?: () => Date;
}

const serializeModelPolicy = (document: IModelPolicy): ModelPolicy => {
  const policy = document.toObject();
  const common = {
    schemaVersion: MODEL_POLICY_SCHEMA_VERSION,
    scope: GLOBAL_SCOPE,
    version: policy.version,
    catalogueVersion: policy.catalogueVersion,
    changeSummary: policy.changeSummary,
    assignments: policy.assignments,
    billing: policy.billing,
    createdBy: policy.createdBy,
    createdAt: policy.createdAt.toISOString(),
    updatedBy: policy.updatedBy,
    updatedAt: policy.updatedAt.toISOString(),
  };

  if (policy.status === 'draft') {
    return modelPolicySchema.parse({ ...common, status: policy.status });
  }

  const published = {
    ...common,
    status: policy.status,
    publishedBy: policy.publishedBy,
    publishedAt: policy.publishedAt?.toISOString(),
  };
  if (policy.status === 'published') {
    return modelPolicySchema.parse(published);
  }

  return modelPolicySchema.parse({
    ...published,
    supersededAt: policy.supersededAt?.toISOString(),
    supersededByVersion: policy.supersededByVersion,
  });
};

const serializeDraftPolicy = (document: IModelPolicy): ModelPolicyDraft => {
  const policy = serializeModelPolicy(document);
  if (policy.status !== 'draft') {
    throw new Error('Expected a draft model policy');
  }
  return policy;
};

const serializePublishedPolicy = (document: IModelPolicy): ModelPolicyPublished => {
  const policy = serializeModelPolicy(document);
  if (policy.status !== 'published') {
    throw new Error('Expected a published model policy');
  }
  return policy;
};

const serializeHistoryPolicy = (document: IModelPolicy): ModelPolicyHistoryEntry => {
  const policy = serializeModelPolicy(document);
  if (policy.status === 'draft') {
    throw new Error('Draft model policies are not history entries');
  }
  return policy;
};

const isDuplicateKeyError = (error: Error & { code?: number }) => error.code === 11000;
const isOptimisticConcurrencyError = (error: Error) => error.name === 'VersionError';

const isTransactionUnavailableError = (error: Error & { code?: number }) =>
  error.code === 20 ||
  error.code === 251 ||
  /transaction numbers are only allowed|does not support transactions/i.test(error.message);

const getValidation = (
  appConfig: AppConfig,
  draft: Pick<ModelPolicyDraftSaveRequest, 'catalogueVersion' | 'assignments' | 'billing'>,
) => {
  const { catalogue } = buildDeploymentModelCatalogue(appConfig);
  return validateModelPolicyDraft(catalogue, draft);
};

const publishInitialDraftWithoutTransaction = async (
  ModelPolicy: Model<IModelPolicy>,
  payload: ModelPolicyPublishRequest,
  appConfig: AppConfig,
  author: ModelPolicyAuthor,
  publishedAt: Date,
): Promise<ModelPolicyPublishResponse> => {
  const activePolicy = await ModelPolicy.exists({ ...GLOBAL_SCOPE_QUERY, status: 'published' });
  if (activePolicy) {
    throw new ModelPolicyLifecycleError(503, 'MODEL_POLICY_ATOMIC_WRITE_UNAVAILABLE');
  }

  const draft = await ModelPolicy.findOne({
    ...GLOBAL_SCOPE_QUERY,
    status: 'draft',
    version: payload.expectedVersion,
    updatedAt: new Date(payload.expectedUpdatedAt),
  });
  if (!draft) {
    throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
  }

  const validation = getValidation(appConfig, draft);
  if (!validation.valid) {
    throw new ModelPolicyLifecycleError(422, 'MODEL_POLICY_DRAFT_INVALID', { validation });
  }

  try {
    const published = await ModelPolicy.findOneAndUpdate(
      {
        ...GLOBAL_SCOPE_QUERY,
        status: 'draft',
        version: payload.expectedVersion,
        updatedAt: new Date(payload.expectedUpdatedAt),
      },
      {
        $set: {
          status: 'published',
          publishedBy: author,
          publishedAt,
          updatedBy: author,
          updatedAt: publishedAt,
        },
      },
      { new: true, runValidators: true },
    );
    if (!published) {
      throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
    }
    return { policy: serializePublishedPolicy(published) };
  } catch (error) {
    if (isDuplicateKeyError(error as Error & { code?: number })) {
      throw new ModelPolicyLifecycleError(503, 'MODEL_POLICY_ATOMIC_WRITE_UNAVAILABLE');
    }
    throw error;
  }
};

export const createModelPolicyLifecycleService = ({
  mongoose,
  ModelPolicy,
  now = () => new Date(),
}: ModelPolicyLifecycleDependencies) => {
  const getState = async (): Promise<ModelPolicyStateResponse> => {
    const [draft, published] = await Promise.all([
      ModelPolicy.findOne({ ...GLOBAL_SCOPE_QUERY, status: 'draft' }),
      ModelPolicy.findOne({ ...GLOBAL_SCOPE_QUERY, status: 'published' }),
    ]);

    return {
      draft: draft ? serializeDraftPolicy(draft) : null,
      published: published ? serializePublishedPolicy(published) : null,
    };
  };

  const saveDraft = async (
    payload: ModelPolicyDraftSaveRequest,
    author: ModelPolicyAuthor,
  ): Promise<ModelPolicyDraftResponse> => {
    const existingDraft = await ModelPolicy.findOne({ ...GLOBAL_SCOPE_QUERY, status: 'draft' });
    const updatedAt = now();

    if (existingDraft) {
      if (payload.expectedVersion == null || payload.expectedUpdatedAt == null) {
        throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
      }

      if (
        existingDraft.version !== payload.expectedVersion ||
        existingDraft.updatedAt.getTime() !== new Date(payload.expectedUpdatedAt).getTime()
      ) {
        throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
      }

      existingDraft.catalogueVersion = payload.catalogueVersion;
      existingDraft.changeSummary = payload.changeSummary;
      existingDraft.assignments = payload.assignments;
      existingDraft.billing = payload.billing;
      existingDraft.updatedBy = author;
      existingDraft.updatedAt = updatedAt;
      try {
        await existingDraft.save();
      } catch (error) {
        if (isOptimisticConcurrencyError(error as Error)) {
          throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
        }
        throw error;
      }
      return { policy: serializeDraftPolicy(existingDraft) };
    }

    if (payload.expectedVersion != null || payload.expectedUpdatedAt != null) {
      throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
    }

    const latestPolicy = await ModelPolicy.findOne(GLOBAL_SCOPE_QUERY).sort({ version: -1 });
    try {
      const draft = await ModelPolicy.create({
        schemaVersion: MODEL_POLICY_SCHEMA_VERSION,
        scope: GLOBAL_SCOPE,
        version: (latestPolicy?.version ?? 0) + 1,
        status: 'draft',
        catalogueVersion: payload.catalogueVersion,
        changeSummary: payload.changeSummary,
        assignments: payload.assignments,
        billing: payload.billing,
        createdBy: author,
        createdAt: updatedAt,
        updatedBy: author,
        updatedAt,
      });
      return { policy: serializeDraftPolicy(draft) };
    } catch (error) {
      if (isDuplicateKeyError(error as Error & { code?: number })) {
        throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
      }
      throw error;
    }
  };

  const publish = async (
    payload: ModelPolicyPublishRequest,
    appConfig: AppConfig,
    author: ModelPolicyAuthor,
  ): Promise<ModelPolicyPublishResponse> => {
    const session = await mongoose.startSession();
    let result: ModelPolicyPublishResponse | null = null;

    try {
      await session.withTransaction(async () => {
        const draft = await ModelPolicy.findOne({
          ...GLOBAL_SCOPE_QUERY,
          status: 'draft',
          version: payload.expectedVersion,
          updatedAt: new Date(payload.expectedUpdatedAt),
        }).session(session);
        if (!draft) {
          throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
        }

        const validation = getValidation(appConfig, draft);
        if (!validation.valid) {
          throw new ModelPolicyLifecycleError(422, 'MODEL_POLICY_DRAFT_INVALID', { validation });
        }

        const publishedAt = now();
        const activePolicy = await ModelPolicy.findOne({
          ...GLOBAL_SCOPE_QUERY,
          status: 'published',
        }).session(session);
        if (activePolicy) {
          activePolicy.status = 'superseded';
          activePolicy.supersededAt = publishedAt;
          activePolicy.supersededByVersion = draft.version;
          activePolicy.updatedBy = author;
          activePolicy.updatedAt = publishedAt;
          await activePolicy.save({ session });
        }

        draft.status = 'published';
        draft.publishedBy = author;
        draft.publishedAt = publishedAt;
        draft.updatedBy = author;
        draft.updatedAt = publishedAt;
        await draft.save({ session });
        result = { policy: serializePublishedPolicy(draft) };
      });
    } catch (error) {
      if (error instanceof ModelPolicyLifecycleError) {
        throw error;
      }
      if (isTransactionUnavailableError(error as Error & { code?: number })) {
        return publishInitialDraftWithoutTransaction(
          ModelPolicy,
          payload,
          appConfig,
          author,
          now(),
        );
      }
      throw error;
    } finally {
      await session.endSession();
    }

    if (!result) {
      throw new ModelPolicyLifecycleError(500, 'MODEL_POLICY_PUBLISH_FAILED');
    }
    return result;
  };

  const discardDraft = async (
    payload: ModelPolicyDiscardDraftRequest,
  ): Promise<ModelPolicyDiscardDraftResponse> => {
    const result = await ModelPolicy.deleteOne({
      ...GLOBAL_SCOPE_QUERY,
      status: 'draft',
      version: payload.expectedVersion,
      updatedAt: new Date(payload.expectedUpdatedAt),
    });
    if (result.deletedCount !== 1) {
      throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_CONFLICT');
    }
    return { discardedVersion: payload.expectedVersion };
  };

  const getHistory = async (): Promise<ModelPolicyHistoryResponse> => {
    const policies = await ModelPolicy.find({
      ...GLOBAL_SCOPE_QUERY,
      status: { $in: ['published', 'superseded'] },
    })
      .sort({ version: -1 })
      .limit(MAX_MODEL_POLICY_HISTORY_ENTRIES);
    return { policies: policies.map(serializeHistoryPolicy) };
  };

  const rollback = async (
    payload: ModelPolicyRollbackRequest,
    appConfig: AppConfig,
    author: ModelPolicyAuthor,
  ): Promise<ModelPolicyRollbackResponse> => {
    const session = await mongoose.startSession();
    let result: ModelPolicyRollbackResponse | null = null;

    try {
      await session.withTransaction(async () => {
        const existingDraft = await ModelPolicy.exists({
          ...GLOBAL_SCOPE_QUERY,
          status: 'draft',
        }).session(session);
        if (existingDraft) {
          throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_DRAFT_EXISTS');
        }

        const activePolicy = await ModelPolicy.findOne({
          ...GLOBAL_SCOPE_QUERY,
          status: 'published',
          version: payload.expectedPublishedVersion,
        }).session(session);
        if (!activePolicy) {
          throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_PUBLISHED_CONFLICT');
        }
        if (activePolicy.version === payload.targetVersion) {
          throw new ModelPolicyLifecycleError(409, 'MODEL_POLICY_ROLLBACK_TARGET_ACTIVE');
        }

        const targetPolicy = await ModelPolicy.findOne({
          ...GLOBAL_SCOPE_QUERY,
          version: payload.targetVersion,
          status: { $in: ['published', 'superseded'] },
        }).session(session);
        if (!targetPolicy) {
          throw new ModelPolicyLifecycleError(404, 'MODEL_POLICY_ROLLBACK_TARGET_NOT_FOUND');
        }

        const { catalogue } = buildDeploymentModelCatalogue(appConfig);
        const validation = validateModelPolicyDraft(catalogue, {
          catalogueVersion: catalogue.catalogueVersion,
          assignments: targetPolicy.assignments,
          billing: targetPolicy.billing,
        });
        if (!validation.valid) {
          throw new ModelPolicyLifecycleError(422, 'MODEL_POLICY_ROLLBACK_INVALID', { validation });
        }

        const latestPolicy = await ModelPolicy.findOne(GLOBAL_SCOPE_QUERY)
          .sort({ version: -1 })
          .session(session);
        const nextVersion = (latestPolicy?.version ?? 0) + 1;
        const publishedAt = now();

        activePolicy.status = 'superseded';
        activePolicy.supersededAt = publishedAt;
        activePolicy.supersededByVersion = nextVersion;
        activePolicy.updatedBy = author;
        activePolicy.updatedAt = publishedAt;
        await activePolicy.save({ session });

        const [rolledBackPolicy] = await ModelPolicy.create(
          [
            {
              schemaVersion: MODEL_POLICY_SCHEMA_VERSION,
              scope: GLOBAL_SCOPE,
              version: nextVersion,
              status: 'published',
              catalogueVersion: catalogue.catalogueVersion,
              changeSummary: payload.changeSummary,
              assignments: targetPolicy.assignments,
              billing: targetPolicy.billing,
              createdBy: author,
              createdAt: publishedAt,
              updatedBy: author,
              updatedAt: publishedAt,
              publishedBy: author,
              publishedAt,
            },
          ],
          { session },
        );
        result = { policy: serializePublishedPolicy(rolledBackPolicy) };
      });
    } catch (error) {
      if (error instanceof ModelPolicyLifecycleError) {
        throw error;
      }
      if (isTransactionUnavailableError(error as Error & { code?: number })) {
        throw new ModelPolicyLifecycleError(503, 'MODEL_POLICY_ATOMIC_WRITE_UNAVAILABLE');
      }
      throw error;
    } finally {
      await session.endSession();
    }

    if (!result) {
      throw new ModelPolicyLifecycleError(500, 'MODEL_POLICY_ROLLBACK_FAILED');
    }
    return result;
  };

  return { getState, saveDraft, discardDraft, publish, getHistory, rollback };
};

const GLOBAL_SCOPE_QUERY = Object.freeze({
  'scope.kind': GLOBAL_SCOPE.kind,
  'scope.key': GLOBAL_SCOPE.key,
});

export type ModelPolicyLifecycleService = ReturnType<typeof createModelPolicyLifecycleService>;
