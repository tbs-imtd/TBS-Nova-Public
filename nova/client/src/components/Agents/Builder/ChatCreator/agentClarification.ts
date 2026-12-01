import {
  AGENT_BUILDER_CLARIFICATION_TOOL,
  agentBuilderClarificationToolInputV1Schema,
} from 'librechat-data-provider';

import type { AgentBuilderClarificationToolInputV1 } from 'librechat-data-provider';
import { extractStructuredToolPayload } from './structuredToolPayload';

export function extractAgentClarificationFromPayload(
  payload: unknown,
): AgentBuilderClarificationToolInputV1 | null {
  return extractStructuredToolPayload({
    payload,
    toolName: AGENT_BUILDER_CLARIFICATION_TOOL,
    schema: agentBuilderClarificationToolInputV1Schema,
    select: (input) => input,
  });
}
