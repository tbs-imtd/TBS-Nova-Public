import { QueryClient } from '@tanstack/react-query';
import { QueryKeys } from 'librechat-data-provider';
import { syncStartupClassificationPolicies } from '../classificationPolicies';

import type t from 'librechat-data-provider';

const buildResponse = (protectedBEnabled: boolean): t.TAdminClassificationPoliciesResponse => ({
  policies: {
    protected_b: {
      enabled: protectedBEnabled,
      allowedModels: { openAI: ['gpt-4'] },
      allowedTools: ['file_search'],
      allowActions: true,
      defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
    },
    unclassified: {
      enabled: true,
      allowedModels: {},
      allowedTools: ['web_search'],
      allowActions: true,
      defaultAgentId: null,
    },
  },
  cabinetConfidenceCaveatEnabled: false,
  updatedAt: null,
  updatedBy: null,
  updatedByName: null,
  updatedByEmail: null,
  availableModels: {},
  availableTools: [],
});

const buildStartupConfig = (overrides: Partial<t.TStartupConfig> = {}): t.TStartupConfig => ({
  appTitle: 'LibreChat',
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
  registrationEnabled: true,
  socialLoginEnabled: false,
  passwordResetEnabled: true,
  emailEnabled: true,
  showBirthdayIcon: false,
  helpAndFaqURL: '',
  sharedLinksEnabled: false,
  publicSharedLinksEnabled: false,
  allowAccountDeletion: false,
  ...overrides,
});

describe('syncStartupClassificationPolicies', () => {
  it('updates authenticated startup config cache entries', () => {
    const queryClient = new QueryClient();
    const startupKey = [QueryKeys.startupConfig, true, 'default'];

    queryClient.setQueryData<t.TStartupConfig>(
      startupKey,
      buildStartupConfig({
        protectedB: {
          enabled: false,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        classificationPolicies: buildResponse(false).policies,
      }),
    );

    syncStartupClassificationPolicies(queryClient, buildResponse(true));

    expect(queryClient.getQueryData<t.TStartupConfig>(startupKey)).toEqual(
      expect.objectContaining({
        protectedB: expect.objectContaining({
          enabled: true,
          allowedModels: { openAI: ['gpt-4'] },
        }),
        classificationPolicies: expect.objectContaining({
          protected_b: expect.objectContaining({
            enabled: true,
          }),
        }),
      }),
    );
  });
});
