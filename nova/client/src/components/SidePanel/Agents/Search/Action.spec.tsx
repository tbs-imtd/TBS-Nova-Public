/** @jest-environment jsdom */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import type { AgentForm } from '~/common';
import { getDefaultAgentFormValues } from '~/utils';
import Action from './Action';

jest.mock('@librechat/client', () => ({
  Checkbox: ({
    checked,
    disabled,
    onCheckedChange,
    ...props
  }: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> & {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
  }) => (
    <button
      {...props}
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
    />
  ),
  CircleHelpIcon: () => <span aria-hidden="true">?</span>,
  HoverCard: ({ children }: React.PropsWithChildren) => <>{children}</>,
  HoverCardContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  HoverCardPortal: ({ children }: React.PropsWithChildren) => <>{children}</>,
  HoverCardTrigger: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function WebSearchValue() {
  const value = useWatch<AgentForm, 'web_search'>({ name: 'web_search' });
  return <output data-testid="web-search-value">{String(value)}</output>;
}

function TestForm({ disabled = false }: { disabled?: boolean }) {
  const methods = useForm<AgentForm>({
    defaultValues: {
      ...getDefaultAgentFormValues(),
      web_search: false,
    },
  });

  return (
    <FormProvider {...methods}>
      <Action disabled={disabled} />
      <WebSearchValue />
    </FormProvider>
  );
}

describe('Agent Web Search action', () => {
  it('toggles the managed capability without an API-key action', () => {
    render(<TestForm />);

    expect(screen.queryByLabelText('com_ui_add_web_search_api_keys')).not.toBeInTheDocument();
    expect(screen.getByTestId('web-search-value')).toHaveTextContent('false');

    fireEvent.click(screen.getByRole('checkbox'));

    expect(screen.getByTestId('web-search-value')).toHaveTextContent('true');
  });

  it('cannot be enabled when policy disables the capability', () => {
    render(<TestForm disabled={true} />);

    fireEvent.click(screen.getByRole('checkbox'));

    expect(screen.getByTestId('web-search-value')).toHaveTextContent('false');
  });
});
