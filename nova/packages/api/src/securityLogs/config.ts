import { createHash } from 'crypto';

export function readSecurityLogConfig(env: NodeJS.ProcessEnv = process.env) {
  if (
    env.SECURITY_LOGS_ENABLED !== undefined &&
    !['true', 'false'].includes(env.SECURITY_LOGS_ENABLED)
  ) {
    throw new Error('SECURITY_LOGS_ENABLED must be true or false');
  }
  if (env.SECURITY_LOGS_ENABLED !== 'true') return null;
  const endpoint = env.DCREndpoint?.trim() ?? '';
  const ruleId = env.DCRRuleId?.trim() ?? '';
  const streamName = env.DCRStreamName?.trim() ?? '';
  const applicationId = env.SECURITY_LOGS_APPLICATION_ID?.trim() || 'Nova';
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error('Invalid DCREndpoint');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.port && url.port !== '443') ||
    url.pathname !== '/' ||
    !/^[a-z0-9.-]+\.ingest\.monitor\.azure\.com$/i.test(url.hostname)
  ) {
    throw new Error('DCREndpoint must be an Azure Monitor HTTPS ingestion endpoint');
  }
  if (!/^dcr-[a-f0-9]{32}$/i.test(ruleId)) throw new Error('Invalid DCRRuleId immutable ID');
  if (!/^Custom-[A-Za-z0-9_]+$/.test(streamName)) throw new Error('Invalid DCRStreamName');
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(applicationId))
    throw new Error('Invalid SECURITY_LOGS_APPLICATION_ID');
  const clientId = env.AZURE_CLIENT_ID?.trim();
  if (clientId && !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(clientId)) {
    throw new Error('Invalid managed identity AZURE_CLIENT_ID');
  }
  return {
    endpoint: url.origin,
    ruleId,
    streamName,
    applicationId,
    clientId,
    destination: createHash('sha256')
      .update(JSON.stringify([url.origin, ruleId, streamName, applicationId]))
      .digest('hex'),
  };
}

export type SecurityLogConfig = NonNullable<ReturnType<typeof readSecurityLogConfig>>;
