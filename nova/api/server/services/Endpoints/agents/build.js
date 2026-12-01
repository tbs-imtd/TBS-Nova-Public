const { logger } = require('@librechat/data-schemas');
const { isAgentsEndpoint, removeNullishValues, Constants } = require('librechat-data-provider');
const { loadAgent } = require('~/models/Agent');
const { resolveAgentBuilderRequestConfig } = require('~/server/services/AgentBuilderConfigService');

const buildOptions = async (req, endpoint, parsedBody, endpointType) => {
  let effectiveEndpoint = endpoint;
  let nextParsedBody = parsedBody;

  if (req.body?.builder === true) {
    const requestConfig = await resolveAgentBuilderRequestConfig({
      req,
      requestedProvider: endpoint,
      requestedModel: parsedBody?.model,
    });

    effectiveEndpoint = requestConfig.provider;
    delete req.body.ephemeralAgent;
    delete req.body.spec;
    req.body.promptPrefix = requestConfig.prompt;
    req.body.endpoint = requestConfig.provider;
    req.body.model = requestConfig.model;
    Object.assign(req.body, requestConfig.modelParameters);
    req.body.dataClassification = requestConfig.classification;
    req.body.classification = requestConfig.classification;
    req.body.classificationMode = requestConfig.classification;
    nextParsedBody = {
      ...parsedBody,
      spec: undefined,
      endpoint: requestConfig.provider,
      model: requestConfig.model,
      promptPrefix: requestConfig.prompt,
      ...requestConfig.modelParameters,
    };
  }

  const { spec, iconURL, agent_id, interactionMode, ...model_parameters } = nextParsedBody;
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
    interactionMode,
    model_parameters,
    agent: agentPromise,
    addedConvo,
  });
};

module.exports = { buildOptions };
