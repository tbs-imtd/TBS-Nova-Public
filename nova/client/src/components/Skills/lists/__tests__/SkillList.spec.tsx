import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { TSkill } from 'librechat-data-provider';
import SkillList from '../SkillList';

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
  useLocalize: () => (key: string) => key,
  useSkillActiveState: () => ({ isActive: () => true }),
}));

jest.mock('../SkillListItem', () => ({
  __esModule: true,
  default: ({ skill }: { skill: TSkill }) => <div data-testid={`skill-${skill.name}`} />,
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | undefined>) => classes.filter(Boolean).join(' '),
}));

const makeSkill = (overrides: Partial<TSkill>): TSkill =>
  ({
    _id: 'skill-1',
    name: 'my-skill',
    description: 'A skill',
    author: 'user-1',
    authorName: 'User One',
    version: 1,
    source: 'inline',
    fileCount: 0,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  }) as TSkill;

function renderList(skills: TSkill[]) {
  return render(
    <MemoryRouter>
      <SkillList skills={skills} isLoading={false} />
    </MemoryRouter>,
  );
}

describe('SkillList', () => {
  it('groups owned, shared, and deployment skills separately', () => {
    const { container } = renderList([
      makeSkill({ _id: '1', name: 'test-skill-user01', source: 'inline' }),
      makeSkill({ _id: '2', name: 'shared-policy', source: 'inline', author: 'user-2' }),
      makeSkill({ _id: '3', name: 'pdf', source: 'deployment', author: 'deployment' }),
    ]);

    expect(screen.getByText('com_ui_my_skills')).toBeInTheDocument();
    expect(screen.getByText('com_ui_shared_with_me')).toBeInTheDocument();
    expect(screen.getByText('com_ui_official_skills')).toBeInTheDocument();
    expect(screen.getByTestId('skill-test-skill-user01')).toBeInTheDocument();
    expect(screen.getByTestId('skill-shared-policy')).toBeInTheDocument();
    expect(screen.getByTestId('skill-pdf')).toBeInTheDocument();
    expect(container.querySelector('[data-tour-anchor="skills-sections"]')).toBeInTheDocument();
  });

  it('collapses and expands each section independently', () => {
    renderList([
      makeSkill({ _id: '1', name: 'mine', source: 'inline' }),
      makeSkill({ _id: '2', name: 'pdf', source: 'deployment', author: 'deployment' }),
    ]);

    fireEvent.click(screen.getByText('com_ui_official_skills'));
    expect(screen.queryByTestId('skill-pdf')).not.toBeInTheDocument();
    expect(screen.getByTestId('skill-mine')).toBeInTheDocument();

    fireEvent.click(screen.getByText('com_ui_my_skills'));
    expect(screen.queryByTestId('skill-mine')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('com_ui_official_skills'));
    expect(screen.getByTestId('skill-pdf')).toBeInTheDocument();
  });
});
