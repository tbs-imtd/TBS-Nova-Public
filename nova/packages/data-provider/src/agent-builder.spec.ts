import {
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  AGENT_DRAFT_V1_EXAMPLE,
  AGENT_DRAFT_V1_VERSION,
  agentBuilderClarificationToolInputV1Schema,
  agentBuilderDraftResolutionResultV1Schema,
  agentBuilderCatalogSearchResultV1Schema,
  agentDraftBundleV1Schema,
  agentDraftV1Schema,
  getAgentMaxOutputTokens,
  normalizeAgentMaxOutputTokens,
} from './agent-builder';
import { AGENT_DESCRIPTION_MAX_LENGTH } from './config';
import { DataClassification } from './schemas';

describe('AgentDraftV1 contract', () => {
  const createDraft = () => agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);

  test('rejects an oversized draft array with a bounded, structured validation issue', () => {
    const result = agentDraftBundleV1Schema.safeParse({
      schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
      data_classification: DataClassification.unclassified,
      root_draft_key: 'primary',
      drafts: Array.from({ length: 26 }, (_, index) => ({
        ...createDraft(),
        draft_key: `draft-${index}`,
      })),
      relationships: [],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({ code: 'too_big', path: ['drafts'], maximum: 25 }),
      );
    }
  });

  test('accepts the governed single-agent example', () => {
    expect(agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE)).toEqual(AGENT_DRAFT_V1_EXAMPLE);
    expect(AGENT_DRAFT_V1_EXAMPLE.catalog.category).toBeNull();
  });

  test('accepts up to 500 custom-agent steps and rejects values outside the contract', () => {
    const draft = createDraft();
    draft.direct.recursion_limit = 500;
    expect(agentDraftV1Schema.parse(draft).direct.recursion_limit).toBe(500);

    for (const limit of [501, 0, -1, 50.5]) {
      draft.direct.recursion_limit = limit;
      expect(agentDraftV1Schema.safeParse(draft).success).toBe(false);
    }
  });

  test('rejects unversioned and unknown fields', () => {
    const unversioned = { ...AGENT_DRAFT_V1_EXAMPLE };
    delete (unversioned as Partial<typeof unversioned>).schema_version;

    expect(agentDraftV1Schema.safeParse(unversioned).success).toBe(false);
    expect(
      agentDraftV1Schema.safeParse({
        ...AGENT_DRAFT_V1_EXAMPLE,
        schema_version: AGENT_DRAFT_V1_VERSION,
        provider: 'azureOpenAI',
      }).success,
    ).toBe(false);
  });

  test('makes all-accessible skill semantics explicit and rejects ambiguous references', () => {
    const allAccessible = createDraft();
    allAccessible.catalog.skills = { mode: 'all_accessible', refs: [] };
    expect(agentDraftV1Schema.safeParse(allAccessible).success).toBe(true);

    allAccessible.catalog.skills.refs = [{ ref: 'untrusted-skill' }];
    expect(agentDraftV1Schema.safeParse(allAccessible).success).toBe(false);
  });

  test('normalizes common model aliases to least-privilege plan values', () => {
    const selectedSkillDraft = createDraft();
    const selectedSkillResult = agentDraftV1Schema.parse({
      ...selectedSkillDraft,
      catalog: {
        ...selectedSkillDraft.catalog,
        skills: { mode: 'enabled', refs: [{ ref: 'skill:plain-language' }] },
      },
      post_create: {
        ...selectedSkillDraft.post_create,
        visibility_intent: 'shared_team',
      },
    });
    expect(selectedSkillResult.catalog.skills).toEqual({
      mode: 'selected',
      refs: [{ ref: 'skill:plain-language' }],
    });
    expect(selectedSkillResult.post_create.visibility_intent).toBe('team');

    const noSkillDraft = createDraft();
    const noSkillResult = agentDraftV1Schema.parse({
      ...noSkillDraft,
      catalog: {
        ...noSkillDraft.catalog,
        skills: { mode: 'enabled', refs: [] },
      },
    });
    expect(noSkillResult.catalog.skills).toEqual({ mode: 'disabled', refs: [] });
  });

  test('requires disabled subagents to have an empty delegation configuration', () => {
    const draft = createDraft();
    draft.catalog.subagents = {
      enabled: false,
      allow_self: true,
      refs: [],
    };

    expect(agentDraftV1Schema.safeParse(draft).success).toBe(false);
  });

  test('keeps regular tool configuration visible by rejecting hidden tool options', () => {
    const draft = createDraft();

    expect(
      agentDraftV1Schema.safeParse({
        ...draft,
        catalog: {
          ...draft.catalog,
          tool_refs: [
            {
              ref: 'tool:example',
              kind: 'builtin',
              options: { defer_loading: true },
            },
          ],
        },
      }).success,
    ).toBe(false);
  });

  test('captures new action and avatar setup as typed post-create work', () => {
    const draft = createDraft();
    draft.post_create = {
      ...draft.post_create,
      avatar_upload_requested: true,
      avatar_notes: 'Use the approved program mark.',
      action_setup_requests: [
        {
          name: 'Notify the program owner',
          setup_notes: 'Add and authenticate the approved notification API after creation.',
        },
      ],
    };

    expect(agentDraftV1Schema.safeParse(draft).success).toBe(true);

    draft.post_create.avatar_upload_requested = false;
    expect(agentDraftV1Schema.safeParse(draft).success).toBe(false);
  });

  test('rejects action tools as direct catalog attachments', () => {
    const draft = createDraft();

    expect(
      agentDraftV1Schema.safeParse({
        ...draft,
        catalog: {
          ...draft.catalog,
          tool_refs: [{ ref: 'tool:action', kind: 'action' }],
        },
      }).success,
    ).toBe(false);
  });

  test('validates stable draft references in bundles', () => {
    const primary = createDraft();
    const critic = createDraft();
    critic.draft_key = 'critic';
    primary.transactional.relationship_intent = 'bundle';
    critic.transactional.relationship_intent = 'bundle';

    const bundle = agentDraftBundleV1Schema.parse({
      schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
      data_classification: DataClassification.unclassified,
      root_draft_key: 'primary',
      drafts: [primary, critic],
      relationships: [
        {
          from: { kind: 'draft', ref: 'primary' },
          to: { kind: 'draft', ref: 'critic' },
          edge_type: 'handoff',
        },
      ],
    });

    bundle.relationships[0].to.ref = 'missing';
    expect(agentDraftBundleV1Schema.safeParse(bundle).success).toBe(false);
  });

  test('rejects mixed-classification bundles', () => {
    const primary = createDraft();
    const protectedDraft = createDraft();
    protectedDraft.draft_key = 'protected';
    protectedDraft.direct.data_classification = DataClassification.protected_b;

    expect(
      agentDraftBundleV1Schema.safeParse({
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: 'primary',
        drafts: [primary, protectedDraft],
        relationships: [],
      }).success,
    ).toBe(false);
  });

  test('requires newly drafted relationship sources', () => {
    const primary = createDraft();
    const critic = createDraft();
    critic.draft_key = 'critic';
    primary.transactional.relationship_intent = 'bundle';
    critic.transactional.relationship_intent = 'bundle';

    expect(
      agentDraftBundleV1Schema.safeParse({
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: 'primary',
        drafts: [primary, critic],
        relationships: [
          {
            from: { kind: 'existing_agent', ref: 'agent:existing' },
            to: { kind: 'draft', ref: 'critic' },
            edge_type: 'handoff',
          },
        ],
      }).success,
    ).toBe(false);
  });

  test('rejects duplicate relationship identities even when metadata differs', () => {
    const primary = createDraft();
    const critic = createDraft();
    critic.draft_key = 'critic';
    primary.transactional.relationship_intent = 'bundle';
    critic.transactional.relationship_intent = 'bundle';
    const relationship = {
      from: { kind: 'draft' as const, ref: 'primary' },
      to: { kind: 'draft' as const, ref: 'critic' },
      edge_type: 'handoff' as const,
    };

    expect(
      agentDraftBundleV1Schema.safeParse({
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: 'primary',
        drafts: [primary, critic],
        relationships: [
          { ...relationship, prompt: 'First prompt' },
          { ...relationship, prompt: 'Conflicting prompt' },
        ],
      }).success,
    ).toBe(false);
  });

  test('rejects same-endpoint self relationships', () => {
    const primary = createDraft();
    primary.transactional.relationship_intent = 'bundle';

    expect(
      agentDraftBundleV1Schema.safeParse({
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: 'primary',
        drafts: [primary],
        relationships: [
          {
            from: { kind: 'draft', ref: 'primary' },
            to: { kind: 'draft', ref: 'primary' },
            edge_type: 'subagent',
          },
        ],
      }).success,
    ).toBe(false);
  });

  test('enforces the runtime subagent limit across direct and relationship references', () => {
    const primary = createDraft();
    primary.catalog.subagents = {
      enabled: true,
      allow_self: false,
      refs: Array.from({ length: 10 }, (_, index) => ({
        ref: `agent:direct-${index}`,
      })),
    };
    primary.transactional.relationship_intent = 'bundle';

    expect(
      agentDraftBundleV1Schema.safeParse({
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: 'primary',
        drafts: [primary],
        relationships: [
          {
            from: { kind: 'draft', ref: 'primary' },
            to: { kind: 'existing_agent', ref: 'agent:relationship-target' },
            edge_type: 'subagent',
          },
        ],
      }).success,
    ).toBe(false);
  });

  test('bounds unique cluster resources to the exact-hydration catalog capacity', () => {
    const primary = createDraft();
    primary.catalog.skills = {
      mode: 'selected',
      refs: Array.from({ length: 100 }, (_, index) => ({
        ref: `skill:primary-${index}`,
      })),
    };
    const secondary = createDraft();
    secondary.draft_key = 'secondary';
    secondary.catalog.skills = {
      mode: 'selected',
      refs: [{ ref: 'skill:secondary' }],
    };

    expect(
      agentDraftBundleV1Schema.safeParse({
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: 'primary',
        drafts: [primary, secondary],
        relationships: [],
      }).success,
    ).toBe(false);
  });

  test('keeps bilingual descriptions within the Configure limit', () => {
    const draft = createDraft();
    draft.direct.identity.description_en = 'a'.repeat(AGENT_DESCRIPTION_MAX_LENGTH);
    draft.direct.identity.description_fr = 'b'.repeat(AGENT_DESCRIPTION_MAX_LENGTH);

    expect(agentDraftV1Schema.safeParse(draft).success).toBe(true);

    draft.direct.identity.description_en += 'a';
    expect(agentDraftV1Schema.safeParse(draft).success).toBe(false);
  });
});

describe('agent max-output-token compatibility', () => {
  test('prefers the canonical field and mirrors it to every provider alias', () => {
    expect(
      normalizeAgentMaxOutputTokens({
        max_output_tokens: 4096,
        maxOutputTokens: 3072,
        max_tokens: 2048,
      }),
    ).toEqual({
      max_output_tokens: 4096,
      maxOutputTokens: 4096,
      max_tokens: 4096,
    });
  });

  test('falls back through camel-case and legacy aliases and preserves null auto-selection', () => {
    expect(getAgentMaxOutputTokens({ maxOutputTokens: 3072, max_tokens: 2048 })).toBe(3072);
    expect(getAgentMaxOutputTokens({ max_tokens: 2048 })).toBe(2048);
    expect(normalizeAgentMaxOutputTokens({ max_output_tokens: null })).toEqual({
      max_output_tokens: null,
      maxOutputTokens: null,
      max_tokens: null,
    });
  });
});

describe('Agent Builder resolution bounds', () => {
  test('accepts repeated schema-valid references beyond the previous 1,000-entry cap', () => {
    const bundle = {
      schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
      data_classification: DataClassification.unclassified,
      root_draft_key: 'primary',
      drafts: [agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE)],
      relationships: [],
    };
    const result = {
      status: 'blocked',
      bundle,
      resolutions: Array.from({ length: 1_100 }, (_, index) => ({
        kind: 'skill',
        ref: `skill:${index}`,
        status: 'resolved',
        resolved_ref: `skill-${index}`,
      })),
      issues: [],
      resolved: null,
    };

    expect(agentBuilderDraftResolutionResultV1Schema.safeParse(result).success).toBe(true);
  });
});

describe('Agent Builder catalog search contract', () => {
  test('accepts an unencoded 200-character Unicode search selector', () => {
    const draft = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
    draft.catalog.category = { ref: `search:${'é'.repeat(200)}` };

    expect(agentDraftV1Schema.safeParse(draft).success).toBe(true);
  });

  test('accepts a bounded classification-scoped search result', () => {
    expect(
      agentBuilderCatalogSearchResultV1Schema.parse({
        data_classification: DataClassification.protected_b,
        kind: 'skill',
        query: 'briefing',
        items: [
          {
            ref: 'skill:briefing-id',
            label: 'Briefing Note',
            description: 'Creates briefing notes',
            required_capabilities: ['execute_code'],
          },
        ],
        truncated: false,
      }),
    ).toEqual(
      expect.objectContaining({
        kind: 'skill',
        items: [expect.objectContaining({ ref: 'skill:briefing-id' })],
      }),
    );
  });

  test('rejects oversized result sets and unsupported metadata', () => {
    const result = {
      data_classification: DataClassification.unclassified,
      kind: 'tool',
      query: 'search',
      items: Array.from({ length: 21 }, (_, index) => ({
        ref: `tool:${index}`,
        label: `Tool ${index}`,
        kind: 'builtin',
      })),
      truncated: true,
    };

    expect(agentBuilderCatalogSearchResultV1Schema.safeParse(result).success).toBe(false);
    expect(
      agentBuilderCatalogSearchResultV1Schema.safeParse({
        ...result,
        items: [{ ref: 'tool:one', label: 'Tool one', hidden: true }],
      }).success,
    ).toBe(false);
  });
});

describe('Agent Builder clarification contract', () => {
  const clarification = {
    questions: [
      {
        id: 'primary_job',
        question: 'What should the agent mainly do?',
        selection_type: 'single' as const,
        options: [
          { id: 'triage', label: 'Triage requests' },
          { id: 'both', label: 'Triage and answer questions', recommended: true },
        ],
        allow_other: true,
      },
    ],
  };

  test('accepts a bounded choice question', () => {
    expect(agentBuilderClarificationToolInputV1Schema.parse(clarification)).toEqual(clarification);
  });

  test('rejects duplicate option IDs and multiple recommendations', () => {
    const invalid = structuredClone(clarification);
    invalid.questions[0].options = [
      { id: 'same', label: 'First', recommended: true },
      { id: 'same', label: 'Second', recommended: true },
    ];

    expect(agentBuilderClarificationToolInputV1Schema.safeParse(invalid).success).toBe(false);
  });

  test('rejects more than two questions', () => {
    expect(
      agentBuilderClarificationToolInputV1Schema.safeParse({
        questions: Array.from({ length: 3 }, (_, index) => ({
          ...clarification.questions[0],
          id: `question_${index}`,
        })),
      }).success,
    ).toBe(false);
  });
});
