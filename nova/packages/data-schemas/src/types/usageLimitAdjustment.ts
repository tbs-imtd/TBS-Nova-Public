import type { Document, Types } from 'mongoose';

export type UsageLimitAdjustmentOutcome = 'processing' | 'applied' | 'failed';

export interface IUsageLimitAdjustment extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  tenantId?: string;
  resetUsage: boolean;
  upgradeToPro: boolean;
  justification: string;
  outcome: UsageLimitAdjustmentOutcome;
  previousAccountType: string;
  newAccountType?: string;
  previousUsage: number;
  newUsage?: number;
  previousQuota?: number | null;
  newQuota?: number | null;
  failureCode?: string;
  appliedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
