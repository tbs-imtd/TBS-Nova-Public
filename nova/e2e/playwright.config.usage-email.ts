import path from 'path';
import { defineConfig } from '@playwright/test';

// All API calls use fixtures; no credentials, database, model, or SMTP are involved.
export default defineConfig({
  testDir: './specs',
  testMatch: 'a11y.usage-email.spec.ts',
  outputDir: './specs/.test-results/usage-email',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: 'line',
  use: {
    baseURL: 'http://127.0.0.1:4175',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build && npx vite preview --host 127.0.0.1 --port 4175 --strictPort',
    cwd: path.resolve(__dirname, '../client'),
    url: 'http://127.0.0.1:4175',
    timeout: 240_000,
    reuseExistingServer: false,
  },
});
