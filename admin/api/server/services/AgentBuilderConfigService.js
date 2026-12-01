const {
  getPublishedModelPolicy,
  resolveAssignmentConfig,
} = require('~/server/services/NovaModelPolicyService');

const GOVERNED_AGENT_BUILDER_PROMPT = `You are an agent builder assistant. This is a placeholder: replace it with the agent-builder instructions approved for your organization.`;

const getResolvedAgentBuilderDefaults = async ({ req }) => {
  const policy = await getPublishedModelPolicy({ req });

  const builder = resolveAssignmentConfig(policy, 'agent_builder_describe');
  const runtime = resolveAssignmentConfig(
    policy,
    policy.assignments?.agent_builder_runtime == null ? 'work_default' : 'agent_builder_runtime',
  );
  const translation = resolveAssignmentConfig(policy, 'agent_translation');

  return {
    builderProvider: builder.provider,
    builderModel: builder.model,
    runtimeProvider: runtime.provider,
    runtimeModel: runtime.model,
    translationProvider: translation.provider,
    translationModel: translation.model,
    builderReasoningEffort: builder.preset?.reasoningEffort ?? 'auto',
    runtimeReasoningEffort: runtime.preset?.reasoningEffort ?? 'auto',
    runtimeAllowUserReasoningOverride: runtime.preset?.allowUserReasoningOverride === true,
    translationReasoningEffort: translation.preset?.reasoningEffort ?? 'auto',
    policyResolved: policy.resolved === true,
  };
};

const resolveAgentBuilderRequestConfig = async ({ req }) => {
  const defaults = await getResolvedAgentBuilderDefaults({ req });

  return {
    provider: defaults.builderProvider,
    model: defaults.builderModel,
    prompt: GOVERNED_AGENT_BUILDER_PROMPT,
    defaults,
  };
};

module.exports = {
  GOVERNED_AGENT_BUILDER_PROMPT,
  getResolvedAgentBuilderDefaults,
  resolveAgentBuilderRequestConfig,
};
