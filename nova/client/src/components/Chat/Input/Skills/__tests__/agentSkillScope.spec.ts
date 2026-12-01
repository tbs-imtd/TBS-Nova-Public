import type { TAgentsMap } from 'librechat-data-provider';
import { resolveAgentSkillIds } from '../agentSkillScope';

describe('resolveAgentSkillIds', () => {
  it('allows the full catalog for ephemeral agents', () => {
    expect(resolveAgentSkillIds('ephemeral', undefined)).toBeUndefined();
  });

  it('fails closed while a persisted agent is loading or unavailable', () => {
    expect(resolveAgentSkillIds('agent_1', undefined)).toEqual([]);
    expect(resolveAgentSkillIds('agent_1', {})).toEqual([]);
  });

  it('rejects persisted agents that have skills disabled', () => {
    const agentsMap = {
      agent_1: { id: 'agent_1', skills_enabled: false, skills: ['skill-1'] },
    } as TAgentsMap;

    expect(resolveAgentSkillIds('agent_1', agentsMap)).toEqual([]);
  });

  it('returns a configured allowlist and treats an empty allowlist as the full catalog', () => {
    const scopedAgents = {
      agent_1: { id: 'agent_1', skills_enabled: true, skills: ['skill-1'] },
    } as TAgentsMap;
    const unscopedAgents = {
      agent_2: { id: 'agent_2', skills_enabled: true, skills: [] },
    } as TAgentsMap;

    expect(resolveAgentSkillIds('agent_1', scopedAgents)).toEqual(['skill-1']);
    expect(resolveAgentSkillIds('agent_2', unscopedAgents)).toBeUndefined();
  });
});
