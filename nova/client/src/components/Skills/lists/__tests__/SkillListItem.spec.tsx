import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import type { TSkill } from 'librechat-data-provider';
import SkillListItem from '../SkillListItem';

const mockNavigate = jest.fn();
const mockUseListSkillFilesQuery = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock(
  'react-vtree',
  () => ({
    FixedSizeTree: () => <div data-testid="file-tree" />,
  }),
  { virtual: true },
);

jest.mock('~/data-provider', () => ({
  useListSkillFilesQuery: (...args: unknown[]) => mockUseListSkillFilesQuery(...args),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const deploymentSkill: TSkill = {
  _id: 'deployment-skill',
  name: 'docx',
  description: 'Create Word documents',
  body: '# DOCX documents',
  author: 'deployment',
  authorName: 'Deployment',
  version: 1,
  source: 'deployment',
  fileCount: 4,
  isPublic: true,
  createdAt: '2026-07-23T00:00:00.000Z',
  updatedAt: '2026-07-23T00:00:00.000Z',
};

describe('SkillListItem', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseListSkillFilesQuery.mockReturnValue({
      data: {
        files: [{ relativePath: 'scripts/validate_docx.py' }, { relativePath: 'LICENSE.txt' }],
      },
    });
  });

  it('shows an official skill as one row without exposing bundled files', () => {
    render(
      <SkillListItem
        skill={deploymentSkill}
        isActive={true}
        isEnabled={true}
        isExpanded={true}
        activeFile="scripts/validate_docx.py"
        onToggleExpand={jest.fn()}
      />,
    );

    expect(screen.getByText('docx')).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_active')).toBeInTheDocument();
    expect(screen.getByText('com_ui_skill_official')).toBeInTheDocument();
    expect(screen.queryByLabelText('com_ui_toggle_files')).not.toBeInTheDocument();
    expect(screen.queryByTestId('file-tree')).not.toBeInTheDocument();
    expect(screen.queryByText('SKILL.md')).not.toBeInTheDocument();
    expect(screen.queryByText('validate_docx.py')).not.toBeInTheDocument();
    expect(mockUseListSkillFilesQuery).toHaveBeenCalledWith('deployment-skill', {
      enabled: false,
    });
  });

  it('does not show the active indicator for a disabled skill', () => {
    render(
      <SkillListItem
        skill={deploymentSkill}
        isActive={false}
        isEnabled={false}
        isExpanded={false}
        activeFile={null}
        onToggleExpand={jest.fn()}
      />,
    );

    expect(screen.queryByLabelText('com_ui_active')).not.toBeInTheDocument();
  });
});
