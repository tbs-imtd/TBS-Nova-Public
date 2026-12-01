import React from 'react';
import { AxiosError } from 'axios';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, within } from '@testing-library/react';
import type { TAdminGuardrailsEnablementResponse } from 'librechat-data-provider';
import type { AxiosResponse } from 'axios';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import { GuardrailsEnablementSection } from '../security';

const mockQuery = jest.fn();
const mockSave = jest.fn();
const mockRefetch = jest.fn();
const mockToast = jest.fn();
const mockUsedKeys = new Set<string>();
let mockSaving = false;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) => {
    mockUsedKeys.add(key);
    return options ? `${key}(${Object.values(options).join(',')})` : key;
  },
}));
jest.mock('~/data-provider', () => ({
  useGetAdminGuardrailsEnablementQuery: () => mockQuery(),
  useAdminUpdateGuardrailsEnablementMutation: () => ({ mutate: mockSave, isLoading: mockSaving }),
}));
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockToast }),
}));

const data: TAdminGuardrailsEnablementResponse = {
  enabled: { unclassified: true, protected_b: false },
  updatedAt: '2026-11-25T12:00:00.000Z',
  updatedBy: 'admin-id',
  updatedByName: 'Admin User',
  updatedByEmail: 'admin@example.com',
};

const toggle = (classification: string) =>
  within(
    screen.getByRole('group', {
      name: `com_ui_admin_guardrails_enablement_group_label(com_ui_classification_${classification})`,
    }),
  ).getByRole<HTMLInputElement>('checkbox', {
    name: `com_ui_admin_guardrails_enablement_toggle(com_ui_classification_${classification})`,
  });
const saveButton = () => screen.getByRole('button', { name: 'com_ui_save' });

beforeEach(() => {
  jest.clearAllMocks();
  mockSaving = false;
  mockQuery.mockReturnValue({ data, isError: false, isFetching: false, refetch: mockRefetch });
});

it('shows an independent native switch per classification with its state in text', () => {
  render(<GuardrailsEnablementSection />);

  expect(toggle('unclassified')).toBeChecked();
  expect(toggle('unclassified')).toHaveAccessibleDescription(
    'com_ui_admin_guardrails_enablement_state_on',
  );
  expect(toggle('protected_b')).not.toBeChecked();
  expect(toggle('protected_b')).toHaveAccessibleDescription(
    'com_ui_admin_guardrails_enablement_state_off',
  );
  // The scope notice states what the switch does not cover.
  expect(screen.getByText('com_ui_admin_guardrails_enablement_scope_notice')).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();
});

it('turns screening back on by keyboard without confirmation', async () => {
  const user = userEvent.setup();
  render(<GuardrailsEnablementSection />);

  toggle('protected_b').focus();
  await user.keyboard(' ');
  expect(toggle('protected_b')).toBeChecked();
  expect(toggle('unclassified')).toBeChecked();
  expect(screen.getByRole('status')).toHaveTextContent(
    'com_ui_admin_guardrails_enablement_unsaved',
  );

  await user.click(saveButton());

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(mockSave).toHaveBeenCalledWith(
    { enabled: { unclassified: true, protected_b: true }, expectedUpdatedAt: data.updatedAt },
    expect.any(Object),
  );
});

it('requires confirmation before turning screening off, and Cancel saves nothing', async () => {
  const user = userEvent.setup();
  render(<GuardrailsEnablementSection />);

  await user.click(toggle('unclassified'));
  // Only the switch that changed moves; the other classification keeps its saved state.
  expect(toggle('protected_b')).not.toBeChecked();
  await user.click(saveButton());

  const dialog = await screen.findByRole('dialog', {
    name: 'com_ui_admin_guardrails_enablement_confirm_title',
  });
  expect(dialog).toHaveTextContent(
    'com_ui_admin_guardrails_enablement_confirm_change(com_ui_classification_unclassified)',
  );
  await user.click(within(dialog).getByRole('button', { name: 'com_ui_cancel' }));
  expect(mockSave).not.toHaveBeenCalled();
  await waitFor(() => expect(saveButton()).toHaveFocus());

  await user.click(saveButton());
  await user.click(
    within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'com_ui_admin_guardrails_enablement_confirm_save',
    }),
  );
  expect(mockSave).toHaveBeenCalledWith(
    { enabled: { unclassified: false, protected_b: false }, expectedUpdatedAt: data.updatedAt },
    expect.any(Object),
  );
});

it('discards an unsaved change back to the saved state', async () => {
  const user = userEvent.setup();
  render(<GuardrailsEnablementSection />);

  await user.click(toggle('unclassified'));
  await user.click(
    screen.getByRole('button', { name: 'com_ui_admin_guardrails_enablement_discard' }),
  );

  expect(toggle('unclassified')).toBeChecked();
  expect(saveButton()).toBeDisabled();
});

it('keeps the draft and announces a conflict when another administrator saved first', async () => {
  const user = userEvent.setup();
  mockSave.mockImplementation((_payload, { onError }) =>
    onError(
      new AxiosError('conflict', '409', undefined, undefined, {
        status: 409,
        data: { error_code: 'GUARDRAILS_ENABLEMENT_CONFLICT' },
      } as AxiosResponse),
    ),
  );
  render(<GuardrailsEnablementSection />);

  await user.click(toggle('protected_b'));
  await user.click(saveButton());

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'com_ui_admin_guardrails_enablement_conflict',
  );
  expect(toggle('protected_b')).toBeChecked();
  expect(mockRefetch).toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith({
    status: 'error',
    message: 'com_ui_admin_guardrails_enablement_conflict',
  });
});

it('after a conflict, an untouched classification follows the newer saved value', async () => {
  const user = userEvent.setup();
  mockSave.mockImplementation((_payload, { onError }) =>
    onError(
      new AxiosError('conflict', '409', undefined, undefined, {
        status: 409,
        data: { error_code: 'GUARDRAILS_ENABLEMENT_CONFLICT' },
      } as AxiosResponse),
    ),
  );
  const { rerender } = render(<GuardrailsEnablementSection />);

  await user.click(toggle('protected_b'));
  await user.click(saveButton());
  await screen.findByRole('alert');

  // Another administrator turned Unclassified off meanwhile; the refetch shows it. Only the
  // Protected B edit is unsaved, so the draft must not carry the old Unclassified value.
  const newer: TAdminGuardrailsEnablementResponse = {
    ...data,
    enabled: { unclassified: false, protected_b: false },
    updatedAt: '2026-11-25T13:00:00.000Z',
  };
  mockQuery.mockReturnValue({
    data: newer,
    isError: false,
    isFetching: false,
    refetch: mockRefetch,
  });
  rerender(<GuardrailsEnablementSection />);
  expect(toggle('unclassified')).not.toBeChecked();
  expect(toggle('protected_b')).toBeChecked();

  mockSave.mockReset();
  await user.click(saveButton());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(mockSave).toHaveBeenCalledWith(
    { enabled: { unclassified: false, protected_b: true }, expectedUpdatedAt: newer.updatedAt },
    expect.any(Object),
  );
});

it('announces a load failure with a retry', async () => {
  const user = userEvent.setup();
  mockQuery.mockReturnValue({ isError: true, isFetching: false, refetch: mockRefetch });
  render(<GuardrailsEnablementSection />);

  expect(screen.getByRole('alert')).toHaveTextContent(
    'com_ui_admin_guardrails_enablement_load_error',
  );
  await user.click(screen.getByRole('button', { name: 'com_ui_retry' }));
  expect(mockRefetch).toHaveBeenCalled();
});

it('keeps the visible Save label and accessible name beside a decorative spinner while saving', () => {
  mockSaving = true;
  render(<GuardrailsEnablementSection />);

  const button = saveButton();
  expect(button).toHaveTextContent('com_ui_save');
  expect(button).toHaveAttribute('aria-busy', 'true');
  // Decorative and removed under reduced motion; the label carries the meaning.
  const spinner = button.querySelector('svg');
  expect(spinner).toHaveAttribute('aria-hidden', 'true');
  expect(spinner).toHaveClass('motion-reduce:hidden');
});

it('has every key it renders in both English and French', () => {
  render(<GuardrailsEnablementSection />);
  const english = en as Record<string, string>;
  const french = fr as Record<string, string>;
  const keys = [...mockUsedKeys, ...Object.keys(english)].filter((key) =>
    key.startsWith('com_ui_admin_guardrails_enablement_'),
  );

  expect(keys.length).toBeGreaterThan(0);
  for (const key of new Set(keys)) {
    expect(english[key]?.trim()).toBeTruthy();
    expect(french[key]?.trim()).toBeTruthy();
  }
});
