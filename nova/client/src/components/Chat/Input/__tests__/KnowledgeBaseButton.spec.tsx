import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within, waitFor } from '@testing-library/react';
import KnowledgeBaseButton from '../KnowledgeBases/KnowledgeBaseButton';

const mockHandleCheck = jest.fn();
const mockUseKnowledgeBasePersistence = jest.fn();
const mockUseGetStartupConfig = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/Nav/useKnowledgeBasePersistence', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockUseKnowledgeBasePersistence(...args),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => mockUseGetStartupConfig(),
}));

jest.mock('~/components/SidePanel/Knowledgebases/RecursiveFiltering', () => ({
  __esModule: true,
  default: ({
    data,
    onCheck,
  }: {
    data: { id: string; name: string; checked?: boolean };
    onCheck: (id: string, checked: boolean, parentId?: string) => void;
  }) => (
    <li>
      <label>
        <input
          type="checkbox"
          checked={Boolean(data.checked)}
          onChange={(event) => onCheck(data.id, event.target.checked)}
        />
        <span>{data.name}</span>
      </label>
    </li>
  ),
}));

jest.mock('@librechat/client', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const R = require('react');
  return {
    TooltipAnchor: ({
      children,
      render,
    }: {
      children?: React.ReactNode;
      render: React.ReactElement;
    }) =>
      children == null
        ? render
        : R.cloneElement(render, {}, ...(Array.isArray(children) ? children : [children])),
  };
});

describe('KnowledgeBaseButton', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseGetStartupConfig.mockReturnValue({
      data: {
        interface: {
          knowledgeBases: true,
        },
      },
    });
    mockUseKnowledgeBasePersistence.mockReturnValue({
      knowledgeBases: [
        { id: 'kb-1', name: 'Policy KB', checked: false },
        { id: 'kb-2', name: 'Directive KB', checked: true },
      ],
      handleCheck: mockHandleCheck,
    });
  });

  it('opens the menu on click and shows knowledge bases', async () => {
    const user = userEvent.setup();
    render(<KnowledgeBaseButton conversation={{ conversationId: 'conv-1' }} />);

    await user.click(screen.getByRole('button', { name: /com_sidepanel_attach_knowledgebases/i }));

    const menu = screen.getByRole('menu', { name: /com_sidepanel_attach_knowledgebases/i });
    await waitFor(() => expect(menu).toBeVisible());
    expect(within(menu).getByText('Policy KB')).toBeInTheDocument();
    expect(within(menu).getByText('Directive KB')).toBeInTheDocument();
  });

  it('renders the selected-count badge when knowledge bases are checked', () => {
    render(<KnowledgeBaseButton conversation={{ conversationId: 'conv-1' }} />);

    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('supports keyboard selection and restores focus when the menu closes', async () => {
    const user = userEvent.setup();
    render(<KnowledgeBaseButton conversation={{ conversationId: 'conv-1' }} />);
    const button = screen.getByRole('button', {
      name: /com_sidepanel_attach_knowledgebases/i,
    });
    // Ariakit skips hidden focus targets; jsdom does not calculate the trigger's layout.
    jest.spyOn(button, 'offsetWidth', 'get').mockReturnValue(36);

    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    const menu = screen.getByRole('menu', { name: /com_sidepanel_attach_knowledgebases/i });
    await waitFor(() => expect(menu).toBeVisible());

    await user.tab();
    const checkbox = within(menu).getByRole('checkbox', { name: 'Policy KB' });
    expect(checkbox).toHaveFocus();
    await user.keyboard(' ');
    expect(mockHandleCheck).toHaveBeenCalledWith('kb-1', true);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(menu).not.toBeVisible());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('renders nothing when the feature is disabled', () => {
    mockUseGetStartupConfig.mockReturnValue({
      data: {
        interface: {
          knowledgeBases: false,
        },
      },
    });

    const { container } = render(
      <KnowledgeBaseButton conversation={{ conversationId: 'conv-1' }} />,
    );

    expect(container.firstChild).toBeNull();
  });
});
