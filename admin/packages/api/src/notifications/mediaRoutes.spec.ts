import sharp from 'sharp';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import mongoose from 'mongoose';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { createModels } from '@librechat/data-schemas';
import { NOTIFICATION_VIDEO_LIMIT } from 'librechat-data-provider';
import { copyFile, mkdtemp, open, rm, stat } from 'node:fs/promises';

import type { TNotification } from 'librechat-data-provider';
import type { RequestHandler } from 'express';
import type { ServerRequest } from '~/types/http';

import { createNotificationMediaRouter, createNotificationMediaUploadHandler } from './mediaRoutes';

const content = Buffer.from('picture bytes');
const mockDownload = jest.fn(async (offset: number, count: number) => ({
  readableStreamBody: Readable.from(content.subarray(offset, offset + count)),
}));
const mockUploadStream = jest.fn(async (stream: Readable) => {
  for await (const chunk of stream) {
    void chunk;
  }
});
const mockDeleteIfExists = jest.fn(async () => undefined);
jest.mock('~/cdn/azure', () => ({
  getAzureContainerClient: async () => ({
    createIfNotExists: async () => undefined,
    getProperties: async () => ({}),
    getBlockBlobClient: () => ({
      download: mockDownload,
      uploadStream: mockUploadStream,
      deleteIfExists: mockDeleteIfExists,
    }),
  }),
}));

const userId = '640000000000000000000001';
const otherId = '640000000000000000000002';
const fileId = '0a0d6218-5cf6-4d93-b048-ae2ca4318502';
const notificationId = '650000000000000000000001';
const accessKey = 'disposable-notification-access-key';
const refreshKey = 'disposable-notification-refresh-key';
let role = 'ADMIN';
let visible = true;
let cookie: string;
let limited = false;
let attemptLimited = false;
let note: TNotification & { publishedMediaFileIds?: string[] };
const { User } = createModels(mongoose);
const user = () => new User({ _id: userId, role, email: 'fixture@example.com' });
const authenticate: RequestHandler = (req, res, next) => {
  try {
    const payload = jwt.verify(req.headers.authorization?.slice(7) ?? '', accessKey);
    if (typeof payload !== 'object' || payload.id !== userId) {
      res.sendStatus(401);
      return;
    }
    (req as ServerRequest).user = user();
    next();
  } catch {
    res.sendStatus(401);
  }
};
const checkAdmin: RequestHandler = (req, res, next) => {
  if ((req as ServerRequest).user?.role !== 'ADMIN') {
    res.sendStatus(403);
    return;
  }
  next();
};
const bearer = () => jwt.sign({ id: userId }, accessKey);
const refresh = (id = userId) => jwt.sign({ id, sessionId: 'fixture-session' }, refreshKey);
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  // Supply Express's parsed-cookie boundary using only the fixture's signed JWT pairs.
  const cookies: Record<string, string> = {};
  for (const entry of (req.headers.cookie ?? '').split(';')) {
    const separator = entry.indexOf('=');
    if (separator > 0) {
      cookies[entry.slice(0, separator).trim()] = entry.slice(separator + 1).trim();
    }
  }
  req.cookies = cookies;
  next();
});
app.use(
  '/api/notifications/media',
  createNotificationMediaRouter({
    authenticate,
    attemptLimit: (_req, res, next) => {
      if (attemptLimited) {
        res.sendStatus(429);
        return;
      }
      next();
    },
    rateLimit: (_req, res, next) => {
      if (limited) {
        res.sendStatus(429);
        return;
      }
      next();
    },
    checkAdmin,
    loadUser: async () => user(),
    load: async (_req, id, preview) =>
      id === notificationId && (visible || preview) ? note : null,
  }),
);
const audit = jest.fn();
app.post(
  '/upload/:notificationId',
  authenticate,
  checkAdmin,
  createNotificationMediaUploadHandler({
    load: async () => note,
    add: async (_id, file) => {
      note.mediaFiles = [...(note.mediaFiles ?? []), file];
      return true;
    },
    audit,
    orphan: async (_id, id) => !note.mediaFiles?.some((file) => file.id === id),
  }),
);

const previousAccessKey = process.env.JWT_SECRET;
const previousRefreshKey = process.env.JWT_REFRESH_SECRET;
beforeAll(() => {
  process.env.JWT_SECRET = accessKey;
  process.env.JWT_REFRESH_SECRET = refreshKey;
});
afterAll(() => {
  process.env.JWT_SECRET = previousAccessKey;
  process.env.JWT_REFRESH_SECRET = previousRefreshKey;
});
beforeEach(async () => {
  limited = false;
  attemptLimited = false;
  role = 'ADMIN';
  visible = true;
  note = {
    id: notificationId,
    status: 'published',
    type: 'release_note',
    source: 'admin',
    delivery: 'broadcast',
    version: '1',
    titleEn: 'Release',
    titleFr: 'Version',
    bodyEn: '',
    bodyFr: '',
    recipientUserId: null,
    eventKey: null,
    resourceType: null,
    resourceId: null,
    actorUserId: null,
    actionPath: null,
    publishedAt: new Date().toISOString(),
    scheduledFor: null,
    expiresAt: null,
    createdBy: null,
    updatedBy: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isRead: false,
    readAt: null,
    mediaFiles: [{ id: fileId, kind: 'image', mimeType: 'image/png', bytes: content.length }],
    media: [
      {
        id: fileId,
        kind: 'image',
        en: { fileId, description: 'Picture', captions: '', transcript: '' },
      },
    ],
  };
  const response = await request(app)
    .post('/api/notifications/media/session')
    .auth(bearer(), { type: 'bearer' })
    .set('Cookie', `refreshToken=${refresh()}`);
  if (response.status !== 200) {
    throw new Error(`Session fixture failed: ${response.status}`);
  }
  cookie = response.headers['set-cookie'][0].split(';')[0];
});

it('uses a scoped HttpOnly cookie for authenticated native playback and byte ranges', async () => {
  const response = await request(app)
    .get(`/api/notifications/media/content/${notificationId}/${fileId}`)
    .set('Cookie', [cookie, `refreshToken=${refresh()}`])
    .set('Range', 'bytes=2-5');
  expect(response.status).toBe(206);
  expect(response.headers['content-range']).toBe(`bytes 2-5/${content.length}`);
  expect(response.headers['cache-control']).toBe('private, no-store');
  expect(mockDownload).toHaveBeenCalledWith(2, 4);
});

it.each(['librechat', 'openid'])(
  'binds media to the signed identity for %s login cookies',
  async (provider) => {
    // OpenID without token reuse calls setAuthTokens and uses librechat cookies.
    const loginCookies =
      provider === 'openid'
        ? [
            'token_provider=openid',
            'refreshToken=opaque-provider-token',
            `openid_user_id=${refresh()}`,
          ]
        : ['token_provider=librechat', `refreshToken=${refresh()}`];
    const session = await request(app)
      .post('/api/notifications/media/session')
      .auth(bearer(), { type: 'bearer' })
      .set('Cookie', loginCookies);
    expect(session.status).toBe(200);
    const mediaCookie = session.headers['set-cookie'][0].split(';')[0];
    const response = await request(app)
      .get(`/api/notifications/media/content/${notificationId}/${fileId}`)
      .set('Cookie', [mediaCookie, ...loginCookies]);
    expect(response.status).toBe(200);
  },
);

it('limits unauthenticated attempts before bearer or cookie validation', async () => {
  attemptLimited = true;
  expect((await request(app).post('/api/notifications/media/session')).status).toBe(429);
  for (const route of ['content', 'preview']) {
    const response = await request(app).get(
      `/api/notifications/media/${route}/${notificationId}/${fileId}`,
    );
    expect(response.status).toBe(429);
  }
});

it('limits sessions and both media read paths before issuing tokens or loading blobs', async () => {
  limited = true;
  const loadsBefore = mockDownload.mock.calls.length;
  const session = await request(app)
    .post('/api/notifications/media/session')
    .auth(bearer(), { type: 'bearer' })
    .set('Cookie', `refreshToken=${refresh()}`);
  expect(session.status).toBe(429);
  expect(session.headers['set-cookie']).toBeUndefined();
  for (const route of ['content', 'preview']) {
    const response = await request(app)
      .get(`/api/notifications/media/${route}/${notificationId}/${fileId}`)
      .set('Cookie', [cookie, `refreshToken=${refresh()}`]);
    expect(response.status).toBe(429);
  }
  expect(mockDownload).toHaveBeenCalledTimes(loadsBefore);
});

it('refuses missing login cookies, another account, forged media cookies and cross-site embedding', async () => {
  const url = `/api/notifications/media/content/${notificationId}/${fileId}`;
  expect((await request(app).get(url).set('Cookie', cookie)).status).toBe(401);
  expect(
    (
      await request(app)
        .get(url)
        .set('Cookie', [cookie, `refreshToken=${refresh(otherId)}`])
    ).status,
  ).toBe(401);
  expect(
    (
      await request(app)
        .get(url)
        .set('Cookie', [`nova_notification_media=${bearer()}`, `refreshToken=${refresh()}`])
    ).status,
  ).toBe(401);
  expect(
    (
      await request(app)
        .get(url)
        .set('Cookie', [cookie, `refreshToken=${refresh()}`])
        .set('Sec-Fetch-Site', 'cross-site')
    ).status,
  ).toBe(403);
});

it('denies unavailable/foreign media and restricts draft previews to administrators', async () => {
  visible = false;
  const url = `/api/notifications/media/content/${notificationId}/${fileId}`;
  expect((await request(app).get(url).auth(bearer(), { type: 'bearer' })).status).toBe(404);
  const previewUrl = `/api/notifications/media/preview/${notificationId}/${fileId}`;
  expect((await request(app).get(previewUrl).auth(bearer(), { type: 'bearer' })).status).toBe(200);
  role = 'USER';
  expect((await request(app).get(previewUrl).auth(bearer(), { type: 'bearer' })).status).toBe(403);
});

it('validates actual upload bytes, restricts writes, and emits safe audit data', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'blue' } })
    .png()
    .toBuffer();
  const response = await request(app)
    .post(`/upload/${notificationId}`)
    .auth(bearer(), { type: 'bearer' })
    .attach('file', png, {
      filename: '../../sensitive-original-name.png',
      contentType: 'image/png',
    });
  expect(response.status).toBe(201);
  expect(response.body.file).toMatchObject({
    kind: 'image',
    mimeType: 'image/png',
    bytes: png.length,
  });
  expect(JSON.stringify(audit.mock.calls.map((call) => call.slice(1)))).not.toContain(
    'sensitive-original-name',
  );
  role = 'USER';
  expect(
    (
      await request(app)
        .post(`/upload/${notificationId}`)
        .auth(bearer(), { type: 'bearer' })
        .attach('file', png, 'x.png')
    ).status,
  ).toBe(403);
});

it('streams an actual 100 MiB multipart video through the upload boundary', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'nova-notification-limit-'));
  const filename = path.join(directory, 'demo.mp4');
  try {
    await copyFile(path.join(__dirname, '__fixtures__/demo.mp4'), filename);
    const original = (await stat(filename)).size;
    const file = await open(filename, 'r+');
    const padding = Buffer.alloc(8);
    padding.writeUInt32BE(NOTIFICATION_VIDEO_LIMIT - original, 0);
    padding.write('free', 4, 'ascii');
    await file.write(padding, 0, padding.length, original);
    await file.truncate(NOTIFICATION_VIDEO_LIMIT);
    await file.close();
    const response = await request(app)
      .post(`/upload/${notificationId}`)
      .auth(bearer(), { type: 'bearer' })
      .attach('file', filename, { contentType: 'video/mp4' });
    expect(response.status).toBe(201);
    expect(response.body.file.bytes).toBe(NOTIFICATION_VIDEO_LIMIT);
    expect(response.body.file.kind).toBe('video');
    const uploadsBefore = mockUploadStream.mock.calls.length;
    const oversized = await open(filename, 'r+');
    await oversized.truncate(NOTIFICATION_VIDEO_LIMIT + 1);
    await oversized.close();
    const rejected = await request(app)
      .post(`/upload/${notificationId}`)
      .auth(bearer(), { type: 'bearer' })
      .attach('file', filename, { contentType: 'video/mp4' });
    expect(rejected.status).toBe(413);
    expect(mockUploadStream).toHaveBeenCalledTimes(uploadsBefore);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30000);

it('sets the media cookie under the forwarded Admin base path', async () => {
  const response = await request(app)
    .post('/api/notifications/media/session')
    .auth(bearer(), { type: 'bearer' })
    .set('Cookie', `refreshToken=${refresh()}`)
    .set('X-Forwarded-Prefix', '/admin');
  expect(response.status).toBe(200);
  expect(response.headers['set-cookie'][0]).toContain('Path=/admin/api/notifications/media');
  expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
  expect(response.headers['set-cookie'][0]).toContain('SameSite=Strict');
});

it('keeps earlier published files readable while refusing never-published unused uploads', async () => {
  note.media = [];
  const url = `/api/notifications/media/content/${notificationId}/${fileId}`;
  expect((await request(app).get(url).auth(bearer(), { type: 'bearer' })).status).toBe(404);
  note.publishedMediaFileIds = [fileId];
  expect((await request(app).get(url).auth(bearer(), { type: 'bearer' })).status).toBe(200);
  visible = false;
  expect((await request(app).get(url).auth(bearer(), { type: 'bearer' })).status).toBe(404);
});

it('accepts browser multipart closing boundaries while rejecting extra fields and files', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'blue' } })
    .png()
    .toBuffer();
  const boundary = '----NovaBrowserBoundary';
  const part = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="demo.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    png,
    Buffer.from('\r\n'),
  ]);
  for (const ending of ['', '\r\n']) {
    const response = await request(app)
      .post(`/upload/${notificationId}`)
      .auth(bearer(), { type: 'bearer' })
      .set('Content-Type', `multipart/form-data; boundary=${boundary}`)
      .send(Buffer.concat([part, Buffer.from(`--${boundary}--${ending}`)]));
    expect(response.status).toBe(201);
  }
  const extraField = await request(app)
    .post(`/upload/${notificationId}`)
    .auth(bearer(), { type: 'bearer' })
    .attach('file', png, 'demo.png')
    .field('unexpected', 'value');
  expect(extraField.status).toBe(400);
  const extraFile = await request(app)
    .post(`/upload/${notificationId}`)
    .auth(bearer(), { type: 'bearer' })
    .attach('file', png, 'demo.png')
    .attach('file', png, 'second.png');
  expect(extraFile.status).toBe(400);
});
