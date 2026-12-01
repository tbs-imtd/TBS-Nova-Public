import fs from 'fs';
import path from 'path';
import { expect, test } from '@playwright/test';
import {
  DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
  renderAdminUsageEmailContent,
} from 'librechat-data-provider';
import { runAxe } from './helpers/a11y';

const logoSrc = `data:image/png;base64,${fs.readFileSync(path.resolve(__dirname, '../../api/server/utils/emails/assets/nova-star-white.png')).toString('base64')}`;
// Use the production layout with fixed bilingual fixture content; API tests cover rendering.
const previewHtml = fs
  .readFileSync(
    path.resolve(__dirname, '../../api/server/utils/emails/adminMessage.handlebars'),
    'utf8',
  )
  .replaceAll('{{subject}}', 'Service notice / Avis')
  .replace('{{logoSrc}}', logoSrc)
  .replace('{{{bodyHtml}}}', '<p><strong>Hello</strong> / Bonjour</p>')
  .replace(/{{!.*?}}/g, '')
  .replace(/{{#if (appUrl|unsubscribeUrl)}}[\s\S]*?{{\/if}}/g, '');

test.use({ storageState: { cookies: [], origins: [] } });
for (const language of ['en', 'fr'] as const) {
  test(`Email composition and confirmation are accessible (${language})`, async ({ page }) => {
    let sent = false;
    let testedNotification = false;
    let settings = DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS;
    const user = {
      id: '507f1f77bcf86cd799439011',
      name: 'Admin fixture',
      email: 'admin@example.com',
      role: 'ADMIN',
      provider: 'local',
      termsAccepted: true,
    };
    await page.addInitScript((lang) => {
      localStorage.setItem('i18nextLng', lang);
      document.cookie = `lang=${lang}; path=/`;
    }, language);
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/admin/email/config') return route.fulfill({ json: { configured: true } });
      if (path === '/api/admin/email/usage-notification') {
        if (route.request().method() === 'PUT') {
          settings = route.request().postDataJSON().settings;
          expect(settings.enabled).toBe(true);
          expect(settings.autoResetEnabled).toBe(true);
          expect(settings.thresholdPercent).toBe(70);
          expect(settings.content).toEqual(DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS.content);
        }
        return route.fulfill({
          json: {
            settings,
            activity: {
              month: '2026-10',
              sent: 2,
              failed: 0,
              unconfirmed: 0,
              suppressed: 0,
              lastSentAt: null,
            },
          },
        });
      }
      if (path === '/api/admin/email/test') {
        expect(route.request().postDataJSON()).toEqual({
          content: renderAdminUsageEmailContent({ ...settings, thresholdPercent: 70 }),
        });
        testedNotification = true;
        return route.fulfill({ json: { sent: true } });
      }
      if (path === '/api/admin/email/recipients/count')
        return route.fulfill({ json: { count: 2 } });
      if (path === '/api/admin/email/preview')
        return route.fulfill({ json: { html: previewHtml } });
      if (path === '/api/admin/email') {
        if (route.request().method() === 'POST') {
          sent = true;
          expect(route.request().postDataJSON()).toEqual({
            audience: { type: 'all' },
            content: { subject: 'Service notice / Avis', body: '**Hello** / Bonjour' },
          });
          return route.fulfill({ status: 202, json: { email: {} } });
        }
        return route.fulfill({ json: { emails: [], nextCursor: null } });
      }
      if (path === '/api/auth/refresh')
        return route.fulfill({ json: { token: 'fixture-token', user } });
      if (path === '/api/user') return route.fulfill({ json: user });
      if (path.startsWith('/api/roles/'))
        return route.fulfill({ json: { name: 'ADMIN', permissions: {} } });
      if (path === '/api/config')
        return route.fulfill({
          json: { appTitle: 'Nova', emailLoginEnabled: true, socialLogins: [], interface: {} },
        });
      if (path.includes('notifications'))
        return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
      return route.fulfill({ json: {} });
    });
    await page.goto('/d/admin/email');
    const french = language === 'fr';
    const customTab = page.getByRole('tab', {
      name: french ? 'Courriels personnalisés' : 'Custom emails',
      exact: true,
    });
    const automatedTab = page.getByRole('tab', {
      name: french ? 'Courriels automatisés' : 'Automated emails',
      exact: true,
    });
    await expect(customTab).toHaveAttribute('aria-selected', 'true');
    const draftSubject = page.getByLabel(french ? 'Objet' : 'Subject', { exact: true });
    const draftBody = page.getByLabel('Message', { exact: true });
    await draftSubject.fill('Draft across tabs');
    await draftBody.fill('Draft message');
    await customTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(automatedTab).toBeFocused();
    await expect(automatedTab).toHaveAttribute('aria-selected', 'true');
    await expect(draftSubject).not.toBeVisible();
    const threshold = page.getByLabel(
      french ? 'Notifier à une utilisation de (%)' : 'Notify at usage (%)',
      { exact: true },
    );
    await expect(threshold).toHaveValue('80');
    await threshold.focus();
    await threshold.fill('70');
    await automatedTab.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(customTab).toBeFocused();
    await expect(draftSubject).toHaveValue('Draft across tabs');
    await expect(draftBody).toHaveValue('Draft message');
    await draftSubject.fill('');
    await draftBody.fill('');
    await customTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(threshold).toHaveValue('70');
    const autoReset = page.getByRole('checkbox', {
      name: french ? 'Réinitialisation automatique activée' : 'Auto reset enabled',
      exact: true,
    });
    await expect(autoReset).not.toBeChecked();
    await autoReset.focus();
    await page.keyboard.press('Space');
    await expect(autoReset).toBeChecked();
    const notificationTest = page.getByRole('button', {
      name: french ? 'M’envoyer un test de notification' : 'Send notification test to me',
      exact: true,
    });
    await notificationTest.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => testedNotification).toBe(true);
    expect(settings.enabled).toBe(false);
    expect(settings.autoResetEnabled).toBe(false);
    const automation = page.getByRole('checkbox', {
      name: french
        ? 'Activer les courriels d’utilisation automatiques et les réinitialisations facultatives'
        : 'Enable usage email automation and optional resets',
    });
    await expect(automation).toBeEnabled();
    await automation.focus();
    await page.keyboard.press('Space');
    await expect(automation).toBeChecked();
    const saveNotification = page.getByRole('button', {
      name: french ? 'Enregistrer les paramètres de notification' : 'Save notification settings',
      exact: true,
    });
    await saveNotification.press('Enter');
    await expect.poll(() => settings.enabled).toBe(true);
    await runAxe(page, 'main');
    await page.screenshot({
      path: `/tmp/admin-email-automated-${language}-desktop.png`,
      fullPage: true,
    });
    await automatedTab.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(customTab).toBeFocused();
    const all = page.getByRole('radio', {
      name: french ? 'Tous les utilisateurs' : 'All users',
      exact: true,
    });
    await all.focus();
    await page.keyboard.press('Space');
    await expect(
      page.getByRole('status').filter({ hasText: french ? '2 destinataires' : '2 recipients' }),
    ).toBeVisible();
    const send = page.getByRole('button', {
      name: french ? 'Envoyer le courriel' : 'Send email',
      exact: true,
    });
    await send.focus();
    await page.keyboard.press('Enter');
    const subject = page.getByLabel(french ? 'Objet' : 'Subject', { exact: true });
    await expect(subject).toBeFocused();
    await subject.fill('Service notice / Avis');
    await page.getByLabel('Message', { exact: true }).fill('**Hello** / Bonjour');
    await expect(page.locator('iframe')).toHaveAttribute('sandbox', '');
    await runAxe(page, 'main');
    await page.screenshot({ path: `/tmp/admin-email-${language}-desktop.png`, fullPage: true });
    await send.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await runAxe(page, '[role="dialog"]');
    await page.keyboard.press('Escape');
    await expect(send).toBeFocused();
    await send.press('Enter');
    await dialog
      .getByRole('button', { name: french ? 'Confirmer et envoyer' : 'Confirm and send' })
      .press('Enter');
    await expect(subject).toHaveValue('');
    expect(sent).toBe(true);
    await customTab.focus();
    await page.keyboard.press('ArrowRight');
    await page
      .getByRole('button', {
        name: french ? 'Aperçu de la notification' : 'Preview notification',
        exact: true,
      })
      .press('Enter');
    await expect(page.locator('#usage-email-preview iframe')).toHaveAttribute('sandbox', '');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#usage-email-preview iframe').scrollIntoViewIfNeeded();
    await expect(
      page.frameLocator('#usage-email-preview iframe').getByRole('heading', {
        name: 'Service notice / Avis',
        exact: true,
      }),
    ).toBeVisible();
    await runAxe(page, 'main');
    await page.screenshot({ path: `/tmp/admin-email-${language}-mobile.png`, fullPage: true });
    await automatedTab.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(customTab).toBeFocused();
    await runAxe(page, 'main');
    await page.screenshot({
      path: `/tmp/admin-email-custom-${language}-mobile.png`,
      fullPage: true,
    });
  });
}
