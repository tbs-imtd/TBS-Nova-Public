import React from 'react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';
import type t from 'librechat-data-provider';
import { render, screen } from '@testing-library/react';
import CategoryTabs from '../CategoryTabs';

jest.mock('@librechat/client', () => ({
  ...(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react');
    const DropdownMenuContext = React.createContext({
      open: false,
      onOpenChange: undefined,
    });

    return {
      DropdownMenu: ({
        children,
        open = false,
        onOpenChange,
      }: {
        children: React.ReactNode;
        open?: boolean;
        onOpenChange?: (open: boolean) => void;
      }) => (
        <DropdownMenuContext.Provider value={{ open, onOpenChange }}>
          {children}
        </DropdownMenuContext.Provider>
      ),
      DropdownMenuTrigger: ({
        children,
        asChild,
      }: {
        children: React.ReactElement;
        asChild?: boolean;
      }) => {
        const { open, onOpenChange } = React.useContext(DropdownMenuContext);

        if (asChild && React.isValidElement(children)) {
          return React.cloneElement(children, {
            onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
              children.props.onClick?.(event);
              onOpenChange?.(!open);
            },
          });
        }

        return children;
      },
      DropdownMenuContent: ({
        children,
        sideOffset,
        ...props
      }: React.HTMLAttributes<HTMLDivElement> & {
        children: React.ReactNode;
        sideOffset?: number;
      }) => {
        const { open } = React.useContext(DropdownMenuContext);
        void sideOffset;
        if (!open) {
          return null;
        }
        return (
          <div role="menu" {...props}>
            {children}
          </div>
        );
      },
      DropdownMenuCheckboxItem: ({
        checked,
        children,
        onCheckedChange,
        onSelect,
        ...props
      }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
        checked?: boolean;
        onCheckedChange?: () => void;
        onSelect?: (event: { preventDefault: () => void }) => void;
      }) => (
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={checked}
          onClick={() => {
            onSelect?.({ preventDefault: () => undefined });
            onCheckedChange?.();
          }}
          {...props}
        >
          {children}
        </button>
      ),
      DropdownMenuSeparator: (props: React.HTMLAttributes<HTMLDivElement>) => <div {...props} />,
    };
  })(),
}));

jest.mock(
  '~/hooks/useLocalize',
  () => () => (key: string, options?: Record<string, string | number>) => {
    const mockTranslations: Record<string, string> = {
      com_agents_top_picks: 'Top Picks',
      com_agents_all_category: 'All',
      com_ui_no_categories: 'No categories available',
      com_agents_filters_button: 'Filters',
      com_agents_filters_button_selected: `Filters, ${options?.count} selected`,
      com_agents_filters_all_categories: 'All categories',
      com_agents_filters_selected_count: 'selected',
      com_agents_filter_remove_label: `Remove ${options?.category} filter`,
      com_agents_category_general_description: 'General purpose agents',
      com_ui_clear_all: 'Clear all',
      com_ui_cancel: 'Cancel',
      com_ui_apply: 'Apply',
    };

    return mockTranslations[key] || key;
  },
);

describe('CategoryTabs', () => {
  const mockCategories: t.TMarketplaceCategory[] = [
    { value: 'official', label: 'Top Picks', description: 'Our recommended agents', count: 5 },
    { value: 'all', label: 'All', description: 'All available agents', count: 20 },
    { value: 'general', label: 'General', description: 'General purpose agents', count: 8 },
    { value: 'hr', label: 'HR', description: 'HR agents', count: 3 },
    { value: 'finance', label: 'Finance', description: 'Finance agents', count: 4 },
  ];

  const mockOnChange = jest.fn();
  const user = userEvent.setup();

  beforeEach(() => {
    mockOnChange.mockClear();
  });

  it('renders the filter trigger button', () => {
    render(
      <CategoryTabs
        categories={mockCategories}
        activeTab={[]}
        isLoading={false}
        onChange={mockOnChange}
      />,
    );

    expect(screen.getAllByText('Filters')[0]).toBeInTheDocument();
  });

  it('renders selected filters as removable chips with count badge', async () => {
    render(
      <CategoryTabs
        categories={mockCategories}
        activeTab={['general', 'finance']}
        isLoading={false}
        onChange={mockOnChange}
      />,
    );

    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters, 2 selected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove General filter' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Finance filter' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove General filter' }));

    expect(mockOnChange).toHaveBeenCalledWith(['finance']);
  });

  it('applies categories only when the apply button is pressed', async () => {
    const ControlledTabs = () => {
      const [selection, setSelection] = React.useState<string[]>([]);
      const handleChange = (nextSelection: string[]) => {
        mockOnChange(nextSelection);
        setSelection(nextSelection);
      };

      return (
        <CategoryTabs
          categories={mockCategories}
          activeTab={selection}
          isLoading={false}
          onChange={handleChange}
        />
      );
    };

    render(<ControlledTabs />);

    await user.click(screen.getAllByRole('button', { name: 'Filters' })[0]);
    expect(screen.getByRole('menu')).toBeInTheDocument();

    await user.click(screen.getByRole('menuitemcheckbox', { name: /general/i }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: /finance/i }));
    expect(mockOnChange).not.toHaveBeenCalled();
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Apply' }));

    expect(mockOnChange).toHaveBeenCalledWith(['general', 'finance']);
  });

  it('discards draft changes when cancel is pressed', async () => {
    render(
      <CategoryTabs
        categories={mockCategories}
        activeTab={['general']}
        isLoading={false}
        onChange={mockOnChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Filters, 1 selected' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: /finance/i }));

    expect(screen.getByText('2 selected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(mockOnChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Filters, 1 selected' })).toBeInTheDocument();
  });

  it('localizes category descriptions inside the dropdown', async () => {
    render(
      <CategoryTabs
        categories={[
          {
            value: 'general',
            label: 'General',
            description: 'com_agents_category_general_description',
            count: 8,
          },
        ]}
        activeTab={[]}
        isLoading={false}
        onChange={mockOnChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Filters' }));

    expect(screen.getByText('General purpose agents')).toBeInTheDocument();
  });

  it('clears the current selection via the inline clear all button', async () => {
    render(
      <CategoryTabs
        categories={mockCategories}
        activeTab={['official']}
        isLoading={false}
        onChange={mockOnChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Filters, 1 selected' }));
    await user.click(screen.getAllByRole('button', { name: 'Clear all' })[0]);
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    expect(mockOnChange).toHaveBeenCalledWith([]);
  });

  it('handles loading state properly', () => {
    render(
      <CategoryTabs categories={[]} activeTab={[]} isLoading={true} onChange={mockOnChange} />,
    );

    expect(screen.queryByText('No categories available')).not.toBeInTheDocument();
  });

  it('shows empty state when categories prop is empty', () => {
    render(
      <CategoryTabs categories={[]} activeTab={[]} isLoading={false} onChange={mockOnChange} />,
    );

    expect(screen.getByText('No categories available')).toBeInTheDocument();
  });
});
