import type { Document, Types } from 'mongoose';

export interface IAgentUsage extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  agent: Types.ObjectId;
  lastUsedAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
}
