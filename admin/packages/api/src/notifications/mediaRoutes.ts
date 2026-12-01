import { z } from 'zod';
import multer from 'multer';
import jwt from 'jsonwebtoken';
import { Router } from 'express';
import { tmpdir } from 'node:os';
import { unlink } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createHmac, randomUUID } from 'node:crypto';
import { NOTIFICATION_VIDEO_LIMIT, notificationFileSchema } from 'librechat-data-provider';

import type { TNotification, NotificationMediaFile } from 'librechat-data-provider';
import type { RequestHandler, Response } from 'express';
import type { IUser } from '@librechat/data-schemas';
import type { ServerRequest } from '~/types/http';

import {
  NotificationMediaError,
  notificationMediaContainer,
  parseNotificationRange,
  validateNotificationUpload,
} from './media';
import { tenantContextMiddleware } from '~/middleware/tenant';
import { shouldUseSecureCookie } from '~/oauth/csrf';

const cookieName = 'nova_notification_media';
const cookiePath = '/api/notifications/media';
export function notificationMediaCookiePath(req: Pick<ServerRequest, 'headers'>): string {
  const prefix = req.headers?.['x-forwarded-prefix'];
  return typeof prefix === 'string' && /^\/[a-zA-Z0-9/_-]+$/.test(prefix)
    ? `${prefix.replace(/\/$/, '')}${cookiePath}`
    : cookiePath;
}
const idSchema = z.string().regex(/^[a-f0-9]{24}$/i);
const fileIdSchema = z.string().uuid();
let activeUploads = 0;
const upload = multer({
  dest: tmpdir(),
  // Busboy can count the closing boundary as a part. Files/fields still enforce one file.
  // The multipart parser rejects at its byte limit; validation enforces the inclusive maximum.
  limits: { fileSize: NOTIFICATION_VIDEO_LIMIT + 1, files: 1, fields: 0, parts: 2 },
}).single('file');

export function sendNotificationMediaError(res: Response, error: unknown) {
  const status = error instanceof NotificationMediaError ? error.status : 503;
  const code = error instanceof NotificationMediaError ? error.code : 'MEDIA_UNAVAILABLE';
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.status(status).json({
    error_code: code,
    message: 'Media could not be processed. Verify its format, size and access.',
    messageFr: 'Le média ne peut pas être traité. Vérifiez son format, sa taille et son accès.',
  });
}

/**
 * Cookie auth is accepted only on read-only media routes, never on notification mutations.
 * The required limiter runs after identity resolution for every route, including byte ranges.
 */
export function createNotificationMediaRouter(deps: {
  authenticate: RequestHandler;
  attemptLimit: RequestHandler;
  rateLimit: RequestHandler;
  loadUser: (id: string) => Promise<IUser | null>;
  checkAdmin?: RequestHandler;
  load: (
    req: ServerRequest,
    id: string,
    preview: boolean,
  ) => Promise<(TNotification & { publishedMediaFileIds?: string[] }) | null>;
}) {
  const router = Router();
  router.use(deps.attemptLimit);
  const signingKey = () => {
    if (!process.env.JWT_SECRET) {
      throw new Error('MEDIA_UNAVAILABLE');
    }
    return createHmac('sha256', process.env.JWT_SECRET)
      .update('nova-notification-media-v1')
      .digest();
  };
  const loginBinding = (req: ServerRequest) => {
    if (!req.cookies?.refreshToken || !process.env.JWT_REFRESH_SECRET) {
      return null;
    }
    const value =
      req.cookies.token_provider === 'openid'
        ? req.cookies.openid_user_id
        : req.cookies.refreshToken;
    const payload = jwt.verify(value, process.env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
    if (typeof payload !== 'object' || typeof payload.id !== 'string') {
      return null;
    }
    return {
      id: payload.id,
      session: typeof payload.sessionId === 'string' ? payload.sessionId : '',
    };
  };
  router.post('/session', deps.authenticate, deps.rateLimit, (req, res) => {
    try {
      const binding = loginBinding(req as ServerRequest);
      const user = (req as ServerRequest).user;
      if (!binding || binding.id !== user?.id) {
        res.sendStatus(401);
        return;
      }
      const token = jwt.sign({ sub: user.id, session: binding.session }, signingKey(), {
        expiresIn: 300,
        audience: 'nova-notification-media',
        issuer: 'nova',
        algorithm: 'HS256',
      });
      res.setHeader('Cache-Control', 'no-store');
      res.cookie(cookieName, token, {
        httpOnly: true,
        secure: shouldUseSecureCookie(),
        sameSite: 'strict',
        path: notificationMediaCookiePath(req),
        maxAge: 5 * 60 * 1000,
      });
      res.json({ ready: true });
    } catch {
      sendNotificationMediaError(res, new NotificationMediaError(401, 'MEDIA_UNAUTHORIZED'));
    }
  });
  const cookieAuth: RequestHandler = async (req, res, next) => {
    if (req.headers.authorization) {
      deps.authenticate(req, res, next);
      return;
    }
    try {
      if (req.headers['sec-fetch-site'] === 'cross-site') {
        res.sendStatus(403);
        return;
      }
      const token = req.cookies?.[cookieName];
      if (typeof token !== 'string') {
        res.sendStatus(401);
        return;
      }
      const payload = jwt.verify(token, signingKey(), {
        audience: 'nova-notification-media',
        issuer: 'nova',
        algorithms: ['HS256'],
      });
      const binding = loginBinding(req as ServerRequest);
      if (
        typeof payload !== 'object' ||
        !binding ||
        binding.id !== payload.sub ||
        binding.session !== payload.session
      ) {
        res.sendStatus(401);
        return;
      }
      const user = await deps.loadUser(binding.id);
      if (!user) {
        res.sendStatus(401);
        return;
      }
      user.id = binding.id;
      (req as ServerRequest).user = user;
      tenantContextMiddleware(req as ServerRequest, res, next);
    } catch {
      sendNotificationMediaError(res, new NotificationMediaError(401, 'MEDIA_UNAUTHORIZED'));
    }
  };
  const content =
    (preview: boolean): RequestHandler =>
    async (req, res) => {
      try {
        const id = idSchema.parse(req.params.notificationId);
        const fileId = fileIdSchema.parse(req.params.fileId);
        const notification = await deps.load(req as ServerRequest, id, preview);
        const file = notification?.mediaFiles?.find((entry) => entry.id === fileId);
        const referenced = notification?.media?.some(
          (item) => item.en?.fileId === fileId || item.fr?.fileId === fileId,
        );
        if (
          !notification ||
          !file ||
          (!preview && !referenced && !notification.publishedMediaFileIds?.includes(fileId))
        ) {
          throw new NotificationMediaError(404, 'MEDIA_NOT_FOUND');
        }
        let range;
        try {
          range = parseNotificationRange(req.headers.range, file.bytes);
        } catch (error) {
          res.setHeader('Content-Range', `bytes */${file.bytes}`);
          throw error;
        }
        const container = await notificationMediaContainer();
        const blob = container.getBlockBlobClient(`${id}/${fileId}`);
        const download = await blob.download(range.offset, range.count);
        if (!download.readableStreamBody) {
          throw new NotificationMediaError(503, 'MEDIA_UNAVAILABLE');
        }
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Type', file.mimeType);
        res.setHeader('Content-Length', range.count);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Disposition', 'inline');
        if (range.partial) {
          res
            .status(206)
            .setHeader(
              'Content-Range',
              `bytes ${range.offset}-${range.offset + range.count - 1}/${file.bytes}`,
            );
        }
        await pipeline(download.readableStreamBody, res);
      } catch (error) {
        if (error instanceof z.ZodError) {
          sendNotificationMediaError(res, new NotificationMediaError(400, 'INVALID_MEDIA'));
          return;
        }
        if (error instanceof NotificationMediaError && error.status === 416) {
          res.setHeader('Accept-Ranges', 'bytes');
        }
        sendNotificationMediaError(res, error);
      }
    };
  router.get('/content/:notificationId/:fileId', cookieAuth, deps.rateLimit, content(false));
  if (deps.checkAdmin) {
    router.get(
      '/preview/:notificationId/:fileId',
      cookieAuth,
      deps.rateLimit,
      deps.checkAdmin,
      content(true),
    );
  }
  return router;
}

export function createNotificationMediaUploadHandler(deps: {
  load: (id: string) => Promise<TNotification | null>;
  add: (id: string, file: NotificationMediaFile) => Promise<boolean>;
  orphan: (id: string, fileId: string) => Promise<boolean>;
  audit: (
    req: ServerRequest,
    outcome: 'success' | 'rejected',
    file?: NotificationMediaFile,
  ) => void;
}): RequestHandler {
  return async (req, res) => {
    const id = idSchema.safeParse(req.params.notificationId);
    if (!id.success || activeUploads >= 4) {
      sendNotificationMediaError(
        res,
        new NotificationMediaError(id.success ? 429 : 400, 'INVALID_MEDIA'),
      );
      return;
    }
    activeUploads++;
    try {
      const existing = await deps.load(id.data);
      if (
        !existing ||
        existing.status === 'archived' ||
        (existing.mediaFiles?.length ?? 0) >= 20 ||
        existing.type !== 'release_note'
      ) {
        throw new NotificationMediaError(400, 'INVALID_MEDIA');
      }
      await new Promise<void>((resolve, reject) =>
        upload(req, res, (error) => (error ? reject(error) : resolve())),
      );
      if (!req.file) {
        throw new NotificationMediaError(400, 'INVALID_MEDIA');
      }
      const file = notificationFileSchema.parse({
        id: randomUUID(),
        ...(await validateNotificationUpload(req.file.path, req.file.mimetype)),
      });
      const container = await notificationMediaContainer();
      const blob = container.getBlockBlobClient(`${id.data}/${file.id}`);
      let uploaded = false;
      try {
        await blob.uploadStream(createReadStream(req.file.path), 1024 * 1024, 2, {
          blobHTTPHeaders: { blobContentType: file.mimeType },
          conditions: { ifNoneMatch: '*' },
        });
        uploaded = true;
        if (!(await deps.add(id.data, file))) {
          throw new NotificationMediaError(409, 'INVALID_MEDIA');
        }
      } catch (error) {
        // A timed-out database write may already own this blob. Reserve garbage atomically
        // before deleting; the add callback must refuse IDs already reserved for deletion.
        if (uploaded && (await deps.orphan(id.data, file.id))) {
          await blob.deleteIfExists().catch(() => undefined);
        }
        throw error;
      }
      deps.audit(req as ServerRequest, 'success', file);
      res.status(201).json({ file });
    } catch (error) {
      deps.audit(req as ServerRequest, 'rejected');
      sendNotificationMediaError(
        res,
        error instanceof multer.MulterError
          ? new NotificationMediaError(
              error.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
              'INVALID_MEDIA',
            )
          : error,
      );
    } finally {
      activeUploads--;
      if (req.file?.path) {
        await unlink(req.file.path).catch(() => undefined);
      }
    }
  };
}

/** The database callback must atomically refuse published or still-referenced files. */
export function createNotificationMediaDeleteHandler(deps: {
  remove: (notificationId: string, fileId: string) => Promise<boolean>;
  finish: (notificationId: string, fileId: string) => Promise<void>;
}): RequestHandler {
  return async (req, res) => {
    try {
      const notificationId = idSchema.parse(req.params.notificationId);
      const fileId = fileIdSchema.parse(req.params.fileId);
      if (!(await deps.remove(notificationId, fileId))) {
        throw new NotificationMediaError(409, 'MEDIA_IN_USE');
      }
      const container = await notificationMediaContainer();
      await container.getBlockBlobClient(`${notificationId}/${fileId}`).deleteIfExists();
      await deps.finish(notificationId, fileId);
      res.json({ removed: true });
    } catch (error) {
      sendNotificationMediaError(
        res,
        error instanceof z.ZodError ? new NotificationMediaError(400, 'INVALID_MEDIA') : error,
      );
    }
  };
}
