import React from 'react';
import { AxiosError } from 'axios';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type { TAdminGuardrailReviewerModelsResponse } from 'librechat-data-provider';
import type { AxiosResponse } from 'axios';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import { GuardrailReviewerModelsSection } from '../security';

const mockQuery = jest.fn();
const mockSave = jest.fn();
const mockRefetch = jest.fn();
const mockToast = jest.fn();
const mockUsedKeys = new Set<string>();
let mockSaving = false;
let mockLang = 'en-US';

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  useRecoilValue: () => mockLang,
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) => {
    mockUsedKeys.add(key);
    return options ? `${key}(${Object.values(options).join(',')})` : key;
  },
}));
jest.mock('~/data-provider', () => ({
  useGetAdminGuardrailReviewerModelsQuery: () => mockQuery(),
  useAdminUpdateGuardrailReviewerModelsMutation: () => ({
    mutate: mockSave,
    isLoading: mockSaving,
  }),
}));
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockToast }),
}));

const NONE = 'com_ui_admin_guardrail_reviewer_none';

const data: TAdminGuardrailReviewerModelsResponse = {
  models: { unclassified: 'azureOpenAI:mini', protected_b: null },
  options: {
    unclassified: [
      { id: 'azureOpenAI:mini', label: 'GPT mini', labelFr: 'GPT mini (FR)' },
      { id: 'azureOpenAI:unclass-only', label: 'Unclassified only' },
    ],
    protected_b: [{ id: 'azureOpenAI:mini', label: 'GPT mini', labelFr: 'GPT mini (FR)' }],
  },
  catalogueAvailable: true,
  updatedAt: '2026-11-25T12:00:00.000Z',
  updatedBy: 'admin-id',
  updatedByName: 'Admin User',
  updatedByEmail: 'admin@example.com',
};

const picker = (classification: string) =>
  within(
    screen.getByRole('group', { name: 'com_ui_admin_guardrail_reviewer_fieldset_label' }),
  ).getByRole<HTMLSelectElement>('combobox', {
    name: `com_ui_admin_guardrail_reviewer_select_label(com_ui_classification_${classification})`,
  });
const optionTexts = (select: HTMLSelectElement) =>
  Array.from(select.options).map((option) => option.textContent);
const saveButton = () => screen.getByRole('button', { name: 'com_ui_save' });
const mockQueryData = (value: TAdminGuardrailReviewerModelsResponse) =>
  mockQuery.mockReturnValue({
    data: value,
    isError: false,
    isFetching: false,
    refetch: mockRefetch,
  });
const failSaveWith = (status: number, errorCode: string) =>
  mockSave.mockImplementation((_payload, { onError }) => {
    const error = new AxiosError('failed');
    error.response = { status, data: { error_code: errorCode } } as AxiosResponse;
    onError(error);
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockSaving = false;
  mockLang = 'en-US';
  mockQueryData(data);
});

it('groups one labelled native picker per classification with None and only its own options', () => {
  render(<GuardrailReviewerModelsSection />);

  expect(optionTexts(picker('unclassified'))).toEqual([NONE, 'GPT mini', 'Unclassified only']);
  expect(optionTexts(picker('protected_b'))).toEqual([NONE, 'GPT mini']);
  expect(picker('unclassified')).toHaveValue('azureOpenAI:mini');
  expect(picker('protected_b')).toHaveValue('');
  expect(picker('unclassified')).toHaveAccessibleDescription(
    'com_ui_admin_guardrail_reviewer_saved_value(GPT mini)',
  );
  expect(picker('protected_b')).toHaveAccessibleDescription(
    `com_ui_admin_guardrail_reviewer_saved_value(${NONE})`,
  );
  expect(saveButton()).toBeDisabled();
});

it('shows French catalogue labels when the interface is in French', () => {
  mockLang = 'fr-CA';
  render(<GuardrailReviewerModelsSection />);

  expect(optionTexts(picker('protected_b'))).toEqual([NONE, 'GPT mini (FR)']);
});

it('saves both choices by keyboard, announcing unsaved and saved states', async () => {
  const user = userEvent.setup();
  mockSave.mockImplementation((_payload, { onSuccess }) => onSuccess());
  render(<GuardrailReviewerModelsSection />);

  await user.tab();
  expect(picker('unclassified')).toHaveFocus();
  await user.selectOptions(picker('unclassified'), NONE);
  await user.tab();
  expect(picker('protected_b')).toHaveFocus();
  await user.selectOptions(picker('protected_b'), 'GPT mini');
  expect(screen.getByRole('status')).toHaveTextContent('com_ui_admin_guardrail_reviewer_unsaved');

  await user.tab();
  expect(saveButton()).toHaveFocus();
  await user.keyboard('{Enter}');

  expect(mockSave).toHaveBeenCalledWith(
    {
      models: { unclassified: null, protected_b: 'azureOpenAI:mini' },
      expectedUpdatedAt: data.updatedAt,
    },
    expect.any(Object),
  );
  expect(screen.getByRole('status')).toHaveTextContent('com_ui_admin_guardrail_reviewer_saved');
  expect(mockToast).toHaveBeenCalledWith({
    status: 'success',
    message: 'com_ui_admin_guardrail_reviewer_saved',
  });
});

it('warns about a stale saved choice, blocks re-saving it and lets the admin clear it', async () => {
  const user = userEvent.setup();
  mockQueryData({ ...data, models: { unclassified: null, protected_b: 'azureOpenAI:retired' } });
  render(<GuardrailReviewerModelsSection />);

  const stalePicker = picker('protected_b');
  expect(stalePicker).toHaveValue('azureOpenAI:retired');
  expect(optionTexts(stalePicker)).toContain(
    'com_ui_admin_guardrail_reviewer_stale_option(azureOpenAI:retired)',
  );
  expect(stalePicker).toHaveAttribute('aria-invalid', 'true');
  expect(stalePicker).toHaveAccessibleDescription(
    expect.stringContaining(
      'com_ui_admin_guardrail_reviewer_stale_warning(azureOpenAI:retired,com_ui_classification_protected_b)',
    ),
  );

  // Changing only the other classification cannot re-save the stale choice.
  await user.selectOptions(picker('unclassified'), 'GPT mini');
  await user.click(saveButton());
  expect(mockSave).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'com_ui_admin_guardrail_reviewer_stale_blocked',
  );
  expect(stalePicker).toHaveFocus();

  await user.selectOptions(stalePicker, NONE);
  expect(stalePicker).not.toHaveAttribute('aria-invalid');
  await user.click(saveButton());
  expect(mockSave).toHaveBeenCalledWith(
    {
      models: { unclassified: 'azureOpenAI:mini', protected_b: null },
      expectedUpdatedAt: data.updatedAt,
    },
    expect.any(Object),
  );
});

it('explains when a classification has no eligible model', () => {
  mockQueryData({ ...data, options: { ...data.options, protected_b: [] } });
  render(<GuardrailReviewerModelsSection />);

  expect(optionTexts(picker('protected_b'))).toEqual([NONE]);
  expect(picker('protected_b')).toHaveAccessibleDescription(
    expect.stringContaining(
      'com_ui_admin_guardrail_reviewer_no_eligible(com_ui_classification_protected_b)',
    ),
  );
});

const failLoadWith = (status: number, models = data.models) => {
  const error = new AxiosError('failed');
  const { options: _options, catalogueAvailable: _available, ...savedVersion } = data;
  const saved = { ...savedVersion, models };
  error.response = {
    status,
    data: { error_code: 'NOVA_MODEL_CATALOGUE_UNAVAILABLE', message: 'unavailable', saved },
  } as AxiosResponse;
  // Earlier cached data must not hide the newer saved version carried by the failure.
  mockQuery.mockReturnValue({
    data: { ...data, updatedAt: '2020-01-01T00:00:00.000Z' },
    error,
    isError: true,
    isFetching: false,
    refetch: mockRefetch,
  });
};

it.each([
  [401, 'com_ui_admin_guardrail_reviewer_catalogue_denied'],
  [403, 'com_ui_admin_guardrail_reviewer_catalogue_denied'],
  [429, 'com_ui_admin_guardrail_reviewer_catalogue_rate_limited'],
  [503, 'com_ui_admin_guardrail_reviewer_catalogue_unavailable'],
  [502, 'com_ui_admin_guardrail_reviewer_catalogue_unavailable'],
])(
  'explains a %s eligibility failure, keeps the saved choice unverified, and can clear it',
  async (status, key) => {
    const user = userEvent.setup();
    failLoadWith(status);
    render(<GuardrailReviewerModelsSection />);

    expect(screen.getByRole('alert')).toHaveTextContent(key);
    expect(optionTexts(picker('unclassified'))).toEqual([
      NONE,
      'com_ui_admin_guardrail_reviewer_unverified_option(azureOpenAI:mini)',
    ]);
    // Unknown eligibility is not reported as stale.
    expect(picker('unclassified')).not.toHaveAttribute('aria-invalid');

    await user.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRefetch).toHaveBeenCalled();

    await user.selectOptions(picker('unclassified'), NONE);
    await user.click(saveButton());
    expect(mockSave).toHaveBeenCalledWith(
      {
        models: { unclassified: null, protected_b: null },
        expectedUpdatedAt: data.updatedAt,
      },
      expect.any(Object),
    );
  },
);

it('during an outage clears one saved reviewer and keeps the other without offering new ones', async () => {
  const user = userEvent.setup();
  failLoadWith(503, { unclassified: 'azureOpenAI:mini', protected_b: 'azureOpenAI:pb' });
  render(<GuardrailReviewerModelsSection />);

  // Only None and the already-saved ID are offered; nothing new can be introduced.
  expect(optionTexts(picker('protected_b'))).toEqual([
    NONE,
    'com_ui_admin_guardrail_reviewer_unverified_option(azureOpenAI:pb)',
  ]);
  await user.selectOptions(picker('protected_b'), NONE);
  await user.click(saveButton());

  expect(mockSave).toHaveBeenCalledWith(
    {
      models: { unclassified: 'azureOpenAI:mini', protected_b: null },
      expectedUpdatedAt: data.updatedAt,
    },
    expect.any(Object),
  );
});

it.each([
  [
    400,
    'GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE',
    'com_ui_admin_guardrail_reviewer_not_eligible_error',
  ],
  [503, 'NOVA_MODEL_CATALOGUE_UNAVAILABLE', 'com_ui_admin_guardrail_reviewer_catalogue_error'],
  [429, 'NOVA_MODEL_CATALOGUE_UNAVAILABLE', 'com_ui_admin_guardrail_reviewer_catalogue_error'],
  [403, 'NOVA_MODEL_CATALOGUE_UNAVAILABLE', 'com_ui_admin_guardrail_reviewer_catalogue_error'],
])('announces a %s %s rejection and reloads eligibility', async (status, code, key) => {
  const user = userEvent.setup();
  failSaveWith(status, code);
  render(<GuardrailReviewerModelsSection />);

  await user.selectOptions(picker('protected_b'), 'GPT mini');
  await user.click(saveButton());

  expect(screen.getByRole('alert')).toHaveTextContent(key);
  expect(mockToast).toHaveBeenCalledWith({ status: 'error', message: key });
  expect(mockRefetch).toHaveBeenCalled();
  // The draft is kept so the admin can correct it.
  expect(picker('protected_b')).toHaveValue('azureOpenAI:mini');
});

it('keeps the draft on a conflict and offers to load the saved setting', async () => {
  const user = userEvent.setup();
  failSaveWith(409, 'GUARDRAIL_REVIEWER_MODELS_CONFLICT');
  render(<GuardrailReviewerModelsSection />);

  await user.selectOptions(picker('protected_b'), 'GPT mini');
  await user.click(saveButton());

  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_guardrail_reviewer_conflict');
  await user.click(
    screen.getByRole('button', { name: 'com_ui_admin_guardrail_reviewer_load_saved' }),
  );
  expect(picker('protected_b')).toHaveValue('');
  expect(picker('unclassified')).toHaveFocus();
});

it('after a conflict, an untouched classification follows the newer saved choice', async () => {
  const user = userEvent.setup();
  failSaveWith(409, 'GUARDRAIL_REVIEWER_MODELS_CONFLICT');
  const { rerender } = render(<GuardrailReviewerModelsSection />);

  await user.selectOptions(picker('protected_b'), 'GPT mini');
  await user.click(saveButton());
  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_guardrail_reviewer_conflict');

  // Another administrator cleared the Unclassified reviewer meanwhile; the refetch shows it.
  // Only the Protected B choice is unsaved, so the draft must not re-apply the old one.
  const newer: TAdminGuardrailReviewerModelsResponse = {
    ...data,
    models: { unclassified: null, protected_b: null },
    updatedAt: '2026-11-25T13:00:00.000Z',
  };
  mockQueryData(newer);
  rerender(<GuardrailReviewerModelsSection />);
  expect(picker('unclassified')).toHaveValue('');
  expect(picker('protected_b')).toHaveValue('azureOpenAI:mini');

  mockSave.mockReset();
  await user.click(saveButton());
  expect(mockSave).toHaveBeenCalledWith(
    {
      models: { unclassified: null, protected_b: 'azureOpenAI:mini' },
      expectedUpdatedAt: newer.updatedAt,
    },
    expect.any(Object),
  );
});

it('announces a load failure with a retry', async () => {
  const user = userEvent.setup();
  const error = new AxiosError('failed');
  // A catalogue failure without the saved setting cannot be edited safely.
  error.response = {
    status: 503,
    data: { error_code: 'NOVA_MODEL_CATALOGUE_UNAVAILABLE' },
  } as AxiosResponse;
  mockQuery.mockReturnValue({ error, isError: true, isFetching: false, refetch: mockRefetch });
  render(<GuardrailReviewerModelsSection />);

  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_guardrail_reviewer_load_error');
  await user.click(screen.getByRole('button', { name: 'com_ui_retry' }));
  expect(mockRefetch).toHaveBeenCalled();
});

it('keeps the visible Save label and accessible name beside a decorative spinner while saving', () => {
  mockSaving = true;
  render(<GuardrailReviewerModelsSection />);

  const button = saveButton();
  expect(button).toHaveTextContent('com_ui_save');
  expect(button).toHaveAttribute('aria-busy', 'true');
  // Decorative and removed under reduced motion; the label carries the meaning.
  const spinner = button.querySelector('svg');
  expect(spinner).toHaveAttribute('aria-hidden', 'true');
  expect(spinner).toHaveClass('motion-reduce:hidden');
});

it('has every key it renders in both English and French', () => {
  render(<GuardrailReviewerModelsSection />);
  const english = en as Record<string, string>;
  const french = fr as Record<string, string>;
  const keys = [...mockUsedKeys, ...Object.keys(english)].filter((key) =>
    key.startsWith('com_ui_admin_guardrail_reviewer_'),
  );

  expect(keys.length).toBeGreaterThan(0);
  for (const key of new Set(keys)) {
    expect(english[key]?.trim()).toBeTruthy();
    expect(french[key]?.trim()).toBeTruthy();
  }
});
