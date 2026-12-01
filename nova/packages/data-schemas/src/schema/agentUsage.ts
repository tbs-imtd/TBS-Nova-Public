import { Schema } from 'mongoose';
import type { IAgentUsage } from '~/types';

const agentUsageSchema = new Schema<IAgentUsage>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    agent: {
      type: Schema.Types.ObjectId,
      ref: 'Agent',
      required: true,
      index: true,
    },
    lastUsedAt: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

agentUsageSchema.index({ user: 1, agent: 1 }, { unique: true });
agentUsageSchema.index({ user: 1, lastUsedAt: -1, _id: 1 });

export default agentUsageSchema;
