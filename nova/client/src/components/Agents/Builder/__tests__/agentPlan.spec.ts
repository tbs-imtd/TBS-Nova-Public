import {
  AGENT_BUILDER_PLAN_TOOL,
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  AGENT_DRAFT_V1_EXAMPLE,
} from 'librechat-data-provider';
import { extractAgentPlanFromPayload } from '../ChatCreator/agentPlan';

const bundle = {
  schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
  data_classification: 'unclassified' as const,
  root_draft_key: AGENT_DRAFT_V1_EXAMPLE.draft_key,
  drafts: [AGENT_DRAFT_V1_EXAMPLE],
  relationships: [],
};

describe('extractAgentPlanFromPayload', () => {
  it('extracts a validated plan from a standard tool call', () => {
    const result = extractAgentPlanFromPayload({
      responseMessage: {
        content: [
          {
            type: 'tool_call',
            tool_call: {
              name: AGENT_BUILDER_PLAN_TOOL,
              args: JSON.stringify({ bundle }),
            },
          },
        ],
      },
    });

    expect(result).toEqual(bundle);
  });

  it('extracts a plan from an OpenAI-style function call', () => {
    const result = extractAgentPlanFromPayload({
      function: {
        name: AGENT_BUILDER_PLAN_TOOL,
        arguments: JSON.stringify({ bundle }),
      },
    });

    expect(result).toEqual(bundle);
  });

  it('ignores plan-shaped data that was not submitted through the builder tool', () => {
    expect(extractAgentPlanFromPayload({ bundle })).toBeNull();
  });
});
