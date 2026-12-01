const { logger } = require('@librechat/data-schemas');
const { isAgentsEndpoint, removeNullishValues, Constants } = require('librechat-data-provider');
const { loadAgent } = require('~/models/Agent');
const { resolveAgentBuilderRequestConfig } = require('~/server/services/AgentBuilderConfigService');

const getPolicyValue = (value) => (value && value !== 'auto' ? value : undefined);

const buildOptions = async (req, endpoint, parsedBody, endpointType) => {
  let effectiveEndpoint = endpoint;
  let nextParsedBody = parsedBody;

  if (req.body?.builder === true) {
    const requestConfig = await resolveAgentBuilderRequestConfig({
      req,
    });

    effectiveEndpoint = requestConfig.provider;
    const reasoningEffort = getPolicyValue(requestConfig.defaults.builderReasoningEffort);
    req.body.promptPrefix = requestConfig.prompt;
    req.body.endpoint = requestConfig.provider;
    req.body.model = requestConfig.model;
    if (reasoningEffort == null) {
      delete req.body.reasoning_effort;
    } else {
      req.body.reasoning_effort = reasoningEffort;
    }
    nextParsedBody = removeNullishValues({
      ...parsedBody,
      endpoint: requestConfig.provider,
      model: requestConfig.model,
      promptPrefix: requestConfig.prompt,
      reasoning_effort: reasoningEffort,
    });
  }

  const { spec, iconURL, agent_id, ...model_parameters } = nextParsedBody;
  const agentPromise = loadAgent({
    req,
    spec,
    agent_id: isAgentsEndpoint(effectiveEndpoint) ? agent_id : Constants.EPHEMERAL_AGENT_ID,
    endpoint: effectiveEndpoint,
    model_parameters,
  }).catch((error) => {
    logger.error(`[/agents/:${agent_id}] Error retrieving agent during build options step`, error);
    return undefined;
  });

  /** @type {import('librechat-data-provider').TConversation | undefined} */
  const addedConvo = req.body?.addedConvo;

  return removeNullishValues({
    spec,
    iconURL,
    endpoint: effectiveEndpoint,
    agent_id,
    endpointType,
    model_parameters,
    agent: agentPromise,
    addedConvo,
  });
};

module.exports = { buildOptions };
