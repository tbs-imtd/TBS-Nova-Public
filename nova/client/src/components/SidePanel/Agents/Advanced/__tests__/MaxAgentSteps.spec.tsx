import React from 'react';
import userEvent from '@testing-library/user-event';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import type { AgentForm } from '~/common';
import useAgentStepLimitConfirmation from '~/hooks/Agents/useAgentStepLimitConfirmation';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import MaxAgentSteps from '../MaxAgentSteps';

const SAVE_LABEL = 'Save';
let mockMaximum: number | undefined;
let mockLocale = en;
const mockSave = jest.fn(async (_data: AgentForm) => {});

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: keyof typeof en, options?: { steps?: number }) =>
    mockLocale[key]?.replace('{{steps}}', String(options?.steps)) ?? key,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: keyof typeof en, options?: { steps?: number }) =>
    mockLocale[key]?.replace('{{steps}}', String(options?.steps)) ?? key,
}));

jest.mock('~/Providers', () => ({
  useAgentPanelContext: () => ({ agentsConfig: { maxRecursionLimit: mockMaximum } }),
}));

function renderField(initialLimit?: number) {
  function Harness() {
    const methods = useForm<AgentForm>({ defaultValues: { recursion_limit: initialLimit } });
    const { confirmSave, stepLimitDialog } = useAgentStepLimitConfirmation(mockSave);
    return (
      <FormProvider {...methods}>
        <form onSubmit={methods.handleSubmit(confirmSave)}>
          <MaxAgentSteps />
          <button type="submit">{SAVE_LABEL}</button>
          <output data-testid="draft-limit">{String(methods.watch('recursion_limit'))}</output>
        </form>
        {stepLimitDialog}
      </FormProvider>
    );
  }
  return render(<Harness />);
}

beforeEach(() => {
  mockSave.mockClear();
  mockMaximum = undefined;
  mockLocale = en;
});

it.each([en, fr])(
  'confirms an elevated value with accessible translated content',
  async (locale) => {
    mockLocale = locale;
    renderField(50);
    const user = userEvent.setup();
    const input = screen.getByRole('spinbutton');
    input.focus();
    fireEvent.change(input, { target: { value: '500' } });

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(input).toHaveValue(500);
    const save = screen.getByRole('button', { name: 'Save' });
    await user.click(save);
    expect(mockSave).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('alertdialog', {
      name: locale.com_ui_agent_steps_warning_title,
    });
    expect(dialog).toHaveAccessibleDescription(
      locale.com_ui_agent_steps_warning_description.replace('{{steps}}', '500'),
    );
    expect(screen.getByTestId('draft-limit')).toHaveTextContent('500');
    expect(screen.getByRole('button', { name: locale.com_ui_cancel })).toHaveFocus();

    await user.tab();
    expect(screen.getByRole('button', { name: locale.com_ui_confirm })).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ recursion_limit: 500 }));
    await waitFor(() => expect(save).toHaveFocus());
  },
);

it.each(['cancel', 'escape'])(
  'does not save or discard edits on %s and restores focus',
  async (action) => {
    renderField(50);
    const user = userEvent.setup();
    const input = screen.getByRole('spinbutton');
    input.focus();
    fireEvent.change(input, { target: { value: '51' } });
    const save = screen.getByRole('button', { name: 'Save' });
    await user.click(save);
    if (action === 'cancel') {
      await user.click(screen.getByRole('button', { name: en.com_ui_cancel }));
    } else {
      await user.keyboard('{Escape}');
    }
    expect(mockSave).not.toHaveBeenCalled();
    expect(input).toHaveValue(51);
    await waitFor(() => expect(save).toHaveFocus());
    await user.click(save);
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(mockSave).not.toHaveBeenCalled();
  },
);

it('saves 50 and the default without confirmation', async () => {
  renderField(200);
  const user = userEvent.setup();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  const input = screen.getByRole('spinbutton');
  fireEvent.change(input, { target: { value: '50' } });
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ recursion_limit: 50 }));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: '' } });
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(mockSave).toHaveBeenLastCalledWith(
    expect.objectContaining({ recursion_limit: undefined }),
  );
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

it('clamps to the administrator maximum before asking for confirmation', async () => {
  mockMaximum = 100;
  renderField(50);
  const user = userEvent.setup();
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '501' } });
  expect(screen.getByRole('spinbutton')).toHaveAttribute('max', '100');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
    en.com_ui_agent_steps_warning_description.replace('{{steps}}', '100'),
  );
  await user.click(screen.getByRole('button', { name: en.com_ui_confirm }));
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ recursion_limit: 100 }));
});
