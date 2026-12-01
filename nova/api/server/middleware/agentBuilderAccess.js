const createAgentBuilderAccessMiddleware = (checkAgentCreate) => (req, res, next) => {
  if (req.body?.builder !== true) {
    return next();
  }

  return checkAgentCreate(req, res, next);
};

module.exports = { createAgentBuilderAccessMiddleware };
