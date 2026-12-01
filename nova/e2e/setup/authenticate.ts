import { spawnSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import type { FullConfig, Page } from '@playwright/test';
import type { User } from '../types';
import cleanupUser from './cleanupUser';
import { applyRuntimeEnv } from './runtimeEnv';
import dotenv from 'dotenv';
dotenv.config();

const timeout = Number(process.env.E2E_AUTH_TIMEOUT ?? 15000);

async function register(page: Page, user: User) {
  await page.getByRole('link', { name: 'Sign up' }).click();
  await page.getByLabel('Full name').click();
  await page.getByLabel('Full name').fill(user.name);
  await page.getByLabel('Email').click();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Email').press('Tab');
  await page.getByTestId('password').click();
  await page.getByTestId('password').fill(user.password);
  await page.getByTestId('confirm_password').click();
  await page.getByTestId('confirm_password').fill(user.password);
  await page.getByLabel('Submit registration').click();
}

async function registrationErrorIsVisible(page: Page) {
  return page
    .getByTestId('registration-error')
    .isVisible({ timeout: 500 })
    .catch(() => false);
}

function matchesAppURL(pageURL: string, expectedURL: string) {
  const current = new URL(pageURL);
  const expected = new URL(expectedURL);

  return current.origin === expected.origin && current.pathname === expected.pathname;
}

async function waitForRegistrationResult(page: Page, loginURL: string, conversationURL: string) {
  const deadline = Date.now() + timeout + 5000;

  while (Date.now() < deadline) {
    if (await registrationErrorIsVisible(page)) {
      return 'error';
    }

    const pageURL = page.url();
    if (matchesAppURL(pageURL, conversationURL)) {
      return 'conversation';
    }
    if (matchesAppURL(pageURL, loginURL)) {
      return 'login';
    }

    await page.waitForTimeout(250);
  }

  return 'timeout';
}

async function login(page: Page, user: User) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByTestId('login-button').click();
}

function appURL(baseURL: string, pathname = '') {
  const normalizedBaseURL = baseURL.endsWith('/') ? baseURL : `${baseURL}/`;
  return new URL(pathname.replace(/^\/+/, ''), normalizedBaseURL).toString();
}

async function prepareE2EUser(user: User) {
  applyRuntimeEnv();
  const role = process.env.E2E_USER_ROLE ?? 'ADMIN';

  if (role) {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { connectDb } = require('@librechat/backend/db/connect');
    const { User: UserModel } = require('@librechat/backend/db/models');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const db = await connectDb();
    try {
      await UserModel.updateOne({ email: user.email }, { $set: { role } });
    } finally {
      await db.connection.close();
    }
  }

  if (process.env.E2E_SEED_DEFAULT_AGENTS === 'false') {
    return;
  }

  const result = spawnSync(
    process.execPath,
    ['config/setup-default-agents.js', '--update', `--author-email=${user.email}`],
    {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'inherit',
    },
  );

  if (result.status !== 0) {
    throw new Error(`Default agent seed failed with status ${result.status ?? 'unknown'}`);
  }
}

async function authenticate(config: FullConfig, user: User) {
  console.log('🤖: global setup has been started');
  const { baseURL, channel, headless, storageState } = config.projects[0].use;
  console.log('🤖: using baseURL', baseURL);
  console.log('🤖: using E2E user:', user.email);
  if (typeof storageState !== 'string') {
    throw new Error('🤖: storageState must be a file path');
  }

  const browser = await chromium.launch({
    headless: headless ?? true,
    ...(channel ? { channel } : {}),
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {}),
  });
  try {
    const page = await browser.newPage();
    console.log('🤖: 🗝  authenticating user:', user.email);

    if (typeof baseURL !== 'string') {
      throw new Error('🤖: baseURL is not defined');
    }
    const conversationURL = appURL(baseURL, 'c/new');
    const loginURL = appURL(baseURL, 'login');

    // Set localStorage before navigating to the page
    await page.context().addInitScript(() => {
      localStorage.setItem('navVisible', 'true');
    });
    console.log('🤖: ✔️  localStorage: set Nav as Visible', storageState);

    await page.goto(baseURL, { timeout });
    await register(page, user);
    let registrationResult = await waitForRegistrationResult(page, loginURL, conversationURL);
    if (registrationResult === 'error') {
      console.log('🤖: 🚨  user already exists');
      await cleanupUser(user);
      await page.goto(baseURL, { timeout });
      await register(page, user);
      registrationResult = await waitForRegistrationResult(page, loginURL, conversationURL);
    }

    if (registrationResult === 'error' || registrationResult === 'timeout') {
      throw new Error('🤖: 🚨  user failed to register');
    }
    console.log('🤖: ✔️  user successfully registered');

    await prepareE2EUser(user);

    if (registrationResult !== 'conversation') {
      await page.goto(loginURL, { timeout });
      await login(page, user);
      await page.waitForURL(conversationURL, { timeout });
    }
    console.log('🤖: ✔️  user successfully authenticated');

    await page.context().storageState({ path: storageState });
    console.log('🤖: ✔️  authentication state successfully saved in', storageState);
    // await browser.close();
    // console.log('🤖: global setup has been finished');
  } finally {
    await browser.close();
    console.log('🤖: global setup has been finished');
  }
}

export async function bootstrapAuthenticatedPage(page: Page, baseURL: string, user: User) {
  const conversationURL = appURL(baseURL, 'c/new');
  const loginURL = appURL(baseURL, 'login');

  await page.context().addInitScript(() => {
    localStorage.setItem('navVisible', 'true');
  });

  await page.goto(loginURL, { timeout });
  await login(page, user);

  try {
    await page.waitForURL(conversationURL, { timeout });
    return;
  } catch {
    await page.goto(baseURL, { timeout });
    await register(page, user);

    let registrationResult = await waitForRegistrationResult(page, loginURL, conversationURL);
    if (registrationResult === 'error') {
      await cleanupUser(user);
      await page.goto(baseURL, { timeout });
      await register(page, user);
      registrationResult = await waitForRegistrationResult(page, loginURL, conversationURL);
    }

    if (registrationResult === 'error' || registrationResult === 'timeout') {
      throw new Error('🤖: 🚨  user failed to register');
    }

    if (registrationResult !== 'conversation') {
      await page.goto(loginURL, { timeout });
      await login(page, user);
      await page.waitForURL(conversationURL, { timeout });
    }
  }
}

export default authenticate;
