import React from 'react';
import { renderHook } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import type { AgentForm } from '~/common';
import useBuilderAgentFiles from '../useBuilderAgentFiles';

const mockUseGetAgentFiles = jest.fn();
const mockUseGetExpandedAgentByIdQuery = jest.fn();

jest.mock('~/data-provider', () => ({
  useGetAgentFiles: (...args: unknown[]) => mockUseGetAgentFiles(...args),
  useGetAgentByIdQuery: () => ({ data: { id: 'agent_test_owner' } }),
  useGetExpandedAgentByIdQuery: (...args: unknown[]) => mockUseGetExpandedAgentByIdQuery(...args),
}));

jest.mock('~/Providers', () => ({
  useFileMapContext: () => ({}),
}));

function createWrapper(agent?: AgentForm['agent']) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    const methods = useForm<AgentForm>({
      defaultValues: {
        agent,
      } as AgentForm,
    });
    return <FormProvider {...methods}>{children}</FormProvider>;
  };
}

describe('useBuilderAgentFiles', () => {
  const agentId = 'agent_test_owner';

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseGetAgentFiles.mockReturnValue({ data: [] });
    mockUseGetExpandedAgentByIdQuery.mockReturnValue({ data: undefined });
  });

  it('returns stable empty arrays when the agent is not yet loaded', () => {
    const { result, rerender } = renderHook(() => useBuilderAgentFiles(agentId), {
      wrapper: createWrapper(undefined),
    });

    const first = result.current.codeFiles;
    rerender();
    expect(result.current.codeFiles).toBe(first);
    expect(result.current.codeFiles).toEqual([]);
  });

  it('resolves code files from the refetched agent record and file map', () => {
    mockUseGetExpandedAgentByIdQuery.mockReturnValue({
      data: {
        id: agentId,
        tool_resources: {
          execute_code: { file_ids: ['file-1'] },
        },
      },
    });
    mockUseGetAgentFiles.mockReturnValue({
      data: [
        {
          file_id: 'file-1',
          filename: 'template.pptx',
          type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          filepath: '/files/template.pptx',
          bytes: 1024,
          source: 'local',
        },
      ],
    });

    const { result } = renderHook(() => useBuilderAgentFiles(agentId), {
      wrapper: createWrapper({
        id: agentId,
        tool_resources: {},
      }),
    });

    expect(result.current.codeFiles).toEqual([
      [
        'file-1',
        expect.objectContaining({
          file_id: 'file-1',
          filename: 'template.pptx',
          progress: 1,
        }),
      ],
    ]);
  });

  it('does not reuse stale cached code_files tuples from the form agent object', () => {
    mockUseGetExpandedAgentByIdQuery.mockReturnValue({
      data: {
        id: agentId,
        tool_resources: {
          execute_code: { file_ids: ['file-1'] },
        },
      },
    });
    mockUseGetAgentFiles.mockReturnValue({
      data: [
        {
          file_id: 'file-1',
          filename: 'template.pptx',
          type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          filepath: '/files/template.pptx',
          bytes: 1024,
          source: 'local',
        },
      ],
    });

    const staleCodeFiles: [string, import('~/common').ExtendedFile][] = [];

    const { result } = renderHook(() => useBuilderAgentFiles(agentId), {
      wrapper: createWrapper({
        id: agentId,
        code_files: staleCodeFiles,
        tool_resources: {
          execute_code: { file_ids: ['file-1'] },
        },
      }),
    });

    expect(result.current.codeFiles).not.toBe(staleCodeFiles);
    expect(result.current.codeFiles).toHaveLength(1);
  });
});
