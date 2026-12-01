import { renderHook, waitFor } from '@testing-library/react';
import { EModelEndpoint, LocalStorageKeys } from 'librechat-data-provider';
import type { TStartupConfig } from 'librechat-data-provider';

import { AGENT_IDS } from '~/constants/agents';
import useSelectorEffects from './useSelectorEffects';

const mockSetOptionModel = jest.fn();
const mockSetOptionAgentId = jest.fn();

jest.mock('~/hooks/Conversations/useSetIndexOptions', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    setOption: jest.fn((param: string) => {
      if (param === 'model') {
        return mockSetOptionModel;
      }

      if (param === 'agent_id') {
        return mockSetOptionAgentId;
      }

      return jest.fn();
    }),
  })),
}));

describe('useSelectorEffects agent fallback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it('uses a visible user agent instead of the retired Nova or Protected B agent', async () => {
    localStorage.setItem(`${LocalStorageKeys.AGENT_ID_PREFIX}0`, AGENT_IDS.PROTECTED_B_DEFAULT);
    const customAgentId = 'agent-user-created';

    renderHook(() =>
      useSelectorEffects({
        index: 0,
        agentsMap: {
          [AGENT_IDS.DEFAULT]: {
            id: AGENT_IDS.DEFAULT,
            dataClassification: 'unclassified',
          } as never,
          [customAgentId]: {
            id: customAgentId,
            dataClassification: 'unclassified',
          } as never,
          [AGENT_IDS.PROTECTED_B_DEFAULT]: {
            id: AGENT_IDS.PROTECTED_B_DEFAULT,
            dataClassification: 'protected_b',
          } as never,
        },
        assistantsMap: {},
        conversation: {
          conversationId: 'existing-convo',
          endpoint: EModelEndpoint.agents,
          classificationMode: 'unclassified',
          classification: 'unclassified',
          dataClassification: 'unclassified',
          agent_id: null,
        } as never,
        setSelectedValues: jest.fn(),
        startupConfig: {
          appTitle: 'Nova',
          socialLogins: [],
          discordLoginEnabled: false,
          facebookLoginEnabled: false,
          githubLoginEnabled: false,
          googleLoginEnabled: false,
          openidLoginEnabled: false,
          appleLoginEnabled: false,
          samlLoginEnabled: false,
          openidLabel: '',
          openidImageUrl: '',
          openidAutoRedirect: false,
          samlLabel: '',
          samlImageUrl: '',
          serverDomain: '',
          emailLoginEnabled: true,
          registrationEnabled: false,
          socialLoginEnabled: false,
          passwordResetEnabled: false,
          emailEnabled: false,
          showBirthdayIcon: false,
          helpAndFaqURL: '',
          sharedLinksEnabled: false,
          publicSharedLinksEnabled: false,
          allowAccountDeletion: false,
          protectedB: {
            enabled: true,
            allowedModels: {},
            allowedTools: [],
            defaultAgentId: AGENT_IDS.PROTECTED_B_DEFAULT,
          },
          modelSpecs: {
            interactionModeDefaults: {
              chat: 'tbs-nova-terra',
            },
          },
        } satisfies TStartupConfig,
      }),
    );

    await waitFor(() => expect(mockSetOptionAgentId).toHaveBeenCalledWith(customAgentId));
    expect(mockSetOptionAgentId).not.toHaveBeenCalledWith(AGENT_IDS.DEFAULT);
    expect(mockSetOptionAgentId).not.toHaveBeenCalledWith(AGENT_IDS.PROTECTED_B_DEFAULT);
  });
});
