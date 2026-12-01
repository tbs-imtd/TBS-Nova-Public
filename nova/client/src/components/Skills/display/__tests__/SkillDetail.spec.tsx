import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import type { TSkill } from 'librechat-data-provider';
import SkillDetail from '../SkillDetail';

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
  useLocalize: () => (key: string) => key,
  useSkillPermissions: () => ({ canEdit: true, canDelete: true }),
  useSkillActiveState: () => ({
    isActive: () => true,
    toggle: jest.fn(),
    canToggle: true,
  }),
}));

jest.mock('../../buttons', () => ({
  ShareSkill: () => <button type="button" data-testid="share-skill" />,
  SkillToggle: () => <button type="button" data-testid="skill-toggle" />,
}));

jest.mock('../../dialogs/DeleteSkill', () => () => (
  <button type="button" data-testid="delete-skill" />
));
jest.mock('../SkillMarkdownRenderer', () => () => <div data-testid="skill-markdown" />);
jest.mock('../../utils', () => ({
  parseFrontmatter: (body: string) => ({ fields: [], body }),
}));

const skill: TSkill = {
  _id: 'skill-1',
  name: 'policy-review',
  description: 'Review policy documents',
  body: '# Policy review',
  author: 'user-1',
  authorName: 'User One',
  version: 1,
  source: 'inline',
  fileCount: 0,
  isPublic: true,
  createdAt: '2026-07-22T00:00:00.000Z',
  updatedAt: '2026-07-22T00:00:00.000Z',
};

describe('SkillDetail', () => {
  it('uses the prompt-style page padding and responsive header spacing', () => {
    render(<SkillDetail skill={skill} onEdit={jest.fn()} onDelete={jest.fn()} />);

    const article = screen.getByRole('article', { name: 'policy-review' });
    const heading = screen.getByRole('heading', { name: 'policy-review' });

    expect(article).toHaveClass('px-4');
    expect(article).toHaveAttribute('data-tour-anchor', 'skills-detail');
    expect(article.querySelector('[data-tour-anchor="skills-view-toggle"]')).toBeInTheDocument();
    expect(heading.closest('.mb-3.mt-2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_edit' })).toHaveClass('h-9');
    expect(screen.getByRole('button', { name: 'com_ui_edit' })).toHaveAttribute(
      'data-tour-anchor',
      'skills-edit',
    );
    expect(screen.queryByText('com_ui_skill_official')).not.toBeInTheDocument();
  });
});
