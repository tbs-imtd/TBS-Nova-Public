import { fireEvent, render, screen } from '@testing-library/react';
import ComposerCommandShortcuts from '../ComposerCommandShortcuts';

const mockPrefillComposer = jest.fn();
const mockSetShowPromptsPopover = jest.fn();
const mockSetShowMentionPopover = jest.fn();
const mockSetShowSkillsPopover = jest.fn();
let mockHasPromptsAccess = true;
let mockHasAgentsAccess = true;
let mockHasSkillsAccess = true;
let mockSkillsEnabled = true;
let mockAgentsConfigured = true;
let mockIntroVisible = false;
let mockAtCommandEnabled = true;
let mockSlashCommandEnabled = true;
let mockDollarCommandEnabled = true;

jest.mock('recoil', () => ({
  useRecoilValue: (atom: string) => {
    if (atom === 'at-command') {
      return mockAtCommandEnabled;
    }
    if (atom === 'slash-command') {
      return mockSlashCommandEnabled;
    }
    if (atom === 'dollar-command') {
      return mockDollarCommandEnabled;
    }
    return false;
  },
  useSetRecoilState: (atom: string) => {
    if (atom === 'show-prompts-popover') {
      return mockSetShowPromptsPopover;
    }
    if (atom === 'show-mention-popover') {
      return mockSetShowMentionPopover;
    }
    return mockSetShowSkillsPopover;
  },
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    atCommand: 'at-command',
    slashCommand: 'slash-command',
    dollarCommand: 'dollar-command',
    showPromptsPopoverFamily: () => 'show-prompts-popover',
    showMentionPopoverFamily: () => 'show-mention-popover',
    showSkillsPopoverFamily: () => 'show-skills-popover',
  },
}));

jest.mock('~/Providers', () => ({
  useChatContext: () => ({ conversation: { endpoint: 'agents' } }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  usePrefillComposer: () => mockPrefillComposer,
  useIntroVisibility: () => ({ anyIntroVisible: mockIntroVisible }),
  useGetAgentsConfig: () => ({ agentsConfig: mockAgentsConfigured ? { capabilities: [] } : null }),
  useAgentCapabilities: () => ({ skillsEnabled: mockSkillsEnabled }),
  useHasAccess: ({ permissionType }: { permissionType: string }) => {
    if (permissionType === 'PROMPTS') {
      return mockHasPromptsAccess;
    }
    if (permissionType === 'AGENTS') {
      return mockHasAgentsAccess;
    }
    return mockHasSkillsAccess;
  },
}));

describe('ComposerCommandShortcuts', () => {
  beforeEach(() => {
    mockPrefillComposer.mockReset();
    mockSetShowPromptsPopover.mockReset();
    mockSetShowMentionPopover.mockReset();
    mockSetShowSkillsPopover.mockReset();
    mockHasPromptsAccess = true;
    mockHasAgentsAccess = true;
    mockHasSkillsAccess = true;
    mockSkillsEnabled = true;
    mockAgentsConfigured = true;
    mockIntroVisible = false;
    mockAtCommandEnabled = true;
    mockSlashCommandEnabled = true;
    mockDollarCommandEnabled = true;
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback: FrameRequestCallback) => {
        callback(0);
        return 0;
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders the three available command shortcuts', () => {
    render(<ComposerCommandShortcuts index={0} />);

    expect(
      screen.getByRole('button', {
        name: 'com_ui_command_prompts_title: com_ui_command_prompts_description',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'com_ui_command_agents_title: com_ui_command_agents_description',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'com_ui_command_skills_title: com_ui_command_skills_description',
      }),
    ).toBeInTheDocument();
  });

  it.each([
    ['/', mockSetShowPromptsPopover],
    ['@', mockSetShowMentionPopover],
    ['$', mockSetShowSkillsPopover],
  ])('prefills %s and opens its existing command menu', (command, openPopover) => {
    render(<ComposerCommandShortcuts index={0} />);

    fireEvent.click(screen.getByText(command));

    expect(mockPrefillComposer).toHaveBeenCalledWith(command);
    expect(openPopover).toHaveBeenCalledWith(true);
  });

  it('only advertises commands the user can use', () => {
    mockHasPromptsAccess = false;
    mockHasAgentsAccess = false;
    mockSkillsEnabled = false;

    render(<ComposerCommandShortcuts index={0} />);

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('hides while an introductory experience is visible', () => {
    mockIntroVisible = true;

    render(<ComposerCommandShortcuts index={0} />);

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });
});
