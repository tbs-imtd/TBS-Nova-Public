import type * as t from '~/types';
import agentUsageSchema from '~/schema/agentUsage';

export function createAgentUsageModel(mongoose: typeof import('mongoose')) {
  return (
    mongoose.models.AgentUsage || mongoose.model<t.IAgentUsage>('AgentUsage', agentUsageSchema)
  );
}
