import { isAgentRuntimeActive } from './agent-governance';
import type { Agent, AgentGovernanceStatus } from './types/assistants';

const withStatus = (status?: AgentGovernanceStatus): Pick<Agent, 'governance'> => ({
  ...(status == null ? {} : { governance: { status } }),
});

describe('isAgentRuntimeActive', () => {
  test.each(['draft', 'in_review', 'published'] as const)(
    'allows the %s governance status at runtime',
    (status) => {
      expect(isAgentRuntimeActive(withStatus(status))).toBe(true);
    },
  );

  test.each(['archived', 'disabled', 'deleted'] as const)(
    'blocks the %s governance status at runtime',
    (status) => {
      expect(isAgentRuntimeActive(withStatus(status))).toBe(false);
    },
  );

  test('keeps legacy agents without governance metadata active', () => {
    expect(isAgentRuntimeActive(withStatus())).toBe(true);
  });

  test('does not treat a missing agent as runtime-active', () => {
    expect(isAgentRuntimeActive(null)).toBe(false);
  });
});
