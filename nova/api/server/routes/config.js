const express = require('express');
const {
  isEnabled,
  getBalanceConfig,
  getGuardrailReportEmail,
  getCloudFrontConfig,
  resolveBuildInfo,
  sanitizeModelSpecs,
} = require('@librechat/api');
const { Constants, defaultSocialLogins } = require('librechat-data-provider');
const { logger, getTenantId, SystemCapabilities } = require('@librechat/data-schemas');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { getLdapConfig } = require('~/server/services/Config/ldap');
const { getAppConfig } = require('~/server/services/Config/app');
const { getProjectByName } = require('~/models/Project');
const { getResolvedAgentBuilderDefaults } = require('~/server/services/AgentBuilderConfigService');
const {
  applyAgentBuilderTranslationModelPolicy,
  applyInteractionModeModelPolicy,
  getModelVisionConfig,
} = require('~/server/services/ModelPolicyService');
const {
  getClassificationPoliciesConfig,
  getClassificationPolicy,
} = require('~/server/services/ProtectedBService');
const {
  getStandardConversationRetentionDays,
} = require('~/server/services/RetentionPolicyService');
const { getCommandCenterSettings } = require('~/server/services/CommandCenter/settings');
const { version: appVersion } = require('../../package.json');

const router = express.Router();
const emailLoginEnabled =
  process.env.ALLOW_EMAIL_LOGIN === undefined || isEnabled(process.env.ALLOW_EMAIL_LOGIN);
const passwordResetEnabled = isEnabled(process.env.ALLOW_PASSWORD_RESET);

const sharedLinksEnabled =
  process.env.ALLOW_SHARED_LINKS === undefined || isEnabled(process.env.ALLOW_SHARED_LINKS);

const publicSharedLinksEnabled =
  sharedLinksEnabled && isEnabled(process.env.ALLOW_SHARED_LINKS_PUBLIC);

const sharePointFilePickerEnabled = isEnabled(process.env.ENABLE_SHAREPOINT_FILEPICKER);
const openidReuseTokens = isEnabled(process.env.OPENID_REUSE_TOKENS);

function setNoStoreHeaders(res) {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });
}

/**
 * Resolve build metadata eagerly at module load so the first `/api/config`
 * request does not pay the cost of `execFileSync('git', ...)` on the hot path.
 * The resolver caches its result after the first call.
 */
resolveBuildInfo();

function isBirthday() {
  const today = new Date();
  return today.getMonth() === 1 && today.getDate() === 11;
}

/**
 * Pre-login fields rendered by the unauthenticated login, registration, password-reset,
 * and email-verification pages. Any field added here is readable by anonymous callers
 * of `GET /api/config`, so keep this set strictly to what those pages need.
 *
 * See client consumers under `client/src/components/Auth/` and `client/src/routes/Layouts/Startup.tsx`.
 */
function buildPreLoginPayload() {
  const isOpenIdEnabled =
    !!process.env.OPENID_CLIENT_ID &&
    (isEnabled(process.env.OPENID_USE_PKCE) || !!process.env.OPENID_CLIENT_SECRET?.trim()) &&
    !!process.env.OPENID_ISSUER &&
    !!process.env.OPENID_SESSION_SECRET;

  const isSamlEnabled =
    !!process.env.SAML_ENTRY_POINT &&
    !!process.env.SAML_ISSUER &&
    !!process.env.SAML_CERT &&
    !!process.env.SAML_SESSION_SECRET;

  const ldap = getLdapConfig();

  /** @type {Partial<TStartupConfig>} */
  const payload = {
    appTitle: process.env.APP_TITLE || 'TBS Nova',
    discordLoginEnabled: !!process.env.DISCORD_CLIENT_ID && !!process.env.DISCORD_CLIENT_SECRET,
    facebookLoginEnabled: !!process.env.FACEBOOK_CLIENT_ID && !!process.env.FACEBOOK_CLIENT_SECRET,
    githubLoginEnabled: !!process.env.GITHUB_CLIENT_ID && !!process.env.GITHUB_CLIENT_SECRET,
    googleLoginEnabled: !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET,
    appleLoginEnabled:
      !!process.env.APPLE_CLIENT_ID &&
      !!process.env.APPLE_TEAM_ID &&
      !!process.env.APPLE_KEY_ID &&
      !!process.env.APPLE_PRIVATE_KEY_PATH,
    openidLoginEnabled: isOpenIdEnabled,
    openidLabel: process.env.OPENID_BUTTON_LABEL || 'Continue with OpenID',
    openidImageUrl: process.env.OPENID_IMAGE_URL,
    openidAutoRedirect: isEnabled(process.env.OPENID_AUTO_REDIRECT),
    samlLoginEnabled: !isOpenIdEnabled && isSamlEnabled,
    samlLabel: process.env.SAML_BUTTON_LABEL,
    samlImageUrl: process.env.SAML_IMAGE_URL,
    serverDomain: process.env.DOMAIN_SERVER || 'http://localhost:3080',
    emailLoginEnabled,
    registrationEnabled: !ldap?.enabled && isEnabled(process.env.ALLOW_REGISTRATION),
    socialLoginEnabled: isEnabled(process.env.ALLOW_SOCIAL_LOGIN),
    emailEnabled:
      (!!process.env.EMAIL_SERVICE || !!process.env.EMAIL_HOST) &&
      !!process.env.EMAIL_USERNAME &&
      !!process.env.EMAIL_PASSWORD &&
      !!process.env.EMAIL_FROM,
    passwordResetEnabled,
  };

  const minPasswordLength = parseInt(process.env.MIN_PASSWORD_LENGTH, 10);
  if (minPasswordLength && !isNaN(minPasswordLength)) {
    payload.minPasswordLength = minPasswordLength;
  }

  if (ldap) {
    payload.ldap = ldap;
  }

  return payload;
}

/**
 * Public share fields rendered by `client/src/components/Share/ShareView.tsx`.
 * They remain off the default anonymous config used by login screens, and are
 * exposed to anonymous callers only when the client asks for share context.
 */
function buildPublicSharePayload() {
  /** @type {Partial<TStartupConfig>} */
  const payload = {
    analyticsGtmId: process.env.ANALYTICS_GTM_ID,
  };

  if (typeof process.env.CUSTOM_FOOTER === 'string') {
    payload.customFooter = process.env.CUSTOM_FOOTER;
  }

  return payload;
}

/**
 * Post-login fields appended only when `req.user` is present. These describe the
 * authenticated UX (account-settings links, share-link feature flags, birthday icon,
 * openid token-reuse marker) and are not needed on the pre-login screens, so they
 * are not exposed to unauthenticated callers.
 */
function buildPostLoginPayload() {
  const adminCenterUrl = (process.env.NOVA_ADMIN_URL || '').trim().replace(/\/$/, '');

  /** @type {Partial<TStartupConfig>} */
  const payload = {
    showBirthdayIcon:
      isBirthday() ||
      isEnabled(process.env.SHOW_BIRTHDAY_ICON) ||
      process.env.SHOW_BIRTHDAY_ICON === '',
    helpAndFaqURL: process.env.HELP_AND_FAQ_URL || 'https://librechat.ai',
    sharedLinksEnabled,
    publicSharedLinksEnabled,
    openidReuseTokens,
    /** Read inline (not module-level) for per-request evaluation and test isolation */
    learningProgressSyncEnabled: isEnabled(process.env.LEARNING_PROGRESS_SYNC),
    /** Read inline (not module-level) for per-request evaluation and test isolation */
    allowAccountDeletion:
      process.env.ALLOW_ACCOUNT_DELETION === undefined ||
      isEnabled(process.env.ALLOW_ACCOUNT_DELETION),
  };

  if (adminCenterUrl) {
    payload.adminCenterUrl = adminCenterUrl;
  }

  return payload;
}

function buildBuildInfoPayload(interfaceConfig) {
  if (interfaceConfig?.buildInfo === false) {
    return undefined;
  }
  const info = resolveBuildInfo();
  if (!info.commit && !info.branch && !info.buildDate) {
    return undefined;
  }
  return {
    commit: info.commit,
    commitShort: info.commitShort,
    branch: info.branch,
    buildDate: info.buildDate,
  };
}

function buildWebSearchConfig(appConfig) {
  const ws = appConfig?.webSearch;
  if (!ws) {
    return undefined;
  }
  const {
    searchProvider,
    defaultMode,
    sourceProfile,
    allowedDomains,
    blockedDomains,
    providerFallbackEnabled,
    scraperProvider,
    rerankerType,
  } = ws;
  if (
    !searchProvider &&
    !defaultMode &&
    !sourceProfile &&
    !allowedDomains?.length &&
    !blockedDomains?.length &&
    providerFallbackEnabled === undefined &&
    !scraperProvider &&
    !rerankerType
  ) {
    return undefined;
  }
  return {
    ...(searchProvider && { searchProvider }),
    ...(defaultMode && { defaultMode }),
    ...(sourceProfile && { sourceProfile }),
    ...(allowedDomains?.length ? { allowedDomains } : {}),
    ...(blockedDomains?.length ? { blockedDomains } : {}),
    ...(providerFallbackEnabled !== undefined && { providerFallbackEnabled }),
    ...(scraperProvider && { scraperProvider }),
    ...(rerankerType && { rerankerType }),
  };
}

function buildCloudFrontStartupConfig() {
  const config = getCloudFrontConfig();
  if (
    config?.imageSigning !== 'cookies' ||
    !config.domain ||
    !config.cookieDomain ||
    !config.privateKey ||
    !config.keyPairId
  ) {
    return undefined;
  }

  return {
    cookieRefresh: {
      endpoint: '/api/auth/cloudfront/refresh',
      domain: config.domain,
    },
  };
}

router.get('/', async function (req, res) {
  setNoStoreHeaders(res);
  try {
    const preLoginPayload = buildPreLoginPayload();
    const publicSharePayload = buildPublicSharePayload();
    if (!req.user) {
      const tenantId = getTenantId();
      const baseConfig = await getAppConfig(tenantId ? { tenantId } : { baseOnly: true });

      /** @type {Partial<TStartupConfig>} */
      const payload = {
        ...preLoginPayload,
        ...(req.query.context === 'share' ? publicSharePayload : {}),
        socialLogins: baseConfig?.registration?.socialLogins ?? defaultSocialLogins,
        turnstile: baseConfig?.turnstileConfig,
      };

      const interfaceConfig = baseConfig?.interfaceConfig;
      const buildInfoDisabled = interfaceConfig?.buildInfo === false;
      if (interfaceConfig?.privacyPolicy || interfaceConfig?.termsOfService || buildInfoDisabled) {
        payload.interface = {};
        if (interfaceConfig.privacyPolicy) {
          payload.interface.privacyPolicy = interfaceConfig.privacyPolicy;
        }
        if (interfaceConfig.termsOfService) {
          payload.interface.termsOfService = interfaceConfig.termsOfService;
        }
        if (buildInfoDisabled) {
          payload.interface.buildInfo = false;
        }
      }

      const unauthBuildInfo = buildBuildInfoPayload(interfaceConfig);
      if (unauthBuildInfo) {
        payload.buildInfo = unauthBuildInfo;
      }

      return res.status(200).send(payload);
    }

    const [
      rawAppConfig,
      standardConversationRetentionDays,
      classificationPoliciesConfig,
      instanceProject,
      agentBuilder,
      commandCenter,
    ] = await Promise.all([
      getAppConfig({
        role: req.user.role,
        userId: req.user.id,
        tenantId: req.user.tenantId || getTenantId(),
      }),
      getStandardConversationRetentionDays(),
      getClassificationPoliciesConfig(),
      getProjectByName(Constants.GLOBAL_PROJECT_NAME, '_id'),
      getResolvedAgentBuilderDefaults({ req, allowUnavailable: true }),
      getCommandCenterSettings(),
    ]);
    const appConfig = await applyInteractionModeModelPolicy({ req, appConfig: rawAppConfig });
    const effectiveAgentBuilder = await applyAgentBuilderTranslationModelPolicy({
      req,
      appConfig,
      agentBuilder,
    });

    const protectedB = getClassificationPolicy(classificationPoliciesConfig, 'protected_b');
    let modelVision;
    try {
      modelVision = await getModelVisionConfig({
        req,
        appConfig: rawAppConfig,
        protectedBDefaultAgentId: protectedB.defaultAgentId,
      });
    } catch (error) {
      // The chat route still enforces image support; the client only loses early feedback.
      logger.warn('[/api/config] Model image-input support is unavailable', { error });
    }

    const balanceConfig = getBalanceConfig(appConfig);
    const cloudFront = buildCloudFrontStartupConfig();
    const aiCapabilities = appConfig.aiCapabilities;
    const deepResearch = aiCapabilities?.deepResearch;
    const deepResearchEnabled = deepResearch?.enabled === true;
    const protectedBResearch = aiCapabilities?.protectedBResearch;
    const protectedBResearchEnabled =
      protectedB.enabled === true && protectedBResearch?.enabled === true;
    /** @type {TStartupConfig} */
    const payload = {
      ...preLoginPayload,
      ...publicSharePayload,
      ...buildPostLoginPayload(),
      version: appVersion,
      socialLogins: appConfig?.registration?.socialLogins ?? defaultSocialLogins,
      supportTeamsChannelURL: process.env.SUPPORT_TEAMS_CHANNEL_URL,
      tbsServiceDeskURL: process.env.TBS_SERVICE_DESK_URL,
      guardrailReportEmail: getGuardrailReportEmail(),
      feedbackFormURL: process.env.FEEDBACK_FORM_URL || '',
      retention: {
        standardConversationRetentionDays,
      },
      agentBuilder: effectiveAgentBuilder,
      commandCenter,
      classificationPolicies: classificationPoliciesConfig.policies,
      protectedB: {
        enabled: protectedB.enabled,
        allowedModels: protectedB.allowedModels,
        allowedTools: protectedB.allowedTools,
        allowActions: protectedB.allowActions,
        defaultAgentId: protectedB.defaultAgentId,
        cabinetConfidenceCaveatEnabled:
          classificationPoliciesConfig.cabinetConfidenceCaveatEnabled === true,
      },
      deepResearch: {
        enabled: deepResearchEnabled,
        defaultSearchProvider: deepResearch?.defaultSearchProvider ?? 'azure_deep_research',
        defaultMode: deepResearch?.defaultMode ?? 'default',
        defaultReportDepth: deepResearch?.defaultReportDepth ?? 'standard',
        sourceProfile: deepResearch?.sourceProfile ?? 'canada_first',
        allowedDomains: deepResearch?.allowedDomains ?? [],
        blockedDomains: deepResearch?.blockedDomains ?? [],
        qualityPreset: deepResearch?.qualityPreset ?? 'balanced',
        maxSearchQueries: deepResearch?.maxSearchQueries ?? 8,
        searchResultsPerQuery: deepResearch?.searchResultsPerQuery ?? 10,
        maxCandidateSources: deepResearch?.maxCandidateSources ?? 50,
        maxFinalSources: deepResearch?.maxFinalSources ?? 20,
        requestTimeoutMs: deepResearch?.requestTimeoutMs ?? 900000,
        azureWebSearchEnabled: aiCapabilities?.status?.azureWebSearchAllowed === true,
        azureDeepResearchEnabled: aiCapabilities?.status?.azureDeepResearchAllowed === true,
        azureDeepResearchConfigured: aiCapabilities?.status?.azureDeepResearchConfigured === true,
        azureDeepResearchDeploymentName:
          aiCapabilities?.status?.azureDeepResearchDeploymentName ?? 'o3-deep-research',
        azureDeepResearchDeploymentConfigured:
          aiCapabilities?.status?.azureDeepResearchDeploymentConfigured === true,
      },
      protectedBResearch: {
        enabled: protectedBResearchEnabled,
        azureResponsesConfigured: aiCapabilities?.status?.azureDeepResearchAllowed === true,
      },
      interface: {
        ...(appConfig?.interfaceConfig ?? {}),
        runCode: appConfig?.interfaceConfig?.runCode === true,
        deepResearch: deepResearchEnabled,
        protectedBResearch: protectedBResearchEnabled,
      },
      turnstile: appConfig?.turnstileConfig,
      modelSpecs: sanitizeModelSpecs(appConfig?.modelSpecs),
      ...(modelVision ? { modelVision } : {}),
      balance: balanceConfig,
      sharePointFilePickerEnabled,
      sharePointBaseUrl: process.env.SHAREPOINT_BASE_URL,
      sharePointPickerGraphScope: process.env.SHAREPOINT_PICKER_GRAPH_SCOPE,
      sharePointPickerSharePointScope: process.env.SHAREPOINT_PICKER_SHAREPOINT_SCOPE,
      ...(instanceProject?._id ? { instanceProjectId: instanceProject._id.toString() } : {}),
      conversationImportMaxFileSize: process.env.CONVERSATION_IMPORT_MAX_FILE_SIZE_BYTES
        ? parseInt(process.env.CONVERSATION_IMPORT_MAX_FILE_SIZE_BYTES, 10)
        : 0,
      ...(cloudFront ? { cloudFront } : {}),
    };

    const webSearch = buildWebSearchConfig(appConfig);
    if (webSearch) {
      payload.webSearch = webSearch;
    }

    const buildInfo = buildBuildInfoPayload(appConfig?.interfaceConfig);
    if (buildInfo) {
      payload.buildInfo = buildInfo;
    }

    if (!payload.allowAccountDeletion) {
      try {
        const userId = req.user.id ?? req.user._id?.toString();
        if (userId) {
          const canDelete = await hasCapability(
            { id: userId, role: req.user.role ?? '', tenantId: req.user.tenantId },
            SystemCapabilities.ACCESS_ADMIN,
          );
          if (canDelete) {
            payload.allowAccountDeletion = true;
          }
        }
      } catch (err) {
        logger.warn(`[config] ACCESS_ADMIN capability check failed: ${err.message}`);
      }
    }

    return res.status(200).send(payload);
  } catch (err) {
    logger.error('Error in startup config', err);
    return res.status(500).send({ error: err.message });
  }
});

module.exports = router;
