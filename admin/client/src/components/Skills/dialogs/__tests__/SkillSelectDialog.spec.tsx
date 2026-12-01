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
  useCategories: () => ({ categories: [] }),
  useHasAccess: () => true,
  useLocalize: () => (key: string) => key,
  useSkillFavorites: () => ({
    isFavorite: () => false,
    toggle: jest.fn(),
  }),
}));

jest.mock('~/data-provider', () => ({
  useListSkillsQuery: () => ({ data: { skills: [] } }),
}));

jest.mock('~/components/Prompts', () => ({
  CategoryIcon: () => <span data-testid="category-icon" />,
}));

jest.mock('../UploadSkillDialog', () => ({
  __esModule: true,
  default: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="upload-skill-dialog" /> : null,
}));

function Harness() {
  const methods = useForm<AgentForm>({ defaultValues: getDefaultAgentFormValues() });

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
});
