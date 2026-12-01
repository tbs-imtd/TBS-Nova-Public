import React from 'react';
import { RecoilRoot } from 'recoil';
import { renderHook } from '@testing-library/react';
import { ArtifactModes, LocalStorageKeys } from 'librechat-data-provider';
import { InteractionMode } from '~/common/interaction';
import useToolsMenuItems from '../useToolsMenuItems';

jest.mock('~/hooks', () => ({
  useAgentCapabilities: jest.fn(),
  useHasAccess: jest.fn(),
  useLocalize: jest.fn(),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: jest.fn(),
}));

jest.mock('~/Providers', () => ({
  useAgentsMapContext: jest.fn(),
  useBadgeRowContext: jest.fn(),
  useChatContext: jest.fn(),
}));

jest.mock('~/components/Chat/Input/MCPSubMenu', () => () => null);

const mockUseAgentCapabilities = jest.requireMock('~/hooks').useAgentCapabilities;
const mockUseHasAccess = jest.requireMock('~/hooks').useHasAccess;
const mockUseLocalize = jest.requireMock('~/hooks').useLocalize;
const mockUseGetStartupConfig = jest.requireMock('~/data-provider').useGetStartupConfig;
const mockUseBadgeRowContext = jest.requireMock('~/Providers').useBadgeRowContext;
const mockUseChatContext = jest.requireMock('~/Providers').useChatContext;
const mockUseAgentsMapContext = jest.requireMock('~/Providers').useAgentsMapContext;

const debouncedChange = jest.fn();

function setupMocks(
  classificationMode = 'unclassified',
  artifactsMode: ArtifactModes | '' = '',
  deepResearchEnabled = false,
) {
  mockUseLocalize.mockReturnValue((key: string) => key);
  mockUseHasAccess.mockReturnValue(true);
  mockUseAgentCapabilities.mockReturnValue({
    codeEnabled: true,
    webSearchEnabled: true,
    artifactsEnabled: true,
    skillsEnabled: true,
  });
  mockUseGetStartupConfig.mockReturnValue({
    data: {
      deepResearch: { enabled: true },
      protectedBResearch: { enabled: true },
    },
  });
  mockUseChatContext.mockReturnValue({
    conversation: { classificationMode, dataClassification: classificationMode },
    files: new Map(),
  });
  mockUseAgentsMapContext.mockReturnValue(undefined);
  mockUseBadgeRowContext.mockReturnValue({
    conversationId: null,
    storageContextKey: '__defaults__:chat',
    agentsConfig: { capabilities: [] },
    webSearch: { toggleState: false, debouncedChange },
    artifacts: { toggleState: artifactsMode, debouncedChange },
    deepResearch: { toggleState: deepResearchEnabled, debouncedChange },
    codeInterpreter: { toggleState: true, debouncedChange },
    mcpServerManager: { availableMCPServers: [] },
  });
}

describe('useToolsMenuItems', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    setupMocks();
  });

  it('returns plain-language capability rows with their enabled states', () => {
    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.work }),
      {
        wrapper: RecoilRoot,
      },
    );

    expect(result.current.map((item) => item.label)).toEqual([
      'com_ui_web_search',
      'com_ui_deep_research',
      'com_ui_skills',
      'com_ui_analyse_data_create_files',
      'com_ui_interactive_previews',
    ]);
    expect(
      result.current.find((item) => item.label === 'com_ui_analyse_data_create_files')?.ariaChecked,
    ).toBe(true);
    const skills = result.current.find((item) => item.label === 'com_ui_skills');
    expect(skills?.ariaChecked).toBeUndefined();
    expect(skills?.submenuContent).toBeDefined();
  });

  it('exposes MCP servers through the stable inline composer submenu', () => {
    mockUseBadgeRowContext.mockReturnValue({
      conversationId: null,
      storageContextKey: '__defaults__:chat',
      agentsConfig: { capabilities: [] },
      webSearch: { toggleState: false, debouncedChange },
      artifacts: { toggleState: '', debouncedChange },
      deepResearch: { toggleState: false, debouncedChange },
      codeInterpreter: { toggleState: false, debouncedChange },
      mcpServerManager: {
        availableMCPServers: [{ serverName: 'classified-m365' }],
        placeholderText: 'MCP Servers',
      },
    });

    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.chat }),
      { wrapper: RecoilRoot },
    );
    const mcpItem = result.current.find((item) => item.id === 'mcp-servers');

    expect(mcpItem).toMatchObject({ label: 'MCP Servers' });
    expect(mcpItem?.submenuContent).toBeDefined();
    expect(mcpItem?.render).toBeUndefined();
  });

  it('honors a model spec that excludes Web Search and Deep Research', () => {
    mockUseGetStartupConfig.mockReturnValue({
      data: {
        deepResearch: { enabled: true },
        modelSpecs: {
          list: [
            {
              name: 'tbs-nova-sol',
              label: 'TBS Nova · Sol',
              preset: { endpoint: 'azureOpenAI', model: 'gpt-5.6-sol' },
              webSearch: false,
              deepResearch: false,
            },
          ],
        },
      },
    });
    mockUseChatContext.mockReturnValue({
      conversation: {
        spec: 'tbs-nova-sol',
        classificationMode: 'unclassified',
        dataClassification: 'unclassified',
      },
      files: new Map(),
    });

    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.work }),
      { wrapper: RecoilRoot },
    );

    expect(result.current.map((item) => item.label)).toEqual([
      'com_ui_skills',
      'com_ui_analyse_data_create_files',
      'com_ui_interactive_previews',
    ]);
  });

  it('hides web capabilities and exposes Source Analysis for Protected B', () => {
    setupMocks('protected_b');
    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.work }),
      {
        wrapper: RecoilRoot,
      },
    );
    const labels = result.current.map((item) => item.label);

    expect(labels).not.toContain('com_ui_web_search');
    expect(labels).not.toContain('com_ui_deep_research');
    expect(labels).toContain('com_ui_source_analysis');
  });

  it('exposes only the reviewed classified M365 server in Protected B', () => {
    setupMocks('protected_b');
    mockUseBadgeRowContext.mockReturnValue({
      conversationId: null,
      storageContextKey: '__defaults__:chat',
      agentsConfig: { capabilities: [] },
      mcpServerManager: {
        availableMCPServers: [{ serverName: 'classified-m365' }, { serverName: 'unsafe-server' }],
        placeholderText: 'MCP Servers',
      },
    });

    const { result } = renderHook(
      () =>
        useToolsMenuItems({
          toolsMode: 'protected_b',
          interactionMode: InteractionMode.chat,
        }),
      { wrapper: RecoilRoot },
    );
    const mcpItem = result.current.find((item) => item.id === 'mcp-servers');
    const submenu = mcpItem?.submenuContent as React.ReactElement<{
      allowedServerNames?: readonly string[];
    }>;

    expect(mcpItem).toMatchObject({ label: 'MCP Servers' });
    expect(submenu.props.allowedServerNames).toEqual(['classified-m365']);
  });

  it('enables Source Analysis before a source is attached', () => {
    setupMocks('protected_b');
    mockUseChatContext.mockReturnValue({
      conversation: {
        classificationMode: 'protected_b',
        dataClassification: 'protected_b',
      },
      files: new Map([['uploading-file', { file_id: undefined, progress: 0.5 }]]),
    });

    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.work }),
      {
        wrapper: RecoilRoot,
      },
    );
    const sourceAnalysis = result.current.find((item) => item.label === 'com_ui_source_analysis');

    expect(sourceAnalysis?.disabled).toBeUndefined();
    expect(sourceAnalysis?.onClick).toBeDefined();
    expect(sourceAnalysis?.description).toBe('com_ui_source_analysis_menu_description');
  });

  it.each([ArtifactModes.SHADCNUI, ArtifactModes.CUSTOM])(
    'restores the persisted %s artifacts mode after an off/on cycle',
    (artifactsMode) => {
      setupMocks('unclassified', artifactsMode);
      const { result, rerender } = renderHook(
        () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.work }),
        {
          wrapper: RecoilRoot,
        },
      );

      result.current
        .find((item) => item.label === 'com_ui_interactive_previews')
        ?.onClick?.({} as React.MouseEvent<HTMLButtonElement>);

      const storageKey = `${LocalStorageKeys.LAST_ARTIFACTS_MODE_}__defaults__:chat`;
      expect(localStorage.getItem(storageKey)).toBe(artifactsMode);
      expect(debouncedChange).toHaveBeenLastCalledWith({ value: '' });

      setupMocks('unclassified', '');
      rerender();
      result.current
        .find((item) => item.label === 'com_ui_interactive_previews')
        ?.onClick?.({} as React.MouseEvent<HTMLButtonElement>);

      expect(debouncedChange).toHaveBeenLastCalledWith({ value: artifactsMode });
    },
  );

  it('falls back to the default artifacts mode without a remembered preference', () => {
    setupMocks('unclassified', '');
    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.work }),
      {
        wrapper: RecoilRoot,
      },
    );

    result.current
      .find((item) => item.label === 'com_ui_interactive_previews')
      ?.onClick?.({} as React.MouseEvent<HTMLButtonElement>);

    expect(debouncedChange).toHaveBeenLastCalledWith({ value: ArtifactModes.DEFAULT });
  });

  it('returns no items when tools are hidden for the endpoint', () => {
    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'none', interactionMode: InteractionMode.work }),
      {
        wrapper: RecoilRoot,
      },
    );

    expect(result.current).toEqual([]);
  });

  it('limits research mode to research capabilities', () => {
    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'research', interactionMode: InteractionMode.work }),
      {
        wrapper: RecoilRoot,
      },
    );

    expect(result.current.map((item) => item.label)).toEqual(['com_ui_deep_research']);
  });

  it('requests the Deep Research setup tour only for an explicit off-to-on selection', () => {
    const onResearchSetupTourRequested = jest.fn();
    const { result } = renderHook(
      () =>
        useToolsMenuItems({
          toolsMode: 'research',
          interactionMode: InteractionMode.work,
          onResearchSetupTourRequested,
        }),
      { wrapper: RecoilRoot },
    );
    const deepResearch = result.current.find((item) => item.id === 'deep-research-menu-item');

    deepResearch?.onClick?.({} as React.MouseEvent<HTMLButtonElement>);

    expect(onResearchSetupTourRequested).toHaveBeenCalledWith('deep-research-setup');
    expect(debouncedChange).toHaveBeenCalledWith({ value: true });
  });

  it('cancels a queued Deep Research setup tour when the user turns the feature off', () => {
    setupMocks('unclassified', '', true);
    const onResearchSetupTourRequested = jest.fn();
    const { result } = renderHook(
      () =>
        useToolsMenuItems({
          toolsMode: 'research',
          interactionMode: InteractionMode.work,
          onResearchSetupTourRequested,
        }),
      { wrapper: RecoilRoot },
    );

    result.current
      .find((item) => item.id === 'deep-research-menu-item')
      ?.onClick?.({} as React.MouseEvent<HTMLButtonElement>);

    expect(onResearchSetupTourRequested).toHaveBeenCalledWith(null);
    expect(debouncedChange).toHaveBeenCalledWith({ value: false });
  });

  it('requests the Source Analysis setup tour only after an enabled Protected B selection', () => {
    setupMocks('protected_b');
    mockUseChatContext.mockReturnValue({
      conversation: {
        classificationMode: 'protected_b',
        dataClassification: 'protected_b',
      },
      files: new Map([['source-file', { file_id: 'source-file' }]]),
    });
    const onResearchSetupTourRequested = jest.fn();
    const { result } = renderHook(
      () =>
        useToolsMenuItems({
          toolsMode: 'research',
          interactionMode: InteractionMode.work,
          onResearchSetupTourRequested,
        }),
      { wrapper: RecoilRoot },
    );

    result.current
      .find((item) => item.id === 'source-analysis-menu-item')
      ?.onClick?.({} as React.MouseEvent<HTMLButtonElement>);

    expect(onResearchSetupTourRequested).toHaveBeenCalledWith('source-analysis-setup');
  });

  it('limits persisted-agent mode to skills within the agent allowlist', () => {
    mockUseAgentsMapContext.mockReturnValue({
      agent_1: { id: 'agent_1', skills_enabled: true, skills: ['skill-1'] },
    });
    const { result } = renderHook(
      () =>
        useToolsMenuItems({
          toolsMode: 'skills',
          interactionMode: InteractionMode.work,
          agentId: 'agent_1',
        }),
      { wrapper: RecoilRoot },
    );

    expect(result.current.map((item) => item.label)).toEqual(['com_ui_skills']);
    const submenu = result.current[0].submenuContent as React.ReactElement<{
      agentSkillIds?: string[];
    }>;
    expect(submenu.props.agentSkillIds).toEqual(['skill-1']);
  });

  it('hides skills when the persisted agent has them disabled', () => {
    mockUseAgentsMapContext.mockReturnValue({
      agent_1: { id: 'agent_1', skills_enabled: false, skills: ['skill-1'] },
    });
    const { result } = renderHook(
      () =>
        useToolsMenuItems({
          toolsMode: 'skills',
          interactionMode: InteractionMode.chat,
          agentId: 'agent_1',
        }),
      { wrapper: RecoilRoot },
    );

    expect(result.current).toEqual([]);
  });

  it('hides deliverable capabilities in chat mode', () => {
    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.chat }),
      { wrapper: RecoilRoot },
    );
    const labels = result.current.map((item) => item.label);

    expect(labels).not.toContain('com_ui_analyse_data_create_files');
    expect(labels).not.toContain('com_ui_interactive_previews');
    expect(labels).toContain('com_ui_web_search');
    expect(labels).toContain('com_ui_deep_research');
    expect(labels).toContain('com_ui_skills');
  });

  it('shows only policy-safe, always-on capabilities in Protected B work mode', () => {
    setupMocks('protected_b');
    mockUseBadgeRowContext.mockReturnValue({
      conversationId: null,
      storageContextKey: '__defaults__:work',
      agentsConfig: { capabilities: [] },
      webSearch: { toggleState: true, debouncedChange },
      artifacts: { toggleState: '', debouncedChange },
      deepResearch: { toggleState: true, debouncedChange },
      codeInterpreter: { toggleState: false, debouncedChange },
      mcpServerManager: { availableMCPServers: [{ name: 'unsafe-server' }] },
    });
    const { result } = renderHook(
      () =>
        useToolsMenuItems({
          toolsMode: 'protected_b',
          interactionMode: InteractionMode.work,
          dataAnalysisAvailable: true,
        }),
      { wrapper: RecoilRoot },
    );
    const labels = result.current.map((item) => item.label);
    const dataAnalysis = result.current.find(
      (item) => item.label === 'com_ui_analyse_data_create_files',
    );
    const interactivePreviews = result.current.find(
      (item) => item.label === 'com_ui_interactive_previews',
    );

    expect(labels).toEqual([
      'com_ui_source_analysis',
      'com_ui_skills',
      'com_ui_analyse_data_create_files',
      'com_ui_interactive_previews',
    ]);
    expect(labels).not.toContain('com_ui_web_search');
    expect(labels).not.toContain('com_ui_deep_research');
    expect(result.current.every((item) => item.render == null)).toBe(true);
    expect(dataAnalysis).toMatchObject({
      disabled: true,
      ariaChecked: true,
      description: 'com_ui_analyse_data_protected_b_description',
    });
    expect(dataAnalysis?.onClick).toBeUndefined();
    expect(interactivePreviews).toMatchObject({
      disabled: true,
      ariaChecked: true,
      description: 'com_ui_interactive_previews_protected_b_description',
    });
    expect(interactivePreviews?.onClick).toBeUndefined();
  });

  it('limits the Protected B chat menu to Source Analysis and Skills', () => {
    setupMocks('protected_b');
    const { result } = renderHook(
      () =>
        useToolsMenuItems({
          toolsMode: 'protected_b',
          interactionMode: InteractionMode.chat,
          dataAnalysisAvailable: true,
        }),
      { wrapper: RecoilRoot },
    );

    expect(result.current.map((item) => item.label)).toEqual([
      'com_ui_source_analysis',
      'com_ui_skills',
    ]);
    const sourceAnalysis = result.current[0];
    expect(sourceAnalysis.disabled).toBeUndefined();
    expect(sourceAnalysis.onClick).toBeDefined();
  });

  it('keeps the menu open and updates capability state when toggled', () => {
    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.work }),
      {
        wrapper: RecoilRoot,
      },
    );
    const dataAnalysis = result.current.find(
      (item) => item.label === 'com_ui_analyse_data_create_files',
    );

    dataAnalysis?.onClick?.({} as React.MouseEvent<HTMLButtonElement>);

    expect(debouncedChange).toHaveBeenCalledWith({ value: false });
    expect(dataAnalysis?.hideOnClick).toBe(false);
  });

  it('treats Web Search as a one-turn action rather than a capability toggle', () => {
    const { result } = renderHook(
      () => useToolsMenuItems({ toolsMode: 'full', interactionMode: InteractionMode.chat }),
      { wrapper: RecoilRoot },
    );
    const webSearch = result.current.find((item) => item.label === 'com_ui_web_search');

    webSearch?.onClick?.({} as React.MouseEvent<HTMLButtonElement>);

    expect(webSearch?.ariaChecked).toBeUndefined();
    expect(webSearch?.hideOnClick).toBeUndefined();
    expect(debouncedChange).not.toHaveBeenCalled();
  });
});
