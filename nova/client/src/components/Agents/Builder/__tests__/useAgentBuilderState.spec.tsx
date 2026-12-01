/**
 * @jest-environment jsdom
 */
import * as React from 'react';
import { describe, expect, it } from '@jest/globals';
import { MemoryRouter } from 'react-router-dom';
import { act, renderHook, waitFor } from '@testing-library/react';
import { BuilderMode } from '~/common';
import { useAgentBuilderState } from '../useAgentBuilderState';

const createWrapper =
  (initialEntries: string[] = ['/agents']) =>
  ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter initialEntries={initialEntries}>{children}</MemoryRouter>
  );

describe('useAgentBuilderState', () => {
  it('opens create mode with the describe tab', async () => {
    const { result } = renderHook(() => useAgentBuilderState(), {
      wrapper: createWrapper(),
    });

    act(() => {
      result.current.openForCreateInMode(BuilderMode.describe);
    });

    await waitFor(() => expect(result.current.isOpen).toBe(true));
    expect(result.current.editId).toBeNull();
    expect(result.current.initialMode).toBe(BuilderMode.describe);
  });

  it('opens edit mode with provided agent id and configure tab', async () => {
    const { result } = renderHook(() => useAgentBuilderState(), {
      wrapper: createWrapper(),
    });

    act(() => {
      result.current.openForEdit('agent-123', BuilderMode.configure);
    });

    await waitFor(() => expect(result.current.isOpen).toBe(true));
    expect(result.current.editId).toBe('agent-123');
    expect(result.current.initialMode).toBe(BuilderMode.configure);
  });

  it('opens a fresh create route when Describe is requested for a selected agent', async () => {
    const { result } = renderHook(() => useAgentBuilderState(), {
      wrapper: createWrapper(['/agents/agent-123/edit?tab=configure']),
    });

    act(() => {
      result.current.openForEdit('agent-123', BuilderMode.describe);
    });

    await waitFor(() => expect(result.current.editId).toBeNull());
    expect(result.current.isOpen).toBe(true);
    expect(result.current.initialMode).toBe(BuilderMode.describe);
  });

  it('navigates back to the marketplace when closed from the builder route', async () => {
    const { result } = renderHook(() => useAgentBuilderState(), {
      wrapper: createWrapper(['/agents/agent-123/edit?tab=configure']),
    });

    expect(result.current.isOpen).toBe(true);

    act(() => {
      result.current.close();
    });

    await waitFor(() => expect(result.current.isOpen).toBe(false));
    expect(result.current.editId).toBeNull();
  });
});
