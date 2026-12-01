const { Tools } = require('librechat-data-provider');
const {
  AgentClusterPersistenceError,
  buildAgentClusterPlan,
  persistAgentCluster,
} = require('./AgentBuilderClusterService');

const createId = (draftKey) => `agent_${draftKey}`;

const makeDraft = (draftKey, overrides = {}) => {
  const { subagents: subagentOverrides = {}, ...draftOverrides } = overrides;
  return {
    draft_key: draftKey,
    name_en: `${draftKey} EN`,
    name_fr: `${draftKey} FR`,
    description_en: `${draftKey} description EN`,
    description_fr: `${draftKey} description FR`,
    instructions: `${draftKey} instructions`,
    conversation_starters: [`Start ${draftKey}`],
    dataClassification: 'unclassified',
    category: 'analysis',
    provider: 'azureOpenAI',
    model: 'gpt-5.4',
    execute_code: false,
    web_search: false,
    file_search: false,
    artifacts: '',
    end_after_tools: false,
    hide_sequential_outputs: false,
    visualMode: 'category',
    iconKey: '',
    reasoning_effort: null,
    allow_reasoning_effort_override: true,
    model_parameters: { max_output_tokens: null },
    recursion_limit: null,
    support_contact: null,
    tools: [],
    tool_options: {},
    skills_enabled: false,
    skills: null,
    ...draftOverrides,
    subagents: {
      enabled: false,
      allowSelf: false,
      agent_ids: [],
      ...subagentOverrides,
    },
  };
};

const makeBundle = ({
  draftKeys = ['primary'],
  drafts,
  relationships = [],
  rootDraftKey = 'primary',
} = {}) => ({
  data_classification: 'unclassified',
  runtime_defaults: {
    provider: 'azureOpenAI',
    model: 'gpt-5.4',
  },
  root_draft_key: rootDraftKey,
  drafts: drafts ?? draftKeys.map((draftKey) => makeDraft(draftKey)),
  relationships,
});

const getPatch = (plan, draftKey) =>
  plan.relationshipPatches.find((patch) => patch.draftKey === draftKey);

describe('buildAgentClusterPlan', () => {
  it('maps every base field and expands enabled capability tools', () => {
    const draft = makeDraft('primary', {
      name_en: 'Policy Lead',
      name_fr: 'Responsable des politiques',
      description_en: 'English description',
      description_fr: 'Description francaise',
      instructions: 'Use authoritative sources.',
      conversation_starters: ['Summarize the evidence', 'Compare the options'],
      dataClassification: 'protected_b',
      category: 'policy',
      provider: 'azureOpenAI',
      model: 'gpt-5.4',
      execute_code: true,
      web_search: true,
      file_search: true,
      artifacts: 'shadcnui',
      end_after_tools: true,
      hide_sequential_outputs: true,
      visualMode: 'icon',
      iconKey: 'shield-check',
      reasoning_effort: 'high',
      allow_reasoning_effort_override: false,
      model_parameters: { max_output_tokens: 4096 },
      recursion_limit: 12,
      support_contact: { name: 'Service Desk', email: 'service@example.gc.ca' },
      tools: ['custom_tool', Tools.execute_code, 'custom_tool'],
      tool_options: {
        custom_tool: {
          defer_loading: true,
          allowed_callers: ['direct'],
        },
      },
      skills_enabled: true,
      skills: ['skill_a', 'skill_a', 'skill_b'],
      subagents: {
        enabled: true,
        allowSelf: true,
        agent_ids: ['agent_existing', 'agent_existing'],
      },
    });

    const plan = buildAgentClusterPlan(makeBundle({ drafts: [draft] }), createId);

    expect(plan.rootId).toBe('agent_primary');
    expect(plan.draftIdByKey).toEqual({ primary: 'agent_primary' });
    expect(plan.nodes).toHaveLength(1);
    expect(plan.nodes[0]).toEqual({
      draftKey: 'primary',
      id: 'agent_primary',
      basePayload: {
        id: 'agent_primary',
        name: 'Policy Lead',
        name_en: 'Policy Lead',
        name_fr: 'Responsable des politiques',
        description: 'English description',
        description_en: 'English description',
        description_fr: 'Description francaise',
        instructions: 'Use authoritative sources.',
        conversation_starters: ['Summarize the evidence', 'Compare the options'],
        dataClassification: 'protected_b',
        category: 'policy',
        provider: 'azureOpenAI',
        model: 'gpt-5.4',
        model_parameters: {
          max_output_tokens: 4096,
          maxOutputTokens: 4096,
          max_tokens: 4096,
        },
        tools: ['custom_tool', Tools.execute_code, Tools.file_search, Tools.web_search],
        tool_options: {
          custom_tool: {
            defer_loading: true,
            allowed_callers: ['direct'],
          },
        },
        artifacts: 'shadcnui',
        end_after_tools: true,
        hide_sequential_outputs: true,
        visualMode: 'icon',
        iconKey: 'shield-check',
        reasoning_effort: 'high',
        allow_reasoning_effort_override: false,
        recursion_limit: 12,
        support_contact: { name: 'Service Desk', email: 'service@example.gc.ca' },
        skills_enabled: true,
        skills: ['skill_a', 'skill_b'],
        subagents: {
          enabled: true,
          allowSelf: true,
          agent_ids: [],
        },
      },
    });
    expect(getPatch(plan, 'primary').data.subagents).toEqual({
      enabled: true,
      allowSelf: true,
      agent_ids: ['agent_existing'],
    });
  });

  it('maps routed, subagent, and ordered chain relationships to their owning draft', () => {
    const relationships = [
      {
        from_draft_key: 'primary',
        to_kind: 'draft',
        to_ref: 'researcher',
        edge_type: 'handoff',
        description: 'Research the issue',
        prompt: 'Collect authoritative evidence.',
        promptKey: 'research',
        excludeResults: false,
      },
      {
        from_draft_key: 'primary',
        to_kind: 'draft',
        to_ref: 'researcher',
        edge_type: 'handoff',
        description: 'Duplicate is ignored',
      },
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_existing',
        edge_type: 'direct',
      },
      {
        from_draft_key: 'primary',
        to_kind: 'draft',
        to_ref: 'researcher',
        edge_type: 'subagent',
      },
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_existing',
        edge_type: 'subagent',
      },
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_existing',
        edge_type: 'subagent',
      },
      {
        from_draft_key: 'primary',
        to_kind: 'draft',
        to_ref: 'editor',
        edge_type: 'chain',
        order: 2,
      },
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_chain_existing',
        edge_type: 'chain',
        order: 1,
      },
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_chain_existing',
        edge_type: 'chain',
        order: 1,
      },
    ];
    const primary = makeDraft('primary', {
      subagents: {
        enabled: false,
        allowSelf: true,
        agent_ids: ['agent_existing'],
      },
    });
    const plan = buildAgentClusterPlan(
      makeBundle({
        drafts: [primary, makeDraft('researcher'), makeDraft('editor')],
        relationships,
      }),
      createId,
    );

    expect(getPatch(plan, 'primary')).toEqual({
      draftKey: 'primary',
      id: 'agent_primary',
      data: {
        edges: [
          {
            from: 'agent_primary',
            to: 'agent_researcher',
            edgeType: 'handoff',
            description: 'Research the issue',
            prompt: 'Collect authoritative evidence.',
            promptKey: 'research',
            excludeResults: false,
          },
          {
            from: 'agent_primary',
            to: 'agent_existing',
            edgeType: 'direct',
          },
        ],
        agent_ids: ['agent_chain_existing', 'agent_editor'],
        subagents: {
          enabled: true,
          allowSelf: true,
          agent_ids: ['agent_existing', 'agent_researcher'],
        },
      },
    });
    expect(getPatch(plan, 'researcher').data).toEqual({
      edges: [],
      agent_ids: [],
      subagents: {
        enabled: false,
        allowSelf: false,
        agent_ids: [],
      },
    });
    expect(getPatch(plan, 'editor').data).toEqual({
      edges: [],
      agent_ids: [],
      subagents: {
        enabled: false,
        allowSelf: false,
        agent_ids: [],
      },
    });
  });

  it('keeps explicitly selected capability tools when their convenience flags are disabled', () => {
    const draft = makeDraft('primary', {
      tools: [Tools.execute_code, Tools.file_search, Tools.web_search],
    });

    const plan = buildAgentClusterPlan(makeBundle({ drafts: [draft] }), createId);

    expect(plan.nodes[0].basePayload.tools).toEqual([
      Tools.execute_code,
      Tools.file_search,
      Tools.web_search,
    ]);
  });

  it.each([
    ['unknown root draft', makeBundle({ rootDraftKey: 'missing' }), 'Unknown root draft: missing'],
    [
      'unknown relationship source',
      makeBundle({
        relationships: [
          {
            from_draft_key: 'missing',
            to_kind: 'draft',
            to_ref: 'primary',
            edge_type: 'handoff',
          },
        ],
      }),
      'Unknown draft relationship source: missing',
    ],
    [
      'unknown draft target',
      makeBundle({
        relationships: [
          {
            from_draft_key: 'primary',
            to_kind: 'draft',
            to_ref: 'missing',
            edge_type: 'handoff',
          },
        ],
      }),
      'Unknown draft relationship target: missing',
    ],
    [
      'unsupported target kind',
      makeBundle({
        relationships: [
          {
            from_draft_key: 'primary',
            to_kind: 'external',
            to_ref: 'agent_external',
            edge_type: 'handoff',
          },
        ],
      }),
      'Unsupported relationship target kind: external',
    ],
    [
      'unsupported relationship type',
      makeBundle({
        relationships: [
          {
            from_draft_key: 'primary',
            to_kind: 'existing_agent',
            to_ref: 'agent_existing',
            edge_type: 'parallel',
          },
        ],
      }),
      'Unsupported relationship type: parallel',
    ],
    [
      'order on a non-chain relationship',
      makeBundle({
        relationships: [
          {
            from_draft_key: 'primary',
            to_kind: 'existing_agent',
            to_ref: 'agent_existing',
            edge_type: 'direct',
            order: 1,
          },
        ],
      }),
      'Only chain relationships can include order',
    ],
  ])('rejects an %s', (_name, bundle, expectedMessage) => {
    expect(() => buildAgentClusterPlan(bundle, createId)).toThrow(expectedMessage);
  });

  it.each([undefined, -1, 1.5, 101])('rejects invalid chain order %s', (order) => {
    const relationship = {
      from_draft_key: 'primary',
      to_kind: 'existing_agent',
      to_ref: 'agent_existing',
      edge_type: 'chain',
      ...(order === undefined ? {} : { order }),
    };

    expect(() =>
      buildAgentClusterPlan(makeBundle({ relationships: [relationship] }), createId),
    ).toThrow('Chain relationships require an order');
  });

  it('rejects duplicate chain orders assigned to different targets', () => {
    const relationships = [
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_one',
        edge_type: 'chain',
        order: 1,
      },
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_two',
        edge_type: 'chain',
        order: 1,
      },
    ];

    expect(() => buildAgentClusterPlan(makeBundle({ relationships }), createId)).toThrow(
      'Duplicate chain order: 1',
    );
  });

  it('rejects a chain target assigned conflicting orders', () => {
    const relationships = [
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_existing',
        edge_type: 'chain',
        order: 1,
      },
      {
        from_draft_key: 'primary',
        to_kind: 'existing_agent',
        to_ref: 'agent_existing',
        edge_type: 'chain',
        order: 2,
      },
    ];

    expect(() => buildAgentClusterPlan(makeBundle({ relationships }), createId)).toThrow(
      'Duplicate chain target: agent_existing',
    );
  });

  it('rejects duplicate draft keys before allocating or persisting a plan', () => {
    const bundle = makeBundle({
      drafts: [makeDraft('primary'), makeDraft('primary')],
    });

    expect(() => buildAgentClusterPlan(bundle, createId)).toThrow('Duplicate draft key: primary');
  });

  it('rejects duplicate or invalid generated agent identities', () => {
    const bundle = makeBundle({ draftKeys: ['primary', 'child'] });

    expect(() => buildAgentClusterPlan(bundle, () => 'agent_same')).toThrow(
      'Duplicate generated agent identity: agent_same',
    );
    expect(() => buildAgentClusterPlan(bundle, () => '')).toThrow(
      'Invalid generated agent identity for primary',
    );
  });
});

describe('persistAgentCluster', () => {
  it('creates every base draft before applying relationship patches', async () => {
    const events = [];
    const createDraft = jest.fn(async (payload) => {
      events.push(`create:${payload.id}`);
      expect(payload).not.toHaveProperty('edges');
      expect(payload).not.toHaveProperty('agent_ids');
      expect(payload.subagents.agent_ids).toEqual([]);
      return { ...payload, persistencePhase: 'created' };
    });
    const updateRelationships = jest.fn(async (id, data) => {
      events.push(`update:${id}`);
      return { id, ...data, persistencePhase: 'updated' };
    });
    const rollbackDraft = jest.fn();
    const resolvedBundle = makeBundle({
      draftKeys: ['primary', 'child'],
      relationships: [
        {
          from_draft_key: 'primary',
          to_kind: 'draft',
          to_ref: 'child',
          edge_type: 'handoff',
        },
      ],
    });

    const result = await persistAgentCluster({
      resolvedBundle,
      createDraft,
      updateRelationships,
      rollbackDraft,
      createId,
    });

    expect(events).toEqual([
      'create:agent_primary',
      'create:agent_child',
      'update:agent_primary',
      'update:agent_child',
    ]);
    expect(updateRelationships).toHaveBeenNthCalledWith(
      1,
      'agent_primary',
      expect.objectContaining({
        edges: [
          {
            from: 'agent_primary',
            to: 'agent_child',
            edgeType: 'handoff',
          },
        ],
      }),
    );
    expect(result).toEqual({
      rootAgent: expect.objectContaining({
        id: 'agent_primary',
        persistencePhase: 'updated',
      }),
      agents: [
        expect.objectContaining({
          id: 'agent_primary',
          persistencePhase: 'updated',
        }),
        expect.objectContaining({
          id: 'agent_child',
          persistencePhase: 'updated',
        }),
      ],
      draftIdByKey: {
        primary: 'agent_primary',
        child: 'agent_child',
      },
    });
    expect(rollbackDraft).not.toHaveBeenCalled();
  });

  it('rolls back a mismatched create response and prior drafts in reverse order', async () => {
    const events = [];
    const createDraft = jest.fn(async (payload) => {
      events.push(`create:${payload.id}`);
      return payload.id === 'agent_child' ? { ...payload, id: 'agent_wrong' } : payload;
    });
    const updateRelationships = jest.fn();
    const rollbackDraft = jest.fn(async (agent) => {
      events.push(`rollback:${agent.id}`);
    });

    const operation = persistAgentCluster({
      resolvedBundle: makeBundle({ draftKeys: ['primary', 'child'] }),
      createDraft,
      updateRelationships,
      rollbackDraft,
      createId,
    });

    await expect(operation).rejects.toMatchObject({
      name: 'AgentClusterPersistenceError',
      code: 'cluster_create_failed',
      statusCode: 500,
      createdAgentIds: ['agent_primary', 'agent_wrong'],
      rollbackFailures: [],
      cause: expect.objectContaining({
        message:
          'Created agent identity mismatch for child: expected agent_child, received agent_wrong',
      }),
    });
    expect(events).toEqual([
      'create:agent_primary',
      'create:agent_child',
      'rollback:agent_wrong',
      'rollback:agent_primary',
    ]);
    expect(updateRelationships).not.toHaveBeenCalled();
  });

  it('rolls back all created drafts when an update response has the wrong identity', async () => {
    const createDraft = jest.fn(async (payload) => payload);
    const updateRelationships = jest.fn(async (id) =>
      id === 'agent_child' ? { id: 'agent_wrong' } : { id },
    );
    const rollbackDraft = jest.fn();

    const operation = persistAgentCluster({
      resolvedBundle: makeBundle({ draftKeys: ['primary', 'child'] }),
      createDraft,
      updateRelationships,
      rollbackDraft,
      createId,
    });

    await expect(operation).rejects.toMatchObject({
      code: 'cluster_create_failed',
      createdAgentIds: ['agent_primary', 'agent_child'],
      cause: expect.objectContaining({
        message:
          'Updated agent identity mismatch for child: expected agent_child, received agent_wrong',
      }),
    });
    expect(rollbackDraft.mock.calls.map(([agent]) => agent.id)).toEqual([
      'agent_child',
      'agent_primary',
    ]);
  });

  it('rolls back successful creates in reverse order after a later create fails', async () => {
    const createFailure = new Error('create failed');
    const createDraft = jest.fn(async (payload) => {
      if (payload.id === 'agent_third') {
        throw createFailure;
      }
      return payload;
    });
    const updateRelationships = jest.fn();
    const rollbackDraft = jest.fn();

    const operation = persistAgentCluster({
      resolvedBundle: makeBundle({ draftKeys: ['primary', 'second', 'third'] }),
      createDraft,
      updateRelationships,
      rollbackDraft,
      createId,
    });

    await expect(operation).rejects.toMatchObject({
      code: 'cluster_create_failed',
      createdAgentIds: ['agent_primary', 'agent_second'],
      cause: createFailure,
    });
    expect(rollbackDraft.mock.calls.map(([agent]) => agent.id)).toEqual([
      'agent_second',
      'agent_primary',
    ]);
    expect(updateRelationships).not.toHaveBeenCalled();
  });

  it('rolls back every created draft in reverse order after an update fails', async () => {
    const updateFailure = new Error('update failed');
    const createDraft = jest.fn(async (payload) => payload);
    const updateRelationships = jest.fn(async (id) => {
      if (id === 'agent_second') {
        throw updateFailure;
      }
      return { id };
    });
    const rollbackDraft = jest.fn();

    const operation = persistAgentCluster({
      resolvedBundle: makeBundle({ draftKeys: ['primary', 'second', 'third'] }),
      createDraft,
      updateRelationships,
      rollbackDraft,
      createId,
    });

    await expect(operation).rejects.toMatchObject({
      code: 'cluster_create_failed',
      createdAgentIds: ['agent_primary', 'agent_second', 'agent_third'],
      cause: updateFailure,
    });
    expect(updateRelationships.mock.calls.map(([id]) => id)).toEqual([
      'agent_primary',
      'agent_second',
    ]);
    expect(rollbackDraft.mock.calls.map(([agent]) => agent.id)).toEqual([
      'agent_third',
      'agent_second',
      'agent_primary',
    ]);
  });

  it('reports every rollback failure while continuing reverse cleanup', async () => {
    const updateFailure = new Error('relationship update failed');
    const createDraft = jest.fn(async (payload) => payload);
    const updateRelationships = jest.fn(async () => {
      throw updateFailure;
    });
    const rollbackDraft = jest.fn(async (agent) => {
      if (agent.id === 'agent_third') {
        throw new Error('third delete failed');
      }
      if (agent.id === 'agent_primary') {
        throw 'primary delete failed';
      }
    });

    const operation = persistAgentCluster({
      resolvedBundle: makeBundle({ draftKeys: ['primary', 'second', 'third'] }),
      createDraft,
      updateRelationships,
      rollbackDraft,
      createId,
    });

    await expect(operation).rejects.toEqual(
      expect.objectContaining({
        name: 'AgentClusterPersistenceError',
        message: 'Agent cluster creation failed and rollback was incomplete',
        code: 'rollback_incomplete',
        statusCode: 500,
        createdAgentIds: ['agent_primary', 'agent_second', 'agent_third'],
        rollbackFailures: [
          {
            agentId: 'agent_third',
            message: 'third delete failed',
          },
          {
            agentId: 'agent_primary',
            message: 'primary delete failed',
          },
        ],
        cause: updateFailure,
      }),
    );
    expect(rollbackDraft.mock.calls.map(([agent]) => agent.id)).toEqual([
      'agent_third',
      'agent_second',
      'agent_primary',
    ]);
  });

  it('preserves nested orphan diagnostics while rolling back earlier drafts', async () => {
    const aclFailure = new Error('remote owner grant failed');
    const nestedFailure = new AgentClusterPersistenceError(
      'Draft creation failed and cleanup was incomplete',
      {
        cause: aclFailure,
        code: 'rollback_incomplete',
        createdAgentIds: ['agent_child'],
        rollbackFailures: [
          {
            agentId: 'agent_child',
            message: 'orphan delete failed',
          },
        ],
      },
    );
    const createDraft = jest.fn(async (payload) => {
      if (payload.id === 'agent_child') {
        throw nestedFailure;
      }
      return payload;
    });
    const rollbackDraft = jest.fn();

    const operation = persistAgentCluster({
      resolvedBundle: makeBundle({ draftKeys: ['primary', 'child'] }),
      createDraft,
      updateRelationships: jest.fn(),
      rollbackDraft,
      createId,
    });

    await expect(operation).rejects.toMatchObject({
      code: 'rollback_incomplete',
      createdAgentIds: ['agent_primary', 'agent_child'],
      rollbackFailures: [
        {
          agentId: 'agent_child',
          message: 'orphan delete failed',
        },
      ],
      cause: nestedFailure,
    });
    expect(rollbackDraft.mock.calls.map(([agent]) => agent.id)).toEqual(['agent_primary']);
  });

  it('combines nested and outer rollback failures in cleanup order', async () => {
    const nestedFailure = new AgentClusterPersistenceError(
      'Draft creation failed and cleanup was incomplete',
      {
        cause: new Error('agent ACL grant failed'),
        code: 'rollback_incomplete',
        createdAgentIds: ['agent_third'],
        rollbackFailures: [
          {
            agentId: 'agent_third',
            message: 'third delete failed',
          },
        ],
      },
    );
    const createDraft = jest.fn(async (payload) => {
      if (payload.id === 'agent_third') {
        throw nestedFailure;
      }
      return payload;
    });
    const rollbackDraft = jest.fn(async (agent) => {
      if (agent.id === 'agent_primary') {
        throw new Error('primary delete failed');
      }
    });

    const operation = persistAgentCluster({
      resolvedBundle: makeBundle({ draftKeys: ['primary', 'second', 'third'] }),
      createDraft,
      updateRelationships: jest.fn(),
      rollbackDraft,
      createId,
    });

    await expect(operation).rejects.toMatchObject({
      message: 'Agent cluster creation failed and rollback was incomplete',
      code: 'rollback_incomplete',
      createdAgentIds: ['agent_primary', 'agent_second', 'agent_third'],
      rollbackFailures: [
        {
          agentId: 'agent_third',
          message: 'third delete failed',
        },
        {
          agentId: 'agent_primary',
          message: 'primary delete failed',
        },
      ],
      cause: nestedFailure,
    });
    expect(rollbackDraft.mock.calls.map(([agent]) => agent.id)).toEqual([
      'agent_second',
      'agent_primary',
    ]);
  });

  it('uses the dedicated persistence error type for fully rolled-back failures', async () => {
    const operation = persistAgentCluster({
      resolvedBundle: makeBundle(),
      createDraft: jest.fn(async (payload) => payload),
      updateRelationships: jest.fn(async () => {
        throw new Error('update failed');
      }),
      rollbackDraft: jest.fn(),
      createId,
    });

    await expect(operation).rejects.toBeInstanceOf(AgentClusterPersistenceError);
    await expect(operation).rejects.toThrow(
      'Agent cluster creation failed and all created agents were rolled back',
    );
  });
});
