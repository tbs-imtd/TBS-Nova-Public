import {
  AGENT_BUILDER_PLAN_TOOL,
  agentBuilderPlanToolInputV1Schema,
} from 'librechat-data-provider';

import type { AgentDraftBundleV1 } from 'librechat-data-provider';
import { extractStructuredToolPayload } from './structuredToolPayload';

export function extractAgentPlanFromPayload(payload: unknown): AgentDraftBundleV1 | null {
  return extractStructuredToolPayload({
    payload,
    toolName: AGENT_BUILDER_PLAN_TOOL,
    schema: agentBuilderPlanToolInputV1Schema,
    select: (input) => input.bundle,
  });
}
