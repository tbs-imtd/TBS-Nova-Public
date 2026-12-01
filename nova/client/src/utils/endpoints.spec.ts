import { Constants, EModelEndpoint, getEndpointField } from 'librechat-data-provider';
import type { TEndpointsConfig, TConfig } from 'librechat-data-provider';
import {
  mapEndpoints,
  getEndpointsFilter,
  getModelDisplayName,
  getAvailableEndpoints,
  ensureAgentsEndpointAgentId,
  getModelDisplayPresentation,
  getLocalizedModelMetadataDisplayName,
  getLocalizedAgentDescriptionForLanding,
} from './endpoints';

const mockEndpointsConfig: TEndpointsConfig = {
  [EModelEndpoint.openAI]: { type: undefined, iconURL: 'openAI_icon.png', order: 0 },
  [EModelEndpoint.google]: { type: undefined, iconURL: 'google_icon.png', order: 1 },
  Mistral: { type: EModelEndpoint.custom, iconURL: 'custom_icon.png', order: 2 },
};

describe('getEndpointField', () => {
  it('returns undefined if endpointsConfig is undefined', () => {
    expect(getEndpointField(undefined, EModelEndpoint.openAI, 'type')).toBeUndefined();
  });

  it('returns undefined if endpoint is null', () => {
    expect(getEndpointField(mockEndpointsConfig, null, 'type')).toBeUndefined();
  });

  it('returns undefined if endpoint is undefined', () => {
    expect(getEndpointField(mockEndpointsConfig, undefined, 'type')).toBeUndefined();
  });

  it('returns the correct value for a valid endpoint and property', () => {
    expect(getEndpointField(mockEndpointsConfig, EModelEndpoint.openAI, 'order')).toEqual(0);
    expect(getEndpointField(mockEndpointsConfig, EModelEndpoint.google, 'iconURL')).toEqual(
      'google_icon.png',
    );
  });

  it('returns undefined for a valid endpoint but an invalid property', () => {
    /* Type assertion as 'nonexistentProperty' is intentionally not a valid property of TConfig */
    expect(
      getEndpointField(
        mockEndpointsConfig,
        EModelEndpoint.openAI,
        'nonexistentProperty' as keyof TConfig,
      ),
    ).toBeUndefined();
  });

  it('returns the correct value for a non-enum endpoint and valid property', () => {
    expect(getEndpointField(mockEndpointsConfig, 'Mistral', 'type')).toEqual(EModelEndpoint.custom);
  });

  it('returns undefined for a non-enum endpoint with an invalid property', () => {
    expect(
      getEndpointField(mockEndpointsConfig, 'Mistral', 'nonexistentProperty' as keyof TConfig),
    ).toBeUndefined();
  });
});

describe('getEndpointsFilter', () => {
  it('returns an empty object if endpointsConfig is undefined', () => {
    expect(getEndpointsFilter(undefined)).toEqual({});
  });

  it('returns a filter object based on endpointsConfig', () => {
    const expectedFilter = {
      [EModelEndpoint.openAI]: true,
      [EModelEndpoint.google]: true,
      Mistral: true,
    };
    expect(getEndpointsFilter(mockEndpointsConfig)).toEqual(expectedFilter);
  });
});

describe('getAvailableEndpoints', () => {
  it('returns available endpoints based on filter and config', () => {
    const filter = {
      [EModelEndpoint.openAI]: true,
      [EModelEndpoint.google]: false,
      Mistral: true,
    };
    const expectedEndpoints = [EModelEndpoint.openAI, 'Mistral'];
    expect(getAvailableEndpoints(filter, mockEndpointsConfig)).toEqual(expectedEndpoints);
  });
});

describe('mapEndpoints', () => {
  it('returns sorted available endpoints', () => {
    const expectedOrder = [EModelEndpoint.openAI, EModelEndpoint.google, 'Mistral'];
    expect(mapEndpoints(mockEndpointsConfig)).toEqual(expectedOrder);
  });
});

describe('getModelDisplayName', () => {
  it('returns a mapped display name for known models', () => {
    expect(getModelDisplayName('gpt-4o')).toBe('GPT-4o');
  });

  it('matches known models after stripping date suffixes', () => {
    expect(getModelDisplayName('claude-sonnet-4-20250514')).toBe('Claude Sonnet 4');
  });

  it('returns the French label when the UI language is French', () => {
    expect(getModelDisplayName('gpt-4o-mini', 'fr-FR')).toBe('GPT-4o Mini');
  });

  it('formats unknown models into a readable fallback label', () => {
    expect(getModelDisplayName('my-custom-model-20250101')).toBe('My Custom Model');
  });
});

describe('model metadata display names', () => {
  it('uses the active locale and falls back to the other locale', () => {
    expect(
      getLocalizedModelMetadataDisplayName(
        { displayNameEn: 'Admin English', displayNameFr: 'Nom administrateur' },
        'fr',
      ),
    ).toBe('Nom administrateur');
    expect(
      getLocalizedModelMetadataDisplayName(
        { displayNameEn: 'Admin English', displayNameFr: '' },
        'fr',
      ),
    ).toBe('Admin English');
  });

  it('prioritizes the admin display name over the spec label and technical ID', () => {
    expect(
      getModelDisplayPresentation({
        technicalId: 'gpt-5.6-terra',
        metadata: { displayNameEn: 'Everyday Nova', displayNameFr: 'Nova quotidien' },
        lang: 'en',
        modelSpecLabel: 'TBS Nova · Terra',
      }),
    ).toEqual({
      primaryLabel: 'Everyday Nova',
      technicalLabel: 'gpt-5.6-terra',
    });
  });

  it('falls back from the spec label to the technical ID', () => {
    expect(
      getModelDisplayPresentation({
        technicalId: 'gpt-5.6-terra',
        modelSpecLabel: 'TBS Nova · Terra',
      }).primaryLabel,
    ).toBe('TBS Nova · Terra');
    expect(getModelDisplayPresentation({ technicalId: 'gpt-5.6-terra' }).primaryLabel).toBe(
      'gpt-5.6-terra',
    );
  });
});

describe('ensureAgentsEndpointAgentId', () => {
  it('adds an ephemeral agent id for agents conversations without one', () => {
    expect(
      ensureAgentsEndpointAgentId({
        endpoint: EModelEndpoint.agents,
        agent_id: '',
        model: 'gpt-5',
      }),
    ).toEqual({
      endpoint: EModelEndpoint.agents,
      agent_id: Constants.EPHEMERAL_AGENT_ID,
      model: 'gpt-5',
    });
  });

  it('leaves non-agent conversations unchanged', () => {
    const conversation = {
      endpoint: EModelEndpoint.openAI,
      agent_id: '',
      model: 'gpt-5',
    };

    expect(ensureAgentsEndpointAgentId(conversation)).toBe(conversation);
  });
});

describe('getLocalizedAgentDescriptionForLanding', () => {
  it('uses the localized Nova fallback instead of English legacy copy in French', () => {
    expect(
      getLocalizedAgentDescriptionForLanding({
        agent: {
          description: 'Legacy English description',
          description_en: 'English description',
        },
        lang: 'fr-CA',
        isDefaultNovaAgent: true,
        fallbackDescription: 'Description Nova francaise',
      }),
    ).toBe('Description Nova francaise');
  });

  it('keeps the localized saved description when it exists', () => {
    expect(
      getLocalizedAgentDescriptionForLanding({
        agent: {
          description_en: 'English description',
          description_fr: 'Description francaise',
        },
        lang: 'fr-CA',
        isDefaultNovaAgent: true,
        fallbackDescription: 'Description Nova francaise',
      }),
    ).toBe('Description francaise');
  });
});
