import path from 'path';
import { defineConfig } from '@playwright/test';

const rootPath = path.resolve(__dirname, '..');
const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;

// The Email suite mocks all API calls, so it needs no signup flow or live credentials.
export default defineConfig({
  testDir: './specs',
  testMatch: 'a11y.email.spec.ts',
  outputDir: './specs/.test-results/email',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: 'line',
  use: {
    baseURL,
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build:client && node e2e/setup/serve-email-ui.js',
    cwd: rootPath,
    url: baseURL,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { EMAIL_UI_TEST_PORT: String(port) },
  },
});
