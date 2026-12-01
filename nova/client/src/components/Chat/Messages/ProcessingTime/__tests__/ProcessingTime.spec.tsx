import { useSetRecoilState } from 'recoil';
import userEvent from '@testing-library/user-event';
import { act, render, screen, waitFor, within } from 'test/layout-test-utils';
import type { ProcessingTiming } from 'librechat-data-provider';
import { formatProcessingDuration } from '../format';
import { registry } from '~/components/Nav/Settings/registry';
import { TABS } from '~/components/Nav/Settings/types';
import useLocalize from '~/hooks/useLocalize';
import i18n from '~/locales/i18n';
import ProcessingTime from '../ProcessingTime';
import store from '~/store';

const DETAILS_KEY = 'showProcessingDetails';

const timing: ProcessingTiming = {
  version: 1,
  totalMs: 12_440,
  status: 'completed',
  mode: 'response',
  complete: true,
  droppedSpans: 0,
  spans: [
    {
      id: 's1',
      category: 'guardrail',
      stage: 'input',
      startMs: 0,
      durationMs: 420,
      attempt: 1,
      outcome: 'success',
    },
    {
      id: 's2',
      category: 'model',
      label: 'gpt-4o',
      startMs: 500,
      durationMs: 9_000,
      attempt: 2,
      outcome: 'success',
    },
    {
      id: 's3',
      category: 'tool',
      label: 'web_search',
      startMs: 1_000,
      durationMs: 2_000,
      attempt: 1,
      outcome: 'error',
    },
  ],
};

function trigger() {
  return screen.getByTestId('processing-time');
}

async function renderTiming(value: unknown, language = 'en') {
  await act(() => i18n.changeLanguage(language));
  return render(
    <>
      <button type="button" aria-label="before" />
      <ProcessingTime processingTiming={value} />
      <button type="button" aria-label="after" />
    </>,
  );
}

afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  localStorage.clear();
  await act(() => i18n.changeLanguage('en'));
});

describe('ProcessingTime with processing details enabled', () => {
  beforeEach(() => {
    localStorage.setItem(DETAILS_KEY, 'true');
  });

  it.each([[undefined], [null], [{ ...timing, totalMs: -5 }], [{ totalMs: 1 }]])(
    'renders nothing for absent or invalid timing %#',
    async (value) => {
      await renderTiming(value);
      expect(screen.queryByTestId('processing-time')).not.toBeInTheDocument();
    },
  );

  it.each([
    ['en', 'Processed in 12.4 s'],
    ['fr', 'Traitement en 12,4 s'],
  ])('labels the total with locale-aware formatting in %s', async (language, label) => {
    await renderTiming(timing, language);
    expect(trigger()).toHaveTextContent(label);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it.each([
    [{ mode: 'continuation' }, 'Continuation processed in 12.4 s', 'Suite traitée en 12,4 s'],
    [{ status: 'interrupted' }, 'Stopped after 12.4 s', 'Interrompu après 12,4 s'],
    [{ status: 'failed' }, 'Failed after 12.4 s', 'Échec après 12,4 s'],
  ])('identifies continuation and terminal states %#', async (patch, en, fr) => {
    await renderTiming({ ...timing, ...patch });
    expect(trigger()).toHaveTextContent(en);
    await renderTiming({ ...timing, ...patch }, 'fr');
    expect(screen.getAllByTestId('processing-time')[1]).toHaveTextContent(fr);
  });

  it.each([
    ['en', 'Processed in 12.4 s', 'Some call details are unavailable.'],
    ['fr', 'Traitement en 12,4 s', 'Certains détails des appels ne sont pas disponibles.'],
  ])(
    'keeps the measured total clean when call details are incomplete in %s',
    async (language, total, note) => {
      const user = userEvent.setup();
      await renderTiming({ ...timing, complete: false }, language);

      // The total is measured wall-clock time; only the call breakdown can be incomplete.
      expect(trigger().textContent).toBe(total);
      expect(screen.queryByText(note)).not.toBeInTheDocument();
      await user.click(trigger());
      expect(await screen.findByRole('dialog')).toHaveTextContent(note);
      expect(trigger().textContent).toBe(total);
    },
  );

  it('opens on keyboard focus without moving focus, then Tab enters and Escape returns', async () => {
    // jsdom has no layout; Ariakit only moves focus into portaled content it considers visible.
    jest
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{}] as unknown as DOMRectList);
    const user = userEvent.setup();
    await renderTiming(timing);

    await user.tab();
    await user.tab();
    expect(trigger()).toHaveFocus();
    const dialog = await screen.findByRole('dialog', { name: 'Processing report' });
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(trigger()).toHaveAttribute('aria-controls', dialog.id);

    await user.tab();
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveFocus());

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on Escape while the trigger keeps focus and does not reopen', async () => {
    const user = userEvent.setup();
    await renderTiming(timing);
    await user.tab();
    await user.tab();
    await screen.findByRole('dialog');

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();
  });

  it('closes when keyboard focus moves past the trigger and details', async () => {
    const user = userEvent.setup();
    await renderTiming(timing);
    await user.tab();
    await user.tab();
    await screen.findByRole('dialog');
    await user.tab({ shift: true });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('toggles on tap and click', async () => {
    const user = userEvent.setup();
    await renderTiming(timing);

    await user.pointer({ keys: '[TouchA]', target: trigger() });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.pointer({ keys: '[TouchA]', target: trigger() });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(trigger());
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(trigger());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('opens on hover, persists while the pointer moves into the details, and pins on click', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderTiming(timing);

    await user.hover(trigger());
    act(() => jest.advanceTimersByTime(200));
    const dialog = await screen.findByRole('dialog');

    await user.unhover(trigger());
    await user.hover(dialog);
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.unhover(dialog);
    act(() => jest.advanceTimersByTime(1000));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.hover(trigger());
    act(() => jest.advanceTimersByTime(200));
    await screen.findByRole('dialog');
    await user.click(trigger());
    await user.unhover(trigger());
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps hover-opened details open while keyboard focus is inside them', async () => {
    jest
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{}] as unknown as DOMRectList);
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderTiming(timing);

    await user.hover(trigger());
    act(() => jest.advanceTimersByTime(200));
    await screen.findByRole('dialog');
    const row = screen.getAllByRole('option')[0];
    act(() => row.focus());

    await user.unhover(trigger());
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(row).toHaveFocus();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();
  });

  it('hover-closes again after Escape dismisses details that held focus', async () => {
    jest
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{}] as unknown as DOMRectList);
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderTiming(timing);
    await user.tab();
    await user.tab();
    await screen.findByRole('dialog');
    await user.tab();
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();

    await user.hover(trigger());
    act(() => jest.advanceTimersByTime(200));
    await screen.findByRole('dialog');
    await user.unhover(trigger());
    act(() => jest.advanceTimersByTime(1000));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('cancels and blocks hover hiding while keyboard focus is on the trigger', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderTiming(timing);

    await user.hover(trigger());
    act(() => jest.advanceTimersByTime(200));
    await screen.findByRole('dialog');
    await user.unhover(trigger());
    // Programmatic focus stands in for a screen reader or shortcut moving focus to the trigger.
    act(() => trigger().focus());
    expect(trigger()).toHaveFocus();
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // A later pointer exit must not hide details while keyboard focus remains on the trigger.
    await user.hover(trigger());
    await user.unhover(trigger());
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('lets hover-opened details close after Escape dismisses keyboard-opened ones', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderTiming(timing);
    await user.tab();
    await user.tab();
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();

    await user.hover(trigger());
    act(() => jest.advanceTimersByTime(200));
    await screen.findByRole('dialog');
    await user.unhover(trigger());
    act(() => jest.advanceTimersByTime(1000));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('still hover-closes after a mouse click leaves pointer focus on the trigger', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderTiming(timing);

    await user.click(trigger());
    await screen.findByRole('dialog');
    await user.click(trigger());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();

    await user.unhover(trigger());
    await user.hover(trigger());
    act(() => jest.advanceTimersByTime(200));
    await screen.findByRole('dialog');
    await user.unhover(trigger());
    act(() => jest.advanceTimersByTime(1000));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('toggles focus-opened details with Enter and Space', async () => {
    const user = userEvent.setup();
    await renderTiming(timing);
    await user.tab();
    await user.tab();
    await screen.findByRole('dialog');

    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();
    await user.keyboard(' ');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('names and describes each call for screen readers without per-row visible text', async () => {
    const user = userEvent.setup();
    await renderTiming(timing);
    await user.click(trigger());
    const dialog = await screen.findByRole('dialog');
    const list = within(dialog).getByRole('listbox', { name: 'Measured calls' });
    const options = within(list).getAllByRole('option');

    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Processing report',
    );
    expect(within(dialog).getByTestId('processing-time-total')).toHaveTextContent('Total: 12.4 s');
    expect(options.map((option) => option.getAttribute('aria-label'))).toEqual([
      'Safety check · input, 420 ms',
      'Model call · gpt-4o, 9.0 s',
      'Tool call · web_search, 2.0 s',
    ]);
    expect(options[0]).toHaveAccessibleDescription('started at 0 ms · ended at 420 ms · Completed');
    expect(options[1]).toHaveAccessibleDescription(
      'started at 500 ms · ended at 9.5 s · attempt 2 · Completed · overlapping calls: 1',
    );
    expect(options[2]).toHaveAccessibleDescription(
      'started at 1.0 s · ended at 3.0 s · Failed · overlapping calls: 1',
    );
    // Compact anatomy: icon and short name, duration, and track on one line, plus the hidden
    // description; start, end, and status stay off the visible row.
    for (const option of options) {
      expect(option.children).toHaveLength(4);
      expect(option.children[0].querySelector('svg')).not.toBeNull();
      expect(option.children[2]).toHaveAttribute('data-testid', 'processing-time-track');
      expect(option.children[3]).toHaveClass('sr-only');
    }
    expect(
      within(dialog)
        .getAllByTestId('processing-time-label')
        .map((label) => label.textContent),
    ).toEqual(['input', 'gpt-4o', 'web_search']);
    expect(within(dialog).getByTestId('processing-time-call-details')).toHaveTextContent(
      'Select a call to see its details.',
    );
    // Only the short notes that apply: these calls overlap, and every detail is available.
    expect(dialog).toHaveTextContent('Bars that overlap ran at the same time.');
    expect(dialog).not.toHaveTextContent('Some call details are unavailable.');
    expect(dialog).not.toHaveTextContent(/caused|Indented|dashed|Measured on the server/);
  });

  it('shows one call at a time in the detail panel on focus, arrow keys, hover, and tap', async () => {
    jest
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{}] as unknown as DOMRectList);
    const user = userEvent.setup();
    await renderTiming(timing);
    await user.tab();
    await user.tab();
    const dialog = await screen.findByRole('dialog');
    const details = within(dialog).getByTestId('processing-time-call-details');
    const options = within(dialog).getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-controls', details.id);

    // One tab stop: Tab enters the first call, arrows move between calls.
    await user.tab();
    await waitFor(() => expect(options[0]).toHaveFocus());
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(details).toHaveTextContent(
      'Safety check · input420 ms · started at 0 ms · ended at 420 ms · Completed',
    );
    await user.keyboard('{ArrowDown}');
    expect(options[1]).toHaveFocus();
    expect(options[0]).toHaveAttribute('aria-selected', 'false');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(details).toHaveTextContent(
      'Model call · gpt-4o9.0 s · started at 500 ms · ended at 9.5 s · attempt 2 · Completedoverlapping calls: 1',
    );
    await user.keyboard('{End}');
    expect(options[2]).toHaveFocus();
    expect(details).toHaveTextContent('Tool call · web_search2.0 s · started at 1.0 s');

    // Hover previews another call; leaving the list returns to the selected one.
    await user.hover(options[0]);
    expect(details).toHaveTextContent('Safety check · input');
    expect(options[2]).toHaveAttribute('aria-selected', 'true');
    await user.unhover(within(dialog).getByRole('listbox'));
    expect(details).toHaveTextContent('Tool call · web_search');

    await user.pointer({ keys: '[TouchA]', target: options[1] });
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(details).toHaveTextContent('Model call · gpt-4o');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps long labels on one ellipsized line with the full name in the accessible name', async () => {
    const user = userEvent.setup();
    // Labels are capped at 64 identifier characters, the widest a row must handle.
    const label = `connector.${'long_tool_name_'.repeat(3)}`.padEnd(64, 'x');
    await renderTiming({ ...timing, spans: [{ ...timing.spans[2], label }] });
    await user.click(trigger());
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByTestId('processing-time-label')).toHaveClass('truncate');
    expect(
      within(dialog).getByRole('option', { name: `Tool call · ${label}, 2.0 s` }),
    ).toBeInTheDocument();
  });

  it('draws a decorative waterfall bar per call on the shared total axis', async () => {
    const user = userEvent.setup();
    await renderTiming(timing, 'fr');
    await user.click(trigger());
    const dialog = await screen.findByRole('dialog');

    const axis = within(dialog).getByTestId('processing-time-axis');
    expect(axis).toHaveAttribute('aria-hidden', 'true');
    expect(axis).toHaveTextContent('0 ms6,2 s12,4 s');
    const bars = within(dialog).getAllByTestId('processing-time-bar');
    expect(bars).toHaveLength(3);
    expect(bars[0].closest('[aria-hidden="true"]')).not.toBeNull();
    // Model call: starts 500 ms and lasts 9 000 ms on the 12 440 ms axis.
    expect(bars[1].style.getPropertyValue('--bar-offset')).toBe(`${(500 / 12_440) * 100}%`);
    expect(bars[1].style.getPropertyValue('--bar-width')).toBe(`${(9_000 / 12_440) * 100}%`);
    expect(bars.map((bar) => bar.className.match(/\bbg-(\w+)-700\b/)?.[1])).toEqual([
      'amber',
      'blue',
      'violet',
    ]);
    expect(bars.some((bar) => bar.hasAttribute('data-open'))).toBe(false);
  });

  it('indents and describes calls measured inside another call', async () => {
    const user = userEvent.setup();
    await renderTiming({
      ...timing,
      spans: [
        timing.spans[2],
        { ...timing.spans[0], id: 's4', parentId: 's3', startMs: 2_500, stage: 'tool_output' },
      ],
    });
    await user.click(trigger());
    const dialog = await screen.findByRole('dialog');
    const options = within(dialog).getAllByRole('option');

    expect(options[1]).toHaveAccessibleDescription(
      'started at 2.5 s · ended at 2.9 s · Completed · measured inside Tool call · web_search',
    );
    // Containment is not reported as an unrelated overlapping call.
    expect(options[1]).not.toHaveAccessibleDescription(/overlapping calls/);
    const labels = within(dialog).getAllByTestId('processing-time-label');
    expect(labels[1].parentElement).toHaveStyle({ paddingInlineStart: '0.75rem' });
    // Containment is explained in the call's details, not in a note under the chart.
    expect(dialog).not.toHaveTextContent(/Indented/);
    await user.click(options[1]);
    expect(within(dialog).getByTestId('processing-time-call-details')).toHaveTextContent(
      'measured inside Tool call · web_search',
    );
  });

  it('shows a zero-duration call as a minimal tick at its start', async () => {
    const user = userEvent.setup();
    await renderTiming({ ...timing, totalMs: 0, spans: [{ ...timing.spans[0], durationMs: 0 }] });
    await user.click(trigger());
    const dialog = await screen.findByRole('dialog');
    const bar = within(dialog).getByTestId('processing-time-bar');

    expect(bar.style.getPropertyValue('--bar-offset')).toBe('0%');
    expect(bar.style.getPropertyValue('--bar-width')).toBe('0%');
    expect(bar.style.getPropertyValue('--bar-min')).toBe('2px');
    expect(within(dialog).getByRole('option')).toHaveAccessibleDescription(
      'started at 0 ms · ended at 0 ms · Completed',
    );
  });

  it('notes unavailable details for incomplete calls, dropped spans, and partial coverage in French', async () => {
    const user = userEvent.setup();
    await renderTiming(
      {
        ...timing,
        complete: false,
        droppedSpans: 3,
        spans: [{ id: 's1', category: 'model', startMs: 10, attempt: 1, outcome: 'incomplete' }],
      },
      'fr',
    );
    await user.click(trigger());
    const dialog = await screen.findByRole('dialog', { name: 'Rapport de traitement' });
    const option = within(dialog).getByRole('option', {
      name: 'Appel au modèle, Fin non enregistrée',
    });

    expect(option).toHaveAccessibleDescription('commencé à 10 ms');
    // The duration column shows no measured value for an unfinished call.
    expect(option).toHaveTextContent(/^Appel au modèle—/);
    await user.click(option);
    expect(within(dialog).getByTestId('processing-time-call-details')).toHaveTextContent(
      'Appel au modèleFin non enregistrée · commencé à 10 ms',
    );
    const bar = within(dialog).getByTestId('processing-time-bar');
    expect(bar).toHaveAttribute('data-open', 'true');
    expect(bar.className).toContain('border-dashed');
    // An uncertain range from its start to the end of the axis; no measured end is drawn.
    expect(bar.style.getPropertyValue('--bar-offset')).toBe(`${(10 / 12_440) * 100}%`);
    expect(bar.style.getPropertyValue('--bar-width')).toBe(`${100 - (10 / 12_440) * 100}%`);
    // One short note covers the missing end, the dropped calls, and partial coverage.
    expect(dialog).toHaveTextContent('Certains détails des appels ne sont pas disponibles.');
    expect(dialog).not.toHaveTextContent(/pointillés|autres appels|chevauchent/);
    expect(dialog).not.toHaveTextContent('terminé à');
  });

  it('explains when no individual calls were measured', async () => {
    const user = userEvent.setup();
    await renderTiming({ ...timing, spans: [] });
    await user.click(trigger());
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'No individual calls were measured.',
    );
  });

  it.each([
    ['en', 'Processing report', 'Total: 12.4 s', 'Latest continuation only.'],
    ['fr', 'Rapport de traitement', 'Total : 12,4 s', 'Dernière suite seulement.'],
  ])(
    'titles the report and shows the total below it in %s',
    async (language, title, total, note) => {
      const user = userEvent.setup();
      await renderTiming({ ...timing, mode: 'continuation', spans: [timing.spans[0]] }, language);
      await user.click(trigger());
      const dialog = await screen.findByRole('dialog', { name: title });
      const heading = within(dialog).getByRole('heading', { level: 2, name: title });

      expect(dialog).toHaveAttribute('aria-labelledby', heading.id);
      const totalLine = within(dialog).getByTestId('processing-time-total');
      expect(totalLine).toHaveTextContent(total);
      expect(heading.compareDocumentPosition(totalLine)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(dialog).toHaveTextContent(note);
      // One sequential call: no overlap note, no unavailable note, and no tab framework.
      expect(dialog).not.toHaveTextContent(/overlap|chevauchent|unavailable|disponibles/);
      expect(within(dialog).queryByRole('tablist')).not.toBeInTheDocument();
    },
  );
});

function DetailsSetting({ onReady }: { onReady: (set: (value: boolean) => void) => void }) {
  const set = useSetRecoilState(store.showProcessingDetails);
  onReady(set);
  return null;
}

describe('ProcessingTime with processing details off (default)', () => {
  it('shows the total as plain text with no report on hover, focus, click, or tap', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderTiming({ ...timing, complete: false });
    const total = trigger();

    expect(total.tagName).toBe('SPAN');
    // Incomplete call details never mark the total, and the gap note lives only in the report.
    expect(total.textContent).toBe('Processed in 12.4 s');
    expect(screen.queryByText('Some call details are unavailable.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Processed/ })).not.toBeInTheDocument();
    expect(total).not.toHaveAttribute('aria-expanded');
    expect(total).not.toHaveAttribute('tabindex');

    // Tab skips the total entirely: from the button before it straight to the button after it.
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
    await user.hover(total);
    act(() => jest.advanceTimersByTime(1000));
    await user.click(total);
    await user.pointer({ keys: '[TouchA]', target: total });
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('updates an already rendered message when the setting changes and closes an open report', async () => {
    const user = userEvent.setup();
    let setDetails: (value: boolean) => void = () => undefined;
    render(
      <>
        <DetailsSetting onReady={(set) => (setDetails = set)} />
        <ProcessingTime processingTiming={timing} />
      </>,
    );
    expect(trigger().tagName).toBe('SPAN');

    // The message's props never change; the preference subscription alone re-renders it.
    act(() => setDetails(true));
    expect(trigger().tagName).toBe('BUTTON');
    await user.click(trigger());
    expect(await screen.findByRole('dialog', { name: 'Processing report' })).toBeInTheDocument();

    act(() => setDetails(false));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger().tagName).toBe('SPAN');
    expect(trigger()).toHaveTextContent('Processed in 12.4 s');
  });
});

describe('Show processing details setting', () => {
  const entry = registry.find((candidate) => candidate.id === 'showProcessingDetails');

  it('is a personal General · Appearance switch available to every user', () => {
    // Nova hides the Chat tab, so the switch must live in a tab every user sees.
    const tab = TABS.find((candidate) => candidate.id === entry?.tab);
    expect(entry).toMatchObject({ tab: 'general', section: 'appearance' });
    expect(entry?.show).toBeUndefined();
    expect(tab?.show).toBeUndefined();
  });

  it.each([
    ['en', 'Show processing details', 'Show a breakdown of model, tool, and safety checks.'],
    [
      'fr',
      'Afficher les détails du traitement',
      'Afficher la répartition des appels au modèle, des appels d’outils et des vérifications de sécurité.',
    ],
  ])('is off by default and persists across reloads in %s', async (language, name, description) => {
    if (!entry) {
      throw new Error('missing setting');
    }
    const Setting = entry.Component;
    const user = userEvent.setup();
    await act(() => i18n.changeLanguage(language));
    const view = render(
      <>
        <Setting />
        <ProcessingTime processingTiming={timing} />
      </>,
    );
    const toggle = screen.getByRole('switch', { name });
    expect(toggle).toHaveAccessibleDescription(description);
    expect(toggle).not.toBeChecked();
    expect(trigger().tagName).toBe('SPAN');

    await user.click(toggle);
    expect(toggle).toBeChecked();
    expect(localStorage.getItem(DETAILS_KEY)).toBe('true');
    expect(trigger().tagName).toBe('BUTTON');

    // A reload starts a fresh Recoil store from the saved preference.
    view.unmount();
    render(
      <>
        <Setting />
        <ProcessingTime processingTiming={timing} />
      </>,
    );
    expect(screen.getByRole('switch', { name })).toBeChecked();
    expect(trigger().tagName).toBe('BUTTON');

    await user.click(screen.getByRole('switch', { name }));
    expect(localStorage.getItem(DETAILS_KEY)).toBe('false');
    expect(trigger().tagName).toBe('SPAN');
  });
});

describe('processing time formatting', () => {
  function Formatter({ ms, locale }: { ms: number; locale: string }) {
    const localize = useLocalize();
    return <span>{formatProcessingDuration(ms, locale, localize)}</span>;
  }

  it.each([
    [0, 'en', '0 ms'],
    [999, 'en', '999 ms'],
    [1_049, 'en', '1.0 s'],
    [59_999, 'en', '59.9 s'],
    [125_400, 'en', '2 min 5 s'],
    [12_440, 'fr', '12,4 s'],
    [3_723_000, 'fr', '62 min 3 s'],
  ])('formats %d ms in %s as %s', async (ms, locale, expected) => {
    await act(() => i18n.changeLanguage(locale));
    render(<Formatter ms={ms} locale={locale} />);
    expect(screen.getByText(expected)).toBeInTheDocument();
  });
});
