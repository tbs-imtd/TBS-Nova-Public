/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import * as React from 'react';
import { describe, it, jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import AgentCategorySelector from '../AgentCategorySelector';

const mockUseAgentCategories = jest.fn((_options?: { activeOnly?: boolean }) => ({
  categories: [
    { label: 'General', value: 'general' },
    { label: 'Finance', value: 'finance' },
    { label: 'Briefing Notes', value: 'briefing-notes' },
  ],
}));

jest.mock('@librechat/client', () => ({
  ControlCombobox: ({ selectedValue, portal }: { selectedValue: string; portal?: boolean }) => (
    <div
      data-testid="category-combobox"
      data-selected={selectedValue}
      data-portal={String(portal)}
    />
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAgentCategories: (options?: { activeOnly?: boolean }) => mockUseAgentCategories(options),
}));

function TestForm({
  idValue,
  categoryValue,
  portal = true,
}: {
  idValue: string;
  categoryValue?: string;
  portal?: boolean;
}) {
  const methods = useForm({
    defaultValues: {
      id: idValue,
      category: categoryValue ?? '',
    },
  });

  return (
    <FormProvider {...methods}>
      <AgentCategorySelector portal={portal} />
    </FormProvider>
  );
}

describe('AgentCategorySelector', () => {
  beforeEach(() => {
    mockUseAgentCategories.mockClear();
  });

  it('defaults new agents to general when category is empty', async () => {
    render(<TestForm idValue="" categoryValue="" portal={false} />);

    await waitFor(() => {
      expect(screen.getByTestId('category-combobox')).toHaveAttribute('data-selected', 'general');
    });
  });

  it('preserves existing category values for persisted agents', async () => {
    render(<TestForm idValue="agent-123" categoryValue="finance" />);

    await waitFor(() => {
      expect(screen.getByTestId('category-combobox')).toHaveAttribute('data-selected', 'finance');
    });
  });

  it('forwards the portal prop to the shared combobox', async () => {
    render(<TestForm idValue="" categoryValue="" portal={false} />);

    await waitFor(() => {
      expect(screen.getByTestId('category-combobox')).toHaveAttribute('data-portal', 'false');
    });
  });

  it('requests only active categories from the shared hook', async () => {
    render(<TestForm idValue="" categoryValue="briefing-notes" portal={false} />);

    await waitFor(() => {
      expect(mockUseAgentCategories).toHaveBeenCalledWith({ activeOnly: true });
    });
  });
});
