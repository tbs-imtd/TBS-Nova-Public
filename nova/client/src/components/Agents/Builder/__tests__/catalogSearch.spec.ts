import {
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  AGENT_DRAFT_V1_EXAMPLE,
  agentDraftBundleV1Schema,
} from 'librechat-data-provider';
import { getCatalogSearchSeed, replaceCatalogSearchReference } from '../ChatCreator/catalogSearch';
import type {
  AgentBuilderCatalogSearchItemV1,
  AgentBuilderReferenceResolutionV1,
  AgentDraftBundleV1,
} from 'librechat-data-provider';

const createBundle = (): AgentDraftBundleV1 =>
  agentDraftBundleV1Schema.parse({
    schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
    data_classification: 'unclassified',
    root_draft_key: 'primary',
    drafts: [structuredClone(AGENT_DRAFT_V1_EXAMPLE)],
    relationships: [],
  });

const replace = (
  bundle: AgentDraftBundleV1,
  kind: AgentBuilderReferenceResolutionV1['kind'],
  path: string,
  item: AgentBuilderCatalogSearchItemV1,
) =>
  replaceCatalogSearchReference(
    bundle,
    {
      kind,
      path,
    },
    item,
  );

describe('Agent Builder catalog search repair', () => {
  test('decodes reserved search selectors and prefers visible labels', () => {
    expect(getCatalogSearchSeed({ ref: 'search:policy%20research' })).toBe('policy research');
    expect(getCatalogSearchSeed({ ref: 'search:recherche stratégique' })).toBe(
      'recherche stratégique',
    );
    expect(getCatalogSearchSeed({ ref: 'search:ignored', label: 'Evidence Researcher' })).toBe(
      'Evidence Researcher',
    );
  });

  test('replaces category and icon selectors', () => {
    const bundle = createBundle();
    bundle.drafts[0].catalog.category = { ref: 'search:finance' };
    bundle.drafts[0].direct.visual_identity = {
      mode: 'icon',
      icon_ref: 'search:wallet',
    };

    const withCategory = replace(bundle, 'category', 'drafts.0.catalog.category', {
      ref: 'category:finance',
      label: 'Finance',
    });
    expect(withCategory?.drafts[0].catalog.category).toEqual({
      ref: 'category:finance',
      label: 'Finance',
    });

    const withIcon = replace(
      withCategory as AgentDraftBundleV1,
      'icon',
      'drafts.0.direct.visual_identity.icon_ref',
      {
        ref: 'icon:wallet',
        label: 'Wallet',
      },
    );
    expect(withIcon?.drafts[0].direct.visual_identity.icon_ref).toBe('icon:wallet');
  });

  test('replaces tool, MCP, skill, and subagent selectors without dropping options', () => {
    const bundle = createBundle();
    const draft = bundle.drafts[0];
    draft.catalog.tool_refs = [{ ref: 'search:research', kind: 'builtin', rationale: 'Needed' }];
    draft.catalog.mcp_tool_refs = [
      {
        server_ref: 'search:server',
        tool_ref: 'search:tool',
        rationale: 'Needed',
        options: { defer_loading: true },
      },
    ];
    draft.catalog.skills = {
      mode: 'selected',
      refs: [{ ref: 'search:briefing', rationale: 'Needed' }],
    };
    draft.catalog.subagents = {
      enabled: true,
      allow_self: false,
      refs: [{ ref: 'search:critic', rationale: 'Needed' }],
    };

    const withTool = replace(bundle, 'tool', 'drafts.0.catalog.tool_refs.0', {
      ref: 'tool:web_search',
      label: 'Web search',
      kind: 'builtin',
    }) as AgentDraftBundleV1;
    const withMcp = replace(withTool, 'mcp_tool', 'drafts.0.catalog.mcp_tool_refs.0', {
      ref: 'mcp:server:tool',
      server_ref: 'mcp-server:server',
      tool_ref: 'mcp:server:tool',
      label: 'MCP tool',
    }) as AgentDraftBundleV1;
    const withSkill = replace(withMcp, 'skill', 'drafts.0.catalog.skills.refs.0', {
      ref: 'skill:briefing-id',
      label: 'Briefing skill',
      required_capabilities: [],
    }) as AgentDraftBundleV1;
    const withSubagent = replace(withSkill, 'subagent', 'drafts.0.catalog.subagents.refs.0', {
      ref: 'agent:critic-id',
      label: 'Risk critic',
      data_classification: 'unclassified',
    });

    expect(withSubagent?.drafts[0].catalog.tool_refs[0]).toEqual(
      expect.objectContaining({ ref: 'tool:web_search', rationale: 'Needed' }),
    );
    expect(withSubagent?.drafts[0].catalog.mcp_tool_refs[0]).toEqual(
      expect.objectContaining({
        server_ref: 'mcp-server:server',
        tool_ref: 'mcp:server:tool',
        options: { defer_loading: true },
      }),
    );
    expect(withSubagent?.drafts[0].catalog.skills.refs[0].ref).toBe('skill:briefing-id');
    expect(withSubagent?.drafts[0].catalog.subagents.refs[0].ref).toBe('agent:critic-id');
  });

  test('replaces existing-agent relationship selectors', () => {
    const bundle = createBundle();
    const draft = bundle.drafts[0];
    draft.transactional.relationship_intent = 'bundle';
    bundle.relationships = [
      {
        from: { kind: 'draft', ref: 'primary' },
        to: { kind: 'existing_agent', ref: 'search:reviewer' },
        edge_type: 'handoff',
      },
    ];

    const withRelationship = replace(bundle, 'subagent', 'relationships.0.to', {
      ref: 'agent:reviewer-id',
      label: 'Policy reviewer',
      data_classification: 'unclassified',
    });

    expect(withRelationship?.relationships[0].to).toEqual({
      kind: 'existing_agent',
      ref: 'agent:reviewer-id',
    });
  });
});
