import {
  FINOPS_POLICY_SCHEMA_VERSION,
  MAX_FINOPS_POLICY_HISTORY_ENTRIES,
  finOpsPolicySchema,
} from 'librechat-data-provider';
import type {
  FinOpsPolicy,
  FinOpsPolicyDiscardDraftRequest,
  FinOpsPolicyDiscardDraftResponse,
  FinOpsPolicyDraft,
  FinOpsPolicyDraftResponse,
  FinOpsPolicyDraftSaveRequest,
  FinOpsPolicyHistoryEntry,
  FinOpsPolicyHistoryResponse,
  FinOpsPolicyPublished,
  FinOpsPolicyPublishRequest,
  FinOpsPolicyPublishResponse,
  FinOpsPolicyRollbackRequest,
  FinOpsPolicyRollbackResponse,
  FinOpsPolicyStateResponse,
  FinOpsPolicyValidationResult,
  ModelPolicyAuthor,
} from 'librechat-data-provider';
import type { IFinOpsPolicy } from '@librechat/data-schemas';
import type { Model, Mongoose } from 'mongoose';
import { validateFinOpsPolicySettings } from './validation';

const GLOBAL_SCOPE = Object.freeze({ kind: 'global' as const, key: 'global' as const });
const GLOBAL_SCOPE_QUERY = Object.freeze({
  'scope.kind': GLOBAL_SCOPE.kind,
  'scope.key': GLOBAL_SCOPE.key,
});

interface FinOpsPolicyLifecycleErrorDetails {
  validation?: FinOpsPolicyValidationResult;
}

export class FinOpsPolicyLifecycleError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: FinOpsPolicyLifecycleErrorDetails,
  ) {
    super(code);
    this.name = 'FinOpsPolicyLifecycleError';
  }
}

interface FinOpsPolicyLifecycleDependencies {
  mongoose: Mongoose;
  FinOpsPolicy: Model<IFinOpsPolicy>;
  now?: () => Date;
  onPolicyChanged?: () => void;
}

const serializeFinOpsPolicy = (document: IFinOpsPolicy): FinOpsPolicy => {
  const policy = document.toObject();
  const common = {
    schemaVersion: FINOPS_POLICY_SCHEMA_VERSION,
    scope: GLOBAL_SCOPE,
    version: policy.version,
    changeSummary: policy.changeSummary,
    settings: policy.settings,
    createdBy: policy.createdBy,
    createdAt: policy.createdAt.toISOString(),
    updatedBy: policy.updatedBy,
    updatedAt: policy.updatedAt.toISOString(),
  };

  if (policy.status === 'draft') {
    return finOpsPolicySchema.parse({ ...common, status: policy.status });
  }

  const published = {
    ...common,
    status: policy.status,
    publishedBy: policy.publishedBy,
    publishedAt: policy.publishedAt?.toISOString(),
  };
  if (policy.status === 'published') {
    return finOpsPolicySchema.parse(published);
  }

  return finOpsPolicySchema.parse({
    ...published,
    supersededAt: policy.supersededAt?.toISOString(),
    supersededByVersion: policy.supersededByVersion,
  });
};

const serializeDraftPolicy = (document: IFinOpsPolicy): FinOpsPolicyDraft => {
  const policy = serializeFinOpsPolicy(document);
  if (policy.status !== 'draft') {
    throw new Error('Expected a draft FinOps policy');
  }
  return policy;
};

const serializePublishedPolicy = (document: IFinOpsPolicy): FinOpsPolicyPublished => {
  const policy = serializeFinOpsPolicy(document);
  if (policy.status !== 'published') {
    throw new Error('Expected a published FinOps policy');
  }
  return policy;
};

const serializeHistoryPolicy = (document: IFinOpsPolicy): FinOpsPolicyHistoryEntry => {
  const policy = serializeFinOpsPolicy(document);
  if (policy.status === 'draft') {
    throw new Error('Draft FinOps policies are not history entries');
  }
  return policy;
};

const isDuplicateKeyError = (error: Error & { code?: number }) => error.code === 11000;
const isOptimisticConcurrencyError = (error: Error) => error.name === 'VersionError';
const isTransactionUnavailableError = (error: Error & { code?: number }) =>
  error.code === 20 ||
  error.code === 251 ||
  /transaction numbers are only allowed|does not support transactions/i.test(error.message);

export const createFinOpsPolicyLifecycleService = ({
  mongoose,
  FinOpsPolicy,
  now = () => new Date(),
  onPolicyChanged,
}: FinOpsPolicyLifecycleDependencies) => {
  const getState = async (): Promise<FinOpsPolicyStateResponse> => {
    const [draft, published] = await Promise.all([
      FinOpsPolicy.findOne({ ...GLOBAL_SCOPE_QUERY, status: 'draft' }),
      FinOpsPolicy.findOne({ ...GLOBAL_SCOPE_QUERY, status: 'published' }),
    ]);

    return {
      draft: draft ? serializeDraftPolicy(draft) : null,
      published: published ? serializePublishedPolicy(published) : null,
    };
  };

  const saveDraft = async (
    payload: FinOpsPolicyDraftSaveRequest,
    author: ModelPolicyAuthor,
  ): Promise<FinOpsPolicyDraftResponse> => {
    const existingDraft = await FinOpsPolicy.findOne({ ...GLOBAL_SCOPE_QUERY, status: 'draft' });
    const updatedAt = now();

    if (existingDraft) {
      if (payload.expectedVersion == null || payload.expectedUpdatedAt == null) {
        throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_DRAFT_CONFLICT');
      }
      if (
        existingDraft.version !== payload.expectedVersion ||
        existingDraft.updatedAt.getTime() !== new Date(payload.expectedUpdatedAt).getTime()
      ) {
        throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_DRAFT_CONFLICT');
      }

      existingDraft.changeSummary = payload.changeSummary;
      existingDraft.settings = payload.settings;
      existingDraft.updatedBy = author;
      existingDraft.updatedAt = updatedAt;
      try {
        await existingDraft.save();
      } catch (error) {
        if (isOptimisticConcurrencyError(error as Error)) {
          throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_DRAFT_CONFLICT');
        }
        throw error;
      }
      return { policy: serializeDraftPolicy(existingDraft) };
    }

    if (payload.expectedVersion != null || payload.expectedUpdatedAt != null) {
      throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_DRAFT_CONFLICT');
    }

    const latestPolicy = await FinOpsPolicy.findOne(GLOBAL_SCOPE_QUERY).sort({ version: -1 });
    try {
      const draft = await FinOpsPolicy.create({
        schemaVersion: FINOPS_POLICY_SCHEMA_VERSION,
        scope: GLOBAL_SCOPE,
        version: (latestPolicy?.version ?? 0) + 1,
        status: 'draft',
        changeSummary: payload.changeSummary,
        settings: payload.settings,
        createdBy: author,
        createdAt: updatedAt,
        updatedBy: author,
        updatedAt,
      });
      return { policy: serializeDraftPolicy(draft) };
    } catch (error) {
      if (isDuplicateKeyError(error as Error & { code?: number })) {
        throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_DRAFT_CONFLICT');
      }
      throw error;
    }
  };

  const publish = async (
    payload: FinOpsPolicyPublishRequest,
    author: ModelPolicyAuthor,
  ): Promise<FinOpsPolicyPublishResponse> => {
    const session = await mongoose.startSession();
    let result: FinOpsPolicyPublishResponse | null = null;

    try {
      await session.withTransaction(async () => {
        const draft = await FinOpsPolicy.findOne({
          ...GLOBAL_SCOPE_QUERY,
          status: 'draft',
          version: payload.expectedVersion,
          updatedAt: new Date(payload.expectedUpdatedAt),
        }).session(session);
        if (!draft) {
          throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_DRAFT_CONFLICT');
        }

        const validation = validateFinOpsPolicySettings(draft.settings);
        if (!validation.valid) {
          throw new FinOpsPolicyLifecycleError(422, 'FINOPS_POLICY_DRAFT_INVALID', { validation });
        }

        const publishedAt = now();
        const activePolicy = await FinOpsPolicy.findOne({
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
      if (error instanceof FinOpsPolicyLifecycleError) {
        throw error;
      }
      if (isTransactionUnavailableError(error as Error & { code?: number })) {
        throw new FinOpsPolicyLifecycleError(503, 'FINOPS_POLICY_ATOMIC_WRITE_UNAVAILABLE');
      }
      throw error;
    } finally {
      await session.endSession();
    }

    if (!result) {
      throw new FinOpsPolicyLifecycleError(500, 'FINOPS_POLICY_PUBLISH_FAILED');
    }
    onPolicyChanged?.();
    return result;
  };

  const discardDraft = async (
    payload: FinOpsPolicyDiscardDraftRequest,
  ): Promise<FinOpsPolicyDiscardDraftResponse> => {
    const result = await FinOpsPolicy.deleteOne({
      ...GLOBAL_SCOPE_QUERY,
      status: 'draft',
      version: payload.expectedVersion,
      updatedAt: new Date(payload.expectedUpdatedAt),
    });
    if (result.deletedCount !== 1) {
      throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_DRAFT_CONFLICT');
    }
    return { discardedVersion: payload.expectedVersion };
  };

  const getHistory = async (): Promise<FinOpsPolicyHistoryResponse> => {
    const policies = await FinOpsPolicy.find({
      ...GLOBAL_SCOPE_QUERY,
      status: { $in: ['published', 'superseded'] },
    })
      .sort({ version: -1 })
      .limit(MAX_FINOPS_POLICY_HISTORY_ENTRIES);
    return { policies: policies.map(serializeHistoryPolicy) };
  };

  const rollback = async (
    payload: FinOpsPolicyRollbackRequest,
    author: ModelPolicyAuthor,
  ): Promise<FinOpsPolicyRollbackResponse> => {
    const session = await mongoose.startSession();
    let result: FinOpsPolicyRollbackResponse | null = null;

    try {
      await session.withTransaction(async () => {
        const existingDraft = await FinOpsPolicy.exists({
          ...GLOBAL_SCOPE_QUERY,
          status: 'draft',
        }).session(session);
        if (existingDraft) {
          throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_DRAFT_EXISTS');
        }

        const activePolicy = await FinOpsPolicy.findOne({
          ...GLOBAL_SCOPE_QUERY,
          status: 'published',
          version: payload.expectedPublishedVersion,
        }).session(session);
        if (!activePolicy) {
          throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_PUBLISHED_CONFLICT');
        }
        if (activePolicy.version === payload.targetVersion) {
          throw new FinOpsPolicyLifecycleError(409, 'FINOPS_POLICY_ROLLBACK_TARGET_ACTIVE');
        }

        const targetPolicy = await FinOpsPolicy.findOne({
          ...GLOBAL_SCOPE_QUERY,
          version: payload.targetVersion,
          status: { $in: ['published', 'superseded'] },
        }).session(session);
        if (!targetPolicy) {
          throw new FinOpsPolicyLifecycleError(404, 'FINOPS_POLICY_ROLLBACK_TARGET_NOT_FOUND');
        }

        const validation = validateFinOpsPolicySettings(targetPolicy.settings);
        if (!validation.valid) {
          throw new FinOpsPolicyLifecycleError(422, 'FINOPS_POLICY_ROLLBACK_INVALID', {
            validation,
          });
        }

        const latestPolicy = await FinOpsPolicy.findOne(GLOBAL_SCOPE_QUERY)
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

        const [rolledBackPolicy] = await FinOpsPolicy.create(
          [
            {
              schemaVersion: FINOPS_POLICY_SCHEMA_VERSION,
              scope: GLOBAL_SCOPE,
              version: nextVersion,
              status: 'published',
              changeSummary: payload.changeSummary,
              settings: targetPolicy.settings,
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
      if (error instanceof FinOpsPolicyLifecycleError) {
        throw error;
      }
      if (isTransactionUnavailableError(error as Error & { code?: number })) {
        throw new FinOpsPolicyLifecycleError(503, 'FINOPS_POLICY_ATOMIC_WRITE_UNAVAILABLE');
      }
      throw error;
    } finally {
      await session.endSession();
    }

    if (!result) {
      throw new FinOpsPolicyLifecycleError(500, 'FINOPS_POLICY_ROLLBACK_FAILED');
    }
    onPolicyChanged?.();
    return result;
  };

  return { getState, saveDraft, discardDraft, publish, getHistory, rollback };
};

export type FinOpsPolicyLifecycleService = ReturnType<typeof createFinOpsPolicyLifecycleService>;
