import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import BookmarkNav from '../BookmarkNav';

const mockUseGetConversationTags = jest.fn();
const mockNewCategoryDialogText = 'New category dialog';
const mockManageCategoriesDialogText = 'Manage categories dialog';

function mockMenuButtonImpl(
  props: React.ButtonHTMLAttributes<HTMLButtonElement>,
  ref: React.Ref<HTMLButtonElement>,
) {
  return (
    <button ref={ref} type="button" {...props}>
      {props.children}
    </button>
  );
}

function mockDropdownPopupImpl({
  trigger,
  items,
  isOpen,
  setIsOpen,
}: {
  trigger: React.ReactElement;
  items: Array<{
    id?: string;
    label?: string;
    onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
    disabled?: boolean;
    separate?: boolean;
  }>;
  isOpen: boolean;
  setIsOpen: (value: boolean) => void;
}) {
  const triggerWithToggle = React.cloneElement(trigger, {
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      trigger.props.onClick?.(event);
      setIsOpen(!isOpen);
    },
  });

  return (
    <div>
      {triggerWithToggle}
      {isOpen && (
        <div data-testid="bookmark-dropdown">
          {items.map((item, index) =>
            item.separate ? (
              <hr key={`separator-${index}`} />
            ) : (
              <button
                key={item.id ?? item.label ?? index}
                type="button"
                disabled={item.disabled}
                onClick={(event) => item.onClick?.(event)}
              >
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

function mockTooltipAnchorImpl({
  render,
  children,
  ...props
}: {
  render?: React.ReactNode;
  children?: React.ReactNode;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  if (React.isValidElement(render)) {
    return React.cloneElement(render, props);
  }

  return render ?? children ?? null;
}

function mockGetMenuButton() {
  return React.forwardRef(mockMenuButtonImpl);
}

jest.mock('@ariakit/react', () => ({
  MenuButton: mockGetMenuButton(),
}));

jest.mock('@librechat/client', () => ({
  DropdownPopup: mockDropdownPopupImpl,
  TooltipAnchor: mockTooltipAnchorImpl,
}));

jest.mock('~/components/Bookmarks', () => ({
  BookmarkEditDialog: ({ open }: { open: boolean }) =>
    open ? <div>{mockNewCategoryDialogText}</div> : null,
}));

jest.mock('~/components/SidePanel/Bookmarks', () => ({
  BookmarkManageDialog: ({ open }: { open: boolean }) =>
    open ? <div>{mockManageCategoriesDialogText}</div> : null,
}));

jest.mock('~/data-provider', () => ({
  useGetConversationTags: () => mockUseGetConversationTags(),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: { count?: number }) => {
    const translations: Record<string, string> = {
      com_ui_bookmarks: 'Chat categories',
      com_ui_show_all_chats: 'Show all chats',
      com_ui_no_bookmarks: 'No chat categories yet. Create one to get started.',
      com_ui_bookmarks_new: 'New category',
      com_ui_bookmarks_manage: 'Manage categories…',
    };

    if (key === 'com_ui_bookmarks_count_selected') {
      return `Chat categories, ${values?.count ?? 0} selected`;
    }

    return translations[key] ?? key;
  },
}));

jest.mock('~/hooks/useChatCategoryColors', () => ({
  __esModule: true,
  default: () => ({
    getColor: () => '#1d4ed8',
  }),
}));

describe('BookmarkNav', () => {
  beforeEach(() => {
    mockUseGetConversationTags.mockReturnValue({
      data: [
        { _id: '1', tag: 'Research', count: 3, position: 0 },
        { _id: '2', tag: 'Empty', count: 0, position: 1 },
      ],
    });
  });

  it('shows filter and management actions in the left dropdown', async () => {
    const user = userEvent.setup();

    render(<BookmarkNav tags={[]} setTags={jest.fn()} />);

    await user.click(screen.getByTestId('bookmark-menu'));

    expect(screen.getByText('Show all chats')).toBeInTheDocument();
    expect(screen.getByText('Research')).toBeInTheDocument();
    expect(screen.queryByText('Empty')).not.toBeInTheDocument();
    expect(screen.getByText('New category')).toBeInTheDocument();
    expect(screen.getByText('Manage categories…')).toBeInTheDocument();
  });

  it('applies a category filter and clears it from the dropdown', async () => {
    const user = userEvent.setup();
    const setTags = jest.fn();

    const { rerender } = render(<BookmarkNav tags={[]} setTags={setTags} />);

    await user.click(screen.getByTestId('bookmark-menu'));
    await user.click(screen.getByText('Research'));

    expect(setTags).toHaveBeenCalledWith(['Research']);
    expect(screen.queryByTestId('bookmark-dropdown')).not.toBeInTheDocument();

    rerender(<BookmarkNav tags={['Research']} setTags={setTags} />);

    await user.click(screen.getByTestId('bookmark-menu'));
    await user.click(screen.getByText('Show all chats'));

    expect(setTags).toHaveBeenCalledWith([]);
  });

  it('renders the compact filter control used by the chats toolbar', () => {
    render(<BookmarkNav tags={[]} setTags={jest.fn()} iconOnly variant="filter" />);

    expect(screen.getByTestId('bookmark-menu').querySelector('svg')).toHaveClass('h-4', 'w-4');
  });

  it('opens create and manage category surfaces from the dropdown', async () => {
    const user = userEvent.setup();

    render(<BookmarkNav tags={[]} setTags={jest.fn()} />);

    await user.click(screen.getByTestId('bookmark-menu'));
    await user.click(screen.getByText('New category'));

    expect(screen.getByText(mockNewCategoryDialogText)).toBeInTheDocument();

    await user.click(screen.getByTestId('bookmark-menu'));
    await user.click(screen.getByText('Manage categories…'));

    expect(screen.getByText(mockManageCategoriesDialogText)).toBeInTheDocument();
  });
});
