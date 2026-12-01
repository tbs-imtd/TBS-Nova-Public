import { fireEvent, render, screen } from '@testing-library/react';
import { InteractionMode } from '~/common/interaction';
import ConversationStarters from '../ConversationStarters';

const mockPrefillComposer = jest.fn();
const mockUseGetAgentByIdQuery = jest.fn();
let mockComposerText = '';
let mockFiles = new Map<string, { file_id: string }>();
let mockIsSubmitting = false;
let mockLanguage = 'en';
let mockIsAgent = true;
let mockEntityAvailable = true;
let mockAssistantDocumentsMap: Map<string, { conversation_starters?: string[] }> | undefined;
let mockModelSpec:
  | {
      conversation_starters?: string[];
      conversation_starters_fr?: string[];
    }
  | undefined;
let mockConversation = {
  endpoint: 'agents',
  endpointType: 'agents',
  agent_id: 'agent_default',
  interactionMode: InteractionMode.chat,
};
const mockAgent = {
  id: 'agent_default',
  name: 'TBS Nova',
  name_en: 'TBS Nova',
  name_fr: 'SCT Nova',
  conversation_starters: [
    'Summarize this policy',
    'Compare these options',
    'Identify the risks',
    'Draft a recommendation',
  ],
  conversation_starters_fr: [
    'Résumez cette politique',
    'Comparez ces options',
    'Relevez les risques',
    'Rédigez une recommandation',
  ],
};

jest.mock('recoil', () => ({
  useRecoilValue: (atom: string) => {
    if (atom === 'lang') {
      return mockLanguage;
    }
    if (atom === 'is-submitting') {
      return mockIsSubmitting;
    }
    return undefined;
  },
}));

jest.mock('react-hook-form', () => ({
  useWatch: () => mockComposerText,
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    lang: 'lang',
    isSubmittingFamily: () => 'is-submitting',
  },
}));

jest.mock('~/Providers', () => ({
  useChatContext: () => ({ conversation: mockConversation, files: mockFiles }),
  useChatFormContext: () => ({ control: {} }),
  useAgentsMapContext: () => ({ [mockAgent.id]: mockAgent }),
  useAssistantsMapContext: () => ({}),
}));

jest.mock('~/data-provider', () => ({
  useGetAgentByIdQuery: (...args: unknown[]) => mockUseGetAgentByIdQuery(...args),
  useGetAssistantDocsQuery: () => ({ data: mockAssistantDocumentsMap }),
  useGetEndpointsQuery: () => ({ data: {} }),
  useGetStartupConfig: () => ({ data: {} }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: { 0?: string }) =>
    values?.[0] ? `${key}:${values[0]}` : key,
  usePrefillComposer: () => mockPrefillComposer,
  useIntroVisibility: () => ({ anyIntroVisible: false }),
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
  getIconEndpoint: ({ endpoint }: { endpoint: string }) => endpoint,
  getEntity: () => ({
    entity: mockIsAgent && mockEntityAvailable ? mockAgent : undefined,
    isAgent: mockIsAgent,
  }),
  getLocalizedAgentName: ({ lang }: { lang: string }) =>
    lang.startsWith('fr') ? mockAgent.name_fr : mockAgent.name_en,
  getModelSpec: () => mockModelSpec,
}));

describe('ConversationStarters', () => {
  beforeEach(() => {
    mockPrefillComposer.mockReset();
    mockUseGetAgentByIdQuery.mockReset();
    mockUseGetAgentByIdQuery.mockImplementation(() => ({
      data: mockIsAgent ? mockAgent : undefined,
    }));
    mockComposerText = '';
    mockFiles = new Map();
    mockIsSubmitting = false;
    mockLanguage = 'en';
    mockIsAgent = true;
    mockEntityAvailable = true;
    mockAssistantDocumentsMap = new Map();
    mockModelSpec = undefined;
    mockConversation = {
      endpoint: 'agents',
      endpointType: 'agents',
      agent_id: 'agent_default',
      interactionMode: InteractionMode.chat,
    };
  });

  it('renders the selected agent prompts without default-only command shortcuts', () => {
    render(<ConversationStarters index={0} />);

    expect(screen.getByText('com_ui_suggested_prompts_chat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Summarize this policy' })).toBeInTheDocument();
    expect(screen.queryByText('/')).not.toBeInTheDocument();
    expect(screen.queryByText('@')).not.toBeInTheDocument();
    expect(screen.queryByText('$')).not.toBeInTheDocument();
    expect(mockUseGetAgentByIdQuery).toHaveBeenCalledWith('agent_default', {
      enabled: true,
    });
  });

  it('prefills the composer instead of submitting the selected prompt', () => {
    render(<ConversationStarters index={0} />);

    fireEvent.click(screen.getByRole('button', { name: 'Summarize this policy' }));

    expect(mockPrefillComposer).toHaveBeenCalledWith('Summarize this policy');
    expect(screen.getByRole('status')).toHaveTextContent('com_ui_suggested_prompt_added');
  });

  it('reveals additional prompts on compact-height layouts', () => {
    render(<ConversationStarters index={0} />);

    const thirdPrompt = screen.getByRole('button', { name: 'Identify the risks' });
    expect(thirdPrompt).toHaveClass('[@media(max-height:560px)]:hidden');

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_suggested_prompts_more' }));

    expect(thirdPrompt).not.toHaveClass('[@media(max-height:560px)]:hidden');
    expect(
      screen.queryByRole('button', { name: 'com_ui_suggested_prompts_more' }),
    ).not.toBeInTheDocument();
  });

  it('uses French prompts and a mode-aware Work label', () => {
    mockLanguage = 'fr';
    mockConversation = {
      ...mockConversation,
      interactionMode: InteractionMode.work,
    };

    render(<ConversationStarters index={0} />);

    expect(screen.getByText('com_ui_suggested_prompts_work')).toBeInTheDocument();
    expect(screen.getByText('com_ui_suggested_prompts_using:SCT Nova')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Résumez cette politique' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Summarize this policy' })).not.toBeInTheDocument();
  });

  it('uses the same presentation path for model-spec prompts', () => {
    mockIsAgent = false;
    mockConversation = {
      ...mockConversation,
      endpoint: 'openAI',
      endpointType: 'openAI',
      agent_id: '',
    };
    mockModelSpec = {
      conversation_starters: ['Explain this topic'],
      conversation_starters_fr: ['Expliquez ce sujet'],
    };

    render(<ConversationStarters index={0} />);

    expect(screen.getByRole('button', { name: 'Explain this topic' })).toBeInTheDocument();
    expect(mockUseGetAgentByIdQuery).toHaveBeenCalledWith(undefined, {
      enabled: false,
    });
  });

  it('stays stable while an unavailable agent and assistant documents are unresolved', () => {
    mockEntityAvailable = false;
    mockAssistantDocumentsMap = undefined;
    mockUseGetAgentByIdQuery.mockReturnValue({ data: undefined });

    const { rerender } = render(<ConversationStarters index={0} />);
    rerender(<ConversationStarters index={0} />);

    expect(screen.queryByText('com_ui_suggested_prompts_chat')).not.toBeInTheDocument();
    expect(mockUseGetAgentByIdQuery).toHaveBeenCalledWith('agent_default', {
      enabled: true,
    });
  });

  it.each([
    ['typed text', 'Draft message', new Map(), false],
    ['an attached file', '', new Map([['file-1', { file_id: 'file-1' }]]), false],
    ['an active submission', '', new Map(), true],
  ])('hides prompts when the composer has %s', (_, composerText, files, isSubmitting) => {
    mockComposerText = composerText;
    mockFiles = files;
    mockIsSubmitting = isSubmitting;

    render(<ConversationStarters index={0} />);

    expect(screen.queryByText('com_ui_suggested_prompts_chat')).not.toBeInTheDocument();
  });
});
