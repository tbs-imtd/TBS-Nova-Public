import {
  COMPOSER_COMMAND_TOUR_IDS,
  composerAtTour,
  composerCommandTours,
  composerDollarTour,
  composerSlashTour,
  getComposerCommandCoachmarkKey,
  getComposerCommandTourId,
  isComposerCommandCharacter,
} from '../composerCommands';

describe('composer command coachmarks', () => {
  it.each([
    ['/', COMPOSER_COMMAND_TOUR_IDS.slash, 'com_ui_tour_composer_slash_description'],
    ['@', COMPOSER_COMMAND_TOUR_IDS.at, 'com_ui_tour_composer_at_description'],
    ['$', COMPOSER_COMMAND_TOUR_IDS.dollar, 'com_ui_tour_composer_dollar_description'],
  ] as const)('maps %s to an independent receipt and copy key', (command, id, key) => {
    expect(getComposerCommandTourId(command)).toBe(id);
    expect(getComposerCommandCoachmarkKey(command)).toBe(key);
  });

  it.each(['/', '@', '$'])('recognizes supported command %s', (command) => {
    expect(isComposerCommandCharacter(command)).toBe(true);
  });

  it.each(['+', '!', '', 'slash'])('rejects unsupported command %s', (command) => {
    expect(isComposerCommandCharacter(command)).toBe(false);
  });

  it('registers three independent inline definitions with static manual replay', () => {
    expect(composerCommandTours.map((tour) => tour.id)).toEqual([
      'composer-slash',
      'composer-at',
      'composer-dollar',
    ]);

    for (const tour of composerCommandTours) {
      expect(tour.launchMode).toBe('inline');
      expect(tour.contextualOnly).toBeUndefined();
      expect(tour.entryPath).toBe('/c/new');
      expect(tour.getRequiredTargets({ compactHeight: false, veryShortHeight: false })).toEqual([]);
      expect(tour.matchesRoute({ hash: '', pathname: '/c/new', search: '' })).toBe(true);
      expect(tour.matchesRoute({ hash: '', pathname: '/c/conversation-1', search: '' })).toBe(true);
      expect(tour.matchesRoute({ hash: '', pathname: '/skills', search: '' })).toBe(false);
    }
  });

  it.each([
    [composerSlashTour, 'slash'],
    [composerAtTour, 'at'],
    [composerDollarTour, 'dollar'],
  ] as const)('provides a centered static review for %s manual replay', (tour, slug) => {
    const steps = tour.createSteps({
      compactHeight: false,
      localize: (key) => key,
      surfaces: { setComposerMenuOpen: jest.fn() },
      veryShortHeight: false,
    });

    expect(steps).toEqual([
      expect.objectContaining({
        id: `composer-${slug}-review`,
        target: 'body',
        placement: 'center',
        title: `com_ui_tour_composer_${slug}_title`,
        content: `com_ui_tour_composer_${slug}_description`,
      }),
    ]);
  });
});
