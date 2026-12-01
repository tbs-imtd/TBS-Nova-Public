import { createElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { getFAQContent } from '~/content/faq';
import { getLearningHubContent } from '~/content/learning';
import {
  buildLearningSearchIndex,
  filterLearningSearchResults,
  LearningHubSearchInput,
  LearningSearchResults,
} from '../LearningHubSearch';
import {
  canViewLearningPathCertificate,
  getPathProgressSummary,
  hasCompletedPathActivities,
} from '../pathProgress';
import KnowledgeCheckCard, { shuffleChoices } from '../components/KnowledgeCheckCard';
import LearningCapabilitiesView from '../LearningCapabilitiesView';
import { evaluatePracticePrompt } from '../components/PracticePromptWorkspace';
import { scrollLearningElementIntoView } from '../learningScroll';
import {
  getAdjacentPathActivities,
  getCapabilityHref,
  getFAQHref,
  getLabHref,
  getLearningRouteSelectionPlan,
  getLearningSection,
  getLearningSectionHref,
  getLearningSectionVisitKind,
  getModuleHref,
  getPathActivitySequence,
  getPathHref,
} from '../learningNavigation';
import { rankLearningPaths } from '../learningPersonalization';
import type { LearningProgress } from '../useLearningProgress';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const emptyProgress: LearningProgress = {
  version: 1,
  startedPathIds: [],
  startedLabIds: [],
  completedPathIds: [],
  completedModuleIds: [],
  completedLabIds: [],
  checklistByModule: {},
  labStepsByLab: {},
  knowledgeChecks: {},
};

describe('Learn and Support shell', () => {
  it('requires trusted current-version server completion for certificates', () => {
    expect(
      canViewLearningPathCertificate({
        isCompleted: true,
        syncEnabled: false,
        serverCompletedAt: null,
        serverContentVersion: null,
        currentContentVersion: '2026.07.31',
      }),
    ).toBe(false);
    expect(
      canViewLearningPathCertificate({
        isCompleted: true,
        syncEnabled: true,
        serverCompletedAt: null,
        serverContentVersion: null,
        currentContentVersion: '2026.07.31',
      }),
    ).toBe(false);
    expect(
      canViewLearningPathCertificate({
        isCompleted: true,
        syncEnabled: true,
        serverCompletedAt: '2026-08-07T12:00:00.000Z',
        serverContentVersion: '2026.07.31',
        currentContentVersion: '2026.07.31',
      }),
    ).toBe(true);
    expect(
      canViewLearningPathCertificate({
        isCompleted: true,
        syncEnabled: null,
        serverCompletedAt: '2026-08-07T12:00:00.000Z',
        serverContentVersion: '2026.07.31',
        currentContentVersion: '2026.07.31',
      }),
    ).toBe(false);
    expect(
      canViewLearningPathCertificate({
        isCompleted: true,
        syncEnabled: true,
        serverCompletedAt: '2026-08-07T12:00:00.000Z',
        serverContentVersion: '2026.07.30',
        currentContentVersion: '2026.07.31',
      }),
    ).toBe(false);
  });

  it('keeps every section on the single learn route and generates stable deep links', () => {
    expect(getLearningSection('support')).toBe('support');
    expect(getLearningSection('practice')).toBe('practice');
    expect(getLearningSection(null)).toBe('home');
    expect(getLearningSection('not-a-section')).toBe('home');
    expect(getLearningSectionHref('support')).toBe('/d/learn?section=support');
    expect(getLearningSectionVisitKind('paths')).toBe('explore');
    expect(getLearningSectionVisitKind('practice')).toBe('explore');
    expect(getLearningSectionVisitKind('support')).toBe('support');
    expect(getPathHref('first-15-minutes')).toBe('/d/learn?section=paths&path=first-15-minutes');
    expect(getModuleHref('getting-started')).toBe('/d/learn?section=paths&module=getting-started');
    expect(getLabHref('prompt-lab')).toBe('/d/learn?section=practice&lab=prompt-lab');
    expect(getCapabilityHref('web-search')).toBe(
      '/d/learn?section=capabilities&capability=web-search',
    );
    expect(getFAQHref('models-features', 'mf-7')).toBe(
      '/d/learn?section=support&category=models-features&item=mf-7',
    );
  });

  it('keeps the path context in module and lab deep links', () => {
    expect(getModuleHref('getting-started', 'first-15-minutes')).toBe(
      '/d/learn?section=paths&module=getting-started&path=first-15-minutes',
    );
    expect(getLabHref('choose-the-right-nova', 'first-15-minutes')).toBe(
      '/d/learn?section=paths&lab=choose-the-right-nova&path=first-15-minutes',
    );
  });

  it('shuffles knowledge check choices without losing any', () => {
    const choices = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const orders = new Set<string>();
    for (let run = 0; run < 100; run += 1) {
      const shuffled = shuffleChoices(choices);
      expect(new Set(shuffled)).toEqual(new Set(choices));
      orders.add(shuffled.map((choice) => choice.id).join(''));
    }
    // The authored order must not be the only one presented.
    expect(orders.size).toBeGreaterThan(1);
  });

  it('refreshes shuffled knowledge check choices when the language changes', () => {
    const englishCheck = getLearningHubContent({ langcode: 'en-CA' }).knowledgeChecks.find(
      ({ id }) => id === 'check-classification-and-mode',
    );
    const frenchCheck = getLearningHubContent({ langcode: 'fr-CA' }).knowledgeChecks.find(
      ({ id }) => id === 'check-classification-and-mode',
    );
    expect(englishCheck).toBeDefined();
    expect(frenchCheck).toBeDefined();

    const { rerender } = render(
      createElement(KnowledgeCheckCard, {
        check: englishCheck!,
        onComplete: jest.fn(),
      }),
    );
    expect(screen.getByText(englishCheck!.choices[0].label)).toBeTruthy();

    rerender(
      createElement(KnowledgeCheckCard, {
        check: frenchCheck!,
        onComplete: jest.fn(),
      }),
    );
    expect(screen.queryByText(englishCheck!.choices[0].label)).toBeNull();
    expect(screen.getByText(frenchCheck!.choices[0].label)).toBeTruthy();
  });

  it('walks a path activity sequence of modules then labs', () => {
    const path = { moduleIds: ['m1', 'm2'], labIds: ['l1'] };

    expect(getPathActivitySequence(path)).toEqual([
      { kind: 'module', id: 'm1' },
      { kind: 'module', id: 'm2' },
      { kind: 'lab', id: 'l1' },
    ]);
    expect(getAdjacentPathActivities(path, { kind: 'module', id: 'm1' })).toEqual({
      previous: null,
      next: { kind: 'module', id: 'm2' },
    });
    expect(getAdjacentPathActivities(path, { kind: 'module', id: 'm2' })).toEqual({
      previous: { kind: 'module', id: 'm1' },
      next: { kind: 'lab', id: 'l1' },
    });
    expect(getAdjacentPathActivities(path, { kind: 'lab', id: 'l1' })).toEqual({
      previous: { kind: 'module', id: 'm2' },
      next: null,
    });
    expect(getAdjacentPathActivities(path, { kind: 'lab', id: 'unknown' })).toEqual({
      previous: null,
      next: null,
    });
  });

  it('searches all first-class learning content with exact destinations', () => {
    const learning = getLearningHubContent({ langcode: 'en-CA', protectedBEnabled: true });
    const faq = getFAQContent({ langcode: 'en-CA', protectedBEnabled: true });
    const index = buildLearningSearchIndex(learning, faq, {
      updatesTitle: "What's new and verified",
      updatesDescription: 'See product changes and verification dates.',
      releaseNotesTitle: 'Product release notes',
      releaseNotesDescription: 'Review changes shipped in Nova.',
    });

    expect(new Set(index.map((result) => result.kind))).toEqual(
      new Set(['path', 'module', 'lab', 'capability', 'faq', 'update', 'source']),
    );

    const memoryResults = filterLearningSearchResults(
      index,
      'difference between conversation context and memory',
    );
    const faqResult = memoryResults.find((result) => result.kind === 'faq');
    expect(faqResult?.id).toBe('cp-8');
    expect(faqResult?.href).toBe(
      '/d/learn?section=support&category=conversations-prompts&item=cp-8',
    );

    const researchResults = filterLearningSearchResults(index, 'deep research');
    expect(researchResults.some((result) => result.kind === 'path')).toBe(true);
    expect(researchResults.some((result) => result.kind === 'lab')).toBe(true);
    expect(researchResults.some((result) => result.kind === 'faq')).toBe(true);

    expect(filterLearningSearchResults(index, 'agent builder')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'capability',
          href: '/d/learn?section=capabilities&capability=agent-builder',
        }),
      ]),
    );
    expect(filterLearningSearchResults(index, 'release notes')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'update', href: '/d/release-notes' }),
      ]),
    );
  });

  it('plans a fresh module deep link or search result once after progress hydration', () => {
    const learning = getLearningHubContent({ langcode: 'en-CA', protectedBEnabled: true });
    const faq = getFAQContent({ langcode: 'en-CA', protectedBEnabled: true });
    const selectedModule = learning.modules.find((module) => module.id === 'getting-started');
    const searchResult = filterLearningSearchResults(
      buildLearningSearchIndex(learning, faq),
      'Getting Started with Nova',
    ).find((result) => result.kind === 'module' && result.id === selectedModule?.id);
    expect(selectedModule).toBeDefined();
    expect(searchResult?.href).toBe(getModuleHref(selectedModule!.id));

    const moduleId = new URL(searchResult!.href, 'http://localhost').searchParams.get('module');
    expect(moduleId).toBe(selectedModule!.id);
    const plan = getLearningRouteSelectionPlan({
      isHydrated: true,
      selectedModule: selectedModule!,
      selectedLab: null,
      handledSelectionKey: null,
      hasStartedLab: false,
    });
    expect(plan).toEqual({
      key: `module:${selectedModule!.id}`,
      kind: 'module',
      id: selectedModule!.id,
      visit: { kind: 'module', id: selectedModule!.id },
      event: {
        eventName: 'module_opened',
        moduleId: selectedModule!.id,
        audience: selectedModule!.audiences[0],
      },
    });
    expect(
      getLearningRouteSelectionPlan({
        isHydrated: true,
        selectedModule: selectedModule!,
        selectedLab: null,
        handledSelectionKey: plan!.key,
        hasStartedLab: false,
      }),
    ).toBeNull();
  });

  it('starts a fresh lab deep link or search result and resumes a previously started lab', () => {
    const learning = getLearningHubContent({ langcode: 'en-CA', protectedBEnabled: true });
    const faq = getFAQContent({ langcode: 'en-CA', protectedBEnabled: true });
    const selectedLab = learning.labs.find((lab) => lab.id === 'prompt-lab');
    const searchResult = filterLearningSearchResults(
      buildLearningSearchIndex(learning, faq),
      'Prompt Lab',
    ).find((result) => result.kind === 'lab' && result.id === selectedLab?.id);
    expect(selectedLab).toBeDefined();
    expect(searchResult?.href).toBe(getLabHref(selectedLab!.id));

    const labId = new URL(searchResult!.href, 'http://localhost').searchParams.get('lab');
    expect(labId).toBe(selectedLab!.id);
    expect(
      getLearningRouteSelectionPlan({
        isHydrated: false,
        selectedModule: null,
        selectedLab: selectedLab!,
        handledSelectionKey: null,
        hasStartedLab: false,
      }),
    ).toBeNull();
    expect(
      getLearningRouteSelectionPlan({
        isHydrated: true,
        selectedModule: null,
        selectedLab: selectedLab!,
        handledSelectionKey: null,
        hasStartedLab: false,
      }),
    ).toEqual({
      key: `lab:${selectedLab!.id}`,
      kind: 'lab',
      id: selectedLab!.id,
      visit: { kind: 'lab', id: selectedLab!.id },
      shouldStartLab: true,
    });
    expect(
      getLearningRouteSelectionPlan({
        isHydrated: true,
        selectedModule: null,
        selectedLab: selectedLab!,
        handledSelectionKey: null,
        hasStartedLab: true,
      }),
    ).toEqual({
      key: `lab:${selectedLab!.id}`,
      kind: 'lab',
      id: selectedLab!.id,
      visit: { kind: 'lab', id: selectedLab!.id },
      shouldStartLab: false,
    });
  });

  it('gives the universal searchbox a localized accessible name', () => {
    render(
      createElement(LearningHubSearchInput, {
        value: '',
        onChange: jest.fn(),
        placeholder: 'Search learning and support',
      }),
    );

    expect(screen.getByRole('searchbox', { name: 'Search learning and support' })).toBeTruthy();
  });

  it('opens or focuses the first search result directly from the searchbox', () => {
    const onOpenFirstResult = jest.fn();
    const onOpenResult = jest.fn();
    const results = filterLearningSearchResults(
      buildLearningSearchIndex(
        getLearningHubContent({ langcode: 'en-CA' }),
        getFAQContent({ langcode: 'en-CA' }),
      ),
      'memory',
    );

    render(
      createElement(
        'div',
        null,
        createElement(LearningHubSearchInput, {
          value: 'memory',
          onChange: jest.fn(),
          placeholder: 'Search learning and support',
          resultCount: results.length,
          onOpenFirstResult,
        }),
        createElement(LearningSearchResults, {
          results,
          searchTerm: 'memory',
          onOpenResult,
        }),
      ),
    );

    const searchbox = screen.getByRole('searchbox', { name: 'Search learning and support' });
    expect(screen.getByRole('status')).toHaveTextContent(`${results.length}`);

    fireEvent.keyDown(searchbox, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveTextContent(results[0].title);

    searchbox.focus();
    fireEvent.keyDown(searchbox, { key: 'Enter' });
    expect(onOpenFirstResult).toHaveBeenCalledTimes(1);
  });

  it('scrolls focused content within the learning panel instead of the document', () => {
    const container = document.createElement('main');
    const target = document.createElement('button');
    container.dataset.learningScrollContainer = '';
    container.append(target);
    document.body.append(container);
    Object.defineProperty(container, 'scrollTop', { value: 40, writable: true });
    container.scrollTo = jest.fn();
    target.scrollIntoView = jest.fn();
    jest
      .spyOn(container, 'getBoundingClientRect')
      .mockReturnValue({ top: 100, bottom: 500 } as DOMRect);
    jest.spyOn(target, 'getBoundingClientRect').mockReturnValue({
      top: 300,
      bottom: 340,
    } as DOMRect);

    scrollLearningElementIntoView(target, { behavior: 'auto' });

    expect(container.scrollTo).toHaveBeenCalledWith({ top: 240, behavior: 'auto' });
    expect(target.scrollIntoView).not.toHaveBeenCalled();
    container.remove();
  });

  it('keeps capability selection inside Learn and Support', () => {
    const content = getLearningHubContent({ langcode: 'en-CA', protectedBEnabled: true });
    const onSelectCapability = jest.fn();
    const statuses = content.labels.capabilityLabels
      ? Object.keys(content.labels.capabilityLabels).map((capability) => ({
          capability: capability as keyof typeof content.labels.capabilityLabels,
          state: 'available' as const,
        }))
      : [];

    render(
      createElement(LearningCapabilitiesView, {
        content,
        statuses,
        onSelectCapability,
      }),
    );

    const chatRow = screen.getByText('Chat').closest('button');
    expect(chatRow).not.toBeNull();
    fireEvent.click(chatRow!);
    expect(onSelectCapability).toHaveBeenCalledWith('chat');
  });

  it('coaches prompt structure without calling a model', () => {
    expect(evaluatePracticePrompt('Summarize this.').ready).toBe(false);
    expect(
      evaluatePracticePrompt(`Use only the supplied synthetic briefing note.
Create a concise table that compares the three options, their constraints, and the accountable owner.
Verify every material claim against the supplied source and flag anything uncertain for human review.`)
        .ready,
    ).toBe(true);
  });

  it('uses French content in the universal index', () => {
    const learning = getLearningHubContent({ langcode: 'fr-CA' });
    const faq = getFAQContent({ langcode: 'fr-CA' });
    const results = filterLearningSearchResults(
      buildLearningSearchIndex(learning, faq),
      'recherche',
    );

    expect(results.length).toBeGreaterThan(0);
    expect(results.some((result) => result.href.startsWith('/d/'))).toBe(true);
  });

  it('prioritizes the saved goal, role, and confidence without removing other paths', () => {
    const { paths } = getLearningHubContent({ langcode: 'en-CA' });
    const ranked = rankLearningPaths(paths, {
      role: 'analyst',
      confidence: 'intermediate',
      goalPathId: 'agents-and-workflows',
    });

    expect(ranked[0].id).toBe('agents-and-workflows');
    expect(ranked).toHaveLength(paths.length);
  });

  it('calculates path progress from completed modules and labs', () => {
    const path = getLearningHubContent({ langcode: 'en-CA' }).paths.find(
      (candidate) => candidate.id === 'first-15-minutes',
    );
    expect(path).toBeDefined();

    const summary = getPathProgressSummary(path!, {
      ...emptyProgress,
      completedModuleIds: [path!.moduleIds[0]],
    });

    expect(summary.complete).toBe(1);
    expect(summary.total).toBe(path!.moduleIds.length + path!.labIds.length);
    expect(summary.percentage).toBe(50);
  });

  it('detects a path whose activities were finished before the path was started', () => {
    const path = getLearningHubContent({ langcode: 'en-CA' }).paths.find(
      (candidate) => candidate.id === 'first-15-minutes',
    );
    expect(path).toBeDefined();

    expect(
      hasCompletedPathActivities(path!, {
        ...emptyProgress,
        completedModuleIds: [...path!.moduleIds],
        completedLabIds: [...path!.labIds],
      }),
    ).toBe(true);
    expect(
      hasCompletedPathActivities(path!, {
        ...emptyProgress,
        completedModuleIds: [...path!.moduleIds],
      }),
    ).toBe(false);
  });
});
