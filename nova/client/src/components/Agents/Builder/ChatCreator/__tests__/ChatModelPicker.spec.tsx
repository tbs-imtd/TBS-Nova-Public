/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import React from 'react';
import { beforeEach, describe, it, jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import ChatModelPicker from '../ChatModelPicker';

let mockModelsByProvider: Record<string, string[]> = {};
let mockModelsFetchedAfterMount = false;

beforeEach(() => {
  mockModelsByProvider = {};
  mockModelsFetchedAfterMount = false;
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({
    data: {
      agents: { allowedProviders: ['openAI'] },
      openAI: {},
    },
  }),
}));

jest.mock('librechat-data-provider/react-query', () => ({
  useGetModelsQuery: () => ({
    data: mockModelsByProvider,
    isFetchedAfterMount: mockModelsFetchedAfterMount,
  }),
}));

jest.mock('librechat-data-provider', () => ({
  EModelEndpoint: {
    agents: 'agents',
  },
  alternateName: {
    openAI: 'OpenAI',
  },
  isAssistantsEndpoint: () => false,
}));

describe('ChatModelPicker', () => {
  it('labels the provider and model selectors', () => {
    mockModelsByProvider = {
      openAI: ['gpt-5.4'],
    };
    mockModelsFetchedAfterMount = true;

    render(<ChatModelPicker provider="openAI" model="gpt-5.4" onChange={jest.fn()} />);

    expect(screen.getByLabelText('com_agents_builder_model_provider')).toHaveValue('openAI');
    expect(screen.getByLabelText('com_agents_builder_model_heading')).toHaveValue('gpt-5.4');
  });

  it('does not overwrite a valid selection before model options finish loading', () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <ChatModelPicker provider="openAI" model="gpt-5.4" onChange={onChange} />,
    );

    expect(onChange).not.toHaveBeenCalled();

    mockModelsByProvider = {
      openAI: ['gpt-4-0613', 'gpt-5.4', 'gpt-4o'],
    };
    mockModelsFetchedAfterMount = true;

    rerender(<ChatModelPicker provider="openAI" model="gpt-5.4" onChange={onChange} />);

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('gpt-5.4')).toBeInTheDocument();
  });

  it('shows only the classification-filtered models supplied by the governed manifest', async () => {
    mockModelsByProvider = {
      openAI: ['gpt-public'],
    };
    mockModelsFetchedAfterMount = true;
    const onChange = jest.fn();
    function GovernedPickerHarness() {
      const [selection, setSelection] = React.useState({
        provider: 'openAI',
        model: 'gpt-public',
      });
      return (
        <ChatModelPicker
          {...selection}
          providerModels={[{ provider: 'azureOpenAI', models: ['gpt-protected'] }]}
          onChange={(value) => {
            onChange(value);
            setSelection(value);
          }}
        />
      );
    }

    render(<GovernedPickerHarness />);

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith({
        provider: 'azureOpenAI',
        model: 'gpt-protected',
      });
    });
    expect(screen.queryByRole('option', { name: 'OpenAI' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'azureOpenAI' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'gpt-protected' })).toBeInTheDocument();
  });
});
