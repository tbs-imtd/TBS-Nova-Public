import type { TOnboardingTourOutcome } from 'librechat-data-provider';
import type { Document, Types } from 'mongoose';

export interface IOnboardingTourReceipt extends Document {
  userId: Types.ObjectId;
  tenantId?: string;
  tourId: string;
  tourVersion: string;
  outcome: TOnboardingTourOutcome;
  acknowledgedAt: Date;
  completedAt?: Date;
}
