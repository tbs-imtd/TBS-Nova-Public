import React from 'react';
import { render, screen } from '@testing-library/react';
import type { LearningProgress } from '../../useLearningProgress';
import { getLearningHubContent } from '~/content/learning';

import LearningSky from '../LearningSky';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const progress: LearningProgress = {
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

describe('LearningSky', () => {
  it.each(['en-CA', 'fr-CA'])('keeps every %s path label solid white', (langcode) => {
    const content = getLearningHubContent({ langcode, protectedBEnabled: true });
    render(<LearningSky content={content} progress={progress} onOpenHref={jest.fn()} />);

    for (const path of content.paths) {
      const totalActivities = path.moduleIds.length + path.labIds.length;
      const pathLink = screen.getByRole('link', {
        name: `${path.title} — 0/${totalActivities}`,
      });
      const label = pathLink.querySelector('text');

      expect(label).toHaveAttribute('fill', '#ffffff');
      expect(label?.closest('g')).not.toHaveAttribute('opacity');
    }
  });
});
