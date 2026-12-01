import {
  SKILLS_LIBRARY_ANCHORS,
  canOfferSkillsLibraryTour,
  consumeSkillsLibraryEntryIntent,
  createSkillsLibrarySteps,
  markSkillsLibraryEntryIntent,
  skillsLibraryTour,
  subscribeSkillsLibraryEntryIntent,
} from '../skillsLibrary';

const localize = (key: string) => key;
const surfaces = { setComposerMenuOpen: jest.fn() };

const createContext = (overrides?: Partial<Parameters<typeof createSkillsLibrarySteps>[0]>) => ({
  compactHeight: false,
  localize,
  surfaces,
  veryShortHeight: false,
  ...overrides,
});

describe('skillsLibraryTour', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    consumeSkillsLibraryEntryIntent();
  });

  it('allows the scrollable Skills list to prepare when rendered beyond the viewport', () => {
    expect(skillsLibraryTour.targetReadiness).toBe('rendered');
  });

  it('consumes a deliberate entry intent once', () => {
    expect(consumeSkillsLibraryEntryIntent()).toBe(false);

    markSkillsLibraryEntryIntent();

    expect(consumeSkillsLibraryEntryIntent()).toBe(true);
    expect(consumeSkillsLibraryEntryIntent()).toBe(false);
  });

  it('notifies an already-mounted Skills panel without leaving a stale intent', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeSkillsLibraryEntryIntent(listener);

    markSkillsLibraryEntryIntent();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(consumeSkillsLibraryEntryIntent()).toBe(false);
    unsubscribe();
  });

  it.each([
    {
      name: 'use access is missing',
      context: {
        canCreate: true,
        hasAccessibleSkill: true,
        hasSelectedSkill: true,
        hasUseAccess: false,
        listReady: true,
        skillsEnabled: true,
      },
    },
    {
      name: 'the capability is disabled',
      context: {
        canCreate: true,
        hasAccessibleSkill: true,
        hasSelectedSkill: true,
        hasUseAccess: true,
        listReady: true,
        skillsEnabled: false,
      },
    },
    {
      name: 'the list is not ready',
      context: {
        canCreate: true,
        hasAccessibleSkill: true,
        hasSelectedSkill: true,
        hasUseAccess: true,
        listReady: false,
        skillsEnabled: true,
      },
    },
    {
      name: 'a populated catalog has no selected real skill',
      context: {
        canCreate: true,
        hasAccessibleSkill: true,
        hasSelectedSkill: false,
        hasUseAccess: true,
        listReady: true,
        skillsEnabled: true,
      },
    },
    {
      name: 'an empty catalog cannot be populated by this user',
      context: {
        canCreate: false,
        hasAccessibleSkill: false,
        hasSelectedSkill: false,
        hasUseAccess: true,
        listReady: true,
        skillsEnabled: true,
      },
    },
  ])('does not offer when $name', ({ context }) => {
    expect(canOfferSkillsLibraryTour(context)).toBe(false);
  });

  it('offers for a ready selected Skill without requiring create access', () => {
    expect(
      canOfferSkillsLibraryTour({
        canCreate: false,
        hasAccessibleSkill: true,
        hasSelectedSkill: true,
        hasUseAccess: true,
        listReady: true,
        skillsEnabled: true,
      }),
    ).toBe(true);
  });

  it('offers a create-focused branch for an empty catalog when creation is allowed', () => {
    expect(
      canOfferSkillsLibraryTour({
        canCreate: true,
        hasAccessibleSkill: false,
        hasSelectedSkill: false,
        hasUseAccess: true,
        listReady: true,
        skillsEnabled: true,
      }),
    ).toBe(true);
  });

  it('includes only optional surfaces that actually exist at launch', () => {
    const requiredAnchors = [SKILLS_LIBRARY_ANCHORS.catalog, SKILLS_LIBRARY_ANCHORS.sections];
    const optionalAnchors = [
      SKILLS_LIBRARY_ANCHORS.detail,
      SKILLS_LIBRARY_ANCHORS.viewToggle,
      SKILLS_LIBRARY_ANCHORS.activation,
      SKILLS_LIBRARY_ANCHORS.files,
      SKILLS_LIBRARY_ANCHORS.create,
      SKILLS_LIBRARY_ANCHORS.share,
      SKILLS_LIBRARY_ANCHORS.edit,
    ];

    for (const anchor of [...requiredAnchors, ...optionalAnchors]) {
      const element = document.createElement('div');
      element.dataset.tourAnchor = anchor;
      document.body.appendChild(element);
    }

    expect(createSkillsLibrarySteps(createContext()).map((step) => step.id)).toEqual([
      'catalog',
      'sections',
      'detail',
      'view',
      'activation',
      'files',
      'create',
      'share',
      'edit',
      'composer',
    ]);

    document.querySelector(`[data-tour-anchor="${SKILLS_LIBRARY_ANCHORS.files}"]`)?.remove();
    document.querySelector(`[data-tour-anchor="${SKILLS_LIBRARY_ANCHORS.share}"]`)?.remove();

    expect(createSkillsLibrarySteps(createContext()).map((step) => step.id)).toEqual([
      'catalog',
      'sections',
      'detail',
      'view',
      'activation',
      'create',
      'edit',
      'composer',
    ]);
  });

  it('centers every step in a very short viewport', () => {
    for (const anchor of Object.values(SKILLS_LIBRARY_ANCHORS)) {
      const element = document.createElement('div');
      element.dataset.tourAnchor = anchor;
      document.body.appendChild(element);
    }

    const steps = createSkillsLibrarySteps(
      createContext({ compactHeight: true, veryShortHeight: true }),
    );

    expect(steps.every((step) => step.target === 'body' && step.placement === 'center')).toBe(true);
    expect(steps[0].content).toBe('com_ui_tour_skills_catalog_compact');
  });

  it('matches only neutral list and read-only detail routes', () => {
    expect(skillsLibraryTour.matchesRoute({ hash: '', pathname: '/skills', search: '' })).toBe(
      true,
    );
    expect(
      skillsLibraryTour.matchesRoute({ hash: '', pathname: '/skills/skill-1', search: '' }),
    ).toBe(true);
    expect(
      skillsLibraryTour.matchesRoute({ hash: '', pathname: '/skills/skill-1/edit', search: '' }),
    ).toBe(false);
    expect(skillsLibraryTour.matchesRoute({ hash: '', pathname: '/skills/new', search: '' })).toBe(
      false,
    );
  });
});
