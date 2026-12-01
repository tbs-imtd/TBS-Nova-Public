/**
 * @jest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FormProvider, useForm } from 'react-hook-form';
import {
  AGENT_DRAFT_V1_VERSION,
  DataClassification,
  ReasoningEffort,
} from 'librechat-data-provider';

import type {
  AgentBuilderDraftResolutionResultV1,
  AgentDraftBundleV1,
  AgentDraftV1,
} from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { getDefaultAgentFormValues } from '~/utils';
import { extractAgentBuilderConfig, useConfigExtractor } from '../ChatCreator/useConfigExtractor';

type ExtractorMessage = {
  role: 'user' | 'assistant';
  content: string;
  isIncomplete?: boolean;
};

const APPLY_TEST_LABEL = 'apply';
const DISCARD_TEST_LABEL = 'discard';
const RESTAGE_TEST_LABEL = 'restage';
const REPAIR_BOTH_TEST_LABEL = 'repair both';

const draft: AgentDraftV1 = {
  schema_version: AGENT_DRAFT_V1_VERSION,
  draft_key: 'primary',
  direct: {
    identity: {
      name_en: 'Policy Helper',
      name_fr: 'Assistant aux politiques',
      description_en: 'Summarizes TBS policy documents.',
      description_fr: 'Résume les documents de politique du SCT.',
    },
    instructions: 'Use {source} and answer in plain language.',
    conversation_starters: ['Summarize this policy'],
    data_classification: DataClassification.unclassified,
    capabilities: {
      execute_code: false,
      web_search: true,
      file_search: false,
      artifacts: 'disabled',
      end_after_tools: true,
      hide_sequential_outputs: true,
    },
    visual_identity: {
      mode: 'icon',
      icon_ref: 'icon:shield-check',
    },
    reasoning: {
      effort: ReasoningEffort.high,
      allow_user_override: false,
    },
    model_parameters: {
      max_output_tokens: 4096,
    },
    recursion_limit: 12,
    support_contact: {
      name: 'Policy Support',
      email: 'policy@example.gc.ca',
    },
  },
  catalog: {
    category: { ref: 'category:general', label: 'General' },
    tool_refs: [],
    mcp_tool_refs: [],
    skills: {
      mode: 'selected',
      refs: [{ ref: 'skill:policy', label: 'Policy Skill' }],
    },
    subagents: {
      enabled: true,
      allow_self: false,
      refs: [{ ref: 'agent:critic', label: 'Risk Critic' }],
    },
  },
  transactional: {
    relationship_intent: 'none',
  },
  post_create: {
    knowledge_sources_requested: true,
    file_uploads_requested: false,
    avatar_upload_requested: false,
    visibility_intent: 'private',
    publication_requested: false,
    action_setup_requests: [],
    notes: ['Attach the approved policy library after creation.'],
  },
};

function resolveBundle(bundle: AgentDraftBundleV1): AgentBuilderDraftResolutionResultV1 {
  return {
    status: 'resolved',
    bundle,
    resolutions: [
      {
        kind: 'category',
        ref: 'category:general',
        status: 'resolved',
        resolved_ref: 'general',
        label: 'General',
      },
      {
        kind: 'icon',
        ref: 'icon:shield-check',
        status: 'resolved',
        resolved_ref: 'shield-check',
        label: 'Shield',
      },
      {
        kind: 'skill',
        ref: 'skill:policy',
        status: 'resolved',
        resolved_ref: 'skill_policy',
        label: 'Policy Skill',
      },
      {
        kind: 'subagent',
        ref: 'agent:critic',
        status: 'resolved',
        resolved_ref: 'agent_critic',
        label: 'Risk Critic',
      },
    ],
    issues: [],
    resolved: {
      data_classification: DataClassification.unclassified,
      root_draft_key: 'primary',
      runtime_defaults: {
        provider: 'openAI',
        model: 'gpt-4.1',
      },
      drafts: [
        {
          draft_key: 'primary',
          name_en: draft.direct.identity.name_en,
          name_fr: draft.direct.identity.name_fr,
          description_en: draft.direct.identity.description_en,
          description_fr: draft.direct.identity.description_fr,
          instructions: draft.direct.instructions,
          conversation_starters: draft.direct.conversation_starters,
          dataClassification: DataClassification.unclassified,
          category: 'general',
          provider: 'openAI',
          model: 'gpt-4.1',
          execute_code: false,
          web_search: true,
          file_search: false,
          artifacts: '',
          end_after_tools: true,
          hide_sequential_outputs: true,
          visualMode: 'icon',
          iconKey: 'shield-check',
          reasoning_effort: ReasoningEffort.high,
          allow_reasoning_effort_override: false,
          model_parameters: {
            max_output_tokens: 4096,
            max_tokens: 4096,
          },
          recursion_limit: 12,
          support_contact: {
            name: 'Policy Support',
            email: 'policy@example.gc.ca',
          },
          tools: [],
          tool_options: {},
          skills_enabled: true,
          skills: ['skill_policy'],
          subagents: {
            enabled: true,
            allowSelf: false,
            agent_ids: ['agent_critic'],
          },
        },
      ],
      relationships: [],
    },
  };
}

function ExtractorHarness({
  messages,
  initialValues,
  resolver = async (bundle) => resolveBundle(bundle),
}: {
  messages: ExtractorMessage[];
  initialValues?: Partial<AgentForm>;
  resolver?: (bundle: AgentDraftBundleV1) => Promise<AgentBuilderDraftResolutionResultV1>;
}) {
  const methods = useForm<AgentForm>({
    defaultValues: {
      ...getDefaultAgentFormValues(),
      ...initialValues,
    },
    mode: 'onChange',
  });
  const extractor = useConfigExtractor(messages, {
    isStreaming: false,
    selectedClassification: 'unclassified',
    form: methods,
    resolveDraftBundle: resolver,
  });
  const values = methods.watch();

  return (
    <FormProvider {...methods}>
      <p data-testid="stage-status">{extractor.stagedConfig?.status ?? 'none'}</p>
      <p data-testid="dirty-status">{String(methods.formState.isDirty)}</p>
      <pre data-testid="form-values">{JSON.stringify(values)}</pre>
      <button type="button" onClick={() => void extractor.applyStagedConfig()}>
        {APPLY_TEST_LABEL}
      </button>
      <button type="button" onClick={extractor.discardStagedConfig}>
        {DISCARD_TEST_LABEL}
      </button>
      <button
        type="button"
        onClick={() => {
          const currentBundle = extractor.stagedConfig?.extracted.bundle;
          if (currentBundle == null) {
            return;
          }
          const resolution = resolveBundle(currentBundle);
          extractor.restageResolution({
            ...resolution,
            status: 'blocked',
            issues: [
              {
                code: 'AGENT_BUILDER_REFERENCE_UNRESOLVED',
                severity: 'error',
                path: 'drafts.0.catalog.skills.refs.0',
                message: 'The selected skill is no longer available.',
                requires_user_action: true,
              },
            ],
            resolved: null,
          });
        }}
      >
        {RESTAGE_TEST_LABEL}
      </button>
      <button
        type="button"
        onClick={() => {
          void extractor.repairCatalogReference(
            { kind: 'category', path: 'drafts.0.catalog.category' },
            {
              ref: 'category:policy',
              label: 'Policy',
            },
          );
          void extractor.repairCatalogReference(
            { kind: 'skill', path: 'drafts.0.catalog.skills.refs.0' },
            {
              ref: 'skill:research',
              label: 'Research Skill',
              required_capabilities: [],
            },
          );
        }}
      >
        {REPAIR_BOTH_TEST_LABEL}
      </button>
    </FormProvider>
  );
}

const draftMessage: ExtractorMessage = {
  role: 'assistant',
  content: `The description can include {curly braces} safely.

\`\`\`json
${JSON.stringify(draft, null, 2)}
\`\`\``,
};

describe('useConfigExtractor', () => {
  it('stages a resolved draft without changing the form until the user applies it', async () => {
    render(<ExtractorHarness messages={[draftMessage]} />);

    await waitFor(() => {
      expect(screen.getByTestId('stage-status')).toHaveTextContent('ready');
    });
    let values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;
    expect(values.name_en).toBe('');
    expect(screen.getByTestId('dirty-status')).toHaveTextContent('false');

    fireEvent.click(screen.getByText(APPLY_TEST_LABEL));

    await waitFor(() => {
      expect(screen.getByTestId('stage-status')).toHaveTextContent('applied');
    });
    values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;
    expect(values.name_en).toBe('Policy Helper');
    expect(values.conversation_starters).toEqual(['Summarize this policy']);
    expect(values.skills).toEqual(['skill_policy']);
    expect(values.subagents?.agent_ids).toEqual(['agent_critic']);
    expect(values.end_after_tools).toBe(true);
    expect(values.hide_sequential_outputs).toBe(true);
    expect(values.model_parameters).toEqual(
      expect.objectContaining({
        max_output_tokens: 4096,
        max_tokens: 4096,
      }),
    );
    expect(screen.getByTestId('dirty-status')).toHaveTextContent('true');
  });

  it('clears pre-existing routed and chain relationships when applying a standalone draft', async () => {
    render(
      <ExtractorHarness
        messages={[draftMessage]}
        initialValues={{
          agent_ids: ['agent_chain'],
          edges: [{ from: 'self_placeholder', to: 'agent_handoff', edgeType: 'handoff' }],
        }}
      />,
    );
    await screen.findByText('ready');

    fireEvent.click(screen.getByText(APPLY_TEST_LABEL));

    await waitFor(() => {
      expect(screen.getByTestId('stage-status')).toHaveTextContent('applied');
    });
    const values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;
    expect(values.agent_ids).toEqual([]);
    expect(values.edges).toEqual([]);
  });

  it('discards a staged draft without changing the form', async () => {
    render(<ExtractorHarness messages={[draftMessage]} />);
    await screen.findByText('ready');

    fireEvent.click(screen.getByText(DISCARD_TEST_LABEL));

    expect(screen.getByTestId('stage-status')).toHaveTextContent('none');
    const values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;
    expect(values.name_en).toBe('');
    expect(screen.getByTestId('dirty-status')).toHaveTextContent('false');
  });

  it('blocks Apply when trusted resolution reports an unresolved reference', async () => {
    const resolver = jest.fn(async (bundle: AgentDraftBundleV1) => ({
      ...resolveBundle(bundle),
      status: 'blocked' as const,
      resolved: null,
      issues: [
        {
          code: 'skill_unresolved',
          severity: 'error' as const,
          path: 'drafts.0.catalog.skills.refs.0',
          message: 'Policy Skill could not be resolved.',
          requires_user_action: true,
        },
      ],
    }));
    render(<ExtractorHarness messages={[draftMessage]} resolver={resolver} />);

    await waitFor(() => {
      expect(screen.getByTestId('stage-status')).toHaveTextContent('blocked');
    });
    fireEvent.click(screen.getByText(APPLY_TEST_LABEL));

    const values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;
    expect(values.name_en).toBe('');
  });

  it('restages a server-refreshed cluster resolution against the current bundle', async () => {
    render(<ExtractorHarness messages={[draftMessage]} />);
    await screen.findByText('ready');

    fireEvent.click(screen.getByText(RESTAGE_TEST_LABEL));

    expect(screen.getByTestId('stage-status')).toHaveTextContent('blocked');
  });

  it('composes rapid catalog repairs on the latest staged bundle', async () => {
    const resolvedBundles: AgentDraftBundleV1[] = [];
    const resolver = jest.fn(async (bundle: AgentDraftBundleV1) => {
      resolvedBundles.push(bundle);
      return {
        ...resolveBundle(bundle),
        status: 'blocked' as const,
        resolved: null,
      };
    });
    render(<ExtractorHarness messages={[draftMessage]} resolver={resolver} />);
    await screen.findByText('blocked');

    fireEvent.click(screen.getByText(REPAIR_BOTH_TEST_LABEL));

    await waitFor(() => {
      expect(resolver).toHaveBeenCalledTimes(3);
    });
    const latestBundle = resolvedBundles.at(-1);
    expect(latestBundle?.drafts[0].catalog.category?.ref).toBe('category:policy');
    expect(latestBundle?.drafts[0].catalog.skills.refs[0].ref).toBe('skill:research');
  });

  it('refuses to apply a trusted payload whose canonical root differs from the bundle root', async () => {
    const resolver = jest.fn(async (bundle: AgentDraftBundleV1) => {
      const resolution = resolveBundle(bundle);
      if (resolution.resolved == null) {
        throw new Error('Expected a resolved test payload');
      }

      return {
        ...resolution,
        resolved: {
          ...resolution.resolved,
          root_draft_key: 'different-root',
        },
      };
    });
    render(<ExtractorHarness messages={[draftMessage]} resolver={resolver} />);

    await screen.findByText('error');
    fireEvent.click(screen.getByText(APPLY_TEST_LABEL));

    expect(screen.getByTestId('stage-status')).toHaveTextContent('error');
    const values = JSON.parse(screen.getByTestId('form-values').textContent ?? '{}') as AgentForm;
    expect(values.name_en).toBe('');
  });

  it('does not resolve or stage a valid draft from an incomplete stream', () => {
    const resolver = jest.fn(resolveBundle);
    render(
      <ExtractorHarness messages={[{ ...draftMessage, isIncomplete: true }]} resolver={resolver} />,
    );

    expect(screen.getByTestId('stage-status')).toHaveTextContent('none');
    expect(resolver).not.toHaveBeenCalled();
  });
});

describe('extractAgentBuilderConfig', () => {
  it('finds the validated draft after unrelated brace-delimited prose', () => {
    const extracted = extractAgentBuilderConfig(draftMessage.content);
    expect(extracted?.rootDraft.direct.instructions).toContain('{source}');
    expect(extracted?.bundle.root_draft_key).toBe('primary');
  });

  it('rejects the legacy unversioned configuration shape', () => {
    expect(
      extractAgentBuilderConfig(
        JSON.stringify({
          name_en: 'Legacy Agent',
          instructions: 'This is not the governed draft contract.',
        }),
      ),
    ).toBeNull();
  });
});
