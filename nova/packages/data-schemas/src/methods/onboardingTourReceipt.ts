import type { TOnboardingTourOutcome } from 'librechat-data-provider';
import type { Model, Types } from 'mongoose';
import type { IOnboardingTourReceipt } from '~/types';
import { createOnboardingTourReceiptModel } from '~/models/onboardingTourReceipt';
import { createIndexesWithRetry } from '~/utils/retry';

export interface OnboardingTourReceiptIdentity {
  userId: string | Types.ObjectId;
  tourId: string;
  tourVersion: string;
}

export interface OnboardingTourRolloutIdentity {
  tourId: string;
  tourVersion: string;
}

export interface GetOnboardingTourReceiptsParams {
  userId: string | Types.ObjectId;
  rollouts: OnboardingTourRolloutIdentity[];
}

export interface AcknowledgeOnboardingTourParams extends OnboardingTourReceiptIdentity {
  outcome: TOnboardingTourOutcome;
}

export interface OnboardingTourReceiptMethods {
  getOnboardingTourReceipt: (
    identity: OnboardingTourReceiptIdentity,
  ) => Promise<IOnboardingTourReceipt | null>;
  getOnboardingTourReceipts: (
    params: GetOnboardingTourReceiptsParams,
  ) => Promise<IOnboardingTourReceipt[]>;
  acknowledgeOnboardingTour: (
    params: AcknowledgeOnboardingTourParams,
  ) => Promise<IOnboardingTourReceipt>;
  deleteOnboardingTourReceipts: (userId: string | Types.ObjectId) => Promise<number>;
}

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

export function createOnboardingTourReceiptMethods(
  mongoose: typeof import('mongoose'),
): OnboardingTourReceiptMethods {
  const getReceiptModel = (): Model<IOnboardingTourReceipt> =>
    (mongoose.models.OnboardingTourReceipt as Model<IOnboardingTourReceipt> | undefined) ??
    createOnboardingTourReceiptModel(mongoose);
  let indexPromise: Promise<void> | null = null;

  function ensureIndexes(): Promise<void> {
    if (!indexPromise) {
      indexPromise = createIndexesWithRetry(getReceiptModel()).catch((error) => {
        indexPromise = null;
        throw error;
      });
    }
    return indexPromise;
  }

  async function getOnboardingTourReceipt(
    identity: OnboardingTourReceiptIdentity,
  ): Promise<IOnboardingTourReceipt | null> {
    const Receipt = getReceiptModel();
    return await Receipt.findOne(identity).exec();
  }

  async function getOnboardingTourReceipts({
    userId,
    rollouts,
  }: GetOnboardingTourReceiptsParams): Promise<IOnboardingTourReceipt[]> {
    if (rollouts.length === 0) {
      return [];
    }

    const Receipt = getReceiptModel();
    return await Receipt.find({ userId, $or: rollouts }).exec();
  }

  async function markCompleted(
    identity: OnboardingTourReceiptIdentity,
    receipt: IOnboardingTourReceipt,
  ): Promise<IOnboardingTourReceipt> {
    if (receipt.completedAt) {
      return receipt;
    }

    const Receipt = getReceiptModel();
    const completed = await Receipt.findOneAndUpdate(
      { ...identity, completedAt: { $exists: false } },
      { $set: { completedAt: new Date() } },
      { new: true, runValidators: true },
    ).exec();

    if (completed) {
      return completed;
    }

    const existing = await getOnboardingTourReceipt(identity);
    if (!existing) {
      throw new Error('Failed to persist onboarding tour completion');
    }
    return existing;
  }

  async function acknowledgeOnboardingTour(
    params: AcknowledgeOnboardingTourParams,
  ): Promise<IOnboardingTourReceipt> {
    const Receipt = getReceiptModel();
    await ensureIndexes();
    const identity: OnboardingTourReceiptIdentity = {
      userId: params.userId,
      tourId: params.tourId,
      tourVersion: params.tourVersion,
    };

    let receipt: IOnboardingTourReceipt | null = null;

    try {
      const acknowledgedAt = new Date();
      receipt = await Receipt.findOneAndUpdate(
        identity,
        {
          $setOnInsert: {
            ...identity,
            outcome: params.outcome,
            acknowledgedAt,
            ...(params.outcome === 'completed' ? { completedAt: acknowledgedAt } : {}),
          },
        },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
          runValidators: true,
        },
      ).exec();

      if (receipt && params.outcome !== 'completed') {
        return receipt;
      }

      if (receipt) {
        return await markCompleted(identity, receipt);
      }
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
    }

    receipt = await getOnboardingTourReceipt(identity);
    if (!receipt) {
      throw new Error('Failed to persist onboarding tour receipt');
    }
    return params.outcome === 'completed' ? await markCompleted(identity, receipt) : receipt;
  }

  async function deleteOnboardingTourReceipts(userId: string | Types.ObjectId): Promise<number> {
    const Receipt = getReceiptModel();
    const result = await Receipt.deleteMany({ userId }).exec();
    return result.deletedCount;
  }

  return {
    getOnboardingTourReceipt,
    getOnboardingTourReceipts,
    acknowledgeOnboardingTour,
    deleteOnboardingTourReceipts,
  };
}
