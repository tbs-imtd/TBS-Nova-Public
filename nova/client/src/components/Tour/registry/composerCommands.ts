import type { GuidedTourDefinition, GuidedTourId } from './types';

export const COMPOSER_COMMAND_TOUR_IDS = {
  slash: 'composer-slash',
  at: 'composer-at',
  dollar: 'composer-dollar',
} as const satisfies Record<'slash' | 'at' | 'dollar', GuidedTourId>;

export type ComposerCommandTourId =
  (typeof COMPOSER_COMMAND_TOUR_IDS)[keyof typeof COMPOSER_COMMAND_TOUR_IDS];

export type ComposerCommandCharacter = '/' | '@' | '$';

interface ComposerCommandMetadata {
  descriptionKey: `com_ui_tour_composer_${'slash' | 'at' | 'dollar'}_description`;
  id: ComposerCommandTourId;
  slug: 'slash' | 'at' | 'dollar';
  titleKey: `com_ui_tour_composer_${'slash' | 'at' | 'dollar'}_title`;
}

export const getComposerCommandTourId = (
  command: ComposerCommandCharacter,
): ComposerCommandTourId => {
  if (command === '/') {
    return COMPOSER_COMMAND_TOUR_IDS.slash;
  }
  if (command === '@') {
    return COMPOSER_COMMAND_TOUR_IDS.at;
  }
  return COMPOSER_COMMAND_TOUR_IDS.dollar;
};

export const getComposerCommandCoachmarkKey = (
  command: ComposerCommandCharacter,
): `com_ui_tour_composer_${'slash' | 'at' | 'dollar'}_description` => {
  if (command === '/') {
    return 'com_ui_tour_composer_slash_description';
  }
  if (command === '@') {
    return 'com_ui_tour_composer_at_description';
  }
  return 'com_ui_tour_composer_dollar_description';
};

export const isComposerCommandCharacter = (command: string): command is ComposerCommandCharacter =>
  command === '/' || command === '@' || command === '$';

const metadataFor = (command: ComposerCommandCharacter): ComposerCommandMetadata => {
  if (command === '/') {
    return {
      descriptionKey: 'com_ui_tour_composer_slash_description',
      id: COMPOSER_COMMAND_TOUR_IDS.slash,
      slug: 'slash',
      titleKey: 'com_ui_tour_composer_slash_title',
    };
  }
  if (command === '@') {
    return {
      descriptionKey: 'com_ui_tour_composer_at_description',
      id: COMPOSER_COMMAND_TOUR_IDS.at,
      slug: 'at',
      titleKey: 'com_ui_tour_composer_at_title',
    };
  }
  return {
    descriptionKey: 'com_ui_tour_composer_dollar_description',
    id: COMPOSER_COMMAND_TOUR_IDS.dollar,
    slug: 'dollar',
    titleKey: 'com_ui_tour_composer_dollar_title',
  };
};

const createComposerCommandTour = (command: ComposerCommandCharacter): GuidedTourDefinition => {
  const metadata = metadataFor(command);

  return {
    id: metadata.id,
    titleKey: metadata.titleKey,
    descriptionKey: metadata.descriptionKey,
    durationKey: 'com_ui_tour_composer_duration',
    group: 'shortcuts',
    launchMode: 'inline',
    entryPath: '/c/new',
    createSteps: ({ localize }) => [
      {
        id: `composer-${metadata.slug}-review`,
        target: 'body',
        placement: 'center',
        title: localize(metadata.titleKey),
        content: localize(metadata.descriptionKey),
      },
    ],
    getRequiredTargets: () => [],
    matchesRoute: ({ pathname }) => /^\/c\/(?:new|[^/]+)$/.test(pathname),
  };
};

export const composerSlashTour = createComposerCommandTour('/');
export const composerAtTour = createComposerCommandTour('@');
export const composerDollarTour = createComposerCommandTour('$');

export const composerCommandTours = [
  composerSlashTour,
  composerAtTour,
  composerDollarTour,
] satisfies GuidedTourDefinition[];
