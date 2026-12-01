import type { GuidedTourDefinition } from './types';
import { createTourSteps, getRequiredTourTargets } from '../tourSteps';

const isFreshChatSearch = (search: string): boolean => {
  if (search === '') {
    return true;
  }

  const params = new URLSearchParams(search);
  const spec = params.get('spec');
  return params.size === 1 && spec != null && spec.trim() !== '';
};

export const novaPrimaryTour: GuidedTourDefinition = {
  id: 'nova-primary',
  titleKey: 'com_ui_tour_new_nova',
  descriptionKey: 'com_ui_tour_library_nova_description',
  durationKey: 'com_ui_tour_duration_90_seconds',
  group: 'overview',
  launchMode: 'first-login',
  entryPath: '/c/new',
  createSteps: ({ compactHeight, localize, surfaces, veryShortHeight }) =>
    createTourSteps(localize, compactHeight, veryShortHeight, {
      onComposerMenuOpenChange: surfaces.setComposerMenuOpen,
    }),
  getRequiredTargets: ({ veryShortHeight }) => getRequiredTourTargets(veryShortHeight),
  matchesRoute: ({ hash, pathname, search }) =>
    pathname === '/c/new' && isFreshChatSearch(search) && hash === '',
};
