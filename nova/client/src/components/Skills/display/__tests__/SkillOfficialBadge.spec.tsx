import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import SkillOfficialBadge from '../SkillOfficialBadge';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('SkillOfficialBadge', () => {
  it('renders the localized Official pill for deployment skills', () => {
    render(<SkillOfficialBadge source="deployment" />);

    expect(screen.getByText('com_ui_skill_official')).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_skill_official')).toHaveClass(
      'rounded-full',
      'bg-green-100',
      'text-green-900',
      'dark:bg-green-700',
      'dark:text-green-100',
    );
  });

  it('renders nothing for ordinary public skills', () => {
    const { container } = render(<SkillOfficialBadge source="inline" />);

    expect(container).toBeEmptyDOMElement();
  });
});
