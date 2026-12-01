import { AGENT_BUILDER_CLARIFICATION_TOOL } from 'librechat-data-provider';
import { extractAgentClarificationFromPayload } from '../ChatCreator/agentClarification';

const clarification = {
  questions: [
    {
      id: 'audience',
      question: 'Who will use this agent?',
      selection_type: 'single' as const,
      options: [
        { id: 'team', label: 'One internal team', recommended: true },
        { id: 'organization', label: 'The whole organization' },
      ],
      allow_other: true,
    },
  ],
};

describe('extractAgentClarificationFromPayload', () => {
  it('extracts a validated clarification from a standard tool call', () => {
    expect(
      extractAgentClarificationFromPayload({
        content: [
          {
            type: 'tool_call',
            tool_call: {
              name: AGENT_BUILDER_CLARIFICATION_TOOL,
              args: JSON.stringify(clarification),
            },
          },
        ],
      }),
    ).toEqual(clarification);
  });

  it('extracts a clarification from an OpenAI-style function call', () => {
    expect(
      extractAgentClarificationFromPayload({
        function: {
          name: AGENT_BUILDER_CLARIFICATION_TOOL,
          arguments: clarification,
        },
      }),
    ).toEqual(clarification);
  });

  it('ignores invalid or untyped clarification data', () => {
    expect(extractAgentClarificationFromPayload(clarification)).toBeNull();
    expect(
      extractAgentClarificationFromPayload({
        name: AGENT_BUILDER_CLARIFICATION_TOOL,
        args: { questions: [] },
      }),
    ).toBeNull();
  });
});
