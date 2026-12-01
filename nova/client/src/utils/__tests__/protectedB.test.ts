import {
  Constants,
  actionDelimiter,
  ClassificationMode,
  DataClassification,
} from 'librechat-data-provider';
import type { Agent, TConversation, TStartupConfig } from 'librechat-data-provider';

import { AGENT_IDS } from '~/constants/agents';
import {
  areActionsAllowedForClassification,
  applyConversationClassificationSelection,
  applyConversationClassificationToggleSelection,
  filterToolsForClassification,
  getDefaultClassificationMode,
  getAllowedModelsForClassification,
  getAllowedProvidersForClassification,
  getConversationClassificationTarget,
  getNormalizedConversationClassification,
  hasProtectedBPolicyConfig,
  hasProtectedBAttachedFile,
  isAgentAllowedForClassification,
  isClassificationEnabled,
  isConversationClassificationSelectionAllowed,
  isProtectedBExplicitlyDisabled,
  isProtectedBEnabled,
  isProtectedBConversation,
  isProtectedBConversationLocked,
  isProtectedBEndpointSelectionAllowed,
  isProtectedBOnlyTool,
  normalizeAgentModelSelectionForClassification,
  normalizeAgentToolStateForClassification,
  shouldHideProtectedBAgent,
  shouldShowKnowledgeBaseForClassification,
  shouldShowProtectedBOption,
} from '../protectedB';

type TestStartupConfig = Pick<Partial<TStartupConfig>, 'classificationPolicies' | 'protectedB'>;
type TestClassificationMode = 'auto' | 'unclassified' | 'protected_b';
type TestDataClassification = 'unclassified' | 'protected_b';
type TestConversation = Omit<
  Partial<TConversation>,
  'classificationMode' | 'classification' | 'conversationId' | 'dataClassification' | 'messages'
> & {
  classificationMode?: TestClassificationMode;
  classification?: TestDataClassification;
  conversationId?: string | Constants;
  dataClassification?: TestDataClassification;
  messages?: Array<string | { messageId: string }>;
};

const toClassificationMode = (classificationMode: TestClassificationMode) => {
  if (classificationMode === 'auto') {
    return ClassificationMode.auto;
  }

  return classificationMode === 'protected_b'
    ? ClassificationMode.protected_b
    : ClassificationMode.unclassified;
};

const toDataClassification = (dataClassification: TestDataClassification) =>
  dataClassification === 'protected_b'
    ? DataClassification.protected_b
    : DataClassification.unclassified;

const buildStartupConfig = (enabled: boolean): TestStartupConfig => ({
  classificationPolicies: {
    protected_b: {
      enabled,
      allowedModels: {},
      allowedTools: [],
      allowActions: false,
      defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
    },
    unclassified: {
      enabled: true,
      allowedModels: {},
      allowedTools: [],
      allowActions: false,
      defaultAgentId: null,
    },
  },
  protectedB: {
    enabled,
    allowedModels: {},
    allowedTools: [],
    allowActions: false,
    defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
  },
});

const buildAgent = (dataClassification: TestDataClassification): Partial<Agent> => ({
  dataClassification: toDataClassification(dataClassification),
});

const buildConversation = ({
  classificationMode,
  classification,
  conversationId,
  dataClassification,
  messages,
  ...conversation
}: TestConversation): Partial<TConversation> => ({
  ...conversation,
  ...(classificationMode != null
    ? { classificationMode: toClassificationMode(classificationMode) }
    : {}),
  ...(classification != null ? { classification: toDataClassification(classification) } : {}),
  ...(conversationId != null ? { conversationId: String(conversationId) } : {}),
  ...(dataClassification != null
    ? { dataClassification: toDataClassification(dataClassification) }
    : {}),
  ...(messages != null
    ? {
        messages: messages.map((message) =>
          typeof message === 'string' ? message : message.messageId,
        ),
      }
    : {}),
});

const buildPartialStartupConfig = (startupConfig: TestStartupConfig): TestStartupConfig =>
  startupConfig;

describe('Protected B visibility helpers', () => {
  it('reports whether Protected B is enabled in startup config', () => {
    expect(isProtectedBEnabled(buildStartupConfig(true))).toBe(true);
    expect(isProtectedBEnabled(buildStartupConfig(false))).toBe(false);
    expect(isProtectedBEnabled(null)).toBe(false);
  });

  it('distinguishes an explicit Protected B disable from missing startup config', () => {
    expect(hasProtectedBPolicyConfig(buildStartupConfig(true))).toBe(true);
    expect(hasProtectedBPolicyConfig(null)).toBe(false);
    expect(isProtectedBExplicitlyDisabled(buildStartupConfig(false))).toBe(true);
    expect(isProtectedBExplicitlyDisabled(buildStartupConfig(true))).toBe(false);
    expect(isProtectedBExplicitlyDisabled(null)).toBe(false);
  });

  it('always treats unclassified as enabled', () => {
    expect(
      isClassificationEnabled(
        buildPartialStartupConfig({
          classificationPolicies: {
            protected_b: {
              enabled: false,
              allowedModels: {},
              allowedTools: [],
              allowActions: false,
              defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
            },
            unclassified: {
              enabled: false,
              allowedModels: {},
              allowedTools: [],
              allowActions: false,
              defaultAgentId: null,
            },
          },
        }),
        'unclassified',
      ),
    ).toBe(true);
  });

  it('defaults unclassified chats to unclassified mode when Protected B is disabled', () => {
    expect(getDefaultClassificationMode(buildStartupConfig(false))).toBe('unclassified');
    expect(
      getNormalizedConversationClassification({
        startupConfig: buildStartupConfig(false),
        conversation: buildConversation({
          dataClassification: 'unclassified',
          classificationMode: 'auto',
        }),
      }),
    ).toEqual({
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    });
  });

  it('preserves explicit unclassified mode when Protected B stays enabled', () => {
    expect(
      getNormalizedConversationClassification({
        startupConfig: buildStartupConfig(true),
        conversation: buildConversation({
          dataClassification: 'unclassified',
          classificationMode: 'unclassified',
        }),
      }),
    ).toEqual({
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    });
  });

  it('uses the selected Protected B mode before the classification is committed', () => {
    expect(
      getConversationClassificationTarget({
        startupConfig: buildStartupConfig(true),
        conversation: buildConversation({
          classificationMode: 'protected_b',
          classification: 'unclassified',
          dataClassification: 'unclassified',
        }),
      }),
    ).toBe('protected_b');
  });

  it('treats explicit unclassified classification as authoritative over a Protected B agent id', () => {
    const protectedBDefaultAgentId = buildStartupConfig(true).protectedB?.defaultAgentId ?? '';
    const conversation = buildConversation({
      agent_id: protectedBDefaultAgentId,
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    });

    expect(isProtectedBConversation(conversation)).toBe(false);
    expect(
      getNormalizedConversationClassification({
        startupConfig: buildStartupConfig(true),
        conversation,
      }),
    ).toEqual({
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    });
  });

  it('shows the Protected B option when globally enabled', () => {
    expect(shouldShowProtectedBOption(buildStartupConfig(true), 'unclassified')).toBe(true);
  });

  it('keeps the Protected B option visible for existing Protected B items', () => {
    expect(shouldShowProtectedBOption(buildStartupConfig(false), 'protected_b')).toBe(true);
  });

  it('only locks Protected B conversations after a message exists', () => {
    expect(
      isProtectedBConversationLocked(
        buildConversation({
          dataClassification: 'protected_b',
          messages: [],
        }),
      ),
    ).toBe(false);

    expect(
      isProtectedBConversationLocked(
        buildConversation({
          dataClassification: 'protected_b',
          messages: [{ messageId: '1' }],
        }),
      ),
    ).toBe(true);
  });

  it('keeps persisted Protected B conversations locked when messages are omitted', () => {
    expect(
      isProtectedBConversationLocked(
        buildConversation({
          conversationId: 'convo_123',
          dataClassification: 'protected_b',
          classificationMode: 'protected_b',
        }),
      ),
    ).toBe(true);
  });

  it('allows a committed Protected B new chat to switch back to unclassified before sending', () => {
    const protectedBDefaultAgentId = buildStartupConfig(true).protectedB?.defaultAgentId ?? '';

    expect(
      applyConversationClassificationSelection({
        conversation: buildConversation({
          conversationId: Constants.NEW_CONVO,
          classificationMode: 'protected_b',
          classification: 'protected_b',
          dataClassification: 'protected_b',
          agent_id: protectedBDefaultAgentId,
        }),
        classification: 'unclassified',
        protectedBDefaultAgentId,
      }),
    ).toMatchObject({
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
      agent_id: AGENT_IDS.DEFAULT,
    });
  });

  it('prevents sent committed Protected B conversations from switching back to unclassified', () => {
    const protectedBDefaultAgentId = buildStartupConfig(true).protectedB?.defaultAgentId ?? '';

    expect(
      applyConversationClassificationSelection({
        conversation: buildConversation({
          classificationMode: 'protected_b',
          classification: 'protected_b',
          dataClassification: 'protected_b',
          agent_id: protectedBDefaultAgentId,
          messages: [{ messageId: '1' }],
        }),
        classification: 'unclassified',
        protectedBDefaultAgentId,
      }),
    ).toMatchObject({
      classificationMode: 'protected_b',
      classification: 'protected_b',
      dataClassification: 'protected_b',
      agent_id: protectedBDefaultAgentId,
    });
  });

  it('keeps a pending Protected B selection reversible until a Protected B send commits it', () => {
    const protectedBDefaultAgentId = buildStartupConfig(true).protectedB?.defaultAgentId ?? '';
    const pendingProtectedBConversation = applyConversationClassificationSelection({
      conversation: buildConversation({
        classificationMode: 'unclassified',
        classification: 'unclassified',
        dataClassification: 'unclassified',
        messages: [{ messageId: '1' }],
      }),
      classification: 'protected_b',
      protectedBDefaultAgentId,
    });

    expect(pendingProtectedBConversation).toMatchObject({
      classificationMode: 'protected_b',
      classification: 'unclassified',
      dataClassification: 'unclassified',
      agent_id: protectedBDefaultAgentId,
    });
    expect(isProtectedBConversationLocked(pendingProtectedBConversation)).toBe(false);
    expect(
      getNormalizedConversationClassification({
        startupConfig: buildStartupConfig(true),
        conversation: pendingProtectedBConversation,
      }),
    ).toEqual({
      classificationMode: 'protected_b',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    });

    expect(
      applyConversationClassificationSelection({
        conversation: pendingProtectedBConversation,
        classification: 'unclassified',
        protectedBDefaultAgentId,
      }),
    ).toMatchObject({
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
      agent_id: AGENT_IDS.DEFAULT,
    });
  });

  it('restores a saved agent selection when leaving Protected B', () => {
    const startupConfig = buildStartupConfig(true);

    expect(
      applyConversationClassificationToggleSelection({
        startupConfig,
        conversation: buildConversation({
          classificationMode: 'protected_b',
          classification: 'unclassified',
          dataClassification: 'unclassified',
          agent_id: startupConfig.protectedB?.defaultAgentId ?? '',
        }),
        classification: 'unclassified',
        unclassifiedSelection: {
          endpoint: 'agents',
          agent_id: 'agent_custom_default',
        },
      }),
    ).toMatchObject({
      endpoint: 'agents',
      agent_id: 'agent_custom_default',
      model: '',
      assistant_id: '',
      spec: null,
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    });
  });

  it('restores model, spec, and assistant defaults when leaving Protected B', () => {
    const startupConfig = buildStartupConfig(true);
    const baseConversation = buildConversation({
      classificationMode: 'protected_b',
      classification: 'unclassified',
      dataClassification: 'unclassified',
      agent_id: startupConfig.protectedB?.defaultAgentId ?? '',
    });

    expect(
      applyConversationClassificationToggleSelection({
        startupConfig,
        conversation: baseConversation,
        classification: 'unclassified',
        unclassifiedSelection: {
          endpoint: 'openAI',
          model: 'gpt-5',
        },
      }),
    ).toMatchObject({
      endpoint: 'openAI',
      agent_id: '',
      model: 'gpt-5',
      assistant_id: '',
      spec: null,
    });

    expect(
      applyConversationClassificationToggleSelection({
        startupConfig,
        conversation: baseConversation,
        classification: 'unclassified',
        unclassifiedSelection: {
          endpoint: 'openAI',
          model: 'gpt-5',
          spec: 'nova-spec',
          iconURL: 'https://example.com/icon.svg',
          modelLabel: 'Nova Spec',
        },
      }),
    ).toMatchObject({
      endpoint: 'openAI',
      agent_id: '',
      model: 'gpt-5',
      assistant_id: '',
      spec: 'nova-spec',
      iconURL: 'https://example.com/icon.svg',
      modelLabel: 'Nova Spec',
    });

    expect(
      applyConversationClassificationToggleSelection({
        startupConfig,
        conversation: baseConversation,
        classification: 'unclassified',
        unclassifiedSelection: {
          endpoint: 'assistants',
          assistant_id: 'assistant_default',
          model: 'gpt-4.1',
        },
      }),
    ).toMatchObject({
      endpoint: 'assistants',
      agent_id: '',
      model: 'gpt-4.1',
      assistant_id: 'assistant_default',
      spec: null,
    });
  });

  it('detects when a protected attachment is still present', () => {
    expect(
      hasProtectedBAttachedFile([
        { attached: true, chatClassification: 'protected_b' },
        { attached: true, chatClassification: 'unclassified' },
      ]),
    ).toBe(true);
    expect(
      hasProtectedBAttachedFile([
        { attached: false, chatClassification: 'protected_b' },
        { attached: true, chatClassification: 'unclassified' },
      ]),
    ).toBe(false);
    expect(
      hasProtectedBAttachedFile([
        { attached: true, metadata: { chatClassification: 'protected_b' } },
      ]),
    ).toBe(true);
  });

  it('blocks switching back to unclassified while a protected attachment remains', () => {
    expect(
      isConversationClassificationSelectionAllowed({
        conversation: buildConversation({
          classificationMode: 'protected_b',
          classification: 'protected_b',
          dataClassification: 'protected_b',
          messages: [],
        }),
        classification: 'unclassified',
        files: [{ attached: true, chatClassification: 'protected_b' }],
        protectedBEnabled: true,
      }),
    ).toBe(false);
  });

  it('allows switching an existing unclassified conversation to Protected B', () => {
    expect(
      isConversationClassificationSelectionAllowed({
        conversation: buildConversation({
          conversationId: 'convo_123',
          classificationMode: 'unclassified',
          classification: 'unclassified',
          dataClassification: 'unclassified',
          messages: [{ messageId: '1' }],
        }),
        classification: 'protected_b',
        protectedBEnabled: true,
      }),
    ).toBe(true);
  });

  it('blocks switching an existing Protected B conversation back to unclassified', () => {
    expect(
      isConversationClassificationSelectionAllowed({
        conversation: buildConversation({
          conversationId: 'convo_123',
          classificationMode: 'protected_b',
          classification: 'protected_b',
          dataClassification: 'protected_b',
          messages: [{ messageId: '1' }],
        }),
        classification: 'unclassified',
        protectedBEnabled: true,
      }),
    ).toBe(false);
  });

  it('hides the Protected B option for non-Protected-B items when globally disabled', () => {
    expect(shouldShowProtectedBOption(buildStartupConfig(false), 'unclassified')).toBe(false);
  });

  it('hides Protected B agents from selectors when globally disabled', () => {
    expect(shouldHideProtectedBAgent(buildStartupConfig(false), buildAgent('protected_b'))).toBe(
      true,
    );
    expect(shouldHideProtectedBAgent(buildStartupConfig(false), buildAgent('unclassified'))).toBe(
      false,
    );
    expect(shouldHideProtectedBAgent(buildStartupConfig(true), buildAgent('protected_b'))).toBe(
      false,
    );
  });

  it('treats the Protected B allowed tools list as Protected B-only', () => {
    const startupConfig = buildPartialStartupConfig({
      protectedB: {
        enabled: true,
        allowedModels: {
          openAI: ['gpt-5'],
        },
        allowedTools: ['execute_code'],
        allowActions: false,
        defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
      },
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-5'],
          },
          allowedTools: ['execute_code'],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-4.1'],
          },
          allowedTools: ['calculator'],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    });

    expect(isProtectedBOnlyTool(startupConfig, 'execute_code')).toBe(true);
    expect(isProtectedBOnlyTool(startupConfig, 'calculator')).toBe(false);
    expect(
      filterToolsForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        tools: ['execute_code', 'calculator'],
      }),
    ).toEqual(['calculator']);
    expect(
      filterToolsForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        tools: ['execute_code', 'calculator'],
      }),
    ).toEqual(['execute_code']);

    expect(
      normalizeAgentToolStateForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        tools: ['execute_code', 'calculator'],
        executeCode: true,
        fileSearch: true,
        webSearch: false,
      }),
    ).toEqual({
      tools: ['execute_code'],
      executeCode: true,
      fileSearch: false,
      webSearch: false,
    });
  });

  it('never strips file-attachment resource markers (context/ocr) regardless of the allow-list', () => {
    const startupConfig = buildPartialStartupConfig({
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: { openAI: ['gpt-5'] },
          allowedTools: ['file_search'],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: ['calculator'],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    });

    expect(
      filterToolsForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        tools: ['context', 'ocr', 'file_search', 'web_search'],
      }),
    ).toEqual(['context', 'ocr', 'file_search']);

    expect(
      filterToolsForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        tools: ['context', 'ocr', 'calculator', 'execute_code'],
      }),
    ).toEqual(['context', 'ocr', 'calculator']);
  });

  it('limits provider and model selections to Protected B-approved options', () => {
    const startupConfig = buildPartialStartupConfig({
      protectedB: {
        enabled: true,
        allowedModels: {
          openAI: ['gpt-5'],
        },
        allowedTools: ['execute_code'],
        allowActions: true,
        defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
      },
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-5'],
          },
          allowedTools: ['execute_code'],
          allowActions: true,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-4.1'],
          },
          allowedTools: ['calculator'],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    });

    expect(
      getAllowedProvidersForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        providers: ['openAI', 'azureOpenAI'],
      }),
    ).toEqual(['openAI']);
    expect(
      getAllowedModelsForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        provider: 'openAI',
        modelsByProvider: {
          openAI: ['gpt-4.1', 'gpt-5'],
        },
      }),
    ).toEqual(['gpt-5']);
    expect(
      normalizeAgentModelSelectionForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        providers: ['openAI', 'azureOpenAI'],
        modelsByProvider: {
          openAI: ['gpt-4.1', 'gpt-5'],
          azureOpenAI: ['gpt-4.1'],
        },
        provider: 'azureOpenAI',
        model: 'gpt-4.1',
      }),
    ).toEqual({
      provider: 'openAI',
      model: 'gpt-5',
    });
  });

  it('keeps agents in the matching classification picker only', () => {
    const startupConfig = buildStartupConfig(true);
    const unclassifiedAgent = {
      id: 'agent-unclassified',
      dataClassification: 'unclassified',
    } as Agent;
    const protectedBAgent = {
      id: AGENT_IDS.PROTECTED_B_DEFAULT,
      dataClassification: 'protected_b',
    } as Agent;

    expect(
      isAgentAllowedForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        agent: unclassifiedAgent,
      }),
    ).toBe(true);
    expect(
      isAgentAllowedForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        agent: protectedBAgent,
      }),
    ).toBe(false);
    expect(
      isAgentAllowedForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        agent: protectedBAgent,
      }),
    ).toBe(true);
    expect(
      isAgentAllowedForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        agent: unclassifiedAgent,
      }),
    ).toBe(false);
  });

  it('allows a configured Protected B default with legacy Unclassified metadata', () => {
    const startupConfig = buildPartialStartupConfig({
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent-custom-protected-default',
        },
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    });

    expect(
      isProtectedBEndpointSelectionAllowed({
        startupConfig,
        agent: {
          id: 'agent-custom-protected-default',
          dataClassification: 'unclassified',
        },
      }),
    ).toBe(true);
  });

  it('hides agents whose backing model is excluded by the classification policy', () => {
    const startupConfig = buildPartialStartupConfig({
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-protected'],
          },
          allowedTools: [],
          allowActions: false,
          defaultAgentId: AGENT_IDS.PROTECTED_B_DEFAULT,
        },
        unclassified: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-approved'],
          },
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    });

    expect(
      isAgentAllowedForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        agent: {
          id: 'agent-retired',
          provider: 'openAI',
          model: 'gpt-retired',
          dataClassification: 'unclassified',
        } as Agent,
      }),
    ).toBe(false);
    expect(
      isAgentAllowedForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        agent: {
          id: 'agent-approved',
          provider: 'openAI',
          model: 'gpt-approved',
          dataClassification: 'unclassified',
        } as Agent,
      }),
    ).toBe(true);
  });

  it('keeps unclassified model access open by default until an endpoint is explicitly configured', () => {
    const startupConfig = buildPartialStartupConfig({
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-5'],
          },
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: false,
          allowedModels: {
            azureOpenAI: [],
          },
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    });

    expect(
      getAllowedProvidersForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        providers: ['openAI', 'azureOpenAI'],
      }),
    ).toEqual(['openAI']);
    expect(
      getAllowedModelsForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        provider: 'openAI',
        modelsByProvider: {
          openAI: ['gpt-4.1', 'gpt-5'],
        },
      }),
    ).toEqual(['gpt-4.1', 'gpt-5']);
    expect(
      getAllowedModelsForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        provider: 'azureOpenAI',
        modelsByProvider: {
          azureOpenAI: ['gpt-4.1'],
        },
      }),
    ).toEqual([]);
  });

  it('uses explicit per-classification action settings', () => {
    const startupConfig = buildPartialStartupConfig({
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: {},
          allowedTools: ['execute_code'],
          allowActions: true,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: ['calculator'],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    });

    expect(
      areActionsAllowedForClassification({
        startupConfig,
        dataClassification: 'protected_b',
      }),
    ).toBe(true);
    expect(
      areActionsAllowedForClassification({
        startupConfig,
        dataClassification: 'unclassified',
      }),
    ).toBe(false);
    expect(
      filterToolsForClassification({
        startupConfig,
        dataClassification: 'protected_b',
        tools: ['execute_code', `get_weather${actionDelimiter}example_com`],
      }),
    ).toEqual(['execute_code', `get_weather${actionDelimiter}example_com`]);
    expect(
      filterToolsForClassification({
        startupConfig,
        dataClassification: 'unclassified',
        tools: ['calculator', `get_weather${actionDelimiter}example_com`],
      }),
    ).toEqual(['calculator']);
  });

  it('only shows Protected B knowledge bases in Protected B contexts', () => {
    expect(
      shouldShowKnowledgeBaseForClassification({
        dataClassification: 'unclassified',
        knowledgeBase: { dataClassification: 'protected_b' },
      }),
    ).toBe(false);
    expect(
      shouldShowKnowledgeBaseForClassification({
        dataClassification: 'protected_b',
        knowledgeBase: { dataClassification: 'protected_b' },
      }),
    ).toBe(true);
    expect(
      shouldShowKnowledgeBaseForClassification({
        dataClassification: 'protected_b',
        knowledgeBase: { dataClassification: 'unclassified' },
      }),
    ).toBe(false);
  });
});
