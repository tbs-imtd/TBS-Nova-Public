/**
 * @jest-environment jsdom
 */
import { describe, it, expect, jest } from '@jest/globals';
import { render, fireEvent, screen } from '@testing-library/react';
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form';
import type { AgentForm } from '~/common';
import type { AgentModelParameters } from 'librechat-data-provider';

import AgentAvatar from '../AgentAvatar';

jest.mock('@librechat/client', () => ({
  useToastContext: () => ({
    showToast: jest.fn(),
  }),
}));

jest.mock('~/data-provider', () => ({
  useGetFileConfig: () => ({
    data: { avatarSizeLimit: 1024 * 1024 },
  }),
  useGetAgentCategoriesQuery: () => ({
    data: [{ value: 'general', label: 'General', iconKey: 'bot' }],
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils', () => ({
  ...jest.requireActual<typeof import('~/utils')>('~/utils'),
  renderAgentAvatar: () => <div data-testid="agent-avatar-preview" />,
}));

const createModelParameters = (): AgentModelParameters => ({
  temperature: null,
  maxContextTokens: null,
  max_context_tokens: null,
  max_output_tokens: null,
  top_p: null,
  frequency_penalty: null,
  presence_penalty: null,
});

const defaultFormValues: AgentForm = {
  agent: undefined,
  id: 'agent_123',
  name: 'Agent',
  description: null,
  instructions: null,
  model: 'gpt-4',
  model_parameters: createModelParameters(),
  tools: [],
  provider: 'openai',
  agent_ids: [],
  edges: [],
  end_after_tools: false,
  hide_sequential_outputs: false,
  recursion_limit: undefined,
  category: 'general',
  visibility: 'private',
  visualMode: 'category',
  iconKey: '',
  support_contact: undefined,
  artifacts: '',
  execute_code: false,
  file_search: false,
  web_search: false,
  avatar_file: null,
  avatar_preview: '',
  avatar_action: null,
};

const getMethods = (methodsRef: { current?: UseFormReturn<AgentForm> }) => {
  if (!methodsRef.current) {
    throw new Error('Form methods were not captured');
  }

  return methodsRef.current;
};

describe('AgentAvatar', () => {
  it('clears preview and file state when reset is triggered', () => {
    const methodsRef: { current?: UseFormReturn<AgentForm> } = {};
    const Wrapper = () => {
      methodsRef.current = useForm<AgentForm>({
        defaultValues: {
          ...defaultFormValues,
          visualMode: 'image',
          avatar_preview: 'data:image/png;base64,abc',
          avatar_file: new File(['avatar'], 'avatar.png', { type: 'image/png' }),
          avatar_action: 'upload',
        },
      });

      return (
        <FormProvider {...methodsRef.current}>
          <AgentAvatar
            avatar={{
              filepath: 'https://example.com/current.png',
              source: 's3',
            }}
          />
        </FormProvider>
      );
    };

    render(<Wrapper />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_reset_var' }));

    const methods = getMethods(methodsRef);

    expect(methods.getValues('avatar_preview')).toBe('');
    expect(methods.getValues('avatar_file')).toBeNull();
    expect(methods.getValues('avatar_action')).toBe('reset');
  });

  it('updates the form when an icon is selected', () => {
    const methodsRef: { current?: UseFormReturn<AgentForm> } = {};
    const Wrapper = () => {
      methodsRef.current = useForm<AgentForm>({
        defaultValues: defaultFormValues,
      });

      return (
        <FormProvider {...methodsRef.current}>
          <AgentAvatar avatar={null} />
        </FormProvider>
      );
    };

    render(<Wrapper />);

    fireEvent.click(screen.getByRole('button', { name: /com_agents_visual_mode_icon/i }));
    fireEvent.click(screen.getByRole('button', { name: 'com_agents_visual_icon_wallet' }));

    const methods = getMethods(methodsRef);

    expect(methods.getValues('visualMode')).toBe('icon');
    expect(methods.getValues('iconKey')).toBe('wallet');
    expect(screen.getByTestId('selected-agent-icon')).toBeInTheDocument();
    expect(screen.getByText('com_agents_visual_icon_selected')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'com_agents_visual_icon_change' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_agents_visual_icon_change' }));
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
  });
});
