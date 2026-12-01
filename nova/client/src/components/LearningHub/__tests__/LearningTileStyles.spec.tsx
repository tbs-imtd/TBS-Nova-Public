import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { getFAQContent } from '~/content/faq';
import { getLearningHubContent } from '~/content/learning';
import LearningCapabilitiesView from '../LearningCapabilitiesView';
import LearningSupportView from '../LearningSupportView';

const mockOpenLibrary = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/components/FAQ/components', () => ({
  FAQContactBanner: () => null,
}));

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({ openLibrary: mockOpenLibrary }),
}));

const expectSharedTileStyles = (button: HTMLButtonElement | null) => {
  expect(button).not.toBeNull();
  expect(button).toHaveClass(
    'px-4',
    'hover:bg-surface-hover',
    'focus-visible:ring-2',
    'focus-visible:ring-inset',
    'focus-visible:ring-ring-primary',
  );
  expect(button?.parentElement).toHaveClass('-mx-4');
};

describe('Learning Hub tile styles', () => {
  beforeEach(() => {
    mockOpenLibrary.mockClear();
  });

  it('uses equal padding and shared interaction states for capability tiles', () => {
    const content = getLearningHubContent({ langcode: 'en-CA' });
    render(
      <LearningCapabilitiesView
        content={content}
        statuses={[{ capability: 'chat', state: 'available' }]}
        onSelectCapability={jest.fn()}
      />,
    );

    const button = screen.getByText(content.labels.capabilityLabels.chat).closest('button');
    expect(button).toBeInstanceOf(HTMLButtonElement);
    expectSharedTileStyles(button);
  });

  it('uses equal padding and shared interaction states for support tiles', () => {
    const learningContent = getLearningHubContent({ langcode: 'en-CA' });
    const content = getFAQContent({ langcode: 'en-CA' });
    render(
      <LearningSupportView
        content={content}
        selectedCategory={null}
        selectedItemId={null}
        onSelectCategory={jest.fn()}
        onGoToLanding={jest.fn()}
        onItemOpen={jest.fn()}
        learningContent={learningContent}
        onOpenHref={jest.fn()}
        onSelectModule={jest.fn()}
        onSelectLab={jest.fn()}
      />,
    );

    const button = screen.getByText(content.categories[0].title).closest('button');
    expect(button).toBeInstanceOf(HTMLButtonElement);
    expectSharedTileStyles(button);
  });

  it('opens the Guided tours library from the Support utility row', () => {
    const learningContent = getLearningHubContent({ langcode: 'en-CA' });
    const content = getFAQContent({ langcode: 'en-CA' });
    render(
      <LearningSupportView
        content={content}
        selectedCategory={null}
        selectedItemId={null}
        onSelectCategory={jest.fn()}
        onGoToLanding={jest.fn()}
        onItemOpen={jest.fn()}
        learningContent={learningContent}
        onOpenHref={jest.fn()}
        onSelectModule={jest.fn()}
        onSelectLab={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /com_ui_tour_learning_support_title/ }));

    expect(mockOpenLibrary).toHaveBeenCalledTimes(1);
    expect(mockOpenLibrary).toHaveBeenCalledWith('learning-hub');
  });
});
