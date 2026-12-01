import React from 'react';
import { AxiosError } from 'axios';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, within } from '@testing-library/react';
import type { TAdminJailbreakPolicyResponse } from 'librechat-data-provider';
import type { AxiosResponse } from 'axios';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import { JailbreakPolicySection } from '../security';

const mockQuery = jest.fn();
const mockSave = jest.fn();
const mockRefetch = jest.fn();
const mockToast = jest.fn();
const mockUsedKeys = new Set<string>();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) => {
    mockUsedKeys.add(key);
    return options ? `${key}(${Object.values(options).join(',')})` : key;
  },
}));
jest.mock('~/data-provider', () => ({
  useGetAdminJailbreakPolicyQuery: () => mockQuery(),
  useAdminUpdateJailbreakPolicyMutation: () => ({ mutate: mockSave, isLoading: false }),
}));
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockToast }),
}));

const data: TAdminJailbreakPolicyResponse = {
  policy: { unclassified: 'standard', protected_b: 'strict' },
  updatedAt: '2026-11-25T12:00:00.000Z',
  updatedBy: 'admin-id',
  updatedByName: 'Admin User',
  updatedByEmail: 'admin@example.com',
};

const group = (classification: string) =>
  screen.getByRole('group', {
    name: `com_ui_admin_jailbreak_group_label(com_ui_classification_${classification})`,
  });
const radio = (classification: string, level: string) =>
  within(group(classification)).getByRole<HTMLInputElement>('radio', {
    name: `com_ui_admin_jailbreak_level_${level}`,
  });
const saveButton = () => screen.getByRole('button', { name: 'com_ui_save' });

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.mockReturnValue({ data, isError: false, isFetching: false, refetch: mockRefetch });
});

it('offers only Standard and Strict per classification, as native radio groups', () => {
  render(<JailbreakPolicySection />);

  for (const classification of ['unclassified', 'protected_b']) {
    const radios = within(group(classification)).getAllByRole('radio');
    // No option weaker than the current enforcement, and no numeric threshold.
    expect(radios.map((input) => input.getAttribute('value'))).toEqual(['standard', 'strict']);
    expect(group(classification)).toHaveAccessibleDescription(
      'com_ui_admin_jailbreak_desc com_ui_admin_jailbreak_scope_notice',
    );
  }
  expect(radio('unclassified', 'standard')).toBeChecked();
  expect(radio('protected_b', 'strict')).toBeChecked();
  expect(radio('protected_b', 'strict')).toHaveAccessibleDescription(
    'com_ui_admin_jailbreak_effect_strict',
  );
  expect(saveButton()).toBeDisabled();
});

it('saves tightening to Strict by keyboard without confirmation', async () => {
  const user = userEvent.setup();
  render(<JailbreakPolicySection />);

  radio('unclassified', 'standard').focus();
  await user.keyboard('{ArrowDown}');
  expect(radio('unclassified', 'strict')).toBeChecked();
  expect(screen.getByRole('status')).toHaveTextContent('com_ui_admin_jailbreak_unsaved');

  await user.click(saveButton());

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(mockSave).toHaveBeenCalledWith(
    {
      policy: { unclassified: 'strict', protected_b: 'strict' },
      expectedUpdatedAt: data.updatedAt,
    },
    expect.any(Object),
  );
});

it('requires confirmation before leaving Strict, and Cancel saves nothing', async () => {
  const user = userEvent.setup();
  render(<JailbreakPolicySection />);

  await user.click(radio('protected_b', 'standard'));
  await user.click(saveButton());

  const dialog = await screen.findByRole('dialog', {
    name: 'com_ui_admin_jailbreak_confirm_title',
  });
  expect(dialog).toHaveTextContent(
    'com_ui_admin_jailbreak_confirm_change(com_ui_classification_protected_b,com_ui_admin_jailbreak_level_strict,com_ui_admin_jailbreak_level_standard)',
  );
  await user.click(within(dialog).getByRole('button', { name: 'com_ui_cancel' }));
  expect(mockSave).not.toHaveBeenCalled();
  await waitFor(() => expect(saveButton()).toHaveFocus());

  await user.click(saveButton());
  await user.click(
    within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'com_ui_admin_jailbreak_confirm_save',
    }),
  );
  expect(mockSave).toHaveBeenCalledWith(
    {
      policy: { unclassified: 'standard', protected_b: 'standard' },
      expectedUpdatedAt: data.updatedAt,
    },
    expect.any(Object),
  );
});

it('keeps the draft and announces a conflict when another administrator saved first', async () => {
  const user = userEvent.setup();
  mockSave.mockImplementation((_payload, { onError }) =>
    onError(
      new AxiosError('conflict', '409', undefined, undefined, {
        status: 409,
        data: { error_code: 'JAILBREAK_POLICY_CONFLICT' },
      } as AxiosResponse),
    ),
  );
  render(<JailbreakPolicySection />);

  await user.click(radio('unclassified', 'strict'));
  await user.click(saveButton());

  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_admin_jailbreak_conflict');
  expect(radio('unclassified', 'strict')).toBeChecked();
  expect(mockRefetch).toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith({
    status: 'error',
    message: 'com_ui_admin_jailbreak_conflict',
  });
});

it('announces a load failure with a retry', async () => {
  const user = userEvent.setup();
  mockQuery.mockReturnValue({ isError: true, isFetching: false, refetch: mockRefetch });
  render(<JailbreakPolicySection />);

  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_jailbreak_load_error');
  await user.click(screen.getByRole('button', { name: 'com_ui_retry' }));
  expect(mockRefetch).toHaveBeenCalled();
});

it('has every key it renders in both English and French', () => {
  render(<JailbreakPolicySection />);
  const english = en as Record<string, string>;
  const french = fr as Record<string, string>;
  const keys = [...mockUsedKeys, ...Object.keys(english)].filter((key) =>
    key.startsWith('com_ui_admin_jailbreak_'),
  );

  expect(keys.length).toBeGreaterThan(0);
  for (const key of new Set(keys)) {
    expect(english[key]?.trim()).toBeTruthy();
    expect(french[key]?.trim()).toBeTruthy();
  }
  // Prompt Shields' result is binary; neither language may promise a severity or score level.
  expect(french.com_ui_admin_jailbreak_desc).toMatch(/ni gravité ni score/);
  expect(english.com_ui_admin_jailbreak_desc).toMatch(/no severity or score/);
});
