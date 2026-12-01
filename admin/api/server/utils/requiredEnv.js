const hasValue = (value) => typeof value === 'string' && value.trim().length > 0;

const getMissingEnvVars = (names, env = process.env) => names.filter((name) => !hasValue(env[name]));

const assertRequiredEnvVars = (names, env = process.env) => {
  const missing = getMissingEnvVars(names, env);

  if (missing.length === 0) {
    return;
  }

  throw new Error(`Missing required environment variable(s): ${missing.join(', ')}`);
};

module.exports = {
  assertRequiredEnvVars,
  getMissingEnvVars,
};
