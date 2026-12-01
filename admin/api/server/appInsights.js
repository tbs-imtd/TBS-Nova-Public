const { ManagedIdentityCredential } = require('@azure/identity');
const { useAzureMonitor } = require('@azure/monitor-opentelemetry');

const parseBoolean = (value, defaultValue) => {
  if (value == null || value === '') {
    return defaultValue;
  }

  return String(value).toLowerCase() === 'true';
};

const parseNumber = (value, defaultValue) => {
  const parsedValue = Number(value);
  return Number.isFinite(parsedValue) ? parsedValue : defaultValue;
};

const isHealthEndpointRequest = (request) => {
  const requestPath = request.url?.split('?')[0] ?? '';
  return requestPath === '/health' || requestPath.endsWith('/health');
};

const useManagedIdentity = parseBoolean(process.env.APPINSIGHTS_USE_MANAGED_IDENTITY, false);
const managedIdentityClientId = process.env.AZURE_CLIENT_ID || process.env.APPINSIGHTS_MANAGED_IDENTITY_CLIENT_ID;
const connectionString = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING;

if (connectionString) {
  try {
    const azureMonitorExporterOptions = {
      connectionString,
    };

    if (useManagedIdentity) {
      azureMonitorExporterOptions.credential = managedIdentityClientId
        ? new ManagedIdentityCredential(managedIdentityClientId)
        : new ManagedIdentityCredential();
    }

    useAzureMonitor({
      azureMonitorExporterOptions,
      instrumentationOptions: {
        http: {
          enabled: true,
          ignoreIncomingRequestHook: isHealthEndpointRequest,
        },
        azureSdk: { enabled: true },
        mongoDb: { enabled: true },
        winston: {
          enabled: parseBoolean(process.env.APPINSIGHTS_ENABLE_WINSTON_LOGS, false),
        },
      },
      enableLiveMetrics: parseBoolean(process.env.APPINSIGHTS_ENABLE_LIVE_METRICS, true),
      tracesPerSecond: parseNumber(process.env.APPINSIGHTS_TRACES_PER_SECOND, 5),
    });

    if (useManagedIdentity) {
      console.info(
        `Azure Application Insights telemetry enabled with managed identity${managedIdentityClientId ? ` (${managedIdentityClientId})` : ''}.`,
      );
    } else {
      console.info('Azure Application Insights telemetry enabled.');
    }
  } catch (error) {
    console.error('Failed to initialize Azure Application Insights telemetry:', error);
  }
}
