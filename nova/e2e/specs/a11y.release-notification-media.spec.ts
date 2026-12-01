import path from 'node:path';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';

// Admin authoring labels are test expectations, separate from Nova's recipient locales.
const adminMediaLabels = {
  en: { title: 'Release media', addImage: 'Add image', englishFile: 'English media file' },
  fr: {
    title: 'Médias de la version',
    addImage: 'Ajouter une image',
    englishFile: 'Fichier média en anglais',
  },
} as const;

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3080';
const notificationId = '650000000000000000000001';
const imageId = 'f324acdb-96f5-4abc-8c98-e20e8a48be21';
const videoId = '0a0d6218-5cf6-4d93-b048-ae2ca4318502';
const fixtureDirectory = path.resolve(
  __dirname,
  '../../packages/api/src/notifications/__fixtures__',
);
const variant = {
  fileId: imageId,
  description: 'Blue demonstration picture',
  transcript: '',
  captions: '',
};
const notification = {
  id: notificationId,
  status: 'published',
  type: 'release_note',
  source: 'admin',
  delivery: 'broadcast',
  version: 'v9.9.0',
  titleEn: 'Media release demonstration',
  titleFr: 'Démonstration des médias de la version',
  bodyEn: `Before the picture.\n\n[[nova-media:${imageId}]]\n\nWatch the demonstration.\n\n[[nova-media:${videoId}]]\n\nAfter the video.`,
  bodyFr: `Avant l’image.\n\n[[nova-media:${imageId}]]\n\nRegardez la démonstration.\n\n[[nova-media:${videoId}]]\n\nAprès la vidéo.`,
  publishedAt: '2026-10-27T12:00:00.000Z',
  createdAt: '2026-10-27T12:00:00.000Z',
  updatedAt: '2026-10-27T12:00:00.000Z',
  scheduledFor: null,
  expiresAt: null,
  createdBy: null,
  updatedBy: null,
  isRead: false,
  readAt: null,
  media: [
    {
      id: imageId,
      kind: 'image',
      en: variant,
      fr: { ...variant, description: 'Image de démonstration bleue' },
    },
    {
      id: videoId,
      kind: 'video',
      en: {
        ...variant,
        fileId: videoId,
        description: 'Blue demonstration video',
        transcript: 'A blue rectangle is shown throughout the silent demonstration.',
        captions: 'WEBVTT\n\n00:00.000 --> 00:01.000\nA blue rectangle.\n',
      },
      fr: {
        ...variant,
        fileId: videoId,
        description: 'Vidéo de démonstration bleue',
        transcript: 'Un rectangle bleu est affiché tout au long de la démonstration silencieuse.',
        captions: 'WEBVTT\n\n00:00.000 --> 00:01.000\nUn rectangle bleu.\n',
      },
    },
  ],
};

/** Only storage bytes and authored content are fixtures; session-cookie issuance uses the real API. */
async function prepare(page: Page, language: 'en' | 'fr', automatic = false) {
  await page.context().addCookies([{ name: 'lang', value: language, url: baseURL }]);
  await page.route('**/api/notifications/automatic', (route) =>
    route.fulfill({ json: { notification: automatic ? notification : null } }),
  );
  await page.route('**/api/notifications/automatic/claim', (route) =>
    route.fulfill({ json: { claim: { notification, leaseToken: imageId } } }),
  );
  await page.route(`**/api/notifications/automatic/${notificationId}/acknowledge`, (route) =>
    route.fulfill({ json: { acknowledged: true } }),
  );
  await page.route('**/api/notifications?**', (route) =>
    route.fulfill({ json: { notifications: [notification], nextCursor: null } }),
  );
  const requests: Array<{ range?: string; cookie: boolean }> = [];
  await page.route('**/api/notifications/media/content/**', async (route) => {
    const headers = await route.request().allHeaders();
    const cookie = headers.cookie?.includes('nova_notification_media=') === true;
    requests.push({ range: headers.range, cookie });
    if (!cookie) {
      await route.fulfill({ status: 401 });
      return;
    }
    const video = route.request().url().endsWith(videoId);
    const bytes = await readFile(path.join(fixtureDirectory, video ? 'demo.mp4' : 'demo.png'));
    const match = /^bytes=(\d+)-(\d*)$/.exec(headers.range ?? '');
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
    await route.fulfill({
      status: match ? 206 : 200,
      body: bytes.subarray(start, end + 1),
      headers: {
        'Content-Type': video ? 'video/mp4' : 'image/png',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(end - start + 1),
        ...(match ? { 'Content-Range': `bytes ${start}-${end}/${bytes.length}` } : {}),
      },
    });
  });
  return requests;
}

for (const language of ['en', 'fr'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`release history plays media with captions, keyboard controls and reflow (${language}, ${theme})`, async ({
      page,
    }) => {
      const requests = await prepare(page, language);
      await page.goto(`${baseURL}/d/release-notes`);
      const image = page.getByRole('img', { name: notification.media[0][language].description });
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBeGreaterThan(0);
      const video = page.getByLabel(notification.media[1][language].description, { exact: true });
      await expect(video).toBeVisible();
      await expect(video).toHaveAttribute('preload', 'none');
      await video.focus();
      await page.keyboard.press('Space');
      await expect
        .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime))
        .toBeGreaterThan(0);
      await expect
        .poll(() =>
          video.evaluate((element: HTMLVideoElement) => element.textTracks[0]?.cues?.length ?? 0),
        )
        .toBeGreaterThan(0);
      await video.evaluate((element: HTMLVideoElement) => {
        element.pause();
        element.currentTime = 0.5;
      });
      await expect
        .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime))
        .toBeCloseTo(0.5, 1);
      expect(requests.every((entry) => entry.cookie)).toBe(true);
      expect(requests.some((entry) => entry.range?.startsWith('bytes='))).toBe(true);
      const labels = language === 'fr' ? fr : en;
      await page.getByText(labels.com_ui_notification_media_transcript, { exact: true }).click();
      await expect(
        page.getByText(notification.media[1][language].transcript, { exact: true }),
      ).toBeVisible();
      const results = await new AxeBuilder({ page })
        .include('ol')
        .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
        .analyze();
      expect(results.violations).toEqual([]);
      await page.setViewportSize({ width: 320, height: 720 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    });
  }
}

test('automatic media release opens on chat entry, supports Escape, and restores focus', async ({
  page,
}) => {
  test.setTimeout(60000);
  await prepare(page, 'en', true);
  await page.goto(`${baseURL}/c/new`);
  const getStarted = page.getByRole('button', { name: /^(Get started|Commencer)$/ });
  await getStarted.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  if (await getStarted.isVisible()) {
    await getStarted.click();
  }
  const dialog = page.getByRole('dialog', { name: notification.titleEn });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('img', { name: variant.description })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: notification.titleEn })).toBeFocused();
  const acknowledgement = page.waitForRequest(
    `**/api/notifications/automatic/${notificationId}/acknowledge`,
  );
  await page.keyboard.press('Escape');
  await acknowledgement;
  await expect(dialog).not.toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.tagName !== 'BODY'))
    .toBe(true);
});

test('Admin publishes uploaded media that Nova displays through real private storage', async ({
  page,
}) => {
  test.skip(
    !process.env.E2E_ADMIN_BASE_URL,
    'Requires the disposable sibling Admin and Blob fixtures.',
  );
  test.setTimeout(120000);
  const adminURL = process.env.E2E_ADMIN_BASE_URL!;
  expect(new URL(adminURL).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  const title = 'Private media integration release';
  await page.context().addCookies([{ name: 'lang', value: 'en', url: baseURL }]);
  await page.goto(`${adminURL}/d/admin/notifications`);
  await page.getByLabel('Type', { exact: true }).selectOption('release_note');
  await page.getByLabel('Version', { exact: true }).fill('v9.9.1');
  await page.getByLabel('Title (English)', { exact: true }).fill(title);
  await page
    .getByLabel('Title (French)', { exact: true })
    .fill('Version de test des médias privés');
  await page
    .getByLabel('Description (English)', { exact: true })
    .fill('Before the media.\n\nAfter the media.');
  await page
    .getByLabel('Description (French)', { exact: true })
    .fill('Avant les médias.\n\nAprès les médias.');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add image', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Add image', exact: true }).click();
  const image = page.getByRole('group', { name: 'Image 1', exact: true });
  const uploadedImage = page.waitForResponse((response) =>
    /\/api\/admin\/notifications\/[^/]+\/media$/.test(response.url()),
  );
  await image
    .getByLabel('English media file', { exact: true })
    .setInputFiles(path.join(fixtureDirectory, 'demo.png'));
  const imageResponse = await uploadedImage;
  expect(await imageResponse.json()).toHaveProperty('file');
  expect(imageResponse.status()).toBe(201);
  await expect(image.getByText('File uploaded', { exact: true })).toBeVisible();
  await image.getByLabel('English description', { exact: true }).fill('Private blue screenshot');
  await image.getByRole('button', { name: 'Use the English file for French' }).click();
  await image.getByLabel('French description', { exact: true }).fill('Capture bleue privée');
  await image.getByRole('button', { name: 'Insert into English text' }).click();
  await image.getByRole('button', { name: 'Insert into French text' }).click();
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  const videoEditor = page.getByRole('group', { name: 'Video 2', exact: true });
  await videoEditor
    .getByLabel('English media file', { exact: true })
    .setInputFiles(path.join(fixtureDirectory, 'demo.mp4'));
  await expect(videoEditor.getByText('File uploaded', { exact: true })).toBeVisible();
  await videoEditor.getByRole('button', { name: 'Use the English file for French' }).click();
  for (const language of ['English', 'French']) {
    await videoEditor
      .getByLabel(`${language} description`, { exact: true })
      .fill(`${language} private video`);
    await videoEditor
      .getByLabel(`${language} captions (plain-text WebVTT)`, { exact: true })
      .fill(
        `WEBVTT\n\n00:00.000 --> 00:01.000\n${language === 'French' ? 'Un rectangle bleu.' : 'A blue rectangle.'}\n`,
      );
    await videoEditor
      .getByLabel(`${language} transcript and visual description`, { exact: true })
      .fill(
        language === 'French'
          ? 'Un rectangle bleu apparaît dans la vidéo silencieuse.'
          : 'A blue rectangle appears in the silent video.',
      );
    await videoEditor.getByRole('button', { name: `Insert into ${language} text` }).click();
  }
  await expect(
    page.getByRole('img', { name: 'Private blue screenshot', exact: true }),
  ).toBeVisible();
  const editorA11y = await new AxeBuilder({ page })
    .include(`section[aria-label="${adminMediaLabels.en.title}"]`)
    .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(editorA11y.violations).toEqual([]);
  await page
    .getByRole('checkbox', { name: 'Automatically show on the next visit (once per account)' })
    .check();
  const publish = page.waitForResponse((response) =>
    /\/api\/admin\/notifications\/[^/]+\/publish$/.test(response.url()),
  );
  await page.getByRole('button', { name: 'Publish now', exact: true }).click();
  const published = await publish;
  expect(published.status()).toBe(200);
  const record = (await published.json()).notification;

  await page.goto(`${baseURL}/d/release-notes`);
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  await expect(dialog).toBeVisible();
  const picture = dialog.getByRole('img', { name: 'Private blue screenshot', exact: true });
  await expect
    .poll(() => picture.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
  const player = dialog.getByLabel('English private video', { exact: true });
  await player.focus();
  await page.keyboard.press('Space');
  await expect
    .poll(() => player.evaluate((element: HTMLVideoElement) => element.currentTime))
    .toBeGreaterThan(0);
  await expect
    .poll(() =>
      player.evaluate((element: HTMLVideoElement) => element.textTracks[0]?.cues?.length ?? 0),
    )
    .toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Private blue screenshot', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(dialog).not.toBeVisible();
  const publicBlob = process.env.E2E_BLOB_BASE_URL;
  if (publicBlob) {
    expect(new URL(publicBlob).hostname).toBe('127.0.0.1');
    const denied = await fetch(
      `${publicBlob}/notification-media/${record.id}/${record.mediaFiles[0].id}`,
    );
    expect([403, 404]).toContain(denied.status);
  }
});

for (const language of ['en', 'fr'] as const) {
  const authoringLabels = adminMediaLabels[language];
  test(`release media announces a storage failure without blaming the file (${language})`, async ({
    page,
  }) => {
    test.skip(!process.env.E2E_ADMIN_BASE_URL, 'Requires the disposable sibling Admin fixture.');
    test.setTimeout(60000);
    const adminURL = process.env.E2E_ADMIN_BASE_URL!;
    expect(new URL(adminURL).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
    const labels = language === 'fr' ? fr : en;
    await page.context().addCookies([{ name: 'lang', value: language, url: adminURL }]);
    await page.route('**/api/admin/notifications/*/media', (route) =>
      route.fulfill({
        status: 503,
        json: { error_code: 'MEDIA_UNAVAILABLE', message: 'Private storage failure details' },
      }),
    );
    await page.goto(`${adminURL}/d/admin/notifications`);
    await page.getByLabel('Type', { exact: true }).selectOption('release_note');
    await page.locator('#notification-version').fill('v9.9.2');
    await page.locator('#notification-title-en').fill('Storage failure demonstration');
    await page.locator('#notification-title-fr').fill('Démonstration d’une panne de stockage');
    await page.locator('#notification-body-en').fill('A valid demonstration image.');
    await page.locator('#notification-body-fr').fill('Une image de démonstration valide.');
    await page.getByRole('button', { name: labels.com_ui_save_draft, exact: true }).click();
    await page.getByRole('button', { name: authoringLabels.addImage, exact: true }).click();
    const section = page.getByRole('region', { name: authoringLabels.title });
    await section
      .getByLabel(authoringLabels.englishFile, { exact: true })
      .setInputFiles(path.join(fixtureDirectory, 'demo.png'));
    const error = section.getByRole('alert');
    await expect(error).toHaveText(
      language === 'fr'
        ? 'Le stockage des médias est indisponible. Réessayez plus tard ou demandez à un administrateur de vérifier l’accès au stockage.'
        : 'Media storage is unavailable. Try again later or ask an administrator to check storage access.',
    );
    await expect(error).not.toContainText('Private storage failure details');
    const accessibility = await new AxeBuilder({ page })
      .include(`section[aria-label="${authoringLabels.title}"]`)
      .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test(`release media connection feedback supports keyboard retry (${language})`, async ({
    page,
  }) => {
    test.skip(!process.env.E2E_ADMIN_BASE_URL, 'Requires the disposable sibling Admin fixture.');
    test.setTimeout(60000);
    const adminURL = process.env.E2E_ADMIN_BASE_URL!;
    expect(new URL(adminURL).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
    const labels = language === 'fr' ? fr : en;
    await page.context().addCookies([{ name: 'lang', value: language, url: adminURL }]);
    let available = false;
    await page.route('**/api/admin/notifications/capabilities', (route) =>
      route.fulfill({
        status: available ? 200 : 502,
        json: available
          ? { version: 1, media: true, automatic: true }
          : { error_code: 'RELEASE_UNAVAILABLE' },
      }),
    );
    await page.goto(`${adminURL}/d/admin/notifications`);
    await page.getByLabel('Type', { exact: true }).selectOption('release_note');
    const section = page.getByRole('region', { name: authoringLabels.title });
    await expect(section.getByRole('alert')).toContainText('Nova');
    const retry = section.getByRole('button', { name: labels.com_ui_retry, exact: true });
    await retry.focus();
    await expect(retry).toBeFocused();
    const accessibility = await new AxeBuilder({ page })
      .include(`section[aria-label="${authoringLabels.title}"]`)
      .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    available = true;
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('button', { name: authoringLabels.addImage, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: authoringLabels.addImage, exact: true }),
    ).toBeDisabled();
    await expect(section.getByRole('alert')).not.toBeVisible();
  });
}
