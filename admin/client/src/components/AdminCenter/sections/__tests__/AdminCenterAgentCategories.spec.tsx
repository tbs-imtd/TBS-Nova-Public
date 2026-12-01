import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CategoriesTab from '../agents/CategoriesTab';

const loadingLabel = 'Loading';
const mockShowToast = jest.fn();
const mockCreateCategory = jest.fn();
const mockUpdateCategory = jest.fn();
const mockUseGetAdminAgentCategoriesQuery = jest.fn();

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  children: React.ReactNode;
};

type InputProps = React.InputHTMLAttributes<HTMLInputElement>;
type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;
type DivProps = React.HTMLAttributes<HTMLDivElement> & { children?: React.ReactNode };

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: ButtonProps) => <button {...props}>{children}</button>,
  Input: (props: InputProps) => <input {...props} />,
  Spinner: () => <span>{loadingLabel}</span>,
  Textarea: (props: TextareaProps) => <textarea {...props} />,
  Accordion: ({ children, ...props }: DivProps) => <div {...props}>{children}</div>,
  AccordionItem: ({ children, ...props }: DivProps) => <div {...props}>{children}</div>,
  AccordionContent: ({ children, ...props }: DivProps) => <div {...props}>{children}</div>,
  useToastContext: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock('@radix-ui/react-accordion', () => ({
  Header: ({ children, ...props }: DivProps) => <div {...props}>{children}</div>,
  Trigger: ({ children, ...props }: DivProps) => <div {...props}>{children}</div>,
}));

jest.mock('~/data-provider', () => ({
  useGetAdminAgentCategoriesQuery: (...args: unknown[]) =>
    mockUseGetAdminAgentCategoriesQuery(...args),
  useAdminCreateAgentCategoryMutation: () => ({
    mutateAsync: mockCreateCategory,
    isLoading: false,
  }),
  useAdminUpdateAgentCategoryMutation: () => ({
    mutate: mockUpdateCategory,
    isLoading: false,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const labels: Record<string, string> = {
      com_ui_admin_agent_categories: 'Agent categories',
      com_ui_admin_agent_categories_description: 'Manage categories',
      com_ui_admin_agent_categories_create_title: 'Create category',
      com_ui_admin_agent_categories_create_description: 'Add a category',
      com_ui_admin_agent_categories_create_label_placeholder: 'e.g. Briefing notes',
      com_ui_admin_agent_categories_create_description_placeholder: 'Description',
      com_ui_admin_agent_categories_create_order_placeholder: 'Leave blank to append',
      com_ui_admin_agent_categories_create_submit: 'Create category',
      com_ui_admin_agent_categories_create_success: 'Category created.',
      com_ui_admin_agent_categories_create_error: 'Failed to create category.',
      com_ui_admin_agent_categories_create_label_required:
        'Add a label before creating the category.',
      com_ui_admin_agent_categories_create_order_invalid:
        'Enter a valid whole number for sort order.',
      com_ui_admin_agent_categories_type_seeded: 'Seeded',
      com_ui_admin_agent_categories_type_custom: 'Custom',
      com_ui_admin_agent_categories_status_archived: 'Archived',
      com_ui_admin_agent_categories_seeded_hint:
        'Label and description for built-in categories are managed through translations and cannot be edited here.',
      com_ui_admin_agent_categories_icon: 'Default icon',
      com_ui_admin_agent_categories_icon_default: 'Use built-in category icon',
      com_ui_admin_agents_sort_order: 'Sort order',
      com_ui_admin_agents_category_display_label: 'Display label',
      com_ui_admin_agents_category_description_label: 'Description',
      com_ui_archive: 'Archive',
      com_ui_unarchive: 'Unarchive',
      com_ui_clear: 'Clear',
      com_agents_visual_icon_bot: 'Bot',
      com_agents_visual_icon_users: 'Users',
      com_agents_visual_icon_flask: 'Flask',
      com_agents_visual_icon_wallet: 'Wallet',
      com_agents_visual_icon_settings: 'Settings',
      com_agents_visual_icon_landmark: 'Landmark',
      com_agents_visual_icon_message: 'Message',
      com_agents_visual_icon_chart: 'Chart',
      com_agents_visual_icon_cart: 'Cart',
      com_agents_visual_icon_scale: 'Scale',
      com_agents_visual_icon_file: 'File',
      com_agents_visual_icon_shield: 'Shield',
      com_agents_visual_icon_search: 'Search',
      com_agents_visual_icon_book: 'Book',
      com_agents_visual_icon_zap: 'Zap',
      com_agents_category_general: 'General',
    };

    return labels[key] ?? key;
  },
  TranslationKeys: {},
}));

jest.mock('~/utils', () => ({
  AGENT_ICON_DEFINITIONS: [
    {
      key: 'bot',
      Icon: () => <span>bot</span>,
      labelKey: 'com_agents_visual_icon_bot',
    },
  ],
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

describe('CategoriesTab', () => {
  beforeEach(() => {
    mockShowToast.mockReset();
    mockCreateCategory.mockReset();
    mockUpdateCategory.mockReset();
    mockUseGetAdminAgentCategoriesQuery.mockReset();
    mockUseGetAdminAgentCategoriesQuery.mockReturnValue({
      data: [
        {
          value: 'general',
          label: 'com_agents_category_general',
          description: 'General description',
          iconKey: 'bot',
          order: 0,
          isActive: true,
          custom: false,
        },
        {
          value: 'briefing-notes',
          label: 'Briefing Notes',
          description: 'Summaries',
          iconKey: '',
          order: 10,
          isActive: false,
          custom: true,
        },
      ],
      isLoading: false,
    });
  });

  it('renders category type and archive state badges', () => {
    render(<CategoriesTab />);

    expect(screen.getByText('Seeded')).toBeInTheDocument();
    expect(screen.getByText('Custom')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unarchive' })).toBeInTheDocument();
  });

  it('does not render legacy color inputs', () => {
    render(<CategoriesTab />);

    expect(screen.queryByPlaceholderText('Light mode color')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Dark mode color')).not.toBeInTheDocument();
    expect(screen.queryByText('Legacy colors')).not.toBeInTheDocument();
  });

  it('creates a custom category from the admin form', async () => {
    mockCreateCategory.mockResolvedValue({
      value: 'briefing-notes',
      label: 'Briefing Notes',
    });

    render(<CategoriesTab />);

    fireEvent.click(screen.getByText('Create category', { selector: 'h4' }));

    fireEvent.change(screen.getByPlaceholderText('e.g. Briefing notes'), {
      target: { value: 'Briefing Notes' },
    });
    fireEvent.change(screen.getByPlaceholderText('Description'), {
      target: { value: 'Summaries and notes' },
    });
    fireEvent.change(screen.getByPlaceholderText('Leave blank to append'), {
      target: { value: '12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create category' }));

    await waitFor(() => {
      expect(mockCreateCategory).toHaveBeenCalledWith({
        label: 'Briefing Notes',
        description: 'Summaries and notes',
        iconKey: null,
        order: 12,
      });
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Category created.' }),
    );
  });

  it('renders the create form collapsed by default', () => {
    render(<CategoriesTab />);

    expect(screen.queryByPlaceholderText('e.g. Briefing notes')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Create category', { selector: 'h4' }));

    expect(screen.getByPlaceholderText('e.g. Briefing notes')).toBeInTheDocument();
  });

  it('shows read-only label and description for seeded categories', () => {
    render(<CategoriesTab />);

    expect(
      screen.getByText(
        'Label and description for built-in categories are managed through translations and cannot be edited here.',
      ),
    ).toBeInTheDocument();
  });

  it('shows compact category rows with order numbers', () => {
    render(<CategoriesTab />);

    expect(screen.getByText('#0')).toBeInTheDocument();
    expect(screen.getByText('#10')).toBeInTheDocument();
    expect(screen.getByText('general')).toBeInTheDocument();
    expect(screen.getByText('briefing-notes')).toBeInTheDocument();
  });
});
