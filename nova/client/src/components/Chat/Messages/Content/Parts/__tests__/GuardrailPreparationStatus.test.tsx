import { act, render, screen } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import type { GuardrailPreparationProgress } from 'librechat-data-provider';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import {
  guardrailPreparationAtom,
  setGuardrailPreparation,
  clearGuardrailPreparation,
  setGuardrailPreparationNewStream,
  guardrailPreparationNewStreamAtom,
} from '~/store/guardrailPreparation';
import { MessageContext } from '~/Providers/MessageContext';
import AnnouncerContext from '~/Providers/AnnouncerContext';
import EmptyText from '../EmptyText';

let mockLocale: typeof en = en;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: keyof typeof en, values?: Record<string, string>) =>
    Object.entries(values ?? {}).reduce(
      (text, [name, value]) => text.replace(`{{${name}}}`, value),
      mockLocale[key],
    ),
}));

const announcePolite = jest.fn();

function renderPending(conversationId: string | null = 'conversation-1') {
  return render(
    <AnnouncerContext.Provider value={{ announcePolite, announceAssertive: jest.fn() }}>
      <MessageContext.Provider value={{ messageId: 'response', isExpanded: false, conversationId }}>
        <EmptyText />
      </MessageContext.Provider>
    </AnnouncerContext.Provider>,
  );
}

function progress(value: GuardrailPreparationProgress) {
  act(() => setGuardrailPreparation('conversation-1', value));
}

beforeEach(() => {
  mockLocale = en;
  announcePolite.mockClear();
  getDefaultStore().set(guardrailPreparationAtom, {});
  getDefaultStore().set(guardrailPreparationNewStreamAtom, null);
});

describe.each([
  ['en', en],
  ['fr', fr],
])('safety preparation status (%s)', (_language, locale) => {
  beforeEach(() => {
    mockLocale = locale;
  });

  it('shows a labelled, non-focusable progress bar and announces quarters only', () => {
    renderPending();
    expect(screen.getByText(locale.com_ui_thinking)).toBeInTheDocument();
    progress({ phase: 'preparing', completed: 0, total: 40 });
    const bar = screen.getByRole('progressbar', { name: locale.com_ui_guardrail_progress_label });
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    expect(bar).not.toHaveAttribute('tabindex');
    expect(screen.getByText(locale.com_ui_guardrail_preparing_note)).toBeInTheDocument();
    expect(announcePolite).toHaveBeenLastCalledWith({
      message: locale.com_a11y_guardrail_preparing,
      isStatus: true,
    });
    progress({ phase: 'preparing', completed: 5, total: 40 });
    progress({ phase: 'preparing', completed: 9, total: 40 });
    expect(announcePolite).toHaveBeenCalledTimes(1);
    progress({ phase: 'preparing', completed: 21, total: 40 });
    expect(bar).toHaveAttribute('aria-valuenow', '52');
    expect(
      screen.getByText(locale.com_ui_guardrail_preparing.replace('{{0}}', '52')),
    ).toBeInTheDocument();
    expect(announcePolite).toHaveBeenLastCalledWith({
      message: locale.com_a11y_guardrail_preparing_progress.replace('{{0}}', '50'),
      isStatus: true,
    });
    progress({ phase: 'reviewing', completed: 0, total: 1 });
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText(locale.com_ui_guardrail_reviewing)).toBeInTheDocument();
    expect(announcePolite).toHaveBeenLastCalledWith({
      message: locale.com_a11y_guardrail_reviewing,
      isStatus: true,
    });
  });

  it('shows AI review as status text without a bar or a premature error, announced once', () => {
    renderPending();
    progress({ phase: 'ai_review', completed: 0, total: 1 });
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText(locale.com_ui_guardrail_ai_review)).toBeInTheDocument();
    expect(screen.queryByText(locale.com_error_guardrail_blocked)).not.toBeInTheDocument();
    progress({ phase: 'ai_review', completed: 1, total: 1 });
    expect(announcePolite).toHaveBeenCalledTimes(1);
    expect(announcePolite).toHaveBeenLastCalledWith({
      message: locale.com_a11y_guardrail_ai_review,
      isStatus: true,
    });
  });
});

it('does not move under reduced motion: no spinning icon, transitions only with motion-safe', () => {
  const { container } = renderPending();
  progress({ phase: 'preparing', completed: 1, total: 4 });
  expect(container.querySelector('.nova-spin')).toBeNull();
  const fill = container.querySelector('[role="progressbar"] > div');
  expect(fill?.className).toContain('motion-safe:transition-[width]');
  expect(fill?.className).not.toMatch(/(^|\s)transition/);
});

it('returns to the thinking indicator when ready, and ignores other conversations or malformed events', () => {
  renderPending();
  act(() =>
    setGuardrailPreparation('conversation-2', { phase: 'preparing', completed: 1, total: 4 }),
  );
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  act(() =>
    setGuardrailPreparation('conversation-1', { phase: 'preparing', completed: 9, total: 4 }),
  );
  act(() => setGuardrailPreparation('conversation-1', { phase: 'preparing', text: 'leak' }));
  // The malformed events changed nothing; conversation-2's progress is kept for its own view.
  expect(getDefaultStore().get(guardrailPreparationAtom)).toEqual({
    'conversation-2': { phase: 'preparing', completed: 1, total: 4 },
  });
  progress({ phase: 'ready', completed: 1, total: 1 });
  expect(screen.getByText(en.com_ui_thinking)).toBeInTheDocument();
});

it('shows a new conversation only its own stream before the server identifier is known', () => {
  renderPending('new');
  // Another conversation's pending stream never appears in a new conversation.
  act(() =>
    setGuardrailPreparation('conversation-2', { phase: 'preparing', completed: 3, total: 4 }),
  );
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  act(() => setGuardrailPreparationNewStream('conversation-1'));
  progress({ phase: 'preparing', completed: 1, total: 4 });
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
});

it('clears only the finished stream, keeping other pending conversations', () => {
  renderPending('conversation-2');
  progress({ phase: 'preparing', completed: 1, total: 4 });
  act(() =>
    setGuardrailPreparation('conversation-2', { phase: 'preparing', completed: 2, total: 4 }),
  );
  act(() => clearGuardrailPreparation('conversation-1'));
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  act(() => clearGuardrailPreparation('conversation-2'));
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
});
