import { MAX_SUBAGENTS } from 'librechat-data-provider';
import {
  agentCreateSchema,
  agentUpdateSchema,
  agentSubagentsSchema,
  agentAdminUpdateSchema,
} from './validation';

describe('agentAdminUpdateSchema', () => {
  it('accepts a partial content update', () => {
    const result = agentAdminUpdateSchema.safeParse({
      name_en: 'Budget Agent',
      instructions: 'You are a budget expert.',
    });
    expect(result.success).toBe(true);
  });

  it('trims bilingual metadata', () => {
    const result = agentAdminUpdateSchema.safeParse({ name_fr: '  Agent budgétaire  ' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.name_fr).toBe('Agent budgétaire');
  });

  it('accepts cleared optional text so admins can remove stale values', () => {
    const result = agentAdminUpdateSchema.safeParse({ description_fr: '' });
    expect(result.success).toBe(true);
  });

  it('rejects an empty payload', () => {
    expect(agentAdminUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a model change without its provider', () => {
    expect(agentAdminUpdateSchema.safeParse({ model: 'gpt-4o' }).success).toBe(false);
  });

  it('accepts a provider and model changed together', () => {
    const result = agentAdminUpdateSchema.safeParse({ provider: 'openAI', model: 'gpt-4o' });
    expect(result.success).toBe(true);
  });

  it('rejects builder-only fields such as tools', () => {
    const result = agentAdminUpdateSchema.safeParse({ name_en: 'Budget', tools: ['execute_code'] });
    expect(result.success && 'tools' in result.data).toBe(false);
  });
});

describe('agentSubagentsSchema', () => {
  it('accepts enabled:true with a list within the cap', () => {
    const result = agentSubagentsSchema.safeParse({
      enabled: true,
      allowSelf: false,
      agent_ids: ['agent_1', 'agent_2'],
    });
    expect(result.success).toBe(true);
  });

  it('accepts the feature-off shape (enabled:false, no agents)', () => {
    const result = agentSubagentsSchema.safeParse({ enabled: false });
    expect(result.success).toBe(true);
  });

  it('rejects agent_ids longer than MAX_SUBAGENTS', () => {
    const oversized = Array.from({ length: MAX_SUBAGENTS + 1 }, (_, i) => `agent_${i}`);
    const result = agentSubagentsSchema.safeParse({
      enabled: true,
      agent_ids: oversized,
    });
    expect(result.success).toBe(false);
  });

  it('accepts exactly MAX_SUBAGENTS entries', () => {
    const atCap = Array.from({ length: MAX_SUBAGENTS }, (_, i) => `agent_${i}`);
    const result = agentSubagentsSchema.safeParse({
      enabled: true,
      agent_ids: atCap,
    });
    expect(result.success).toBe(true);
  });
});

describe('agentCreateSchema with subagents', () => {
  const base = {
    provider: 'openAI',
    model: 'gpt-4o-mini',
    tools: [],
  };

  it('passes with subagents omitted', () => {
    const result = agentCreateSchema.safeParse(base);
    expect(result.success).toBe(true);
  });

  it('passes with a valid subagents config', () => {
    const result = agentCreateSchema.safeParse({
      ...base,
      subagents: { enabled: true, allowSelf: true, agent_ids: [] },
    });
    expect(result.success).toBe(true);
  });

  it('rejects when subagents.agent_ids exceeds the cap', () => {
    const oversized = Array.from({ length: MAX_SUBAGENTS + 1 }, (_, i) => `agent_${i}`);
    const result = agentCreateSchema.safeParse({
      ...base,
      subagents: { enabled: true, agent_ids: oversized },
    });
    expect(result.success).toBe(false);
  });
});

describe('agentUpdateSchema with subagents', () => {
  it('accepts a partial update with only the disabled flag set', () => {
    const result = agentUpdateSchema.safeParse({
      subagents: { enabled: false, allowSelf: true, agent_ids: [] },
    });
    expect(result.success).toBe(true);
  });

  it('rejects oversized agent_ids on update', () => {
    const oversized = Array.from({ length: MAX_SUBAGENTS + 3 }, (_, i) => `agent_${i}`);
    const result = agentUpdateSchema.safeParse({
      subagents: { enabled: true, agent_ids: oversized },
    });
    expect(result.success).toBe(false);
  });
});
