import { EModelEndpoint } from 'librechat-data-provider';
import type { TSpecsConfig } from 'librechat-data-provider';
import { getModelPickerEndpoints, getModelPickerSpecs } from '../modelPickerConfig';

const config: TSpecsConfig = {
  enforce: false,
  prioritize: true,
  addedEndpoints: ['agents', 'azureOpenAI'],
  unclassifiedAddedEndpoints: ['agents'],
  interactionModeDefaults: { chat: 'sol-chat', work: 'sol-work' },
  list: [
    {
      name: 'luna',
      label: 'Quick Tasks',
      preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-6-luna' },
    },
    {
      name: 'sol-chat',
      label: 'Everyday Nova',
      executeCode: false,
      preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-6-sol' },
    },
    {
      name: 'sol-work',
      label: 'Everyday Nova',
      executeCode: true,
      preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-6-sol' },
    },
  ],
};

it('restricts extra Unclassified picker endpoints without changing Protected B', () => {
  expect(getModelPickerEndpoints(config, 'unclassified')).toEqual(['agents']);
  expect(getModelPickerEndpoints(config, 'protected_b')).toBe(config.addedEndpoints);
});

it.each(['chat', 'work'] as const)(
  'shows two choices with the correct %s tool settings',
  (mode) => {
    const specs = getModelPickerSpecs(config, 'unclassified', mode);
    expect(specs.map(({ name }) => name)).toEqual(['luna', `sol-${mode}`]);
    expect(specs[1].executeCode).toBe(mode === 'work');
    expect(getModelPickerSpecs(config, 'protected_b', mode)).toBe(config.list);
  },
);

it('preserves legacy configuration and a shared Chat/Work default', () => {
  expect(getModelPickerSpecs({ ...config, unclassifiedAddedEndpoints: undefined })).toBe(
    config.list,
  );
  const shared = {
    ...config,
    interactionModeDefaults: { chat: 'sol-chat', work: 'sol-chat' },
    list: config.list.slice(0, 2),
  };
  expect(getModelPickerSpecs(shared).map(({ name }) => name)).toEqual(['luna', 'sol-chat']);
});
