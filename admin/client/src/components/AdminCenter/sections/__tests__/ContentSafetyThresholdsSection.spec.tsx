import React from 'react';
import { AxiosError } from 'axios';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import type { TAdminContentSafetyThresholdsResponse } from 'librechat-data-provider';
import type { AxiosResponse } from 'axios';
import { ContentSafetyThresholdsSection } from '../security';

const mockQuery = jest.fn();
const mockSave = jest.fn();
const mockRefetch = jest.fn();
const mockToast = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}(${Object.values(options).join(',')})` : key,
}));
jest.mock('~/data-provider', () => ({
  useGetAdminContentSafetyThresholdsQuery: () => mockQuery(),
  useAdminUpdateContentSafetyThresholdsMutation: () => ({ mutate: mockSave, isLoading: false }),
}));
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockToast }),
}));

const allMedium = { hate: 'medium', sexual: 'medium', violence: 'medium', selfHarm: 'medium' };
const data: TAdminContentSafetyThresholdsResponse = {
  thresholds: {
    unclassified: { ...allMedium, hate: 'low' },
    protected_b: { hate: 'low', sexual: 'low', violence: 'low', selfHarm: 'low' },
  } as TAdminContentSafetyThresholdsResponse['thresholds'],
  updatedAt: '2026-11-16T12:00:00.000Z',
  updatedBy: 'admin-id',
  updatedByName: 'Admin User',
  updatedByEmail: 'admin@example.com',
};

const levels = ['7', 'high', '5', 'medium', '3', 'low', '1'];
const sliderName = (category: string, classification: string) =>
  `com_ui_admin_content_safety_select_label(com_ui_admin_content_safety_category_${category},com_ui_classification_${classification})`;
const getSlider = (category: string, classification: string) =>
  screen.getByRole<HTMLInputElement>('slider', { name: sliderName(category, classification) });
/** The stored level a slider shows, read from its native value. */
const levelOf = (slider: HTMLInputElement) => levels[Number(slider.value) - 1];
/**
 * jsdom does not implement range keyboard steps (the Playwright suite covers real keys), so this
 * sets the value the browser would produce and fires the same change event.
 */
const setLevel = (category: string, classification: string, level: string) =>
  fireEvent.change(getSlider(category, classification), {
    target: { value: String(levels.indexOf(level) + 1) },
  });
const saveButton = () => screen.getByRole('button', { name: 'com_ui_save' });

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.mockReturnValue({ data, isError: false, isFetching: false, refetch: mockRefetch });
});

it('renders a labelled slider group per classification with stored values', () => {
  render(<ContentSafetyThresholdsSection />);

  const all = screen.getByRole('group', { name: 'com_ui_admin_content_safety_caption' });
  expect(all).toHaveAccessibleDescription('com_ui_admin_content_safety_desc');
  const unclassified = within(all).getByRole('group', {
    name: 'com_ui_classification_unclassified',
  });
  expect(
    within(unclassified)
      .getAllByRole('slider')
      .map((slider) => slider.getAttribute('aria-label')),
  ).toEqual(
    ['violence', 'self_harm', 'sexual', 'hate'].map((category) =>
      sliderName(category, 'unclassified'),
    ),
  );
  expect(
    within(all).getByRole('group', { name: 'com_ui_classification_protected_b' }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole('slider')).toHaveLength(8);

  const hate = getSlider('hate', 'unclassified');
  expect(hate).toHaveAttribute('type', 'range');
  expect(hate).toHaveAttribute('min', '1');
  expect(hate).toHaveAttribute('max', '7');
  expect(hate).toHaveAttribute('step', '1');
  expect(levelOf(hate)).toBe('low');
  expect(hate).toHaveAttribute('aria-valuetext', 'com_ui_admin_content_safety_strength(6)');
  expect(hate).toHaveAccessibleDescription('com_ui_admin_content_safety_effect(2,2)');
  expect(levelOf(getSlider('self_harm', 'protected_b'))).toBe('low');
  const violence = getSlider('violence', 'unclassified');
  expect(levelOf(violence)).toBe('medium');
  expect(violence).toHaveAttribute('aria-valuetext', 'com_ui_admin_content_safety_strength(4)');
  expect(violence).toHaveAccessibleDescription('com_ui_admin_content_safety_effect(4,4)');
  // The level name is always shown as text, so the value never depends on colour or position.
  expect(screen.getAllByText('com_ui_admin_content_safety_strength(6)')).toHaveLength(5);
  expect(screen.getAllByText('com_ui_admin_content_safety_strength(4)')).toHaveLength(3);
  expect(screen.getByText(/Admin User \(admin@example.com\)/)).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();
});

it('saves the full payload without confirmation when screening only tightens', async () => {
  const user = userEvent.setup();
  render(<ContentSafetyThresholdsSection />);

  setLevel('violence', 'unclassified', '3');
  expect(screen.getByRole('status')).toHaveTextContent('com_ui_admin_content_safety_unsaved');
  expect(getSlider('violence', 'unclassified')).toHaveAttribute(
    'aria-valuetext',
    'com_ui_admin_content_safety_strength(5)',
  );
  expect(getSlider('violence', 'unclassified')).toHaveAccessibleDescription(
    'com_ui_admin_content_safety_effect(3,2) com_ui_admin_content_safety_saved_value(4)',
  );
  await user.click(saveButton());

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(mockSave).toHaveBeenCalledWith(
    {
      thresholds: {
        unclassified: { ...data.thresholds.unclassified, violence: '3' },
        protected_b: data.thresholds.protected_b,
      },
      expectedUpdatedAt: data.updatedAt,
    },
    expect.anything(),
  );
});

it('requires keyboard-operable confirmation before loosening and lists the change', async () => {
  const user = userEvent.setup();
  render(<ContentSafetyThresholdsSection />);

  setLevel('hate', 'protected_b', 'high');
  expect(getSlider('hate', 'protected_b')).toHaveAttribute(
    'aria-valuetext',
    'com_ui_admin_content_safety_strength(2)',
  );
  await user.click(saveButton());

  const dialog = await screen.findByRole('dialog');
  expect(mockSave).not.toHaveBeenCalled();
  expect(
    within(dialog).getByText(
      'com_ui_admin_content_safety_confirm_change(com_ui_admin_content_safety_category_hate,com_ui_classification_protected_b,6,2,6,6)',
    ),
  ).toBeInTheDocument();

  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(mockSave).not.toHaveBeenCalled();

  await user.click(saveButton());
  const confirm = await screen.findByRole('button', {
    name: 'com_ui_admin_content_safety_confirm_save',
  });
  confirm.focus();
  await user.keyboard('{Enter}');
  expect(mockSave).toHaveBeenCalledWith(
    {
      thresholds: {
        unclassified: data.thresholds.unclassified,
        protected_b: { ...data.thresholds.protected_b, hate: 'high' },
      },
      expectedUpdatedAt: data.updatedAt,
    },
    expect.anything(),
  );
});

it('announces save failures and keeps the unsaved draft', async () => {
  mockSave.mockImplementation((_payload, { onError }) => onError(new Error('failed')));
  const user = userEvent.setup();
  render(<ContentSafetyThresholdsSection />);

  setLevel('sexual', 'unclassified', 'low');
  await user.click(saveButton());

  expect(mockToast).toHaveBeenCalledWith({
    status: 'error',
    message: 'com_ui_admin_content_safety_save_error',
  });
  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_content_safety_save_error');
  expect(levelOf(getSlider('sexual', 'unclassified'))).toBe('low');
});

it('reports a concurrent save, refetches and keeps the draft for re-applying', async () => {
  mockSave.mockImplementation((_payload, { onError }) =>
    onError(
      new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 409,
        data: { error_code: 'CONTENT_SAFETY_THRESHOLDS_CONFLICT' },
      } as AxiosResponse),
    ),
  );
  const user = userEvent.setup();
  render(<ContentSafetyThresholdsSection />);

  setLevel('sexual', 'unclassified', 'low');
  await user.click(saveButton());

  expect(mockToast).toHaveBeenCalledWith({
    status: 'error',
    message: 'com_ui_admin_content_safety_conflict',
  });
  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_content_safety_conflict');
  expect(mockRefetch).toHaveBeenCalledTimes(1);
  expect(levelOf(getSlider('sexual', 'unclassified'))).toBe('low');
  expect(saveButton()).toBeEnabled();
});

it('clears the conflict when the refetched values already match the draft', async () => {
  mockSave.mockImplementation((_payload, { onError }) =>
    onError(
      new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 409,
        data: { error_code: 'CONTENT_SAFETY_THRESHOLDS_CONFLICT' },
      } as AxiosResponse),
    ),
  );
  const user = userEvent.setup();
  const { rerender } = render(<ContentSafetyThresholdsSection />);

  setLevel('sexual', 'unclassified', 'low');
  await user.click(saveButton());
  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_content_safety_conflict');

  // The other administrator saved exactly what this draft holds.
  const sameAsDraft: TAdminContentSafetyThresholdsResponse = {
    ...data,
    thresholds: {
      ...data.thresholds,
      unclassified: { ...data.thresholds.unclassified, sexual: 'low' },
    },
    updatedAt: '2026-11-16T12:05:00.000Z',
    updatedByName: 'Other admin',
  };
  mockQuery.mockReturnValue({
    data: sameAsDraft,
    isError: false,
    isFetching: false,
    refetch: mockRefetch,
  });
  rerender(<ContentSafetyThresholdsSection />);

  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(levelOf(getSlider('sexual', 'unclassified'))).toBe('low');
  expect(saveButton()).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'com_ui_admin_content_safety_discard' }),
  ).toBeDisabled();

  // The cleared edit no longer holds the stale version, so a new edit is not reported as stale.
  setLevel('violence', 'unclassified', 'low');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await user.click(saveButton());
  expect(mockSave).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedUpdatedAt: sameAsDraft.updatedAt }),
    expect.anything(),
  );
});

describe('when the saved thresholds change on the server', () => {
  const newer: TAdminContentSafetyThresholdsResponse = {
    ...data,
    thresholds: {
      unclassified: { ...data.thresholds.unclassified, sexual: 'low' },
      protected_b: { ...data.thresholds.protected_b, violence: 'medium' },
    },
    updatedAt: '2026-11-16T12:05:00.000Z',
    updatedByName: 'Other admin',
  };
  const receiveNewer = () =>
    mockQuery.mockReturnValue({
      data: newer,
      isError: false,
      isFetching: false,
      refetch: mockRefetch,
    });

  it('shows the new values when there are no unsaved edits', () => {
    const { rerender } = render(<ContentSafetyThresholdsSection />);

    receiveNewer();
    rerender(<ContentSafetyThresholdsSection />);

    expect(levelOf(getSlider('sexual', 'unclassified'))).toBe('low');
    expect(levelOf(getSlider('violence', 'protected_b'))).toBe('medium');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('keeps unsaved edits, announces the change and can load the saved values', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ContentSafetyThresholdsSection />);
    setLevel('hate', 'unclassified', 'medium');

    receiveNewer();
    rerender(<ContentSafetyThresholdsSection />);

    expect(levelOf(getSlider('hate', 'unclassified'))).toBe('medium');
    expect(levelOf(getSlider('sexual', 'unclassified'))).toBe('medium');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'com_ui_admin_content_safety_server_changed',
    );

    await user.click(
      screen.getByRole('button', { name: 'com_ui_admin_content_safety_load_saved' }),
    );

    expect(levelOf(getSlider('hate', 'unclassified'))).toBe('low');
    expect(levelOf(getSlider('sexual', 'unclassified'))).toBe('low');
    // The notice disappears, so focus moves to the first slider, Unclassified Violence.
    expect(getSlider('violence', 'unclassified')).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('confirms loosening against the current saved values and sends their version', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ContentSafetyThresholdsSection />);
    // Tightens the version the admin loaded, so it needs no confirmation on its own.
    setLevel('violence', 'unclassified', 'low');

    receiveNewer();
    rerender(<ContentSafetyThresholdsSection />);
    await user.click(saveButton());

    // The kept draft still says Medium where the other admin tightened Sexual to Low.
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'com_ui_admin_content_safety_confirm_change(com_ui_admin_content_safety_category_sexual,com_ui_classification_unclassified,6,4,4,4)',
    ]);
    await user.click(
      within(dialog).getByRole('button', { name: 'com_ui_admin_content_safety_confirm_save' }),
    );
    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({ expectedUpdatedAt: newer.updatedAt }),
      expect.anything(),
    );
  });
});

it('discards edits and restores medium defaults on request', async () => {
  const user = userEvent.setup();
  render(<ContentSafetyThresholdsSection />);

  setLevel('hate', 'unclassified', 'high');
  await user.click(screen.getByRole('button', { name: 'com_ui_admin_content_safety_discard' }));
  expect(levelOf(getSlider('hate', 'unclassified'))).toBe('low');
  expect(saveButton()).toBeDisabled();

  await user.click(
    screen.getByRole('button', { name: 'com_ui_admin_content_safety_restore_defaults' }),
  );
  expect(screen.getAllByRole<HTMLInputElement>('slider').map(levelOf)).toEqual(
    Array(8).fill('medium'),
  );
});

it('announces load errors and offers a retry instead of the form', async () => {
  mockQuery.mockReturnValue({ isError: true, isFetching: false, refetch: mockRefetch });
  const user = userEvent.setup();
  render(<ContentSafetyThresholdsSection />);

  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_content_safety_load_error');
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'com_ui_retry' }));
  expect(mockRefetch).toHaveBeenCalledTimes(1);
});
