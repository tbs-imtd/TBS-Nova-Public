/**
 * @jest-environment jsdom
 */
import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FormProvider, useForm } from 'react-hook-form';
import type { AgentForm } from '~/common';
import { getDefaultAgentFormValues } from '~/utils';
import SkillSelectDialog from '../SkillSelectDialog';

const mockNavigate = jest.fn();
const mockUseListSkillsQuery = jest.fn();

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom') as typeof import('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  OGDialog: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <div>{children}</div> : null,
  OGDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
  useHasAccess: () => true,
  useLocalize: () => (key: string) => key,
  useSkillCategories: () => ({ categories: [] }),
  useSkillFavorites: () => ({
    isFavorite: () => false,
    toggle: jest.fn(),
  }),
}));

jest.mock('~/data-provider', () => ({
  useListSkillsQuery: (...args: unknown[]) => mockUseListSkillsQuery(...args),
}));

jest.mock('../UploadSkillDialog', () => ({
  __esModule: true,
  default: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="upload-skill-dialog" /> : null,
}));

function Harness({ executeCode = false }: { executeCode?: boolean }) {
  const methods = useForm<AgentForm>({
    defaultValues: {
      ...getDefaultAgentFormValues(),
      execute_code: executeCode,
    },
  });

  return (
    <MemoryRouter>
      <FormProvider {...methods}>
        <SkillSelectDialog isOpen={true} setIsOpen={jest.fn()} />
      </FormProvider>
    </MemoryRouter>
  );
}

describe('SkillSelectDialog', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockUseListSkillsQuery.mockReturnValue({ data: { skills: [] } });
  });

  it('shows create and upload actions when the skill list is empty', () => {
    render(<Harness />);

    expect(screen.getByText('com_ui_no_skills_found')).toBeInTheDocument();
    expect(screen.getAllByText('com_ui_create_skill').length).toBeGreaterThan(0);
    expect(screen.getAllByText('com_ui_create_skill_upload').length).toBeGreaterThan(0);
  });

  it('opens the upload flow from the empty state', () => {
    render(<Harness />);

    fireEvent.click(screen.getAllByText('com_ui_create_skill_upload')[0]);

    expect(screen.getByTestId('upload-skill-dialog')).toBeInTheDocument();
  });

  it('navigates to the create skill page from the empty state', () => {
    render(<Harness />);

    fireEvent.click(screen.getAllByText('com_ui_create_skill')[0]);

    expect(mockNavigate).toHaveBeenCalledWith('/skills/new');
  });

  it('does not show the Official pill on ordinary public skill cards', () => {
    mockUseListSkillsQuery.mockReturnValue({
      data: {
        skills: [
          {
            _id: 'skill-1',
            name: 'official-guidance',
            displayTitle: 'Official Guidance',
            description: 'Apply official guidance',
            author: 'admin-1',
            authorName: 'Admin',
            version: 1,
            source: 'inline',
            fileCount: 0,
            isPublic: true,
            createdAt: '',
            updatedAt: '',
          },
        ],
      },
    });

    render(<Harness />);

    expect(screen.queryByText('com_ui_skill_official')).not.toBeInTheDocument();
  });

  it('shows deployment skills as Official and disables Office skills without Code Interpreter', () => {
    mockUseListSkillsQuery.mockReturnValue({
      data: {
        skills: [
          {
            _id: 'skill-office',
            name: 'docx',
            description: 'Create Word documents',
            author: 'deployment',
            authorName: 'Deployment',
            version: 1,
            source: 'deployment',
            requiredCapabilities: ['execute_code'],
            fileCount: 1,
            isPublic: true,
            createdAt: '',
            updatedAt: '',
          },
        ],
      },
    });

    render(<Harness />);

    expect(screen.getByText('com_ui_skill_official')).toBeInTheDocument();
    expect(screen.getByText('com_ui_skill_requires_code_interpreter')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /docx/ })).toBeDisabled();
  });

  it('enables Office skills when Code Interpreter is on', () => {
    mockUseListSkillsQuery.mockReturnValue({
      data: {
        skills: [
          {
            _id: 'skill-office',
            name: 'docx',
            description: 'Create Word documents',
            author: 'deployment',
            authorName: 'Deployment',
            version: 1,
            source: 'deployment',
            requiredCapabilities: ['execute_code'],
            fileCount: 1,
            isPublic: true,
            createdAt: '',
            updatedAt: '',
          },
        ],
      },
    });

    render(<Harness executeCode={true} />);

    expect(screen.getByRole('button', { name: /docx/ })).toBeEnabled();
  });
});
