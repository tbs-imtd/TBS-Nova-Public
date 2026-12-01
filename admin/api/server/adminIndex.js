const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });
require('./appInsights');
require('module-alias')({ base: path.resolve(__dirname, '..') });

const cors = require('cors');
const axios = require('axios');
const express = require('express');
const passport = require('passport');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const mongoSanitize = require('express-mongo-sanitize');
const { logger, runAsSystem } = require('@librechat/data-schemas');
const {
  isEnabled,
  apiNotFound,
  createMetrics,
  ErrorController,
  awaitRedisReady,
  memoryDiagnostics,
  performStartupChecks,
  handleJsonParseError,
  preAuthTenantMiddleware,
  setupGracefulShutdown,
  registerShutdownTask,
  updateInterfacePermissions,
} = require('@librechat/api');
const { connectDb, indexSync } = require('~/db');
const {
  ensureAdminOverviewTransactionIndex,
} = require('~/server/services/AdminOverviewTransactionIndex');
const { ensureFinOpsTransactionIndex } = require('~/server/services/FinOpsTransactionIndex');
const { ensureAdminUsageTransactionIndex } = require('~/server/services/AdminUsageQueryIndex');
const {
  updateAccessPermissions,
  sweepOrphanedPreviews,
  getRoleByName,
  seedDatabase,
  generateToken,
} = require('~/models');
const { jwtLogin, ldapLogin, passportLogin } = require('~/strategies');
const { capabilityContextMiddleware } = require('./middleware/roles/capabilities');
const createValidateImageRequest = require('./middleware/validateImageRequest');
const { getAppConfig } = require('./services/Config');
const { trackErrorEvent } = require('./services/AuditService');
const { createCorsOptions } = require('./utils/corsOptions');
const { assertRequiredEnvVars } = require('./utils/requiredEnv');
const { assertNovaApiBaseUrlForDeployment } = require('./utils/novaApiBaseUrl');
const { securityHeaders } = require('./utils/securityHeaders');
const { createSpaFallback } = require('./utils/spaFallback');
const staticCache = require('./utils/staticCache');
const configureSocialLogins = require('./socialLogins');
const { createCsrfProtection } = require('./middleware/csrfProtection');
const optionalJwtAuth = require('./middleware/optionalJwtAuth');
const { createNovaProxyAuthMiddleware } = require('./utils/novaProxyAuth');
const noIndex = require('./middleware/noIndex');
const routes = require('./routes');
const { runner: adminEmailRunner } = require('./services/AdminEmailService');
const { runner: adminUsageEmailRunner } = require('./services/AdminUsageEmailService');
const {
  AdminUsageEmailSettings,
  AdminUsageEmailDelivery,
  UsageEmailUnsubscribe,
} = require('~/db/models');
const adminSupportAuth = require('./routes/adminSupportAuth');

const { PORT, HOST, ALLOW_SOCIAL_LOGIN, DISABLE_COMPRESSION, TRUST_PROXY } = process.env ?? {};

const port = Number.isNaN(Number(PORT)) ? 3081 : Number(PORT);
const host = HOST || 'localhost';
const trustedProxy = Number(TRUST_PROXY) || 1;

const app = express();
const prepareNovaProxyAuth = createNovaProxyAuthMiddleware(generateToken);
let serverReady = false;

const startServer = async () => {
  assertRequiredEnvVars(['JWT_SECRET', 'JWT_REFRESH_SECRET']);
  assertNovaApiBaseUrlForDeployment();

  const { metricsMiddleware, metricsRouter } = createMetrics();
  if (!process.env.METRICS_SECRET) {
    logger.warn('[metrics] METRICS_SECRET is not set - /metrics will return 401 for all requests');
  }

  await awaitRedisReady();

  if (typeof Bun !== 'undefined') {
    axios.defaults.headers.common['Accept-Encoding'] = 'gzip';
  }

  await connectDb();
  logger.info('Connected to MongoDB');
  await Promise.all([
    ensureFinOpsTransactionIndex(),
    ensureAdminUsageTransactionIndex(),
    ensureAdminOverviewTransactionIndex(),
  ]);

  indexSync().catch((err) => {
    logger.error('[indexSync] Background sync failed:', err);
  });

  app.disable('x-powered-by');
  app.set('trust proxy', trustedProxy);

  await runAsSystem(seedDatabase);
  runAsSystem(sweepOrphanedPreviews).catch((err) => {
    logger.error('[sweepOrphanedPreviews] Background sweep failed:', err);
  });

  await runAsSystem(async () => adminEmailRunner.recoverInterrupted());
  adminEmailRunner.kick();
  registerShutdownTask('admin email runner', () => adminEmailRunner.stop());
  await Promise.all([
    AdminUsageEmailSettings.createIndexes(),
    AdminUsageEmailDelivery.createIndexes(),
    UsageEmailUnsubscribe.createIndexes(),
  ]);
  adminUsageEmailRunner.start();
  registerShutdownTask('usage email runner', () => adminUsageEmailRunner.stop());

  const appConfig = await getAppConfig({ baseOnly: true });
  await runAsSystem(async () => {
    await performStartupChecks(appConfig);
    await updateInterfacePermissions({ appConfig, getRoleByName, updateAccessPermissions });
  });

  const indexPath = path.join(appConfig.paths.dist, 'index.html');
  let indexHTML = fs.readFileSync(indexPath, 'utf8');

  if (process.env.DOMAIN_CLIENT) {
    const clientUrl = new URL(process.env.DOMAIN_CLIENT);
    const baseHref = clientUrl.pathname.endsWith('/')
      ? clientUrl.pathname
      : `${clientUrl.pathname}/`;
    if (baseHref !== '/') {
      logger.info(`Setting base href to ${baseHref}`);
      indexHTML = indexHTML.replace(/base href="\//, `base href="${baseHref}`);
    }
  }

  app.get('/health', (_req, res) => res.status(200).send('OK'));
  app.get('/livez', (_req, res) => res.status(200).send('OK'));
  app.get('/readyz', (_req, res) => {
    if (!serverReady) {
      return res.status(503).send('NOT_READY');
    }
    return res.status(200).send('OK');
  });

  app.use(metricsMiddleware);
  app.use(noIndex);
  app.use(securityHeaders);
  app.use(express.json({ limit: '3mb' }));
  app.use(express.urlencoded({ extended: true, limit: '3mb' }));
  app.use(handleJsonParseError);
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'query', {
      ...Object.getOwnPropertyDescriptor(req, 'query'),
      value: req.query,
      writable: true,
    });
    next();
  });
  app.use(mongoSanitize());
  app.use(cors(createCorsOptions()));
  app.use(cookieParser());
  app.use(createCsrfProtection());

  if (!isEnabled(DISABLE_COMPRESSION)) {
    app.use(compression());
  }

  app.use(staticCache(appConfig.paths.dist));
  app.use(staticCache(appConfig.paths.fonts));
  app.use(staticCache(appConfig.paths.assets));

  if (!ALLOW_SOCIAL_LOGIN) {
    logger.warn(
      'Social logins are disabled. Set ALLOW_SOCIAL_LOGIN=true to enable OIDC/SAML login.',
    );
  }

  app.use(passport.initialize());
  passport.use(jwtLogin());
  passport.use(passportLogin());

  if (process.env.LDAP_URL && process.env.LDAP_USER_SEARCH_BASE) {
    passport.use(ldapLogin);
  }

  if (isEnabled(ALLOW_SOCIAL_LOGIN)) {
    await configureSocialLogins(app);
  }

  app.use(capabilityContextMiddleware);

  app.use('/api/auth', preAuthTenantMiddleware, adminSupportAuth);
  app.use('/api/admin', routes.adminAuth);
  app.use('/api/admin/config', routes.adminConfig);
  app.use('/api/admin/grants', routes.adminGrants);
  app.use('/api/admin/roles', routes.adminRoles);
  app.use('/api/admin', routes.admin);

  app.use('/api/categories', routes.categories);
  app.use('/api/endpoints', routes.endpoints);
  app.use(
    '/api/config',
    preAuthTenantMiddleware,
    optionalJwtAuth,
    prepareNovaProxyAuth,
    routes.config,
  );
  app.use('/api/models', routes.models);
  app.use('/api/model-metadata', routes.modelMetadata);
  app.use('/api/notifications', routes.notifications);
  app.use('/api/banner', routes.banner);
  app.use('/api/roles', routes.roles);
  app.use('/api/user', routes.user);
  app.use('/api/agents', routes.agents);
  app.use('/api/permissions', routes.accessPermissions);
  app.use('/api/files', await routes.files.initialize());
  app.use('/images/', createValidateImageRequest(appConfig.secureImageLinks), routes.staticRoute);

  app.use('/metrics', metricsRouter);
  app.use('/api', apiNotFound);
  app.use(createSpaFallback(indexHTML));
  app.use(ErrorController);

  const server = app.listen(port, host, () => {
    serverReady = true;
    logger.info(`TBS Nova Admin listening at http://${host}:${port}`);
  });

  setupGracefulShutdown(server);
};

startServer().catch((err) => {
  trackErrorEvent('admin_startup_failed', { error: err?.message });
  logger.error('TBS Nova Admin startup failed:', err);
  memoryDiagnostics.collectSnapshot();
  process.exit(1);
});
