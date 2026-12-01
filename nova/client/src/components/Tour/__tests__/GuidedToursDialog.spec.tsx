import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { GuidedTourCatalogItem, GuidedTourId } from '../registry';
import { GUIDED_TOUR_IDS, getGuidedTourDefinition } from '../registry';
import GuidedToursDialog from '../GuidedToursDialog';

jest.mock('@librechat/client', () => ({
  Button: ({
    children,
    size: _size,
    variant: _variant,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { size?: string; variant?: string }) => (
    <button {...props}>{children}</button>
  ),
  OGDialog: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? <>{children}</> : null,
  OGDialogContent: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
  OGDialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  OGDialogTitle: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

const completedIds = new Set<GuidedTourId>([
  'deep-research-setup',
  'composer-slash',
  'composer-at',
]);
const unavailableIds = new Set<GuidedTourId>([
  'source-analysis-setup',
  'source-analysis-results',
  'learning-hub',
]);

const catalogFromTwelveReceipts = GUIDED_TOUR_IDS.map<GuidedTourCatalogItem>((id) => {
  const definition = getGuidedTourDefinition(id);
  if (!definition) {
    throw new Error(`Missing guided tour definition for ${id}`);
  }

  return {
    definition,
    availability: unavailableIds.has(id)
      ? { available: false, reasonKey: 'com_ui_tour_library_context_required' }
      : { available: true },
    completed: completedIds.has(id),
    dismissed: false,
    enabled: true,
    replayAllowed: true,
    version: '2026-08-v1',
  };
});

const getTourRow = (title: string): HTMLLIElement => {
  const row = screen.getByRole('heading', { level: 3, name: title }).closest('li');
  if (!(row instanceof HTMLLIElement)) {
    throw new Error(`Missing library row for ${title}`);
  }
  return row;
};

describe('GuidedToursDialog', () => {
  it('renders exactly eight grouped rows from the twelve configured tour receipts', () => {
    render(
      <GuidedToursDialog
        catalog={catalogFromTwelveReceipts}
        onOpenChange={jest.fn()}
        onStart={jest.fn()}
        open={true}
      />,
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
    ).toEqual([
      'com_ui_tour_new_nova',
      'com_ui_tour_deep_research_setup_title',
      'com_ui_tour_skills_library_title',
      'com_ui_tour_agent_builder_title',
      'com_ui_tour_artifacts_title',
      'com_ui_tour_composer_shortcuts_title',
      'com_ui_tour_source_analysis_setup_title',
      'com_ui_tour_learning_title',
    ]);
  });

  it('separates ready tours from context-only tours', () => {
    render(
      <GuidedToursDialog
        catalog={catalogFromTwelveReceipts}
        onOpenChange={jest.fn()}
        onStart={jest.fn()}
        open={true}
      />,
    );

    const availableSection = screen
      .getByRole('heading', { level: 2, name: 'com_ui_tour_library_available' })
      .closest('section');
    const contextualSection = screen
      .getByRole('heading', { level: 2, name: 'com_ui_tour_library_in_context' })
      .closest('section');

    expect(availableSection).not.toBeNull();
    expect(contextualSection).not.toBeNull();
    expect(within(availableSection as HTMLElement).getAllByRole('listitem')).toHaveLength(6);
    expect(within(contextualSection as HTMLElement).getAllByRole('listitem')).toHaveLength(2);
    expect(
      within(contextualSection as HTMLElement).getByText('com_ui_tour_source_analysis_setup_title'),
    ).toBeInTheDocument();
    expect(
      within(contextualSection as HTMLElement).getByText('com_ui_tour_learning_title'),
    ).toBeInTheDocument();
  });

  it('aggregates research and composer progress and starts the first unviewed receipt', () => {
    const onStart = jest.fn();
    render(
      <GuidedToursDialog
        catalog={catalogFromTwelveReceipts}
        onOpenChange={jest.fn()}
        onStart={onStart}
        open={true}
      />,
    );

    const researchRow = getTourRow('com_ui_tour_deep_research_setup_title');
    expect(
      within(researchRow).getByText('com_ui_tour_library_ready_to_replay'),
    ).toBeInTheDocument();
    fireEvent.click(within(researchRow).getByRole('button', { name: 'com_ui_tour_replay' }));
    expect(onStart).toHaveBeenLastCalledWith('deep-research-results');

    const composerRow = getTourRow('com_ui_tour_composer_shortcuts_title');
    expect(
      within(composerRow).getByText('com_ui_tour_library_ready_to_replay'),
    ).toBeInTheDocument();
    expect(within(composerRow).getByText(/2\/3/)).toHaveTextContent(
      '2/3 com_ui_tour_library_viewed',
    );
    fireEvent.click(within(composerRow).getByRole('button', { name: 'com_ui_tour_replay' }));
    expect(onStart).toHaveBeenLastCalledWith('composer-dollar');
  });

  it('does not expose a manual start when the rollout disables replay', () => {
    const catalog = catalogFromTwelveReceipts.map((item) =>
      item.definition.id === 'learning-hub' ? { ...item, replayAllowed: false } : item,
    );
    render(
      <GuidedToursDialog
        catalog={catalog}
        onOpenChange={jest.fn()}
        onStart={jest.fn()}
        open={true}
      />,
    );

    const learningRow = getTourRow('com_ui_tour_learning_title');
    expect(within(learningRow).getByRole('button')).toBeDisabled();
    expect(learningRow).toHaveTextContent('com_ui_tour_library_replay_disabled');
  });

  it.each([
    ['com_ui_tour_new_nova', 'nova-primary'],
    ['com_ui_tour_deep_research_setup_title', 'deep-research-results'],
    ['com_ui_tour_skills_library_title', 'skills-library'],
    ['com_ui_tour_agent_builder_title', 'agent-builder'],
    ['com_ui_tour_artifacts_title', 'work-artifacts'],
    ['com_ui_tour_composer_shortcuts_title', 'composer-dollar'],
  ] as const)('keeps the %s replay row bound to %s', (titleKey, expectedTourId) => {
    const onStart = jest.fn();
    render(
      <GuidedToursDialog
        catalog={catalogFromTwelveReceipts}
        onOpenChange={jest.fn()}
        onStart={onStart}
        open={true}
      />,
    );

    fireEvent.click(within(getTourRow(titleKey)).getByRole('button'));

    expect(onStart).toHaveBeenCalledWith(expectedTourId);
  });
});
