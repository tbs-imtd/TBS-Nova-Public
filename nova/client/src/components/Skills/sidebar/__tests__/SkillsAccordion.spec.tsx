import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import SkillsAccordion from '../SkillsAccordion';

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { role: 'USER' } }),
}));

jest.mock('../SkillsSidePanel', () => ({
  __esModule: true,
  default: ({ className }: { className?: string }) => (
    <div data-testid="skills-side-panel" className={className} />
  ),
}));

jest.mock('~/components/Skills/buttons', () => ({
  AdminSettings: () => null,
}));

describe('SkillsAccordion', () => {
  it('constrains the panel height so its skill list can scroll', () => {
    const { container } = render(<SkillsAccordion />);

    expect(container.firstChild).toHaveClass('min-h-0', 'flex-1', 'overflow-hidden');
    expect(screen.getByTestId('skills-side-panel')).toHaveClass('min-h-0', 'flex-1');
  });
});
