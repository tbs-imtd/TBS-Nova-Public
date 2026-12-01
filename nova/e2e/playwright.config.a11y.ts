import { defineConfig } from '@playwright/test';
import type { PlaywrightTestConfig } from '@playwright/test';
import mainConfig from './playwright.config';
import dotenv from 'dotenv';

dotenv.config();

const sessionExpiry = `${60 * 60 * 1000}`;
const refreshTokenExpiry = `${12 * 60 * 60 * 1000}`;
const processEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => {
    return typeof entry[1] === 'string';
  }),
);
const baseWebServer = Array.isArray(mainConfig.webServer)
  ? mainConfig.webServer[0]
  : mainConfig.webServer;
const chromiumExecutablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

if (!baseWebServer) {
  throw new Error('A11y Playwright config requires the base webServer configuration.');
}

const webServer: NonNullable<PlaywrightTestConfig['webServer']> = {
  ...baseWebServer,
  timeout: 300_000,
  env: {
    ...processEnv,
    SEARCH: 'false',
    NODE_ENV: 'CI',
    EMAIL_HOST: '',
    TITLE_CONVO: 'false',
    SESSION_EXPIRY: sessionExpiry,
    REFRESH_TOKEN_EXPIRY: refreshTokenExpiry,
    LOGIN_VIOLATION_SCORE: '0',
    REGISTRATION_VIOLATION_SCORE: '0',
    CONCURRENT_VIOLATION_SCORE: '0',
    MESSAGE_VIOLATION_SCORE: '0',
    NON_BROWSER_VIOLATION_SCORE: '0',
    FORK_VIOLATION_SCORE: '0',
    IMPORT_VIOLATION_SCORE: '0',
    TTS_VIOLATION_SCORE: '0',
    STT_VIOLATION_SCORE: '0',
    FILE_UPLOAD_VIOLATION_SCORE: '0',
    RESET_PASSWORD_VIOLATION_SCORE: '0',
    VERIFY_EMAIL_VIOLATION_SCORE: '0',
    TOOL_CALL_VIOLATION_SCORE: '0',
    CONVO_ACCESS_VIOLATION_SCORE: '0',
    ILLEGAL_MODEL_REQ_SCORE: '0',
    LOGIN_MAX: '1000',
    LOGIN_WINDOW: '1',
    REGISTER_MAX: '20',
    REGISTER_WINDOW: '1',
    LIMIT_CONCURRENT_MESSAGES: 'false',
    CONCURRENT_MESSAGE_MAX: '20',
    LIMIT_MESSAGE_IP: 'false',
    MESSAGE_IP_MAX: '100',
    MESSAGE_IP_WINDOW: '1',
    LIMIT_MESSAGE_USER: 'false',
    MESSAGE_USER_MAX: '100',
    MESSAGE_USER_WINDOW: '1',
  },
};

const config = defineConfig({
  ...mainConfig,
  use: {
    ...mainConfig.use,
    launchOptions: {
      ...mainConfig.use?.launchOptions,
      ...(chromiumExecutablePath ? { executablePath: chromiumExecutablePath } : {}),
    },
  },
  retries: 0,
  workers: 1,
  globalSetup: require.resolve('./setup/global-setup.local'),
  globalTeardown: require.resolve('./setup/global-teardown.local'),
  webServer,
  fullyParallel: false, // Local a11y also reuses one seeded user and storage state.
  testMatch: /a11y/,
  // retries: 0,
});

export default config;
