import { Document, Types } from 'mongoose';

export interface IUsageResetLog extends Document {
  user: Types.ObjectId;
  month: string;
  previousUsage: number;
  monthGrossBeforeReset: number;
  resetBy: Types.ObjectId;
  resetByEmail?: string;
  resetByName?: string;
  createdAt?: Date;
  updatedAt?: Date;
  tenantId?: string;
}
