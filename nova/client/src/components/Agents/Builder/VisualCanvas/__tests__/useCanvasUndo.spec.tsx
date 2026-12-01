/**
 * @jest-environment jsdom
 */
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import type { ReactNode } from 'react';
import type { AgentForm } from '~/common';
import { getDefaultAgentFormValues } from '~/utils';
import useCanvasUndo from '../useCanvasUndo';

function FormWrapper({ children }: { children: ReactNode }) {
  const methods = useForm<AgentForm>({
    defaultValues: getDefaultAgentFormValues(),
  });
  return <FormProvider {...methods}>{children}</FormProvider>;
}

describe('useCanvasUndo', () => {
  it('clears history when the visual canvas switches agents', async () => {
    const { result, rerender } = renderHook(
      ({ scopeKey }: { scopeKey: string }) => useCanvasUndo(scopeKey),
      {
        initialProps: { scopeKey: 'agent_one' },
        wrapper: FormWrapper,
      },
    );

    act(() => {
      result.current.record('com_agents_visual_undo_connection');
    });
    expect(result.current.canUndo).toBe(true);

    rerender({ scopeKey: 'agent_two' });

    await waitFor(() => {
      expect(result.current.canUndo).toBe(false);
    });
  });
});
