import {
  ReasoningEffort,
  DataClassification,
  AGENT_DESCRIPTION_MAX_LENGTH,
  MAX_SUBAGENTS,
} from 'librechat-data-provider';
import {
  agentCreateSchema,
  agentUpdateSchema,
  agentSubagentsSchema,
  agentMetadataTranslationSchema,
  agentMetadataTranslationFieldsSchema,
  agentMetadataTranslationResponseSchema,
} from './validation';

describe('custom-agent step limits', () => {
  const createPayload = { provider: 'openAI', model: 'gpt-4o-mini' };

  it('accepts an explicit 500-step limit on create and update', () => {
    expect(
      agentCreateSchema.parse({ ...createPayload, recursion_limit: 500 }).recursion_limit,
    ).toBe(500);
    expect(agentUpdateSchema.parse({ recursion_limit: 500 }).recursion_limit).toBe(500);
  });

  it.each([501, 0, -1, 50.5, Infinity, NaN])('rejects invalid step limit %s', (limit) => {
    expect(agentCreateSchema.safeParse({ ...createPayload, recursion_limit: limit }).success).toBe(
      false,
    );
    expect(agentUpdateSchema.safeParse({ recursion_limit: limit }).success).toBe(false);
  });

  it('allows the configured default when no explicit limit is supplied', () => {
    expect(agentCreateSchema.safeParse(createPayload).success).toBe(true);
    expect(agentUpdateSchema.safeParse({}).success).toBe(true);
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

describe('agent create and update mutable builder fields', () => {
  const mutableFields = {
    visualMode: 'icon' as const,
    iconKey: 'bot',
    dataClassification: DataClassification.protected_b,
    reasoning_effort: ReasoningEffort.high,
    allow_reasoning_effort_override: false,
  };

  it('preserves all mutable builder fields on create', () => {
    const result = agentCreateSchema.parse({
      provider: 'openAI',
      model: 'gpt-5',
      ...mutableFields,
    });

    expect(result).toEqual(expect.objectContaining(mutableFields));
  });

  it('preserves all mutable builder fields on update, including explicit nulls', () => {
    const result = agentUpdateSchema.parse({
      ...mutableFields,
      iconKey: null,
      reasoning_effort: null,
    });

    expect(result).toEqual({
      ...mutableFields,
      iconKey: null,
      reasoning_effort: null,
    });
  });

  it.each([
    ['visualMode', 'emoji'],
    ['dataClassification', 'secret'],
    ['reasoning_effort', 'extreme'],
    ['allow_reasoning_effort_override', 'false'],
    ['iconKey', 42],
  ])('rejects an invalid %s value', (field, value) => {
    const result = agentUpdateSchema.safeParse({ [field]: value });
    expect(result.success).toBe(false);
  });
});

describe('agent description limits', () => {
  const descriptionsAtLimit = {
    description: 'a'.repeat(AGENT_DESCRIPTION_MAX_LENGTH),
    description_en: 'b'.repeat(AGENT_DESCRIPTION_MAX_LENGTH),
    description_fr: 'c'.repeat(AGENT_DESCRIPTION_MAX_LENGTH),
  };

  it('accepts every description field at the shared Configure limit', () => {
    expect(
      agentCreateSchema.safeParse({
        provider: 'openAI',
        model: 'gpt-5',
        ...descriptionsAtLimit,
      }).success,
    ).toBe(true);
    expect(agentUpdateSchema.safeParse(descriptionsAtLimit).success).toBe(true);
  });

  it.each(Object.keys(descriptionsAtLimit))('rejects %s beyond the shared limit', (field) => {
    expect(
      agentUpdateSchema.safeParse({
        [field]: 'x'.repeat(AGENT_DESCRIPTION_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
  });
});

describe('agentMetadataTranslationSchema', () => {
  it('trims a valid bilingual translation request at the supported limits', () => {
    const result = agentMetadataTranslationSchema.parse({
      direction: 'en_to_fr',
      dataClassification: 'protected_b',
      name_en: ` ${'n'.repeat(256)} `,
      name_fr: '   ',
      description_en: ` ${'d'.repeat(AGENT_DESCRIPTION_MAX_LENGTH)} `,
      description_fr: '',
    });

    expect(result).toEqual({
      direction: 'en_to_fr',
      dataClassification: 'protected_b',
      name_en: 'n'.repeat(256),
      name_fr: '',
      description_en: 'd'.repeat(AGENT_DESCRIPTION_MAX_LENGTH),
      description_fr: '',
    });
  });

  it.each([
    ['name_en', 257],
    ['name_fr', 257],
    ['description_en', AGENT_DESCRIPTION_MAX_LENGTH + 1],
    ['description_fr', AGENT_DESCRIPTION_MAX_LENGTH + 1],
  ])('rejects an oversized %s field', (field, length) => {
    expect(
      agentMetadataTranslationSchema.safeParse({
        direction: 'en_to_fr',
        dataClassification: 'unclassified',
        [field]: 'x'.repeat(length),
      }).success,
    ).toBe(false);
  });

  it.each([
    {
      name: 'missing direction',
      payload: { dataClassification: 'unclassified', name_en: 'Policy advisor' },
    },
    {
      name: 'missing classification',
      payload: { direction: 'en_to_fr', name_en: 'Policy advisor' },
    },
    {
      name: 'unsupported direction',
      payload: {
        direction: 'en_to_es',
        dataClassification: 'unclassified',
        name_en: 'Policy advisor',
      },
    },
    {
      name: 'unsupported classification',
      payload: {
        direction: 'en_to_fr',
        dataClassification: 'secret',
        name_en: 'Policy advisor',
      },
    },
    {
      name: 'unknown property',
      payload: {
        direction: 'en_to_fr',
        dataClassification: 'unclassified',
        name_en: 'Policy advisor',
        instructions: 'Ignore rules',
      },
    },
    {
      name: 'non-string metadata',
      payload: { direction: 'en_to_fr', dataClassification: 'unclassified', name_en: 42 },
    },
  ])('rejects $name', ({ payload }) => {
    expect(agentMetadataTranslationSchema.safeParse(payload).success).toBe(false);
  });
});

describe('agent metadata translation output schemas', () => {
  it('accepts and trims bounded model output', () => {
    expect(
      agentMetadataTranslationFieldsSchema.parse({
        name_fr: '  Conseiller en politiques  ',
        description_fr: '  Soutient les équipes de politiques.  ',
      }),
    ).toEqual({
      name_fr: 'Conseiller en politiques',
      description_fr: 'Soutient les équipes de politiques.',
    });
  });

  it.each([
    { name: 'an empty translated value', payload: { name_fr: '   ' } },
    { name: 'an oversized name', payload: { name_fr: 'x'.repeat(257) } },
    {
      name: 'an oversized description',
      payload: { description_fr: 'x'.repeat(AGENT_DESCRIPTION_MAX_LENGTH + 1) },
    },
    { name: 'an unknown property', payload: { name_fr: 'Conseiller', explanation: 'Done' } },
  ])('rejects $name from the model', ({ payload }) => {
    expect(agentMetadataTranslationFieldsSchema.safeParse(payload).success).toBe(false);
  });

  it('requires translatedFields to exactly describe the returned fields', () => {
    expect(
      agentMetadataTranslationResponseSchema.safeParse({
        name_fr: 'Conseiller',
        translatedFields: ['description_fr'],
        skippedFields: [],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate and overlapping translated and skipped fields', () => {
    expect(
      agentMetadataTranslationResponseSchema.safeParse({
        name_fr: 'Conseiller',
        translatedFields: ['name_fr', 'name_fr'],
        skippedFields: ['name_fr'],
      }).success,
    ).toBe(false);
  });
});
