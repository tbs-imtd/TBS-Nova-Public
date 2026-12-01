import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TAdminKnowledgeBase } from 'librechat-data-provider';
import AdminCenterKnowledgeBases from '../AdminCenterKnowledgeBases';

const loadingLabel = 'Loading';
const mockShowToast = jest.fn();
const mockCreateKnowledgeBase = jest.fn();
const mockUpdateKnowledgeBase = jest.fn();
const mockDeleteKnowledgeBase = jest.fn();
const mockUseGetAdminKnowledgeBasesQuery = jest.fn();

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  children: React.ReactNode;
  variant?: string;
};

type InputProps = React.InputHTMLAttributes<HTMLInputElement>;
type LabelProps = React.LabelHTMLAttributes<HTMLLabelElement> & {
  children: React.ReactNode;
};
type LocalizeParams = {
  kbId?: string;
};

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: ButtonProps) => <button {...props}>{children}</button>,
  Input: (props: InputProps) => <input {...props} />,
  Label: ({ children, ...props }: LabelProps) => <label {...props}>{children}</label>,
  Spinner: () => <span>{loadingLabel}</span>,
  useToastContext: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock('~/data-provider', () => ({
  useGetAdminKnowledgeBasesQuery: (...args: unknown[]) =>
    mockUseGetAdminKnowledgeBasesQuery(...args),
  useAdminCreateKnowledgeBaseMutation: () => ({
    mutateAsync: mockCreateKnowledgeBase,
    isLoading: false,
  }),
  useAdminUpdateKnowledgeBaseMutation: () => ({
    mutateAsync: mockUpdateKnowledgeBase,
    isLoading: false,
  }),
  useAdminDeleteKnowledgeBaseMutation: () => ({
    mutateAsync: mockDeleteKnowledgeBase,
    isLoading: false,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, params?: LocalizeParams) => {
    const labels: Record<string, string> = {
      com_ui_admin_kb_title: 'Knowledge Bases',
      com_ui_admin_kb_desc: 'Manage knowledge bases',
      com_ui_admin_kb_fallback_hint: 'If labels are blank, Nova uses the KB ID.',
      com_ui_admin_kb_index_name: 'KB ID',
      com_ui_admin_kb_display_name_en: 'EN',
      com_ui_admin_kb_display_name_fr: 'FR',
      com_ui_admin_kb_display_name_en_for: 'English display name for {{kbId}}',
      com_ui_admin_kb_display_name_fr_for: 'French display name for {{kbId}}',
      com_ui_admin_kb_visible: 'Visible',
      com_ui_admin_kb_visible_for: 'Visible for {{kbId}}',
      com_ui_admin_kb_create: 'Create',
      com_ui_admin_kb_params: 'Query params (JSON)',
      com_ui_admin_kb_params_for: 'Query params for {{kbId}}',
      com_ui_admin_kb_classification_for: 'Classification for {{kbId}}',
      com_ui_admin_kb_access_label: 'Access',
      com_ui_admin_kb_access_unclassified: 'Allow Unclassified access',
      com_ui_admin_kb_access_protected_b: 'Allow Protected B access',
      com_ui_admin_kb_access_unclassified_for: 'Allow Unclassified access for {{kbId}}',
      com_ui_admin_kb_access_protected_b_for: 'Allow Protected B access for {{kbId}}',
      com_ui_admin_kb_access_required: 'Select at least one access classification.',
      com_ui_admin_kb_create_invalid: 'Knowledge base ID is required.',
      com_ui_admin_kb_created: 'Knowledge base created.',
      com_ui_admin_kb_create_error: 'Failed to create knowledge base.',
      com_ui_admin_kb_saved: 'Knowledge base saved.',
      com_ui_admin_kb_save_error: 'Failed to save knowledge base.',
      com_ui_admin_kb_delete_confirm: 'Delete this knowledge base?',
      com_ui_admin_kb_deleted: 'Knowledge base deleted.',
      com_ui_admin_kb_delete_error: 'Failed to delete knowledge base.',
      com_ui_admin_kb_load_error: 'Failed to load knowledge base labels.',
      com_ui_admin_kb_empty: 'No knowledge bases configured yet.',
      com_ui_admin_optional_display_name: 'Optional display name',
      com_ui_admin_json_placeholder: '{"key":"value"}',
      com_ui_classification_label: 'Classification',
      com_ui_classification_unclassified: 'Unclassified',
      com_ui_classification_protected_b: 'Protected B',
      com_ui_loading: 'Loading',
      com_ui_clear: 'Clear',
      com_ui_save: 'Save',
      com_ui_delete: 'Delete',
    };

    return (labels[key] ?? key).replace('{{kbId}}', params?.kbId ?? '');
  },
}));

const createKnowledgeBase = (
  overrides: Partial<TAdminKnowledgeBase> = {},
): TAdminKnowledgeBase => ({
  id: 'kb-row-1',
  kbId: 'policy-kb',
  displayNameEn: 'Policy Library',
  displayNameFr: 'Bibliotheque de politiques',
  isVisible: true,
  dataClassification: ['unclassified'],
  queryParamsJson: '{"lang":"en"}',
  updatedAt: '2026-03-27T09:00:00.000Z',
  ...overrides,
});

describe('AdminCenterKnowledgeBases', () => {
  beforeEach(() => {
    mockShowToast.mockReset();
    mockCreateKnowledgeBase.mockReset();
    mockUpdateKnowledgeBase.mockReset();
    mockDeleteKnowledgeBase.mockReset();
    mockUseGetAdminKnowledgeBasesQuery.mockReset();
    mockUseGetAdminKnowledgeBasesQuery.mockReturnValue({
      data: {
        knowledgeBases: [],
      },
      isLoading: false,
      isError: false,
    });
    jest.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates a knowledge base from the admin form', async () => {
    const dispatchSpy = jest.spyOn(window, 'dispatchEvent');
    mockCreateKnowledgeBase.mockResolvedValue(createKnowledgeBase({ kbId: 'finance-kb' }));

    render(<AdminCenterKnowledgeBases />);

    fireEvent.change(screen.getByLabelText('KB ID'), {
      target: { value: ' finance-kb ' },
    });
    fireEvent.change(screen.getByLabelText('EN'), {
      target: { value: 'Finance Library' },
    });
    fireEvent.change(screen.getByLabelText('FR'), {
      target: { value: 'Bibliotheque financiere' },
    });
    fireEvent.click(screen.getByLabelText('Visible'));
    fireEvent.click(screen.getByLabelText('Allow Unclassified access'));
    fireEvent.click(screen.getByLabelText('Allow Protected B access'));
    fireEvent.change(screen.getByLabelText('Query params (JSON)'), {
      target: { value: '{"department":"finance"}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(mockCreateKnowledgeBase).toHaveBeenCalledWith({
        kbId: 'finance-kb',
        displayNameEn: 'Finance Library',
        displayNameFr: 'Bibliotheque financiere',
        isVisible: false,
        dataClassification: ['protected_b'],
        queryParamsJson: '{"department":"finance"}',
      });
    });

    expect(dispatchSpy.mock.calls.some(([event]) => event.type === 'knowledge-bases-updated')).toBe(
      true,
    );
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Knowledge base created.' }),
    );
  });

  it('creates with both access checkboxes as dataClassification both', async () => {
    mockCreateKnowledgeBase.mockResolvedValue(
      createKnowledgeBase({ kbId: 'shared-kb', dataClassification: ['unclassified', 'protected_b'] }),
    );

    render(<AdminCenterKnowledgeBases />);

    fireEvent.change(screen.getByLabelText('KB ID'), {
      target: { value: 'shared-kb' },
    });
    fireEvent.click(screen.getByLabelText('Allow Protected B access'));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(mockCreateKnowledgeBase).toHaveBeenCalledWith({
        kbId: 'shared-kb',
        displayNameEn: '',
        displayNameFr: '',
        isVisible: true,
        dataClassification: ['unclassified', 'protected_b'],
        queryParamsJson: '',
      });
    });
  });

  it('requires a knowledge base ID before creating', () => {
    render(<AdminCenterKnowledgeBases />);

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(mockCreateKnowledgeBase).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Knowledge base ID is required.' }),
    );
  });

  it('requires at least one access classification before creating', () => {
    render(<AdminCenterKnowledgeBases />);

    fireEvent.change(screen.getByLabelText('KB ID'), {
      target: { value: 'finance-kb' },
    });
    fireEvent.click(screen.getByLabelText('Allow Unclassified access'));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(mockCreateKnowledgeBase).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Select at least one access classification.' }),
    );
  });

  it('hydrates scalar records and supports dual access updates as both', async () => {
    const dispatchSpy = jest.spyOn(window, 'dispatchEvent');
    mockUseGetAdminKnowledgeBasesQuery.mockReturnValue({
      data: {
        knowledgeBases: [
          createKnowledgeBase({
            dataClassification: ['protected_b'],
          }),
        ],
      },
      isLoading: false,
      isError: false,
    });
    mockUpdateKnowledgeBase.mockResolvedValue(
      createKnowledgeBase({
        displayNameEn: 'Updated Policy Library',
        isVisible: false,
        dataClassification: ['unclassified', 'protected_b'],
        queryParamsJson: '{"lang":"fr"}',
      }),
    );
    mockDeleteKnowledgeBase.mockResolvedValue({ deleted: true });

    render(<AdminCenterKnowledgeBases />);

    expect(await screen.findByDisplayValue('Policy Library')).toBeInTheDocument();
    expect(screen.getByLabelText('Allow Protected B access for policy-kb')).toBeChecked();
    expect(screen.getByLabelText('Allow Unclassified access for policy-kb')).not.toBeChecked();

    fireEvent.change(screen.getByLabelText('English display name for policy-kb'), {
      target: { value: 'Updated Policy Library' },
    });
    fireEvent.change(screen.getByLabelText('French display name for policy-kb'), {
      target: { value: 'Bibliotheque de politiques mise a jour' },
    });
    fireEvent.click(screen.getByLabelText('Visible for policy-kb'));
    fireEvent.click(screen.getByLabelText('Allow Unclassified access for policy-kb'));
    fireEvent.change(screen.getByLabelText('Query params for policy-kb'), {
      target: { value: '{"lang":"fr"}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockUpdateKnowledgeBase).toHaveBeenCalledWith({
        id: 'kb-row-1',
        displayNameEn: 'Updated Policy Library',
        displayNameFr: 'Bibliotheque de politiques mise a jour',
        isVisible: false,
        dataClassification: ['unclassified', 'protected_b'],
        queryParamsJson: '{"lang":"fr"}',
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(mockDeleteKnowledgeBase).toHaveBeenCalledWith('kb-row-1');
    });

    expect(window.confirm).toHaveBeenCalledWith('Delete this knowledge base?');
    expect(
      dispatchSpy.mock.calls.filter(([event]) => event.type === 'knowledge-bases-updated'),
    ).toHaveLength(2);
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Knowledge base saved.' }),
    );
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Knowledge base deleted.' }),
    );
  });

  it('hydrates both as both access checkboxes checked', async () => {
    mockUseGetAdminKnowledgeBasesQuery.mockReturnValue({
      data: {
        knowledgeBases: [createKnowledgeBase({ dataClassification: ['unclassified', 'protected_b'] })],
      },
      isLoading: false,
      isError: false,
    });

    render(<AdminCenterKnowledgeBases />);

    expect(await screen.findByDisplayValue('Policy Library')).toBeInTheDocument();
    expect(screen.getByLabelText('Allow Unclassified access for policy-kb')).toBeChecked();
    expect(screen.getByLabelText('Allow Protected B access for policy-kb')).toBeChecked();
  });
});
