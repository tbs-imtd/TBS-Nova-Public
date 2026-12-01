import { EModelEndpoint } from 'librechat-data-provider';
import {
  getNewChatDefaultFromSelection,
  getNewChatDefaultLabel,
  isSelectedNewChatDefault,
  resolveNewChatDefaultPreset,
} from '../newChatDefault';

describe('newChatDefault utils', () => {
  const localize = (key: string) => {
    if (key === 'com_ui_new_chat_default_none') {
      return 'TBS Nova';
    }

    return key;
  };

  it('maps model picker selections to explicit defaults', () => {
    expect(
      getNewChatDefaultFromSelection({
        endpoint: EModelEndpoint.agents,
        model: 'agent-1',
        modelSpec: '',
      }),
    ).toEqual({
      type: 'agent',
      agentId: 'agent-1',
    });

    expect(
      getNewChatDefaultFromSelection({
        endpoint: EModelEndpoint.openAI,
        model: 'gpt-4o',
        modelSpec: '',
      }),
    ).toEqual({
      type: 'model',
      endpoint: EModelEndpoint.openAI,
      model: 'gpt-4o',
    });

    expect(
      getNewChatDefaultFromSelection({
        endpoint: EModelEndpoint.openAI,
        model: '',
        modelSpec: 'nova-spec',
      }),
    ).toEqual({
      type: 'spec',
      specName: 'nova-spec',
    });
  });

  it('matches a saved default against the current picker selection', () => {
    expect(
      isSelectedNewChatDefault(
        { type: 'agent', agentId: 'agent-1' },
        {
          endpoint: EModelEndpoint.agents,
          model: 'agent-1',
          modelSpec: '',
        },
      ),
    ).toBe(true);

    expect(
      isSelectedNewChatDefault(
        { type: 'model', endpoint: EModelEndpoint.openAI, model: 'gpt-4o' },
        {
          endpoint: EModelEndpoint.openAI,
          model: 'gpt-4o-mini',
          modelSpec: '',
        },
      ),
    ).toBe(false);
  });

  it('formats a readable label for the saved default', () => {
    expect(
      getNewChatDefaultLabel({
        newChatDefault: { type: 'agent', agentId: 'agent-1' },
        localize,
        agentsMap: {
          'agent-1': {
            id: 'agent-1',
            name: 'My Agent',
          },
        } as never,
      }),
    ).toBe('My Agent');

    expect(
      getNewChatDefaultLabel({
        newChatDefault: {
          type: 'model',
          endpoint: EModelEndpoint.openAI,
          model: 'gpt-4o',
        },
        localize,
      }),
    ).toBe('gpt-4o (openAI)');
  });

  it('resolves a valid saved default into a preset', () => {
    expect(
      resolveNewChatDefaultPreset({
        newChatDefault: { type: 'agent', agentId: 'agent-1' },
        agentsMap: {
          'agent-1': {
            id: 'agent-1',
            name: 'My Agent',
          },
        } as never,
      }),
    ).toEqual({
      status: 'valid',
      preset: {
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent-1',
      },
    });
  });

  it('marks missing saved defaults as invalid', () => {
    expect(
      resolveNewChatDefaultPreset({
        newChatDefault: { type: 'agent', agentId: 'missing-agent' },
        agentsMap: {},
      }),
    ).toEqual({
      status: 'invalid',
    });
  });

  it('retires the legacy Nova agent when governed Chat model specs are configured', () => {
    expect(
      resolveNewChatDefaultPreset({
        newChatDefault: { type: 'agent', agentId: 'agent_NOVA_v1_2026' },
        agentsMap: {
          agent_NOVA_v1_2026: {
            id: 'agent_NOVA_v1_2026',
            name: 'TBS Nova',
          },
        } as never,
        startupConfig: {
          modelSpecs: {
            interactionModeDefaults: {
              chat: 'tbs-nova-terra',
            },
          },
        } as never,
      }),
    ).toEqual({
      status: 'invalid',
    });
  });

  it('does not restore a Protected B agent as an Unclassified new-chat default', () => {
    expect(
      resolveNewChatDefaultPreset({
        newChatDefault: { type: 'agent', agentId: 'agent-protected' },
        agentsMap: {
          'agent-protected': {
            id: 'agent-protected',
            name: 'Protected B Agent',
            dataClassification: 'protected_b',
          },
        } as never,
        startupConfig: {
          protectedB: {
            enabled: true,
            allowedModels: {},
            allowedTools: [],
            allowActions: false,
            defaultAgentId: 'agent-protected',
          },
        } as never,
      }),
    ).toEqual({
      status: 'invalid',
    });
  });

  it('does not restore a model excluded by the Unclassified policy', () => {
    expect(
      resolveNewChatDefaultPreset({
        newChatDefault: {
          type: 'model',
          endpoint: EModelEndpoint.openAI,
          model: 'gpt-retired',
        },
        endpointsConfig: {
          [EModelEndpoint.openAI]: {},
        } as never,
        modelsConfig: {
          [EModelEndpoint.openAI]: ['gpt-approved', 'gpt-retired'],
        } as never,
        startupConfig: {
          classificationPolicies: {
            unclassified: {
              enabled: true,
              allowedModels: {
                [EModelEndpoint.openAI]: ['gpt-approved'],
              },
              allowedTools: [],
              allowActions: false,
              defaultAgentId: null,
            },
          },
        } as never,
      }),
    ).toEqual({
      status: 'invalid',
    });
  });

  it('marks saved spec defaults invalid when the backing model is no longer available', () => {
    expect(
      resolveNewChatDefaultPreset({
        newChatDefault: { type: 'spec', specName: 'nova-spec' },
        modelSpecs: [
          {
            name: 'nova-spec',
            label: 'Nova Spec',
            preset: {
              endpoint: EModelEndpoint.openAI,
              model: 'gpt-4o',
            },
          },
        ] as never,
        endpointsConfig: {
          [EModelEndpoint.openAI]: {},
        } as never,
        modelsConfig: {
          [EModelEndpoint.openAI]: ['gpt-4o-mini'],
        } as never,
      }),
    ).toEqual({
      status: 'invalid',
    });
  });
});
