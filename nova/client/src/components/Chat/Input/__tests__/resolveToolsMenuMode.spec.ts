import { EModelEndpoint } from 'librechat-data-provider';
import resolveToolsMenuMode from '../resolveToolsMenuMode';

describe('resolveToolsMenuMode', () => {
  it('uses skills-only mode for persisted-agent endpoints', () => {
    expect(
      resolveToolsMenuMode({
        endpoint: EModelEndpoint.agents,
        agentId: 'agent_1',
        hideBadgeRow: false,
        isProtectedB: false,
        researchToolsAvailable: true,
      }),
    ).toBe('skills');
  });

  it('uses the policy-safe menu for the persisted Protected B agent', () => {
    expect(
      resolveToolsMenuMode({
        endpoint: EModelEndpoint.agents,
        agentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        hideBadgeRow: false,
        isProtectedB: true,
        researchToolsAvailable: true,
      }),
    ).toBe('protected_b');
  });

  it('keeps the full menu for ephemeral agents', () => {
    expect(
      resolveToolsMenuMode({
        endpoint: EModelEndpoint.agents,
        agentId: 'ephemeral',
        hideBadgeRow: false,
        isProtectedB: false,
        researchToolsAvailable: true,
      }),
    ).toBe('full');
  });

  it('uses the full menu for non-agent model endpoints', () => {
    expect(
      resolveToolsMenuMode({
        endpoint: EModelEndpoint.openAI,
        hideBadgeRow: false,
        isProtectedB: false,
        researchToolsAvailable: false,
      }),
    ).toBe('full');
  });

  it('keeps assistants limited to research or no menu', () => {
    expect(
      resolveToolsMenuMode({
        endpoint: EModelEndpoint.assistants,
        hideBadgeRow: false,
        isProtectedB: false,
        researchToolsAvailable: true,
      }),
    ).toBe('research');
    expect(
      resolveToolsMenuMode({
        endpoint: EModelEndpoint.assistants,
        hideBadgeRow: false,
        isProtectedB: false,
        researchToolsAvailable: false,
      }),
    ).toBe('none');
  });

  it('hides the menu when the badge row is hidden', () => {
    expect(
      resolveToolsMenuMode({
        endpoint: EModelEndpoint.agents,
        hideBadgeRow: true,
        isProtectedB: false,
        researchToolsAvailable: true,
      }),
    ).toBe('none');
  });
});
