import { Document, Types } from 'mongoose';

export interface IMonthlyUsage extends Document {
  user: Types.ObjectId;
  usage: number;
  month: string;
  customQuota?: number | null;
  lastResetDate?: Date;
  resetCount?: number;
  selfServiceResetCount: number;
}
