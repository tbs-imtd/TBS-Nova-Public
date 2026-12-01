import React from 'react';
import { render, screen } from '@testing-library/react';
import { enContent } from '~/content/learning';
import LearningUpdatesView from '../LearningUpdatesView';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('LearningUpdatesView', () => {
  it('stacks metadata until large screens and keeps each date unit together', () => {
    render(
      <LearningUpdatesView content={enContent} onSelectModule={jest.fn()} onOpenHref={jest.fn()} />,
    );

    const latestModule = [...enContent.modules].sort((left, right) =>
      right.governance.lastVerifiedAt.localeCompare(left.governance.lastVerifiedAt),
    )[0];
    const verifiedDate = screen.getAllByText(
      `${enContent.labels.lastVerifiedLabel} ${latestModule.governance.lastVerifiedAt}`,
    )[0];
    const reviewDate = screen.getAllByText(
      `com_ui_learning_review_by ${latestModule.governance.reviewBy}`,
    )[0];
    const row = verifiedDate.closest('button');

    expect(verifiedDate).toHaveClass('whitespace-nowrap');
    expect(reviewDate).toHaveClass('whitespace-nowrap');
    expect(row).toHaveClass('lg:grid-cols-[minmax(0,1fr)_190px_190px_20px]');
    expect(row).not.toHaveClass('sm:grid-cols-[minmax(0,1fr)_140px_140px_20px]');
  });
});
