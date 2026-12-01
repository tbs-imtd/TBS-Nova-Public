import {
  AgentCapabilities,
  agentsEndpointSchema,
  EModelEndpoint,
  RetentionMode,
} from 'librechat-data-provider';
import type { TAgentsEndpoint, TFileConfig, TStartupConfig } from 'librechat-data-provider';
import {
  getClassificationCapabilityState,
  getCapabilityState,
  getExperienceAvailability,
  resolveLearningCapabilityStatuses,
} from '../learningCapabilities';

const buildConfig = (config: Partial<TStartupConfig>): TStartupConfig => config as TStartupConfig;
const buildAgentsConfig = (capabilities: AgentCapabilities[]): TAgentsEndpoint =>
  agentsEndpointSchema.parse({ capabilities });

describe('learning capability resolver', () => {
  it('reflects configured runtime and agent capabilities', () => {
    const statuses = resolveLearningCapabilityStatuses({
      protectedBEnabled: true,
      startupConfig: buildConfig({
        interface: {
          retentionMode: RetentionMode.TEMPORARY,
          webSearch: true,
          deepResearch: true,
          knowledgeBases: true,
          memories: true,
          skills: { use: true },
        },
        deepResearch: {
          enabled: true,
          defaultSearchProvider: 'azure_web_search',
          defaultReportDepth: 'standard',
          azureWebSearchEnabled: true,
        },
        protectedBResearch: {
          enabled: true,
        },
      }),
      agentsConfig: buildAgentsConfig([
        AgentCapabilities.web_search,
        AgentCapabilities.skills,
        AgentCapabilities.subagents,
        AgentCapabilities.execute_code,
      ]),
      permissions: {
        agentsUse: true,
        agentsCreate: true,
        skillsUse: true,
        memoriesUse: true,
        memoriesRead: true,
        webSearchUse: true,
        runCodeUse: true,
        knowledgeBasesUse: true,
      },
    });

    expect(getCapabilityState(statuses, 'protected-b')).toBe('available');
    expect(getCapabilityState(statuses, 'web-search')).toBe('conditional');
    expect(getCapabilityState(statuses, 'deep-research')).toBe('conditional');
    expect(getCapabilityState(statuses, 'source-analysis')).toBe('conditional');
    expect(getClassificationCapabilityState(statuses, 'web-search', 'unclassified')).toBe(
      'conditional',
    );
    expect(getClassificationCapabilityState(statuses, 'web-search', 'protected-b')).toBe(
      'unavailable',
    );
    expect(getClassificationCapabilityState(statuses, 'deep-research', 'protected-b')).toBe(
      'unavailable',
    );
    expect(getClassificationCapabilityState(statuses, 'source-analysis', 'unclassified')).toBe(
      'unavailable',
    );
    expect(getClassificationCapabilityState(statuses, 'source-analysis', 'protected-b')).toBe(
      'conditional',
    );
    expect(getCapabilityState(statuses, 'skills')).toBe('available');
    expect(getCapabilityState(statuses, 'subagents')).toBe('available');
  });

  it('marks explicitly disabled capabilities as unavailable', () => {
    const statuses = resolveLearningCapabilityStatuses({
      protectedBEnabled: false,
      startupConfig: buildConfig({
        interface: {
          retentionMode: RetentionMode.TEMPORARY,
          webSearch: false,
          deepResearch: false,
          knowledgeBases: false,
        },
      }),
    });

    expect(getCapabilityState(statuses, 'protected-b')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'web-search')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'knowledge-bases')).toBe('unavailable');
  });

  it('recognizes legacy Protected B configuration as classification support', () => {
    const statuses = resolveLearningCapabilityStatuses({ protectedBEnabled: true });

    expect(getCapabilityState(statuses, 'classification')).toBe('available');
    expect(getCapabilityState(statuses, 'protected-b')).toBe('available');
    expect(getCapabilityState(statuses, 'source-analysis')).toBe('unavailable');
  });

  it('derives file availability from the live endpoint file configuration', () => {
    const disabledEndpoint = { disabled: true };
    const disabledFileConfig: TFileConfig = {
      endpoints: {
        default: disabledEndpoint,
        [EModelEndpoint.agents]: disabledEndpoint,
        [EModelEndpoint.anthropic]: disabledEndpoint,
        [EModelEndpoint.assistants]: disabledEndpoint,
        [EModelEndpoint.azureAssistants]: disabledEndpoint,
      },
    };
    const disabledStatuses = resolveLearningCapabilityStatuses({
      protectedBEnabled: false,
      fileConfig: disabledFileConfig,
    });
    const defaultStatuses = resolveLearningCapabilityStatuses({
      protectedBEnabled: false,
      fileConfig: {},
    });

    expect(getCapabilityState(disabledStatuses, 'files')).toBe('unavailable');
    expect(getCapabilityState(defaultStatuses, 'files')).toBe('available');
  });

  it('does not let interface flags override disabled backend capabilities', () => {
    const statuses = resolveLearningCapabilityStatuses({
      protectedBEnabled: false,
      startupConfig: buildConfig({
        interface: {
          retentionMode: RetentionMode.TEMPORARY,
          deepResearch: true,
          runCode: true,
          skills: true,
        },
        deepResearch: {
          enabled: false,
          defaultSearchProvider: 'nova_searxng',
          defaultReportDepth: 'standard',
          azureWebSearchEnabled: false,
        },
        codeInterpreter: {
          enabled: false,
          provider: 'local_code_api',
        },
      }),
      agentsConfig: buildAgentsConfig([]),
    });

    expect(getCapabilityState(statuses, 'deep-research')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'code-interpreter')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'skills')).toBe('unavailable');
  });

  it('uses the most restrictive state for a multi-capability experience', () => {
    const statuses = resolveLearningCapabilityStatuses({ protectedBEnabled: false });

    expect(getExperienceAvailability(statuses, ['chat', 'protected-b'])).toBe('unavailable');
    expect(getExperienceAvailability(statuses, ['chat', 'skills'])).toBe('conditional');
    expect(getExperienceAvailability(statuses, ['chat', 'human-review'])).toBe('available');
  });

  it('never advertises a capability denied by role permissions', () => {
    const statuses = resolveLearningCapabilityStatuses({
      protectedBEnabled: true,
      startupConfig: buildConfig({
        interface: {
          retentionMode: RetentionMode.TEMPORARY,
          agents: true,
          skills: true,
          memories: true,
          webSearch: true,
          runCode: true,
          knowledgeBases: true,
        },
        codeInterpreter: {
          enabled: true,
          provider: 'local_code_api',
        },
      }),
      agentsConfig: buildAgentsConfig([
        AgentCapabilities.skills,
        AgentCapabilities.subagents,
        AgentCapabilities.execute_code,
        AgentCapabilities.artifacts,
      ]),
      permissions: {
        agentsUse: false,
        agentsCreate: false,
        skillsUse: false,
        memoriesUse: false,
        memoriesRead: false,
        webSearchUse: false,
        runCodeUse: false,
        knowledgeBasesUse: false,
      },
    });

    expect(getCapabilityState(statuses, 'agents')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'agent-builder')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'skills')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'subagents')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'memory')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'web-search')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'code-interpreter')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'knowledge-bases')).toBe('unavailable');
    expect(getCapabilityState(statuses, 'artifacts')).toBe('unavailable');
  });

  it('keeps Work-only Artifacts conditional even when the agent capability is enabled', () => {
    const statuses = resolveLearningCapabilityStatuses({
      protectedBEnabled: false,
      startupConfig: buildConfig({
        interface: {
          retentionMode: RetentionMode.TEMPORARY,
          agents: true,
        },
      }),
      agentsConfig: buildAgentsConfig([AgentCapabilities.artifacts]),
      permissions: { agentsUse: true },
    });

    expect(getCapabilityState(statuses, 'artifacts')).toBe('conditional');
  });
});
