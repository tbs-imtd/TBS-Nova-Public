const {
  buildProtectedBAgentTools,
  buildProtectedBTeamsPolicies,
  buildServerToolId,
  parseArgs,
} = require('./enable-protected-b-teams');

const createPolicies = () => ({
  protected_b: {
    enabled: true,
    allowedModels: {},
    allowedTools: ['skills', 'sys__all__sys_mcp_m365'],
    allowActions: false,
    defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
  },
  unclassified: {
    enabled: true,
    allowedModels: {},
    allowedTools: ['skills', 'sys__all__sys_mcp_m365', 'sys__all__sys_mcp_protected-b-teams'],
    allowActions: false,
    defaultAgentId: null,
  },
});

describe('enable-protected-b-teams', () => {
  it('adds the dedicated server to the fixed Protected B agent and removes general M365', () => {
    expect(
      buildProtectedBAgentTools(
        ['file_search', 'sys__all__sys_mcp_m365', 'sys__all__sys_mcp_protected-b-teams'],
        'protected-b-teams',
      ),
    ).toEqual([
      'file_search',
      'sys__all__sys_mcp_protected-b-teams',
      'sys__all__sys_mcp_classified-m365',
    ]);
  });

  it('adds the dedicated server only to Protected B and removes general Teams access', () => {
    const policies = buildProtectedBTeamsPolicies(createPolicies(), 'protected-b-teams');

    expect(policies.protected_b.allowedTools).toEqual([
      'skills',
      'sys__all__sys_mcp_classified-m365',
      'sys__all__sys_mcp_protected-b-teams',
    ]);
    expect(policies.unclassified.allowedTools).toEqual([
      'skills',
      'sys__all__sys_mcp_classified-m365',
    ]);
  });

  it('is idempotent', () => {
    const once = buildProtectedBTeamsPolicies(createPolicies(), 'protected-b-teams');
    const twice = buildProtectedBTeamsPolicies(once, 'protected-b-teams');

    expect(twice).toEqual(once);
  });

  it("uses Nova's dedicated Protected B Teams server name", () => {
    expect(parseArgs(['node', 'script'])).toEqual({
      dryRun: false,
      serverName: 'protected-b-teams',
    });
    expect(buildServerToolId('protected-b-teams')).toBe('sys__all__sys_mcp_protected-b-teams');
  });

  it.each(['m365', 'classified-m365', '../teams', 'teams_test', ''])(
    'rejects unsafe or non-dedicated server name %p',
    (name) => {
      expect(() => parseArgs(['node', 'script', '--server-name', name])).toThrow(
        'The Protected B Teams server name is invalid.',
      );
    },
  );
});
