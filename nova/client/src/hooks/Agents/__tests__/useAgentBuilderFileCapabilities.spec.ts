import { act, renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { DataClassification, Tools } from 'librechat-data-provider';
import type { TStartupConfig } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { buildAgentToolsPayload, getDefaultAgentFormValues } from '~/utils/forms';
import useAgentBuilderFileCapabilities from '../useAgentBuilderFileCapabilities';

let mockStartupConfig: Partial<TStartupConfig>;

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: mockStartupConfig }),
}));

function renderBuilder(defaultValues: Partial<AgentForm> = {}) {
  return renderHook(() => {
    const methods = useForm<AgentForm>({
      defaultValues: { ...getDefaultAgentFormValues(), ...defaultValues },
    });
    useAgentBuilderFileCapabilities(methods);
    return methods;
  });
}

beforeEach(() => {
  mockStartupConfig = {
    classificationPolicies: {
      unclassified: {
        enabled: true,
        allowedModels: {},
        allowedTools: [Tools.execute_code, Tools.file_search],
        allowActions: false,
      },
      protected_b: {
        enabled: true,
        allowedModels: {},
        allowedTools: [Tools.file_search],
        allowActions: false,
      },
    },
  };
});

it('includes both file tools for a new agent without making the form dirty', () => {
  const { result } = renderBuilder();

  expect(buildAgentToolsPayload(result.current.getValues())).toEqual([
    Tools.execute_code,
    Tools.file_search,
  ]);
  expect(result.current.formState.isDirty).toBe(false);
});

it('enables file tools when loading an older agent and reapplying a draft or version', () => {
  const { result } = renderBuilder({
    id: 'agent_old',
    tools: ['custom_tool'],
    execute_code: false,
    file_search: false,
  });

  expect(result.current.getValues('execute_code')).toBe(true);
  expect(result.current.getValues('file_search')).toBe(true);

  act(() => {
    result.current.reset({
      ...result.current.getValues(),
      execute_code: false,
      file_search: false,
    });
  });

  expect(buildAgentToolsPayload(result.current.getValues())).toEqual([
    'custom_tool',
    Tools.execute_code,
    Tools.file_search,
  ]);
  expect(result.current.formState.dirtyFields).toMatchObject({
    execute_code: true,
    file_search: true,
  });
});

it('preserves classification restrictions and restores capabilities when switching back', () => {
  const { result } = renderBuilder();

  act(() => result.current.setValue('dataClassification', DataClassification.protected_b));

  expect(result.current.getValues('execute_code')).toBe(false);
  expect(result.current.getValues('file_search')).toBe(true);

  act(() => result.current.setValue('dataClassification', DataClassification.unclassified));

  expect(result.current.getValues('execute_code')).toBe(true);
  expect(result.current.getValues('file_search')).toBe(true);
});

it('keeps file capabilities disabled when the classification is disabled', () => {
  const policy = mockStartupConfig.classificationPolicies?.protected_b;
  if (policy) {
    policy.enabled = false;
  }
  const { result } = renderBuilder({ dataClassification: DataClassification.protected_b });

  expect(result.current.getValues('execute_code')).toBe(false);
  expect(result.current.getValues('file_search')).toBe(false);
  expect(buildAgentToolsPayload(result.current.getValues())).toEqual([]);
});
