import sharp from 'sharp';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { ContainerClient } from '@azure/storage-blob';
import { mkdtemp, rm, writeFile, copyFile, open } from 'node:fs/promises';
import { NOTIFICATION_IMAGE_LIMIT, NOTIFICATION_VIDEO_LIMIT } from 'librechat-data-provider';

import type { Server } from 'node:http';

import {
  notificationMediaContainer,
  parseNotificationRange,
  validateNotificationUpload,
} from './media';
import * as azure from '~/cdn/azure';

let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'nova-release-media-'));
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('notification upload validation', () => {
  it('decodes a real picture and refuses mismatched declarations and SVG', async () => {
    const filename = path.join(directory, 'picture');
    await sharp({ create: { width: 10, height: 10, channels: 3, background: 'blue' } })
      .png()
      .toFile(filename);
    await expect(validateNotificationUpload(filename, 'image/png')).resolves.toMatchObject({
      kind: 'image',
      mimeType: 'image/png',
    });
    await expect(validateNotificationUpload(filename, 'image/jpeg')).rejects.toMatchObject({
      status: 400,
    });
    await writeFile(filename, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await expect(validateNotificationUpload(filename, 'image/svg+xml')).rejects.toMatchObject({
      status: 400,
    });
  });

  it('accepts a real H.264/AAC MP4 and refuses a forged codec or truncated box', async () => {
    const fixture = path.join(__dirname, '__fixtures__/demo.mp4');
    await expect(validateNotificationUpload(fixture, 'video/mp4')).resolves.toMatchObject({
      kind: 'video',
    });
    const filename = path.join(directory, 'video');
    await copyFile(fixture, filename);
    const handle = await open(filename, 'r+');
    const content = await handle.readFile();
    const codecOffset = content.indexOf(Buffer.from('avc1'), 32);
    expect(codecOffset).toBeGreaterThan(32);
    await handle.write(Buffer.from('hvc1'), 0, 4, codecOffset);
    await handle.close();
    await expect(validateNotificationUpload(filename, 'video/mp4')).rejects.toMatchObject({
      status: 400,
    });
    await writeFile(filename, Buffer.from([0, 0, 0, 32, 102, 116, 121, 112]));
    await expect(validateNotificationUpload(filename, 'video/mp4')).rejects.toMatchObject({
      status: 400,
    });
  });

  it('enforces server size limits before decoding', async () => {
    const filename = path.join(directory, 'oversized');
    const handle = await open(filename, 'w');
    await handle.truncate(NOTIFICATION_IMAGE_LIMIT + 1);
    await expect(validateNotificationUpload(filename, 'image/png')).rejects.toMatchObject({
      status: 413,
    });
    await handle.truncate(NOTIFICATION_VIDEO_LIMIT + 1);
    await handle.close();
    await expect(validateNotificationUpload(filename, 'video/mp4')).rejects.toMatchObject({
      status: 413,
    });
  });
});

describe('private notification storage', () => {
  let server: Server;
  let client: ContainerClient;
  let publicAccess: 'blob' | 'container' | undefined;
  let propertiesDenied = false;

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url?.includes('comp=acl') || (propertiesDenied && request.method !== 'PUT')) {
        response.writeHead(403, { 'x-ms-error-code': 'AuthorizationPermissionMismatch' });
        response.end();
        return;
      }
      if (request.method === 'PUT') {
        response.writeHead(409, { 'x-ms-error-code': 'ContainerAlreadyExists' });
        response.end();
        return;
      }
      response.writeHead(200, publicAccess ? { 'x-ms-blob-public-access': publicAccess } : {});
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected a local storage fixture port');
    }
    client = new ContainerClient(
      `http://127.0.0.1:${address.port}/fixture/notification-media`,
      undefined,
      { retryOptions: { maxTries: 1 } },
    );
  });

  beforeEach(() => {
    publicAccess = undefined;
    propertiesDenied = false;
    jest.spyOn(azure, 'getAzureContainerClient').mockResolvedValue(client);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it('accepts private storage without requiring permission to read container ACLs', async () => {
    await expect(client.getAccessPolicy()).rejects.toMatchObject({ statusCode: 403 });
    await expect(notificationMediaContainer()).resolves.toBe(client);
  });

  it.each(['blob', 'container'] as const)('refuses %s public access', async (access) => {
    publicAccess = access;
    await expect(notificationMediaContainer()).rejects.toMatchObject({
      status: 503,
      code: 'MEDIA_UNAVAILABLE',
    });
  });

  it('fails closed when storage properties cannot be checked', async () => {
    propertiesDenied = true;
    await expect(notificationMediaContainer()).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('authenticated range parsing', () => {
  it('handles full, open, bounded and suffix requests', () => {
    expect(parseNotificationRange(undefined, 100)).toEqual({
      offset: 0,
      count: 100,
      partial: false,
    });
    expect(parseNotificationRange('bytes=10-19', 100)).toEqual({
      offset: 10,
      count: 10,
      partial: true,
    });
    expect(parseNotificationRange('bytes=90-', 100)).toEqual({
      offset: 90,
      count: 10,
      partial: true,
    });
    expect(parseNotificationRange('bytes=-10', 100)).toEqual({
      offset: 90,
      count: 10,
      partial: true,
    });
  });

  it.each([
    'bytes=100-',
    'bytes=9-1',
    'bytes=-0',
    'bytes=0-2,4-6',
    'bytes=-',
    'bytes=99999999999999999-',
  ])('rejects %s', (range) => {
    expect(() => parseNotificationRange(range, 100)).toThrow();
  });
});
