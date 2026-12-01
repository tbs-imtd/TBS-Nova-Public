import React from 'react';
import { render, screen } from '@testing-library/react';
import type { TModelMetadata, TModelSpec } from 'librechat-data-provider';
import type { useLocalize } from '~/hooks';
import type { Endpoint } from '~/common';
import { AGENT_IDS } from '~/constants/agents';
import {
  filterItems,
  filterModels,
  getDisplayValue,
  getSelectedIcon,
  getModelSelectorSections,
} from '../utils';

const agentsEndpoint: Endpoint = {
  value: 'agents',
  label: 'My Agents',
  hasModels: true,
  icon: null,
  showMarketplace: true,
  searchAliases: ['agent marketplace', 'marketplace'],
};

const disabledAgentsEndpoint: Endpoint = {
  value: 'agents',
  label: 'My Agents',
  hasModels: false,
  icon: null,
};

const terraMetadata: TModelMetadata = {
  id: 'metadata-1',
  modelKey: 'gpt-5.6-terra',
  qualityTier: null,
  costTier: null,
  capabilities: [],
  descriptionEn: '',
  descriptionFr: '',
  displayNameEn: 'Everyday Nova',
  displayNameFr: 'Nova quotidien',
};

const terraMetadataMap = new Map([['gpt-5.6-terra', terraMetadata]]);

describe('model selector utilities', () => {
  it('separates ungrouped recommendations from endpoint and custom model groups', () => {
    const recommended = {
      name: 'tbs-nova-terra',
      label: 'TBS Nova · Terra',
      preset: { endpoint: 'azureOpenAI', model: 'gpt-5.6-terra' },
    } as TModelSpec;
    const grouped = {
      name: 'specialist',
      label: 'Specialist',
      group: 'Specialists',
      preset: { endpoint: 'azureOpenAI', model: 'specialist-model' },
    } as TModelSpec;

    expect(getModelSelectorSections([recommended, grouped], [])).toEqual({
      recommendedSpecs: [recommended],
      hasAllModelsSection: true,
    });
    expect(getModelSelectorSections([recommended], [])).toEqual({
      recommendedSpecs: [recommended],
      hasAllModelsSection: false,
    });
    expect(getModelSelectorSections([], [agentsEndpoint])).toEqual({
      recommendedSpecs: [],
      hasAllModelsSection: true,
    });
  });

  it('matches endpoint search aliases', () => {
    const results = filterItems([agentsEndpoint], 'marketplace', undefined, undefined);
    expect(results).toEqual([agentsEndpoint]);
  });

  it('matches localized Marketplace labels', () => {
    const localize = ((key: string) => {
      if (key === 'com_agents_marketplace') {
        return 'Tienda de Agentes';
      }
      if (key === 'com_ui_marketplace') {
        return 'Tienda';
      }
      return key;
    }) as ReturnType<typeof useLocalize>;

    const results = filterItems([agentsEndpoint], 'tienda', undefined, undefined, localize);
    expect(results).toEqual([agentsEndpoint]);
  });

  it('does not match agents when there are no selectable agent options', () => {
    const results = filterItems([disabledAgentsEndpoint], 'my agents', undefined, undefined);
    expect(results).toEqual([]);
  });

  it.each(['SCT Nova', 'travail complexe'])(
    'matches French model spec content for "%s" in the French interface',
    (query) => {
      const novaSpec: TModelSpec = {
        name: 'tbs-nova-sol',
        label: 'TBS Nova · Sol',
        labelFr: 'SCT Nova · Sol',
        description: 'For complex work',
        descriptionFr: 'Pour le travail complexe',
        preset: { endpoint: 'agents', agent_id: 'nova-sol' },
      };

      const results = filterItems([novaSpec], query, undefined, undefined, undefined, 'fr');

      expect(results).toEqual([novaSpec]);
    },
  );

  it('does not match French-only model descriptions in the English interface', () => {
    const novaSpec: TModelSpec = {
      name: 'tbs-nova-sol',
      label: 'TBS Nova · Sol',
      labelFr: 'SCT Nova · Sol',
      description: 'For complex work',
      descriptionFr: 'Pour le travail complexe',
      preset: { endpoint: 'agents', agent_id: 'nova-sol' },
    };

    const results = filterItems(
      [novaSpec],
      'travail complexe',
      undefined,
      undefined,
      undefined,
      'en',
    );

    expect(results).toEqual([]);
  });

  it.each(['Nova quotidien', 'gpt-5.6-terra'])(
    'matches model specs by admin display name or technical ID for "%s"',
    (query) => {
      const novaSpec: TModelSpec = {
        name: 'tbs-nova-terra',
        label: 'TBS Nova · Terra',
        labelFr: 'SCT Nova · Terra',
        preset: { endpoint: 'azureOpenAI', model: 'gpt-5.6-terra' },
      };

      const results = filterItems(
        [novaSpec],
        query,
        undefined,
        undefined,
        undefined,
        'fr',
        terraMetadataMap,
      );

      expect(results).toEqual([novaSpec]);
    },
  );

  it.each(['Everyday Nova', 'gpt-5.6-terra'])(
    'matches raw endpoint models by admin display name or technical ID for "%s"',
    (query) => {
      const endpoint: Endpoint = {
        value: 'azureOpenAI',
        label: 'Azure OpenAI',
        hasModels: true,
        icon: null,
        models: [{ name: 'gpt-5.6-terra' }],
      };

      expect(
        filterItems([endpoint], query, undefined, undefined, undefined, 'en', terraMetadataMap),
      ).toEqual([endpoint]);
      expect(
        filterModels(
          endpoint,
          ['gpt-5.6-terra'],
          query,
          undefined,
          undefined,
          terraMetadataMap,
          'en',
        ),
      ).toEqual(['gpt-5.6-terra']);
    },
  );

  it('uses the localized admin display name for the selected composer model', () => {
    const novaSpec: TModelSpec = {
      name: 'tbs-nova-terra',
      label: 'TBS Nova · Terra',
      labelFr: 'SCT Nova · Terra',
      preset: { endpoint: 'azureOpenAI', model: 'gpt-5.6-terra' },
    };
    const localize = ((key: string) => key) as ReturnType<typeof useLocalize>;

    expect(
      getDisplayValue({
        localize,
        lang: 'fr',
        mappedEndpoints: [],
        selectedValues: {
          endpoint: 'azureOpenAI',
          model: 'gpt-5.6-terra',
          modelSpec: 'tbs-nova-terra',
        },
        modelSpecs: [novaSpec],
        modelMetadataMap: terraMetadataMap,
      }),
    ).toBe('Nova quotidien');
  });

  it('uses the technical ID for a model selected directly from a provider', () => {
    const localize = ((key: string) => key) as ReturnType<typeof useLocalize>;
    const endpoint: Endpoint = {
      value: 'azureOpenAI',
      label: 'Azure OpenAI',
      hasModels: true,
      icon: null,
      models: [{ name: 'gpt-5.6-terra' }],
    };

    expect(
      getDisplayValue({
        localize,
        lang: 'fr',
        mappedEndpoints: [endpoint],
        selectedValues: {
          endpoint: 'azureOpenAI',
          model: 'gpt-5.6-terra',
          modelSpec: '',
        },
        modelSpecs: [],
        modelMetadataMap: terraMetadataMap,
      }),
    ).toBe('gpt-5.6-terra');
  });

  it('uses the Nova star before the selected default agent avatar resolves', () => {
    const selectedIcon = getSelectedIcon({
      mappedEndpoints: [agentsEndpoint],
      selectedValues: {
        endpoint: 'agents',
        model: AGENT_IDS.DEFAULT,
        modelSpec: '',
      },
      modelSpecs: [],
      endpointsConfig: {},
    });

    render(React.createElement(React.Fragment, null, selectedIcon));

    expect(screen.getByRole('img', { name: AGENT_IDS.DEFAULT })).toHaveAttribute(
      'src',
      '/assets/tbs-nova_star.svg',
    );
  });
});
